import assert from 'node:assert/strict';
import test from 'node:test';
import { Prisma, PrismaClient } from '@prisma/client';
import { checkDatabaseConnection, isDatabaseConfigured } from '../src/db/prisma';
import { runSerializableTransaction, translatePrismaError, withPrismaTransaction } from '../src/db/transactions';
import { InMemoryErpRepository, syncTenantToRepository } from '../src/repositories';
import { PrismaErpRepository } from '../src/repositories/prismaRepository';

test('checkDatabaseConnection handles unconfigured DATABASE_URL gracefully without throwing', async () => {
  const prevUrl = process.env.DATABASE_URL;
  delete process.env.DATABASE_URL;

  assert.equal(isDatabaseConfigured(), false);
  const status = await checkDatabaseConnection();
  assert.equal(status.connected, false);
  assert.equal(status.error, 'DATABASE_URL is not set');

  if (prevUrl !== undefined) {
    process.env.DATABASE_URL = prevUrl;
  }
});

test('checkDatabaseConnection executes SELECT 1 when live DATABASE_URL is provided, or reports clean connection error', async () => {
  if (!process.env.DATABASE_URL) {
    process.env.DATABASE_URL = 'postgresql://postgres:postgres@127.0.0.1:59999/nonexistent_test_db';
    const status = await checkDatabaseConnection();
    assert.equal(status.connected, false);
    assert.ok(typeof status.error === 'string' && status.error.length > 0);
    delete process.env.DATABASE_URL;
    return;
  }

  const status = await checkDatabaseConnection();
  assert.equal(status.connected, true);
  assert.ok(status.latencyMs >= 0);
});

test('translatePrismaError maps unique, foreign key, and not-found codes to clear domain messages', () => {
  const uniqueErr = new Prisma.PrismaClientKnownRequestError('Unique failed', {
    code: 'P2002',
    clientVersion: '6.19.3',
  });
  const fkErr = new Prisma.PrismaClientKnownRequestError('FK failed', {
    code: 'P2003',
    clientVersion: '6.19.3',
  });
  const missingErr = new Prisma.PrismaClientKnownRequestError('Missing row', {
    code: 'P2025',
    clientVersion: '6.19.3',
  });

  assert.match(translatePrismaError(uniqueErr).message, /Unique Constraint/);
  assert.match(translatePrismaError(fkErr).message, /Foreign Key/);
  assert.match(translatePrismaError(missingErr).message, /غير موجود/);
});

test('withPrismaTransaction and runSerializableTransaction commit and propagate translated rollback errors', async () => {
  let capturedOptions: Record<string, unknown> | undefined;
  const mockClient = {
    $transaction: async (
      fn: (tx: Prisma.TransactionClient) => Promise<unknown>,
      opts: Record<string, unknown>
    ) => {
      capturedOptions = opts;
      return await fn({} as Prisma.TransactionClient);
    },
  } as unknown as PrismaClient;

  const ok = await runSerializableTransaction(async () => 42, mockClient);
  assert.equal(ok, 42);
  assert.equal(capturedOptions?.isolationLevel, Prisma.TransactionIsolationLevel.Serializable);

  await assert.rejects(
    async () => {
      await withPrismaTransaction(
        async () => {
          throw new Prisma.PrismaClientKnownRequestError('Duplicate', {
            code: 'P2002',
            clientVersion: '6.19.3',
          });
        },
        {},
        mockClient
      );
    },
    /Unique Constraint/
  );
});

test('PrismaErpRepository serializes Decimal fields, enforces tenant filters, and orders UnitOfWork topologically', async () => {
  const calls: string[] = [];
  const store = new Map<string, Map<string, Record<string, unknown>>>();
  const ensureTable = (table: string) => {
    if (!store.has(table)) store.set(table, new Map());
    return store.get(table)!;
  };

  const makeDelegate = (tableName: string) => ({
    findUnique: async ({ where }: { where: { id?: string; uid?: string } }) => {
      const key = where.id || where.uid || '';
      return ensureTable(tableName).get(key) || null;
    },
    findMany: async ({ where }: { where: Record<string, unknown> }) => {
      const all = Array.from(ensureTable(tableName).values());
      return all.filter((row) =>
        Object.entries(where).every(([k, v]) => (v === undefined ? true : row[k] === v))
      );
    },
    findFirst: async ({ where }: { where: Record<string, unknown> }) => {
      const all = Array.from(ensureTable(tableName).values());
      const matches = (row: Record<string, unknown>, cond: Record<string, unknown>): boolean =>
        Object.entries(cond).every(([k, v]) => {
          if (k === 'OR' && Array.isArray(v)) {
            return v.some((sub) => matches(row, sub as Record<string, unknown>));
          }
          if (k === 'NOT' && v && typeof v === 'object') {
            return !Object.entries(v as Record<string, unknown>).some(([nk, nv]) => row[nk] === nv);
          }
          return row[k] === v;
        });
      return all.find((row) => matches(row, where)) || null;
    },
    create: async ({ data }: { data: Record<string, unknown> }) => {
      calls.push(`create:${tableName}`);
      const key = String(data.id || data.uid);
      ensureTable(tableName).set(key, data);
      return data;
    },
    upsert: async ({ create }: { create: Record<string, unknown> }) => {
      calls.push(`upsert:${tableName}`);
      const key = String(create.id || create.uid);
      ensureTable(tableName).set(key, create);
      return create;
    },
    update: async ({ where, data }: { where: { id?: string; uid?: string }; data: Record<string, unknown> }) => {
      calls.push(`update:${tableName}`);
      const key = where.id || where.uid || '';
      const existing = ensureTable(tableName).get(key);
      if (!existing) throw new Error('Not found');
      const next = { ...existing, ...data };
      ensureTable(tableName).set(key, next);
      return next;
    },
    delete: async ({ where }: { where: { id?: string; uid?: string } }) => {
      const key = where.id || where.uid || '';
      const existing = ensureTable(tableName).get(key) || {};
      ensureTable(tableName).delete(key);
      return existing;
    },
  });

  const mockTx: Record<string, unknown> = {
    company: makeDelegate('companies'),
    branch: makeDelegate('branches'),
    schemaMigration: makeDelegate('schema_migrations'),
    currency: makeDelegate('currencies'),
    exchangeRateLog: makeDelegate('exchange_rate_logs'),
    measureUnit: makeDelegate('measure_units'),
    produceItem: makeDelegate('produce_items'),
    supplierGroup: makeDelegate('supplier_groups'),
    customerGroup: makeDelegate('customer_groups'),
    accountGroup: makeDelegate('account_groups'),
    chartAccount: makeDelegate('chart_accounts'),
    cashbox: makeDelegate('cashboxes'),
    farmerSupplier: makeDelegate('farmers'),
    creditCustomer: makeDelegate('customers'),
    brokerEmployee: makeDelegate('brokers'),
    consignmentReceipt: makeDelegate('consignments'),
    inventoryMovement: makeDelegate('inventory_movements'),
    consignmentInvoice: makeDelegate('invoices'),
    farmerLoan: makeDelegate('loans'),
    farmerSettlement: makeDelegate('settlements'),
    voucher: makeDelegate('vouchers'),
    cashboxClosure: makeDelegate('cashbox_closures'),
    journalEntry: makeDelegate('journal_entries'),
    auditLog: makeDelegate('audit_logs'),
    user: makeDelegate('users'),
    invoiceCashLine: {
      deleteMany: async () => ({ count: 0 }),
      createMany: async ({ data }: { data: Record<string, unknown>[] }) => {
        const invId = String(data[0]?.invoiceId || '');
        const inv = ensureTable('invoices').get(invId);
        if (inv) inv.cashLines = data;
        return { count: data.length };
      },
    },
    invoiceCreditLine: {
      deleteMany: async () => ({ count: 0 }),
      createMany: async ({ data }: { data: Record<string, unknown>[] }) => {
        const invId = String(data[0]?.invoiceId || '');
        const inv = ensureTable('invoices').get(invId);
        if (inv) inv.creditLines = data;
        return { count: data.length };
      },
    },
    journalEntryLine: {
      deleteMany: async () => ({ count: 0 }),
      createMany: async () => ({ count: 0 }),
    },
    loanInstallment: {
      deleteMany: async () => ({ count: 0 }),
      createMany: async () => ({ count: 0 }),
    },
    loanRepayment: {
      deleteMany: async () => ({ count: 0 }),
      createMany: async () => ({ count: 0 }),
    },
  };

  mockTx.$transaction = async (fn: (tx: Prisma.TransactionClient) => Promise<unknown>) =>
    fn(mockTx as unknown as Prisma.TransactionClient);

  const prismaRepo = new PrismaErpRepository(() => mockTx as unknown as PrismaClient);
  assert.equal(prismaRepo.engine, 'prisma');

  // Verify Decimal serialization on read
  await prismaRepo.upsert('currencies', 'cur_yer', {
    id: 'cur_yer',
    orgId: 'tenant_1',
    code: 'YER',
    name: 'ريال يمني',
    symbol: 'ر.ي',
    exchangeRate: new Prisma.Decimal('1.000000'),
    isDefault: true,
    isActive: true,
    createdBy: 'u1',
  });
  const cur = await prismaRepo.getById<{ exchangeRate: number }>('currencies', 'cur_yer');
  assert.equal(cur?.exchangeRate, 1);

  // Verify topological order & non-destructive parity migration from source repo
  const source = new InMemoryErpRepository();
  await source.upsert('companies', 'comp_1', {
    id: 'comp_1',
    orgId: 'tenant_mig',
    code: 'C-01',
    name: 'شركة الترحيل',
    defaultCurrencyCode: 'YER',
    isActive: true,
    createdBy: 'u1',
  });
  await source.upsert('farmers', 'frm_1', {
    id: 'frm_1',
    orgId: 'tenant_mig',
    code: 'F-01',
    name: 'مزارع 1',
    groupId: 'sg_1',
    openingBalance: 150,
    createdBy: 'u1',
  });

  // Push farmers BEFORE companies into UnitOfWork to verify topological sort puts companies first
  await prismaRepo.runTransaction((uow) => {
    uow.set('farmers', 'frm_2', {
      id: 'frm_2',
      orgId: 'tenant_order',
      code: 'F-02',
      name: 'مزارع ترتيب',
      groupId: 'sg_1',
      openingBalance: 0,
      createdBy: 'u1',
    });
    uow.set('companies', 'comp_2', {
      id: 'comp_2',
      orgId: 'tenant_order',
      code: 'C-02',
      name: 'شركة ترتيب',
      defaultCurrencyCode: 'YER',
      isActive: true,
      createdBy: 'u1',
    });
  });
  const companyIdx = calls.findIndex((c) => c === 'create:companies' || c === 'upsert:companies');
  const farmerIdx = calls.findIndex((c) => c === 'create:farmers' || c === 'upsert:farmers');
  assert.ok(companyIdx !== -1 && farmerIdx !== -1 && companyIdx < farmerIdx);

  const { copiedRecords, parity } = await syncTenantToRepository(source, prismaRepo, 'tenant_mig', [
    'companies',
    'farmers',
  ]);
  assert.equal(copiedRecords, 2);
  assert.equal(parity.isFullyMatched, true);
});

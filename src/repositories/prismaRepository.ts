import { Prisma, PrismaClient } from '@prisma/client';
import { getPrismaClient } from '../db/prisma';
import { PrismaTransactionClient, translatePrismaError, withPrismaTransaction } from '../db/transactions';
import {
  CollectionName,
  ErpDataRepository,
  RepositoryFilter,
  TenantDocument,
  UnitOfWork,
} from './types';

type PrismaDelegate = {
  findUnique(args: Record<string, unknown>): Promise<Record<string, unknown> | null>;
  findMany(args: Record<string, unknown>): Promise<Record<string, unknown>[]>;
  findFirst(args: Record<string, unknown>): Promise<Record<string, unknown> | null>;
  upsert(args: Record<string, unknown>): Promise<Record<string, unknown>>;
  update(args: Record<string, unknown>): Promise<Record<string, unknown>>;
  delete(args: Record<string, unknown>): Promise<Record<string, unknown>>;
};

const COLLECTION_TOPOLOGICAL_ORDER: Record<CollectionName, number> = {
  companies: 1,
  branches: 2,
  users: 3,
  currencies: 4,
  measure_units: 5,
  produce_items: 6,
  supplier_groups: 7,
  customer_groups: 8,
  account_groups: 9,
  chart_accounts: 10,
  cashboxes: 11,
  brokers: 12,
  farmers: 13,
  customers: 14,
  consignments: 15,
  journal_entries: 16,
  settlements: 17,
  invoices: 18,
  loans: 19,
  vouchers: 20,
  cashbox_closures: 21,
  inventory_movements: 22,
  exchange_rate_logs: 23,
  schema_migrations: 24,
  warehouses: 25,
  warehouse_locations: 26,
  product_unit_conversions: 27,
  document_sequences: 28,
  inventory_cost_layers: 29,
  stock_reservations: 30,
  stock_transfers: 31,
  stock_counts: 32,
  inventory_adjustments: 33,
  ownership_conversions: 34,
  purchase_requests: 35,
  purchase_orders: 36,
  goods_receipts: 37,
  purchase_invoices: 38,
  purchase_returns: 39,
  supplier_notes: 40,
  sales_quotations: 41,
  sales_orders: 42,
  sales_deliveries: 43,
  commercial_sales_invoices: 44,
  sales_returns: 45,
  recurring_templates: 46,
  audit_logs: 47,
};

const NULLABLE_FOREIGN_KEYS = new Set([
  'branchId',
  'parentId',
  'parentAccountId',
  'consignmentId',
  'settlementId',
  'journalEntryId',
  'cashboxId',
  'farmerId',
  'sourceId',
  'sourceRef',
  'invoiceRef',
  'targetWarehouse',
  'warehouseId',
  'locationId',
  'locationName',
  'targetWarehouseId',
  'targetLocationId',
  'productId',
  'costLayerId',
  'reversedMovementId',
  'purchaseRequestId',
  'purchaseOrderId',
  'goodsReceiptId',
  'originalInvoiceId',
  'purchaseInvoiceId',
  'quotationId',
  'salesOrderId',
  'salesDeliveryId',
  'reversedById',
  'accountId',
  'deletedAt',
  'deletedBy',
  'deletionReason',
  'accountNumber',
  'bankName',
  'attachmentNote',
  'bankStatementRef',
  'reason',
  'beforeSnapshot',
  'afterSnapshot',
  'actorName',
  'partyId',
  'partyName',
  'item',
  'unit',
  'warehouse',
  'feeAmount',
  'chartAccountId',
  'commissionRate',
]);

function getDelegate(client: PrismaClient | PrismaTransactionClient, collectionName: CollectionName): PrismaDelegate {
  const map: Partial<Record<CollectionName, unknown>> = {
    companies: client.company,
    branches: client.branch,
    schema_migrations: client.schemaMigration,
    currencies: client.currency,
    exchange_rate_logs: client.exchangeRateLog,
    measure_units: client.measureUnit,
    produce_items: client.produceItem,
    supplier_groups: client.supplierGroup,
    customer_groups: client.customerGroup,
    account_groups: client.accountGroup,
    chart_accounts: client.chartAccount,
    cashboxes: client.cashbox,
    farmers: client.farmerSupplier,
    customers: client.creditCustomer,
    brokers: client.brokerEmployee,
    consignments: client.consignmentReceipt,
    inventory_movements: client.inventoryMovement,
    invoices: client.consignmentInvoice,
    loans: client.farmerLoan,
    settlements: client.farmerSettlement,
    vouchers: client.voucher,
    cashbox_closures: client.cashboxClosure,
    journal_entries: client.journalEntry,
    audit_logs: client.auditLog,
    users: client.user,
    warehouses: client.warehouse,
    warehouse_locations: client.warehouseLocation,
    product_unit_conversions: client.productUnitConversion,
    inventory_cost_layers: client.inventoryCostLayer,
    stock_reservations: client.stockReservation,
    stock_transfers: client.stockTransfer,
    stock_counts: client.stockCount,
    inventory_adjustments: client.inventoryAdjustment,
    ownership_conversions: client.ownershipConversion,
    purchase_requests: client.purchaseRequest,
    purchase_orders: client.purchaseOrder,
    goods_receipts: client.goodsReceipt,
    purchase_invoices: client.purchaseInvoice,
    purchase_returns: client.purchaseReturn,
    supplier_notes: client.supplierNote,
    sales_quotations: client.salesQuotation,
    sales_orders: client.salesOrder,
    sales_deliveries: client.salesDelivery,
    commercial_sales_invoices: client.commercialSalesInvoice,
    sales_returns: client.salesReturn,
    document_sequences: client.documentSequence,
  };
  const delegate = map[collectionName];
  if (!delegate) {
    throw new Error(`المجموعة ${collectionName} غير معرفة في محرك PostgreSQL الحالي.`);
  }
  return delegate as PrismaDelegate;
}

function getIncludeForCollection(collectionName: CollectionName): Record<string, unknown> | undefined {
  if (collectionName === 'invoices') {
    return {
      cashLines: { orderBy: { sortOrder: 'asc' } },
      creditLines: { orderBy: { sortOrder: 'asc' } },
    };
  }
  if (collectionName === 'journal_entries') {
    return {
      lines: { orderBy: { sortOrder: 'asc' } },
    };
  }
  if (collectionName === 'loans') {
    return {
      installments: { orderBy: { dueDate: 'asc' } },
      repayments: { orderBy: { date: 'asc' } },
    };
  }
  return undefined;
}

function serializePrismaValue(value: unknown): unknown {
  if (value instanceof Prisma.Decimal) {
    return Number(value.toString());
  }
  if (value instanceof Date) {
    return value.toISOString();
  }
  if (Array.isArray(value)) {
    return value.map(serializePrismaValue);
  }
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (v !== undefined) {
        out[k] = serializePrismaValue(v);
      }
    }
    return out;
  }
  return value;
}

function normalizeRecordForWrite(
  collectionName: CollectionName,
  id: string,
  data: Record<string, unknown>
): Record<string, unknown> {
  const clean: Record<string, unknown> = {};
  for (const [key, raw] of Object.entries(data)) {
    if (raw === undefined) continue;
    // Strip Firestore serverTimestamp sentinel objects if passed from shared services
    if (raw && typeof raw === 'object' && '_methodName' in (raw as Record<string, unknown>)) {
      continue;
    }
    if (NULLABLE_FOREIGN_KEYS.has(key) && raw === '') {
      clean[key] = null;
      continue;
    }
    clean[key] = raw;
  }

  if (collectionName === 'users') {
    delete clean.passwordHash;
    clean.uid = clean.uid || id;
    delete clean.id;
  } else {
    clean.id = id;
  }
  return clean;
}

function stripParentRelationNoise(
  collectionName: CollectionName,
  row: Record<string, unknown>
): Record<string, unknown> {
  const serialized = serializePrismaValue(row) as Record<string, unknown>;
  if (collectionName === 'invoices') {
    if (Array.isArray(serialized.cashLines)) {
      serialized.cashLines = serialized.cashLines.map(({ invoiceId: _ignored, ...rest }: Record<string, unknown>) => rest);
    }
    if (Array.isArray(serialized.creditLines)) {
      serialized.creditLines = serialized.creditLines.map(
        ({ invoiceId: _ignored, ...rest }: Record<string, unknown>) => rest
      );
    }
  } else if (collectionName === 'journal_entries') {
    if (Array.isArray(serialized.lines)) {
      serialized.lines = serialized.lines.map(
        ({ journalEntryId: _ignored, sortOrder: _sort, ...rest }: Record<string, unknown>) => rest
      );
    }
  } else if (collectionName === 'loans') {
    if (Array.isArray(serialized.installments)) {
      serialized.installments = serialized.installments.map(
        ({ loanId: _ignored, ...rest }: Record<string, unknown>) => rest
      );
    }
    if (Array.isArray(serialized.repayments)) {
      serialized.repayments = serialized.repayments.map(
        ({ loanId: _ignored, ...rest }: Record<string, unknown>) => rest
      );
    }
  } else if (collectionName === 'users') {
    delete serialized.passwordHash;
    if (serialized.uid && !serialized.id) {
      serialized.id = serialized.uid;
    }
  }
  return serialized;
}

function buildPrismaWhere(
  filters: RepositoryFilter[],
  collectionName?: CollectionName
): Record<string, unknown> {
  const where: Record<string, unknown> = {};
  for (const f of filters) {
    if (collectionName === 'users' && f.field === 'orgId' && f.op === '==') {
      where.OR = [{ orgId: f.value }, { allowedOrgIds: { has: f.value } }];
    } else if (f.op === '==') {
      where[f.field] = f.value;
    } else if (f.op === 'in' && Array.isArray(f.value)) {
      where[f.field] = { in: f.value };
    } else if (f.op === 'array-contains') {
      where[f.field] = { has: f.value };
    }
  }
  return where;
}

async function persistRecordWithChildren(
  tx: PrismaClient | PrismaTransactionClient,
  collectionName: CollectionName,
  id: string,
  data: Record<string, unknown>,
  merge: boolean
): Promise<void> {
  const delegate = getDelegate(tx, collectionName);
  const payload = normalizeRecordForWrite(collectionName, id, data);

  if (collectionName === 'invoices') {
    const cashLines = Array.isArray(payload.cashLines)
      ? (payload.cashLines as Record<string, unknown>[])
      : undefined;
    const creditLines = Array.isArray(payload.creditLines)
      ? (payload.creditLines as Record<string, unknown>[])
      : undefined;
    delete payload.cashLines;
    delete payload.creditLines;

    await delegate.upsert({
      where: { id },
      create: payload,
      update: merge ? payload : payload,
    });

    if (cashLines !== undefined) {
      await tx.invoiceCashLine.deleteMany({ where: { invoiceId: id } });
      if (cashLines.length > 0) {
        await tx.invoiceCashLine.createMany({
          data: cashLines.map((line, index) => ({
            id: String(line.id || `${id}_cl_${index + 1}`),
            invoiceId: id,
            item: String(line.item || ''),
            brokerName: String(line.brokerName || ''),
            qty: Number(line.qty || 0),
            price: Number(line.price || 0),
            currencyCode: String(line.currencyCode || payload.currencyCode || 'YER'),
            exchangeRate: Number(line.exchangeRate || payload.exchangeRate || 1),
            date: String(line.date || payload.date || ''),
            sortOrder: Number(line.sortOrder ?? index + 1),
          })),
        });
      }
    }

    if (creditLines !== undefined) {
      await tx.invoiceCreditLine.deleteMany({ where: { invoiceId: id } });
      if (creditLines.length > 0) {
        await tx.invoiceCreditLine.createMany({
          data: creditLines.map((line, index) => ({
            id: String(line.id || `${id}_crl_${index + 1}`),
            invoiceId: id,
            item: String(line.item || ''),
            customerId: String(line.customerId || ''),
            customerName: String(line.customerName || ''),
            qty: Number(line.qty || 0),
            price: Number(line.price || 0),
            fees: Number(line.fees || 0),
            currencyCode: String(line.currencyCode || payload.currencyCode || 'YER'),
            exchangeRate: Number(line.exchangeRate || payload.exchangeRate || 1),
            date: String(line.date || payload.date || ''),
            sortOrder: Number(line.sortOrder ?? index + 1),
          })),
        });
      }
    }
    return;
  }

  if (collectionName === 'journal_entries') {
    const lines = Array.isArray(payload.lines) ? (payload.lines as Record<string, unknown>[]) : undefined;
    delete payload.lines;

    await delegate.upsert({
      where: { id },
      create: payload,
      update: payload,
    });

    if (lines !== undefined) {
      await tx.journalEntryLine.deleteMany({ where: { journalEntryId: id } });
      if (lines.length > 0) {
        await tx.journalEntryLine.createMany({
          data: lines.map((line, index) => ({
            id: String(line.id || `${id}_jel_${index + 1}`),
            journalEntryId: id,
            accountId: String(line.accountId || ''),
            accountCode: String(line.accountCode || ''),
            accountName: String(line.accountName || ''),
            partyType: String(line.partyType || 'none'),
            partyId: line.partyId ? String(line.partyId) : null,
            partyName: line.partyName ? String(line.partyName) : null,
            currencyCode: String(line.currencyCode || payload.currencyCode || 'YER'),
            exchangeRate: Number(line.exchangeRate || payload.exchangeRate || 1),
            debit: Number(line.debit || 0),
            credit: Number(line.credit || 0),
            description: String(line.description || ''),
            sortOrder: index + 1,
          })),
        });
      }
    }
    return;
  }

  if (collectionName === 'loans') {
    const installments = Array.isArray(payload.installments)
      ? (payload.installments as Record<string, unknown>[])
      : undefined;
    const repayments = Array.isArray(payload.repayments)
      ? (payload.repayments as Record<string, unknown>[])
      : undefined;
    delete payload.installments;
    delete payload.repayments;

    await delegate.upsert({
      where: { id },
      create: payload,
      update: payload,
    });

    if (installments !== undefined) {
      await tx.loanInstallment.deleteMany({ where: { loanId: id } });
      if (installments.length > 0) {
        await tx.loanInstallment.createMany({
          data: installments.map((inst, index) => ({
            id: String(inst.id || `${id}_inst_${index + 1}`),
            loanId: id,
            dueDate: String(inst.dueDate || ''),
            amount: Number(inst.amount || 0),
            paidAmount: Number(inst.paidAmount || 0),
            status: String(inst.status || 'pending'),
          })),
        });
      }
    }

    if (repayments !== undefined) {
      await tx.loanRepayment.deleteMany({ where: { loanId: id } });
      if (repayments.length > 0) {
        await tx.loanRepayment.createMany({
          data: repayments.map((rep, index) => ({
            id: String(rep.id || `${id}_rep_${index + 1}`),
            loanId: id,
            date: String(rep.date || ''),
            amount: Number(rep.amount || 0),
            method: String(rep.method || 'cash'),
            refNo: String(rep.refNo || ''),
            notes: String(rep.notes || ''),
          })),
        });
      }
    }
    return;
  }

  if (collectionName === 'companies') {
    const existingCompany = await tx.company.findFirst({
      where: { OR: [{ id }, { orgId: String(payload.orgId || id) }] },
    });
    if (existingCompany) {
      const updatePayload = { ...payload };
      delete updatePayload.id;
      await tx.company.update({
        where: { id: existingCompany.id },
        data: updatePayload as Prisma.CompanyUpdateInput,
      });
    } else {
      await tx.company.create({
        data: payload as Prisma.CompanyCreateInput,
      });
    }
    return;
  }

  const whereKey = collectionName === 'users' ? { uid: id } : { id };
  if (merge) {
    const existingRow = await delegate.findUnique({ where: whereKey });
    if (existingRow) {
      const updatePayload = { ...payload };
      delete updatePayload.id;
      delete updatePayload.uid;
      await delegate.update({ where: whereKey, data: updatePayload });
      return;
    }
  }
  await delegate.upsert({
    where: whereKey,
    create: payload,
    update: payload,
  });
}

async function applyPartialUpdateWithChildren(
  tx: PrismaClient | PrismaTransactionClient,
  collectionName: CollectionName,
  id: string,
  rawPatch: Record<string, unknown>
): Promise<void> {
  const delegate = getDelegate(tx, collectionName);
  const patch = normalizeRecordForWrite(collectionName, id, rawPatch);
  delete patch.id;
  delete patch.uid;

  if (collectionName === 'loans') {
    const installments = Array.isArray(patch.installments)
      ? (patch.installments as Record<string, unknown>[])
      : undefined;
    const repayments = Array.isArray(patch.repayments)
      ? (patch.repayments as Record<string, unknown>[])
      : undefined;
    delete patch.installments;
    delete patch.repayments;

    if (Object.keys(patch).length > 0) {
      await delegate.update({ where: { id }, data: patch });
    }
    if (installments !== undefined) {
      await tx.loanInstallment.deleteMany({ where: { loanId: id } });
      if (installments.length > 0) {
        await tx.loanInstallment.createMany({
          data: installments.map((inst, index) => ({
            id: String(inst.id || `${id}_inst_${index + 1}`),
            loanId: id,
            dueDate: String(inst.dueDate || ''),
            amount: Number(inst.amount || 0),
            paidAmount: Number(inst.paidAmount || 0),
            status: String(inst.status || 'pending'),
          })),
        });
      }
    }
    if (repayments !== undefined) {
      await tx.loanRepayment.deleteMany({ where: { loanId: id } });
      if (repayments.length > 0) {
        await tx.loanRepayment.createMany({
          data: repayments.map((rep, index) => ({
            id: String(rep.id || `${id}_rep_${index + 1}`),
            loanId: id,
            date: String(rep.date || ''),
            amount: Number(rep.amount || 0),
            method: String(rep.method || 'cash'),
            refNo: String(rep.refNo || ''),
            notes: String(rep.notes || ''),
          })),
        });
      }
    }
    return;
  }

  if (collectionName === 'invoices') {
    const cashLines = Array.isArray(patch.cashLines)
      ? (patch.cashLines as Record<string, unknown>[])
      : undefined;
    const creditLines = Array.isArray(patch.creditLines)
      ? (patch.creditLines as Record<string, unknown>[])
      : undefined;
    delete patch.cashLines;
    delete patch.creditLines;

    if (Object.keys(patch).length > 0) {
      await delegate.update({ where: { id }, data: patch });
    }
    if (cashLines !== undefined) {
      await tx.invoiceCashLine.deleteMany({ where: { invoiceId: id } });
      if (cashLines.length > 0) {
        await tx.invoiceCashLine.createMany({
          data: cashLines.map((line, index) => ({
            id: String(line.id || `${id}_cl_${index + 1}`),
            invoiceId: id,
            item: String(line.item || ''),
            brokerName: String(line.brokerName || ''),
            qty: Number(line.qty || 0),
            price: Number(line.price || 0),
            currencyCode: String(line.currencyCode || patch.currencyCode || 'YER'),
            exchangeRate: Number(line.exchangeRate || patch.exchangeRate || 1),
            date: String(line.date || patch.date || ''),
            sortOrder: Number(line.sortOrder ?? index + 1),
          })),
        });
      }
    }
    if (creditLines !== undefined) {
      await tx.invoiceCreditLine.deleteMany({ where: { invoiceId: id } });
      if (creditLines.length > 0) {
        await tx.invoiceCreditLine.createMany({
          data: creditLines.map((line, index) => ({
            id: String(line.id || `${id}_crl_${index + 1}`),
            invoiceId: id,
            item: String(line.item || ''),
            customerId: String(line.customerId || ''),
            customerName: String(line.customerName || ''),
            qty: Number(line.qty || 0),
            price: Number(line.price || 0),
            fees: Number(line.fees || 0),
            currencyCode: String(line.currencyCode || patch.currencyCode || 'YER'),
            exchangeRate: Number(line.exchangeRate || patch.exchangeRate || 1),
            date: String(line.date || patch.date || ''),
            sortOrder: Number(line.sortOrder ?? index + 1),
          })),
        });
      }
    }
    return;
  }

  if (collectionName === 'journal_entries') {
    const lines = Array.isArray(patch.lines) ? (patch.lines as Record<string, unknown>[]) : undefined;
    delete patch.lines;
    if (Object.keys(patch).length > 0) {
      await delegate.update({ where: { id }, data: patch });
    }
    if (lines !== undefined) {
      await tx.journalEntryLine.deleteMany({ where: { journalEntryId: id } });
      if (lines.length > 0) {
        await tx.journalEntryLine.createMany({
          data: lines.map((line, index) => ({
            id: String(line.id || `${id}_jel_${index + 1}`),
            journalEntryId: id,
            accountId: String(line.accountId || ''),
            accountCode: String(line.accountCode || ''),
            accountName: String(line.accountName || ''),
            partyType: String(line.partyType || 'none'),
            partyId: line.partyId ? String(line.partyId) : null,
            partyName: line.partyName ? String(line.partyName) : null,
            currencyCode: String(line.currencyCode || patch.currencyCode || 'YER'),
            exchangeRate: Number(line.exchangeRate || patch.exchangeRate || 1),
            debit: Number(line.debit || 0),
            credit: Number(line.credit || 0),
            description: String(line.description || ''),
            sortOrder: index + 1,
          })),
        });
      }
    }
    return;
  }

  if (collectionName === 'companies') {
    const companyRow = await tx.company.findFirst({
      where: { OR: [{ id }, { orgId: id }] },
    });
    if (!companyRow) {
      throw new Error('الشركة غير موجودة.');
    }
    if (Object.keys(patch).length > 0) {
      await tx.company.update({
        where: { id: companyRow.id },
        data: patch as Prisma.CompanyUpdateInput,
      });
    }
    return;
  }

  if (collectionName === 'users') {
    if (Object.keys(patch).length > 0) {
      await delegate.update({ where: { uid: id }, data: patch });
    }
    return;
  }

  if (Object.keys(patch).length > 0) {
    await delegate.update({ where: { id }, data: patch });
  }
}

type QueuedPrismaOp =
  | { kind: 'set'; collectionName: CollectionName; id: string; data: Record<string, unknown>; merge: boolean }
  | { kind: 'update'; collectionName: CollectionName; id: string; patch: Record<string, unknown> }
  | { kind: 'delete'; collectionName: CollectionName; id: string };

class PrismaUnitOfWork implements UnitOfWork {
  private ops: QueuedPrismaOp[] = [];

  constructor(
    private readonly client: PrismaClient,
    private readonly onCommitNotify: (collections: Set<CollectionName>) => void
  ) {}

  set(
    collectionName: CollectionName,
    id: string,
    data: Record<string, unknown>,
    options?: { merge?: boolean }
  ): void {
    this.ops.push({
      kind: 'set',
      collectionName,
      id,
      data,
      merge: Boolean(options?.merge),
    });
  }

  update(collectionName: CollectionName, id: string, patch: Record<string, unknown>): void {
    this.ops.push({ kind: 'update', collectionName, id, patch });
  }

  delete(collectionName: CollectionName, id: string): void {
    this.ops.push({ kind: 'delete', collectionName, id });
  }

  async commit(): Promise<void> {
    if (this.ops.length === 0) return;

    const touchedCollections = new Set<CollectionName>();
    const orderedSets = this.ops
      .filter((op): op is Extract<QueuedPrismaOp, { kind: 'set' }> => op.kind === 'set')
      .sort((a, b) => {
        const rankDiff =
          COLLECTION_TOPOLOGICAL_ORDER[a.collectionName] - COLLECTION_TOPOLOGICAL_ORDER[b.collectionName];
        if (rankDiff !== 0) return rankDiff;
        if (a.collectionName === 'chart_accounts' && b.collectionName === 'chart_accounts') {
          return String(a.data.code || '').length - String(b.data.code || '').length;
        }
        return 0;
      });
    const updates = this.ops.filter((op): op is Extract<QueuedPrismaOp, { kind: 'update' }> => op.kind === 'update');
    const deletes = this.ops.filter((op): op is Extract<QueuedPrismaOp, { kind: 'delete' }> => op.kind === 'delete');

    await withPrismaTransaction(
      async (tx) => {
        for (const op of orderedSets) {
          touchedCollections.add(op.collectionName);
          await persistRecordWithChildren(tx, op.collectionName, op.id, op.data, op.merge);
        }
        for (const op of updates) {
          touchedCollections.add(op.collectionName);
          await applyPartialUpdateWithChildren(tx, op.collectionName, op.id, op.patch);
        }
        for (const op of deletes) {
          touchedCollections.add(op.collectionName);
          const delegate = getDelegate(tx, op.collectionName);
          const whereKey = op.collectionName === 'users' ? { uid: op.id } : { id: op.id };
          await delegate.delete({ where: whereKey });
        }
      },
      {},
      this.client
    );

    this.ops = [];
    this.onCommitNotify(touchedCollections);
  }
}

export class PrismaErpRepository implements ErpDataRepository {
  readonly engine = 'prisma' as const;
  private listeners = new Map<CollectionName, Set<() => void>>();

  constructor(private readonly clientFactory: () => PrismaClient = getPrismaClient) {}

  private get client(): PrismaClient {
    return this.clientFactory();
  }

  private notifyListeners(collections: Set<CollectionName>): void {
    for (const col of collections) {
      const subs = this.listeners.get(col);
      if (!subs) continue;
      for (const cb of subs) cb();
    }
  }

  serverNow(): unknown {
    return new Date();
  }

  clearFieldValue(): unknown {
    return null;
  }

  async getById<T = TenantDocument>(collectionName: CollectionName, id: string): Promise<T | null> {
    try {
      const delegate = getDelegate(this.client, collectionName);
      if (collectionName === 'companies') {
        const companyRow = await this.client.company.findFirst({
          where: { OR: [{ id }, { orgId: id }] },
        });
        if (!companyRow) return null;
        return stripParentRelationNoise(collectionName, companyRow as unknown as Record<string, unknown>) as unknown as T;
      }
      const whereKey = collectionName === 'users' ? { uid: id } : { id };
      const include = getIncludeForCollection(collectionName);
      const row = await delegate.findUnique({
        where: whereKey,
        ...(include ? { include } : {}),
      });
      if (!row) return null;
      return stripParentRelationNoise(collectionName, row) as unknown as T;
    } catch (err) {
      throw translatePrismaError(err);
    }
  }

  async listByOrg<T = TenantDocument>(
    collectionName: CollectionName,
    orgId: string,
    extraFilters: RepositoryFilter[] = []
  ): Promise<T[]> {
    try {
      const delegate = getDelegate(this.client, collectionName);
      const where = buildPrismaWhere([{ field: 'orgId', op: '==', value: orgId }, ...extraFilters], collectionName);
      const include = getIncludeForCollection(collectionName);
      const rows = await delegate.findMany({
        where,
        ...(include ? { include } : {}),
      });
      return rows.map((row) => stripParentRelationNoise(collectionName, row) as unknown as T);
    } catch (err) {
      throw translatePrismaError(err);
    }
  }

  async findUniqueConflict(
    collectionName: CollectionName,
    orgId: string,
    fieldName: string,
    value: string,
    excludeId?: string
  ): Promise<TenantDocument | null> {
    const normalized = String(value || '').trim();
    if (!normalized) return null;
    try {
      const delegate = getDelegate(this.client, collectionName);
      const idCol = collectionName === 'users' ? 'uid' : 'id';
      const row = await delegate.findFirst({
        where: {
          orgId,
          [fieldName]: normalized,
          deletedAt: null,
          ...(excludeId ? { NOT: { [idCol]: excludeId } } : {}),
        },
      });
      return row ? (stripParentRelationNoise(collectionName, row) as TenantDocument) : null;
    } catch (err) {
      throw translatePrismaError(err);
    }
  }

  async upsert(
    collectionName: CollectionName,
    id: string,
    data: Record<string, unknown>,
    options?: { merge?: boolean }
  ): Promise<void> {
    await withPrismaTransaction(
      async (tx) => {
        await persistRecordWithChildren(tx, collectionName, id, data, Boolean(options?.merge));
      },
      {},
      this.client
    );
    this.notifyListeners(new Set([collectionName]));
  }

  async updateFields(
    collectionName: CollectionName,
    id: string,
    patch: Record<string, unknown>
  ): Promise<void> {
    await withPrismaTransaction(
      async (tx) => {
        await applyPartialUpdateWithChildren(tx, collectionName, id, patch);
      },
      {},
      this.client
    );
    this.notifyListeners(new Set([collectionName]));
  }

  async softDelete(
    collectionName: CollectionName,
    id: string,
    actorUid: string,
    reason: string
  ): Promise<void> {
    await this.updateFields(collectionName, id, {
      deletedAt: new Date().toISOString(),
      deletedBy: actorUid,
      deletionReason: reason || 'حذف من قبل المستخدم',
    });
  }

  async restoreDeleted(collectionName: CollectionName, id: string): Promise<void> {
    await this.updateFields(collectionName, id, {
      deletedAt: null,
      deletedBy: null,
      deletionReason: null,
    });
  }

  async hardDelete(collectionName: CollectionName, id: string): Promise<void> {
    try {
      const delegate = getDelegate(this.client, collectionName);
      const whereKey = collectionName === 'users' ? { uid: id } : { id };
      await delegate.delete({ where: whereKey });
      this.notifyListeners(new Set([collectionName]));
    } catch (err) {
      throw translatePrismaError(err);
    }
  }

  createUnitOfWork(): UnitOfWork {
    return new PrismaUnitOfWork(this.client, (cols) => this.notifyListeners(cols));
  }

  async runTransaction<R>(fn: (uow: UnitOfWork) => Promise<R> | R): Promise<R> {
    const uow = this.createUnitOfWork();
    const result = await fn(uow);
    await uow.commit();
    return result;
  }

  subscribeByOrg<T = TenantDocument>(
    collectionName: CollectionName,
    orgId: string,
    onData: (rows: T[]) => void,
    onError?: (err: unknown) => void
  ): () => void {
    return this.subscribeFiltered<T>(
      collectionName,
      [{ field: 'orgId', op: '==', value: orgId }],
      onData,
      onError
    );
  }

  subscribeFiltered<T = TenantDocument>(
    collectionName: CollectionName,
    filters: RepositoryFilter[],
    onData: (rows: T[]) => void,
    onError?: (err: unknown) => void,
    idField: string = 'id'
  ): () => void {
    let active = true;
    const fetchAndEmit = async () => {
      if (!active) return;
      try {
        const delegate = getDelegate(this.client, collectionName);
        const include = getIncludeForCollection(collectionName);
        const rows = await delegate.findMany({
          where: buildPrismaWhere(filters, collectionName),
          ...(include ? { include } : {}),
        });
        if (!active) return;
        const mapped = rows.map((row) => {
          const clean = stripParentRelationNoise(collectionName, row);
          if (idField !== 'id' && clean.id && !clean[idField]) {
            clean[idField] = clean.id;
          }
          return clean as unknown as T;
        });
        onData(mapped);
      } catch (err) {
        if (onError) onError(err);
      }
    };

    const listenersSet = this.listeners.get(collectionName) || new Set<() => void>();
    listenersSet.add(fetchAndEmit);
    this.listeners.set(collectionName, listenersSet);

    void fetchAndEmit();

    return () => {
      active = false;
      listenersSet.delete(fetchAndEmit);
    };
  }
}

export const prismaErpRepository = new PrismaErpRepository();

import assert from 'node:assert/strict';
import test from 'node:test';
import {
  InMemoryErpRepository,
  syncTenantToRepository,
  verifyTenantDataParity,
} from '../src/repositories';
import { generateUuid } from '../src/utils/format';

test('InMemoryErpRepository enforces tenant isolation across orgIds', async () => {
  const repo = new InMemoryErpRepository();
  const idA = generateUuid();
  const idB = generateUuid();

  await repo.upsert('farmers', idA, { id: idA, orgId: 'company_a', code: 'F-01', name: 'مزارع أ' });
  await repo.upsert('farmers', idB, { id: idB, orgId: 'company_b', code: 'F-01', name: 'مزارع ب' });

  const listA = await repo.listByOrg('farmers', 'company_a');
  const listB = await repo.listByOrg('farmers', 'company_b');

  assert.equal(listA.length, 1);
  assert.equal(listA[0].id, idA);
  assert.equal(listB.length, 1);
  assert.equal(listB[0].id, idB);

  // Same code F-01 in different companies does NOT conflict
  const conflictInB = await repo.findUniqueConflict('farmers', 'company_b', 'code', 'F-01', idB);
  assert.equal(conflictInB, null);

  // Duplicate code F-01 within company_a DOES conflict
  const conflictInA = await repo.findUniqueConflict('farmers', 'company_a', 'code', 'F-01', generateUuid());
  assert.ok(conflictInA);
  assert.equal(conflictInA.id, idA);
});

test('InMemoryErpRepository soft-delete preserves history and frees unique code', async () => {
  const repo = new InMemoryErpRepository();
  const id1 = generateUuid();

  await repo.upsert('customers', id1, { id: id1, orgId: 'tenant_1', code: 'C-100', name: 'تاجر 1' });
  await repo.softDelete('customers', id1, 'user_1', 'إلغاء مؤقت');

  const fetched = await repo.getById('customers', id1);
  assert.ok(fetched);
  assert.ok(fetched.deletedAt);
  assert.equal(fetched.deletedBy, 'user_1');

  // Soft-deleted record does not block reusing code C-100
  const conflictWhileDeleted = await repo.findUniqueConflict('customers', 'tenant_1', 'code', 'C-100');
  assert.equal(conflictWhileDeleted, null);

  await repo.restoreDeleted('customers', id1);
  const restored = await repo.getById('customers', id1);
  assert.equal(restored?.deletedAt, null);

  const conflictAfterRestore = await repo.findUniqueConflict('customers', 'tenant_1', 'code', 'C-100');
  assert.ok(conflictAfterRestore);
  assert.equal(conflictAfterRestore.id, id1);
});

test('InMemoryErpRepository runTransaction rolls back atomically on failure', async () => {
  const repo = new InMemoryErpRepository();
  const cbId = generateUuid();
  await repo.upsert('cashboxes', cbId, { id: cbId, orgId: 'tenant_1', name: 'الصندوق', openingBalance: 1000 });

  await assert.rejects(async () => {
    await repo.runTransaction(async (uow) => {
      uow.set('journal_entries', generateUuid(), { orgId: 'tenant_1', entryNo: 'JV-900', status: 'posted' });
      // Updating a non-existent record causes commit failure and rollback
      uow.update('invoices', 'missing_invoice_id', { status: 'posted' });
    });
  });

  const journals = await repo.listByOrg('journal_entries', 'tenant_1');
  assert.equal(journals.length, 0);
});

test('InMemoryErpRepository subscribeByOrg notifies listeners on mutations', async () => {
  const repo = new InMemoryErpRepository();
  const snapshots: number[] = [];
  const unsub = repo.subscribeByOrg('branches', 'tenant_1', (rows) => {
    snapshots.push(rows.length);
  });

  const bId = generateUuid();
  await repo.upsert('branches', bId, { id: bId, orgId: 'tenant_1', code: 'BR-01', name: 'الرئيسي' });
  unsub();
  await repo.upsert('branches', generateUuid(), { orgId: 'tenant_1', code: 'BR-02', name: 'فرع 2' });

  assert.deepEqual(snapshots, [0, 1]);
});

test('syncTenantToRepository replicates data non-destructively and verifyTenantDataParity detects mismatches', async () => {
  const source = new InMemoryErpRepository();
  const target = new InMemoryErpRepository();
  const fId = generateUuid();
  const invId = generateUuid();

  await source.upsert('farmers', fId, { id: fId, orgId: 'tenant_1', code: 'F-10', name: 'مزارع ترحيل' });
  await source.upsert('invoices', invId, { id: invId, orgId: 'tenant_1', refNo: 'INV-10', status: 'posted', paidAmount: 500 });
  // Other tenant data must remain untouched
  await source.upsert('farmers', generateUuid(), { id: generateUuid(), orgId: 'tenant_other', code: 'F-99', name: 'شركة أخرى' });

  const { copiedRecords, parity } = await syncTenantToRepository(source, target, 'tenant_1', ['farmers', 'invoices']);
  assert.equal(copiedRecords, 2);
  assert.equal(parity.isFullyMatched, true);
  assert.equal(parity.totalSourceRecords, 2);
  assert.equal(parity.totalTargetRecords, 2);

  // Source retains all records (non-destructive)
  assert.equal((await source.listByOrg('farmers', 'tenant_1')).length, 1);

  // Mutate target record to simulate drift and verify parity check flags it
  await target.updateFields('invoices', invId, { paidAmount: 450 });
  const drifted = await verifyTenantDataParity(source, target, 'tenant_1', ['farmers', 'invoices']);
  assert.equal(drifted.isFullyMatched, false);
  const invParity = drifted.collections.find((c) => c.collection === 'invoices');
  assert.deepEqual(invParity?.fieldMismatches, [invId]);
});


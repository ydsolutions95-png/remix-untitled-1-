import assert from 'node:assert/strict';
import test from 'node:test';
import {
  appendSyncHistory,
  clearOfflineDrafts,
  clearOfflineDraftsForOrg,
  clearSyncHistory,
  extractDraftOrgId,
  isOfflineOrNetworkError,
  listOfflineDrafts,
  listSyncHistory,
  loadOfflineSnapshot,
  removeOfflineDraft,
  saveOfflineDraft,
  saveOfflineSnapshot,
  updateOfflineDraftStatus,
} from '../src/services/offlineSync';
import { OfflineDraftItem } from '../src/types/accounting';

test('extractDraftOrgId resolves orgId from draft, object payload, array payload, or default', () => {
  const fromDraft: OfflineDraftItem = {
    idempotencyKey: 'k1',
    orgId: 'org_alpha',
    entityType: 'invoice',
    title: 'فاتورة #1',
    payload: { id: 'inv-1', orgId: 'org_other' },
    createdAt: '2026-12-01T10:00:00.000Z',
    syncStatus: 'pending',
  };
  assert.equal(extractDraftOrgId(fromDraft), 'org_alpha');

  const fromObjectPayload: OfflineDraftItem = {
    idempotencyKey: 'k2',
    entityType: 'voucher',
    title: 'سند #1',
    payload: { id: 'v-1', orgId: 'org_beta' },
    createdAt: '2026-12-01T10:00:00.000Z',
    syncStatus: 'pending',
  };
  assert.equal(extractDraftOrgId(fromObjectPayload), 'org_beta');

  const fromArrayPayload: OfflineDraftItem = {
    idempotencyKey: 'k3',
    entityType: 'inventory',
    title: 'تحويل مخزني',
    payload: [
      { id: 'mv-1', orgId: 'org_gamma' },
      { id: 'mv-2', orgId: 'org_gamma' },
    ],
    createdAt: '2026-12-01T10:00:00.000Z',
    syncStatus: 'pending',
  };
  assert.equal(extractDraftOrgId(fromArrayPayload), 'org_gamma');

  const defaultOrg: OfflineDraftItem = {
    idempotencyKey: 'k4',
    entityType: 'master',
    collectionName: 'measure_units',
    title: 'وحدة قياس: سلة',
    payload: { id: 'u-1', name: 'سلة' },
    createdAt: '2026-12-01T10:00:00.000Z',
    syncStatus: 'pending',
  };
  assert.equal(extractDraftOrgId(defaultOrg), 'farmer_trust_main');
});

test('offline draft queue persists, isolates by orgId, updates status, and removes items without IndexedDB', async () => {
  await clearOfflineDrafts();

  await saveOfflineDraft({
    idempotencyKey: 'draft_a_1',
    orgId: 'company_a',
    entityType: 'invoice',
    title: 'فاتورة شركة أ',
    payload: { id: 'inv-a1', refNo: 'INV-1' },
    createdAt: '2026-12-01T08:00:00.000Z',
    syncStatus: 'pending',
  });

  await saveOfflineDraft({
    idempotencyKey: 'draft_a_2',
    orgId: 'company_a',
    entityType: 'inventory',
    title: 'تحويل مخزني شركة أ',
    payload: [
      { id: 'mv-out', orgId: 'company_a', type: 'transfer' },
      { id: 'mv-in', orgId: 'company_a', type: 'transfer' },
    ],
    createdAt: '2026-12-01T09:00:00.000Z',
    syncStatus: 'pending',
  });

  await saveOfflineDraft({
    idempotencyKey: 'draft_b_1',
    orgId: 'company_b',
    entityType: 'cashbox_closure',
    title: 'إغلاق صندوق شركة ب',
    payload: { id: 'cls-b1', orgId: 'company_b' },
    createdAt: '2026-12-01T10:00:00.000Z',
    syncStatus: 'pending',
  });

  const companyADrafts = await listOfflineDrafts('company_a');
  const companyBDrafts = await listOfflineDrafts('company_b');
  const allDrafts = await listOfflineDrafts();

  assert.equal(companyADrafts.length, 2);
  assert.equal(companyADrafts[0].idempotencyKey, 'draft_a_2'); // Sorted newest first
  assert.equal(companyADrafts[1].idempotencyKey, 'draft_a_1');
  assert.equal(companyBDrafts.length, 1);
  assert.equal(allDrafts.length, 3);

  await updateOfflineDraftStatus('draft_a_1', 'syncing');
  await updateOfflineDraftStatus('draft_a_1', 'failed', 'timeout');
  const afterUpdate = await listOfflineDrafts('company_a');
  const updated = afterUpdate.find((d) => d.idempotencyKey === 'draft_a_1');
  assert.equal(updated?.syncStatus, 'failed');
  assert.equal(updated?.errorMessage, 'timeout');

  await removeOfflineDraft('draft_a_1');
  assert.equal((await listOfflineDrafts('company_a')).length, 1);

  await clearOfflineDrafts();
  assert.equal((await listOfflineDrafts()).length, 0);
});

test('saveOfflineSnapshot and loadOfflineSnapshot isolate snapshots per tenant', async () => {
  const baseSnapshot = {
    savedAt: '2026-12-01T12:00:00.000Z',
    sourceUid: 'user-1',
    currencies: [],
    exchangeRateLogs: [],
    measureUnits: [],
    produceItems: [],
    supplierGroups: [],
    customerGroups: [],
    accountGroups: [],
    chartAccounts: [],
    cashboxes: [],
    cashboxClosures: [],
    farmers: [],
    customers: [],
    brokers: [],
    consignments: [],
    inventoryMovements: [],
    invoices: [],
    loans: [],
    settlements: [],
    vouchers: [],
    journalEntries: [],
  };

  await saveOfflineSnapshot(
    {
      ...baseSnapshot,
      farmers: [
        {
          id: 'f-1',
          orgId: 'tenant_one',
          code: 'F-01',
          externalRef: 'EXT-1',
          name: 'مزارع الشركة الأولى',
          phone: '777000111',
          region: 'صنعاء',
          groupId: 'sg-1',
          openingBalance: 0,
          createdBy: 'user-1',
        },
      ],
    },
    'tenant_one'
  );

  await saveOfflineSnapshot(
    {
      ...baseSnapshot,
      farmers: [
        {
          id: 'f-2',
          orgId: 'tenant_two',
          code: 'F-02',
          externalRef: 'EXT-2',
          name: 'مزارع الشركة الثانية',
          phone: '777000222',
          region: 'عدن',
          groupId: 'sg-2',
          openingBalance: 500,
          createdBy: 'user-1',
        },
      ],
    },
    'tenant_two'
  );

  const snapOne = await loadOfflineSnapshot('tenant_one');
  const snapTwo = await loadOfflineSnapshot('tenant_two');

  assert.equal(snapOne?.farmers.length, 1);
  assert.equal(snapOne?.farmers[0].name, 'مزارع الشركة الأولى');
  assert.equal(snapTwo?.farmers.length, 1);
  assert.equal(snapTwo?.farmers[0].name, 'مزارع الشركة الثانية');
});

test('isOfflineOrNetworkError classifies network/timeout errors as true and validation/permission errors as false', () => {
  // Network / offline cases -> true
  assert.equal(isOfflineOrNetworkError(new Error('NETWORK_TIMEOUT_OFFLINE')), true);
  assert.equal(isOfflineOrNetworkError(new Error('Failed to get document because the client is offline.')), true);
  assert.equal(isOfflineOrNetworkError(new Error('TypeError: Failed to fetch')), true);
  assert.equal(isOfflineOrNetworkError(new Error('Could not reach Cloud Firestore backend')), true);
  assert.equal(isOfflineOrNetworkError({ code: 'unavailable', message: 'Service unavailable' }), true);
  assert.equal(isOfflineOrNetworkError({ code: 'deadline-exceeded', message: 'Deadline exceeded' }), true);
  assert.equal(isOfflineOrNetworkError({ code: 'network-request-failed', message: 'Network error' }), true);

  // Business / permission / constraint errors -> false
  assert.equal(
    isOfflineOrNetworkError({ code: 'permission-denied', message: 'Missing or insufficient permissions.' }),
    false
  );
  assert.equal(
    isOfflineOrNetworkError(
      new Error(
        JSON.stringify({
          error: 'Missing or insufficient permissions.',
          operationType: 'write',
          path: 'invoices/1',
        })
      )
    ),
    false
  );
  assert.equal(isOfflineOrNetworkError(new Error('انتهاك قيد التفرد (Unique Constraint): الكود مستخدم بالفعل.')), false);
  assert.equal(isOfflineOrNetworkError(new Error('انتهاك قيد المفتاح الأجنبي (Foreign Key): الصندوق غير موجود.')), false);
  assert.equal(isOfflineOrNetworkError(new Error('القيد غير متوازن: الفرق = 50')), false);
  assert.equal(isOfflineOrNetworkError(new Error('المستخدم غير مسجل الدخول')), false);
  assert.equal(isOfflineOrNetworkError(new Error('لا يمكن حذف سجل مرحّل')), false);
});

test('clearOfflineDraftsForOrg deletes only drafts belonging to target tenant', async () => {
  await clearOfflineDrafts();

  await saveOfflineDraft({
    idempotencyKey: 'scoped_a_1',
    orgId: 'tenant_alpha',
    entityType: 'invoice',
    title: 'فاتورة ألف 1',
    payload: { id: 'inv-1' },
    createdAt: '2026-12-02T09:00:00.000Z',
    syncStatus: 'pending',
  });
  await saveOfflineDraft({
    idempotencyKey: 'scoped_a_2',
    orgId: 'tenant_alpha',
    entityType: 'voucher',
    title: 'سند ألف 2',
    payload: [{ id: 'v-2' }],
    createdAt: '2026-12-02T10:00:00.000Z',
    syncStatus: 'failed',
    errorMessage: 'network error',
  });
  await saveOfflineDraft({
    idempotencyKey: 'scoped_b_1',
    orgId: 'tenant_beta',
    entityType: 'loan',
    title: 'قرض باء 1',
    payload: { id: 'ln-1' },
    createdAt: '2026-12-02T11:00:00.000Z',
    syncStatus: 'pending',
  });

  const removed = await clearOfflineDraftsForOrg('tenant_alpha');
  assert.equal(removed, 2);
  assert.equal((await listOfflineDrafts('tenant_alpha')).length, 0);
  const remainingBeta = await listOfflineDrafts('tenant_beta');
  assert.equal(remainingBeta.length, 1);
  assert.equal(remainingBeta[0].idempotencyKey, 'scoped_b_1');

  await clearOfflineDrafts();
});

test('sync history isolates by orgId, keeps newest first, caps at 100, and clears cleanly', () => {
  clearSyncHistory('org_h1');
  clearSyncHistory('org_h2');

  for (let i = 1; i <= 105; i++) {
    appendSyncHistory({
      id: `h1_${i}`,
      orgId: 'org_h1',
      timestamp: `2026-12-02T10:00:${String(i % 60).padStart(2, '0')}.000Z`,
      action: 'sync_drafts',
      status: 'success',
      syncedCount: 1,
      failedCount: 0,
      summary: `عملية رقم ${i}`,
    });
  }

  appendSyncHistory({
    id: 'h2_1',
    orgId: 'org_h2',
    action: 'connection_check',
    status: 'error',
    syncedCount: 0,
    failedCount: 0,
    summary: 'انقطاع اتصال شركة 2',
  });

  const h1List = listSyncHistory('org_h1');
  const h2List = listSyncHistory('org_h2');

  assert.equal(h1List.length, 100);
  assert.equal(h1List[0].id, 'h1_105');
  assert.equal(h1List[99].id, 'h1_6');
  assert.equal(h2List.length, 1);
  assert.equal(h2List[0].id, 'h2_1');

  clearSyncHistory('org_h1');
  assert.equal(listSyncHistory('org_h1').length, 0);
  assert.equal(listSyncHistory('org_h2').length, 1);

  clearSyncHistory('org_h2');
});

import {
  AccountGroup,
  Branch,
  BrokerEmployee,
  Cashbox,
  CashboxClosure,
  ChartAccount,
  CommercialSalesInvoice,
  Company,
  ConsignmentInvoice,
  ConsignmentReceipt,
  CreditCustomer,
  Currency,
  CustomerGroup,
  ExchangeRateLog,
  FarmerLoan,
  FarmerSettlement,
  FarmerSupplier,
  GoodsReceipt,
  InventoryAdjustment,
  InventoryCostLayer,
  InventoryMovement,
  JournalEntry,
  MeasureUnit,
  OfflineDraftItem,
  OwnershipConversion,
  ProduceItem,
  ProductUnitConversion,
  PurchaseInvoice,
  PurchaseOrder,
  PurchaseRequest,
  PurchaseReturn,
  SalesDelivery,
  SalesOrder,
  SalesQuotation,
  SalesReturn,
  SchemaMigration,
  StockCount,
  StockReservation,
  StockTransfer,
  SupplierGroup,
  SupplierNote,
  SyncHistoryEntry,
  UserProfile,
  Voucher,
  Warehouse,
  WarehouseLocation,
} from '../types/accounting';

const DB_NAME = 'farmer_trust_erp_offline';
const DB_VERSION = 2;
const STORE_NAME = 'draft_queue';
const SNAPSHOT_STORE = 'erp_snapshot';
const SNAPSHOT_KEY = 'latest';
const DEFAULT_ORG_ID = 'farmer_trust_main';
const PROFILE_STORAGE_PREFIX = 'farmer_trust_erp_profile_';
const OFFLINE_SESSION_KEY = 'farmer_trust_erp_offline_session';
const DRAFT_QUEUE_FALLBACK_KEY = 'farmer_trust_erp_draft_queue_v1';
const SNAPSHOT_FALLBACK_PREFIX = 'farmer_trust_erp_snapshot_v1_';
const SYNC_HISTORY_PREFIX = 'farmer_trust_erp_sync_history_v1_';
const MAX_SYNC_HISTORY_ENTRIES = 100;

const memoryDraftFallback = new Map<string, OfflineDraftItem>();
const memorySnapshotFallback = new Map<string, OfflineSnapshotData>();
const memorySyncHistoryFallback = new Map<string, SyncHistoryEntry[]>();

export interface OfflineSnapshotData {
  key: string;
  orgId?: string;
  savedAt: string;
  sourceUid: string;
  companies?: Company[];
  branches?: Branch[];
  schemaMigrations?: SchemaMigration[];
  currencies: Currency[];
  exchangeRateLogs: ExchangeRateLog[];
  measureUnits: MeasureUnit[];
  produceItems: ProduceItem[];
  supplierGroups: SupplierGroup[];
  customerGroups: CustomerGroup[];
  accountGroups: AccountGroup[];
  chartAccounts: ChartAccount[];
  cashboxes: Cashbox[];
  cashboxClosures: CashboxClosure[];
  farmers: FarmerSupplier[];
  customers: CreditCustomer[];
  brokers: BrokerEmployee[];
  consignments: ConsignmentReceipt[];
  inventoryMovements: InventoryMovement[];
  invoices: ConsignmentInvoice[];
  loans: FarmerLoan[];
  settlements: FarmerSettlement[];
  vouchers: Voucher[];
  journalEntries: JournalEntry[];
  warehouses?: Warehouse[];
  warehouseLocations?: WarehouseLocation[];
  productUnitConversions?: ProductUnitConversion[];
  inventoryCostLayers?: InventoryCostLayer[];
  stockReservations?: StockReservation[];
  stockTransfers?: StockTransfer[];
  stockCounts?: StockCount[];
  inventoryAdjustments?: InventoryAdjustment[];
  ownershipConversions?: OwnershipConversion[];
  purchaseRequests?: PurchaseRequest[];
  purchaseOrders?: PurchaseOrder[];
  goodsReceipts?: GoodsReceipt[];
  purchaseInvoices?: PurchaseInvoice[];
  purchaseReturns?: PurchaseReturn[];
  supplierNotes?: SupplierNote[];
  salesQuotations?: SalesQuotation[];
  salesOrders?: SalesOrder[];
  salesDeliveries?: SalesDelivery[];
  commercialSalesInvoices?: CommercialSalesInvoice[];
  salesReturns?: SalesReturn[];
}

function resolveSnapshotKey(orgId?: string): string {
  const cleanOrg = orgId && orgId.trim() ? orgId.trim() : DEFAULT_ORG_ID;
  return cleanOrg === DEFAULT_ORG_ID ? SNAPSHOT_KEY : `${SNAPSHOT_KEY}_${cleanOrg}`;
}

export function extractDraftOrgId(draft: OfflineDraftItem): string {
  if (typeof draft.orgId === 'string' && draft.orgId.trim()) {
    return draft.orgId.trim();
  }
  const payload = draft.payload;
  if (Array.isArray(payload) && payload.length > 0 && payload[0] && typeof payload[0] === 'object') {
    const firstOrg = (payload[0] as { orgId?: unknown }).orgId;
    if (typeof firstOrg === 'string' && firstOrg.trim()) return firstOrg.trim();
  } else if (payload && typeof payload === 'object') {
    const org = (payload as { orgId?: unknown }).orgId;
    if (typeof org === 'string' && org.trim()) return org.trim();
  }
  return DEFAULT_ORG_ID;
}

export function isOfflineOrNetworkError(err: unknown): boolean {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return true;
  }
  const code = (err as { code?: string })?.code || '';
  if (
    code === 'unavailable' ||
    code === 'deadline-exceeded' ||
    code === 'auth/network-request-failed' ||
    code === 'network-request-failed'
  ) {
    return true;
  }
  let rawMsg = err instanceof Error ? err.message : String(err || '');
  if (rawMsg.trim().startsWith('{')) {
    try {
      const parsed = JSON.parse(rawMsg) as { error?: unknown };
      if (typeof parsed.error === 'string') {
        rawMsg = parsed.error;
      }
    } catch {
      // Keep original string
    }
  }
  const msg = rawMsg.toLowerCase();

  // Business / validation / permission errors must NOT fall back to offline drafts
  if (
    code === 'permission-denied' ||
    msg.includes('permission') ||
    msg.includes('unique constraint') ||
    msg.includes('foreign key') ||
    msg.includes('انتهاك') ||
    msg.includes('قيد التحقق') ||
    msg.includes('غير متوازن') ||
    msg.includes('غير مسجل الدخول') ||
    msg.includes('لا يمكن')
  ) {
    return false;
  }

  return (
    msg.includes('client is offline') ||
    msg.includes('network_timeout_offline') ||
    msg.includes('unavailable') ||
    msg.includes('failed to fetch') ||
    msg.includes('networkerror') ||
    msg.includes('network request failed') ||
    msg.includes('err_internet_disconnected') ||
    msg.includes('could not reach cloud firestore') ||
    msg.includes('load failed') ||
    msg.includes('timeout')
  );
}

function readFallbackDraftMap(): Map<string, OfflineDraftItem> {
  const map = new Map<string, OfflineDraftItem>(memoryDraftFallback);
  try {
    if (typeof localStorage !== 'undefined') {
      const raw = localStorage.getItem(DRAFT_QUEUE_FALLBACK_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as OfflineDraftItem[];
        if (Array.isArray(parsed)) {
          for (const item of parsed) {
            if (item && item.idempotencyKey) {
              map.set(item.idempotencyKey, item);
            }
          }
        }
      }
    }
  } catch {
    // Ignore storage read errors
  }
  return map;
}

function writeFallbackDraftMap(map: Map<string, OfflineDraftItem>): void {
  memoryDraftFallback.clear();
  for (const [k, v] of map.entries()) {
    memoryDraftFallback.set(k, v);
  }
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(DRAFT_QUEUE_FALLBACK_KEY, JSON.stringify(Array.from(map.values())));
    }
  } catch {
    // Ignore storage quota errors
  }
}

function hasIndexedDb(): boolean {
  return typeof indexedDB !== 'undefined';
}

function openOfflineDb(): Promise<IDBDatabase> {
  if (!hasIndexedDb()) {
    return Promise.reject(new Error('IndexedDB unavailable'));
  }
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME, { keyPath: 'idempotencyKey' });
      }
      if (!db.objectStoreNames.contains(SNAPSHOT_STORE)) {
        db.createObjectStore(SNAPSHOT_STORE, { keyPath: 'key' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function listOfflineDrafts(orgId?: string): Promise<OfflineDraftItem[]> {
  const merged = new Map<string, OfflineDraftItem>(readFallbackDraftMap());

  if (hasIndexedDb()) {
    try {
      const db = await openOfflineDb();
      const idbItems = await new Promise<OfflineDraftItem[]>((resolve, reject) => {
        const tx = db.transaction(STORE_NAME, 'readonly');
        const store = tx.objectStore(STORE_NAME);
        const req = store.getAll();
        req.onsuccess = () => resolve((req.result as OfflineDraftItem[]) || []);
        req.onerror = () => reject(req.error);
      });
      for (const item of idbItems) {
        if (item && item.idempotencyKey) {
          merged.set(item.idempotencyKey, item);
        }
      }
    } catch {
      // Fall back silently to localStorage/memory map
    }
  }

  const allItems = Array.from(merged.values());
  const items = orgId
    ? allItems.filter((item) => extractDraftOrgId(item) === orgId)
    : allItems;
  items.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  return items;
}

export async function saveOfflineDraft(item: OfflineDraftItem): Promise<void> {
  const rawCopy = JSON.parse(JSON.stringify(item)) as OfflineDraftItem;
  const serializable: OfflineDraftItem = {
    ...rawCopy,
    orgId: extractDraftOrgId(rawCopy),
  };

  // Always persist to fallback store immediately so saves never fail offline
  const fallbackMap = readFallbackDraftMap();
  fallbackMap.set(serializable.idempotencyKey, serializable);
  writeFallbackDraftMap(fallbackMap);

  if (!hasIndexedDb()) return;
  try {
    const db = await openOfflineDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      store.put(serializable);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    // Fallback store already persisted the draft safely
  }
}

export async function updateOfflineDraftStatus(
  idempotencyKey: string,
  syncStatus: OfflineDraftItem['syncStatus'],
  errorMessage?: string
): Promise<void> {
  const fallbackMap = readFallbackDraftMap();
  const existingFallback = fallbackMap.get(idempotencyKey);
  if (existingFallback) {
    fallbackMap.set(idempotencyKey, {
      ...existingFallback,
      syncStatus,
      errorMessage,
    });
    writeFallbackDraftMap(fallbackMap);
  }

  if (!hasIndexedDb()) return;
  try {
    const db = await openOfflineDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      const getReq = store.get(idempotencyKey);
      getReq.onsuccess = () => {
        const existing = getReq.result as OfflineDraftItem | undefined;
        if (!existing) return;
        store.put({
          ...existing,
          syncStatus,
          errorMessage,
        });
      };
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    // Ignore IDB error when fallback updated
  }
}

export async function removeOfflineDraft(idempotencyKey: string): Promise<void> {
  const fallbackMap = readFallbackDraftMap();
  if (fallbackMap.delete(idempotencyKey)) {
    writeFallbackDraftMap(fallbackMap);
  }

  if (!hasIndexedDb()) return;
  try {
    const db = await openOfflineDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      store.delete(idempotencyKey);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    // Ignore IDB error when fallback updated
  }
}

export async function clearOfflineDrafts(): Promise<void> {
  writeFallbackDraftMap(new Map());

  if (!hasIndexedDb()) return;
  try {
    const db = await openOfflineDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      store.clear();
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    // Ignore IDB error
  }
}

export async function clearOfflineDraftsForOrg(orgId: string): Promise<number> {
  const targetOrg = orgId && orgId.trim() ? orgId.trim() : DEFAULT_ORG_ID;
  const currentItems = await listOfflineDrafts(targetOrg);
  if (currentItems.length === 0) return 0;

  const fallbackMap = readFallbackDraftMap();
  for (const [key, item] of Array.from(fallbackMap.entries())) {
    if (extractDraftOrgId(item) === targetOrg) {
      fallbackMap.delete(key);
    }
  }
  writeFallbackDraftMap(fallbackMap);

  if (hasIndexedDb()) {
    try {
      const db = await openOfflineDb();
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction(STORE_NAME, 'readwrite');
        const store = tx.objectStore(STORE_NAME);
        for (const item of currentItems) {
          store.delete(item.idempotencyKey);
        }
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      });
    } catch {
      // Fallback already updated
    }
  }

  return currentItems.length;
}

function resolveSyncHistoryOrg(orgId?: string): string {
  return orgId && orgId.trim() ? orgId.trim() : DEFAULT_ORG_ID;
}

export function listSyncHistory(orgId?: string): SyncHistoryEntry[] {
  const targetOrg = resolveSyncHistoryOrg(orgId);
  try {
    if (typeof localStorage !== 'undefined') {
      const raw = localStorage.getItem(`${SYNC_HISTORY_PREFIX}${targetOrg}`);
      if (raw) {
        const parsed = JSON.parse(raw) as SyncHistoryEntry[];
        if (Array.isArray(parsed)) {
          memorySyncHistoryFallback.set(targetOrg, parsed);
          return parsed;
        }
      }
    }
  } catch {
    // Ignore read errors
  }
  return memorySyncHistoryFallback.get(targetOrg) || [];
}

export function appendSyncHistory(
  entry: Omit<SyncHistoryEntry, 'id' | 'timestamp'> & { id?: string; timestamp?: string }
): SyncHistoryEntry[] {
  const targetOrg = resolveSyncHistoryOrg(entry.orgId);
  const fullEntry: SyncHistoryEntry = {
    ...entry,
    orgId: targetOrg,
    id: entry.id || `sync_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    timestamp: entry.timestamp || new Date().toISOString(),
  };
  const next = [fullEntry, ...listSyncHistory(targetOrg)].slice(0, MAX_SYNC_HISTORY_ENTRIES);
  memorySyncHistoryFallback.set(targetOrg, next);
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(`${SYNC_HISTORY_PREFIX}${targetOrg}`, JSON.stringify(next));
    }
  } catch {
    // Ignore storage quota errors
  }
  return next;
}

export function clearSyncHistory(orgId?: string): void {
  const targetOrg = resolveSyncHistoryOrg(orgId);
  memorySyncHistoryFallback.delete(targetOrg);
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.removeItem(`${SYNC_HISTORY_PREFIX}${targetOrg}`);
    }
  } catch {
    // Ignore
  }
}

export async function saveOfflineSnapshot(
  snapshot: Omit<OfflineSnapshotData, 'key'>,
  orgId?: string
): Promise<void> {
  const targetOrg = orgId || snapshot.orgId || DEFAULT_ORG_ID;
  const key = resolveSnapshotKey(targetOrg);
  const clean = JSON.parse(
    JSON.stringify({ ...snapshot, orgId: targetOrg, key })
  ) as OfflineSnapshotData;

  memorySnapshotFallback.set(key, clean);
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.removeItem(`${SNAPSHOT_FALLBACK_PREFIX}${key}`);
    }
  } catch {
    // Ignore storage cleanup errors
  }

  if (!hasIndexedDb()) return;
  try {
    const db = await openOfflineDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(SNAPSHOT_STORE, 'readwrite');
      const store = tx.objectStore(SNAPSHOT_STORE);
      store.put(clean);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    // Ignore IndexedDB quota/serialization errors gracefully
  }
}

export async function loadOfflineSnapshot(orgId?: string): Promise<OfflineSnapshotData | null> {
  const key = resolveSnapshotKey(orgId);
  if (hasIndexedDb()) {
    try {
      const db = await openOfflineDb();
      const idbSnap = await new Promise<OfflineSnapshotData | null>((resolve, reject) => {
        const tx = db.transaction(SNAPSHOT_STORE, 'readonly');
        const store = tx.objectStore(SNAPSHOT_STORE);
        const req = store.get(key);
        req.onsuccess = () => resolve((req.result as OfflineSnapshotData | undefined) || null);
        req.onerror = () => reject(req.error);
      });
      if (idbSnap) return idbSnap;
    } catch {
      // Fall back to legacy localStorage / memory
    }
  }
  try {
    if (typeof localStorage !== 'undefined') {
      const raw = localStorage.getItem(`${SNAPSHOT_FALLBACK_PREFIX}${key}`);
      if (raw) return JSON.parse(raw) as OfflineSnapshotData;
    }
  } catch {
    // Ignore
  }
  return memorySnapshotFallback.get(key) || null;
}

export function setOfflineSessionFlag(enabled: boolean): void {
  try {
    if (typeof localStorage === 'undefined') return;
    if (enabled) {
      localStorage.setItem(OFFLINE_SESSION_KEY, '1');
    } else {
      localStorage.removeItem(OFFLINE_SESSION_KEY);
    }
  } catch {
    // Ignore
  }
}

export function getOfflineSessionFlag(): boolean {
  try {
    if (typeof localStorage === 'undefined') return false;
    return localStorage.getItem(OFFLINE_SESSION_KEY) === '1';
  } catch {
    return false;
  }
}

export function saveCachedUserProfile(profile: UserProfile): void {
  try {
    if (typeof localStorage === 'undefined') return;
    localStorage.setItem(`${PROFILE_STORAGE_PREFIX}${profile.uid}`, JSON.stringify(profile));
  } catch {
    // Ignore storage quota errors
  }
}

export function loadCachedUserProfile(uid: string): UserProfile | null {
  try {
    if (typeof localStorage === 'undefined') return null;
    const raw = localStorage.getItem(`${PROFILE_STORAGE_PREFIX}${uid}`);
    if (!raw) return null;
    return JSON.parse(raw) as UserProfile;
  } catch {
    return null;
  }
}

export function clearCachedUserProfile(uid: string): void {
  try {
    if (typeof localStorage === 'undefined') return;
    localStorage.removeItem(`${PROFILE_STORAGE_PREFIX}${uid}`);
  } catch {
    // Ignore
  }
}

import { auth } from '../lib/firebase';
import { getActiveRepository, getApiAuthToken, stripUndefinedFields } from '../repositories';
import { ScheduledBackupConfig, ScheduledBackupRecord } from '../types/accounting';
import {
  computeNextBackupRunAt,
  DEFAULT_BACKUP_SCHEDULE,
  generateUuid,
  normalizeBackupSchedule,
} from '../utils/format';
import { BACKUP_COLLECTIONS, exportFullBackupJson, restoreFullBackupJson } from './erpService';
import { loadOfflineSnapshot } from './offlineSync';

const SCHEDULED_BACKUP_DB = 'farmer_trust_scheduled_backups';
const SCHEDULED_BACKUP_STORE = 'backups';
const SCHEDULED_BACKUP_VERSION = 1;
const LOCAL_SCHEDULE_META_PREFIX = 'farmer_trust_backup_schedule_meta_';

interface StoredLocalBackupRecord extends ScheduledBackupRecord {
  payloadText: string;
}

function openBackupDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('تخزين IndexedDB غير متاح في هذه البيئة.'));
      return;
    }
    const req = indexedDB.open(SCHEDULED_BACKUP_DB, SCHEDULED_BACKUP_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(SCHEDULED_BACKUP_STORE)) {
        const store = db.createObjectStore(SCHEDULED_BACKUP_STORE, { keyPath: 'id' });
        store.createIndex('orgId', 'orgId', { unique: false });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('تعذر فتح مخزن النسخ الاحتياطي المحلي.'));
  });
}

async function getBearerAuthToken(): Promise<string | null> {
  const apiToken = getApiAuthToken();
  if (apiToken) return apiToken;
  if (auth.currentUser) {
    try {
      return await auth.currentUser.getIdToken();
    } catch {
      return null;
    }
  }
  return null;
}

function readLocalScheduleMeta(orgId: string): Partial<ScheduledBackupConfig> | null {
  try {
    if (typeof localStorage === 'undefined') return null;
    const raw = localStorage.getItem(`${LOCAL_SCHEDULE_META_PREFIX}${orgId}`);
    if (!raw) return null;
    return JSON.parse(raw) as Partial<ScheduledBackupConfig>;
  } catch {
    return null;
  }
}

export function writeLocalScheduleMeta(orgId: string, config: ScheduledBackupConfig): void {
  try {
    if (typeof localStorage === 'undefined') return;
    localStorage.setItem(
      `${LOCAL_SCHEDULE_META_PREFIX}${orgId}`,
      JSON.stringify({
        lastRunAt: config.lastRunAt,
        nextRunAt: config.nextRunAt,
      })
    );
  } catch {
    // ignore storage quota errors
  }
}

export function getEffectiveBackupSchedule(
  orgId: string,
  companySchedule?: Partial<ScheduledBackupConfig> | null
): ScheduledBackupConfig {
  const normalized = normalizeBackupSchedule(companySchedule || DEFAULT_BACKUP_SCHEDULE);
  const meta = readLocalScheduleMeta(orgId);
  if (!meta) return normalized;
  const companyLast = normalized.lastRunAt ? Date.parse(normalized.lastRunAt) : 0;
  const metaLast = meta.lastRunAt ? Date.parse(meta.lastRunAt) : 0;
  if (metaLast > companyLast) {
    return normalizeBackupSchedule({
      ...normalized,
      lastRunAt: meta.lastRunAt,
      nextRunAt: meta.nextRunAt || normalized.nextRunAt,
    });
  }
  return normalized;
}

async function putLocalBackup(record: StoredLocalBackupRecord): Promise<void> {
  const db = await openBackupDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(SCHEDULED_BACKUP_STORE, 'readwrite');
    tx.objectStore(SCHEDULED_BACKUP_STORE).put(record);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error || new Error('تعذر حفظ النسخة الاحتياطية محلياً.'));
  });
}

async function getLocalBackupById(id: string): Promise<StoredLocalBackupRecord | null> {
  const db = await openBackupDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(SCHEDULED_BACKUP_STORE, 'readonly');
    const req = tx.objectStore(SCHEDULED_BACKUP_STORE).get(id);
    req.onsuccess = () => resolve((req.result as StoredLocalBackupRecord | undefined) || null);
    req.onerror = () => reject(req.error || new Error('تعذر قراءة النسخة الاحتياطية.'));
  });
}

async function listLocalBackupsRaw(orgId: string): Promise<StoredLocalBackupRecord[]> {
  const db = await openBackupDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(SCHEDULED_BACKUP_STORE, 'readonly');
    const req = tx.objectStore(SCHEDULED_BACKUP_STORE).getAll();
    req.onsuccess = () => {
      const all = (req.result as StoredLocalBackupRecord[]) || [];
      resolve(
        all
          .filter((r) => r.orgId === orgId)
          .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      );
    };
    req.onerror = () => reject(req.error || new Error('تعذر استعراض سجل النسخ الاحتياطي.'));
  });
}

async function deleteLocalBackupById(id: string): Promise<void> {
  const db = await openBackupDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(SCHEDULED_BACKUP_STORE, 'readwrite');
    tx.objectStore(SCHEDULED_BACKUP_STORE).delete(id);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error || new Error('تعذر حذف النسخة الاحتياطية.'));
  });
}

async function pruneLocalBackups(orgId: string, retentionCount: number): Promise<void> {
  const keep = Math.max(1, Math.min(100, Math.floor(retentionCount || 7)));
  const items = await listLocalBackupsRaw(orgId);
  if (items.length <= keep) return;
  for (const stale of items.slice(keep)) {
    await deleteLocalBackupById(stale.id);
  }
}

async function apiBackupFetch<T>(url: string, init: RequestInit = {}): Promise<T> {
  const token = await getBearerAuthToken();
  if (!token) {
    throw new Error('مطلوب جلسة مصادقة للوصول إلى خدمة النسخ الاحتياطي على الخادم.');
  }
  const response = await fetch(url, {
    ...init,
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
      ...((init.headers as Record<string, string>) || {}),
    },
  });
  const text = await response.text();
  let parsed: Record<string, unknown> = {};
  if (text) {
    try {
      parsed = JSON.parse(text) as Record<string, unknown>;
    } catch {
      parsed = { error: text };
    }
  }
  if (!response.ok) {
    throw new Error(
      typeof parsed.error === 'string' && parsed.error
        ? parsed.error
        : `تعذر إتمام طلب النسخ الاحتياطي (${response.status}).`
    );
  }
  return parsed as T;
}

export async function updateBackupScheduleConfig(
  orgId: string,
  config: ScheduledBackupConfig
): Promise<ScheduledBackupConfig> {
  const normalized = normalizeBackupSchedule(config);
  const nextRunAt = normalized.enabled
    ? normalized.nextRunAt || computeNextBackupRunAt(normalized, normalized.lastRunAt ? new Date(normalized.lastRunAt) : new Date())
    : undefined;
  const finalConfig: ScheduledBackupConfig = {
    ...normalized,
    ...(nextRunAt ? { nextRunAt } : {}),
  };

  writeLocalScheduleMeta(orgId, finalConfig);

  const repo = getActiveRepository();
  await repo.updateFields('companies', orgId, {
    backupSchedule: stripUndefinedFields(finalConfig as unknown as Record<string, unknown>),
    updatedAt: repo.serverNow(),
  });
  return finalConfig;
}

export async function listScheduledBackups(orgId: string): Promise<ScheduledBackupRecord[]> {
  if (getApiAuthToken()) {
    const res = await apiBackupFetch<{ backups: ScheduledBackupRecord[] }>(
      `/api/backups/scheduled?orgId=${encodeURIComponent(orgId)}`
    );
    return Array.isArray(res.backups) ? res.backups : [];
  }
  const rows = await listLocalBackupsRaw(orgId);
  return rows.map(({ payloadText: _omitted, ...meta }) => meta);
}

async function buildOfflineSnapshotBackupJson(orgId: string): Promise<{ jsonText: string; recordCount: number }> {
  const snap = await loadOfflineSnapshot(orgId);
  const collections: Record<string, unknown[]> = {};
  let recordCount = 0;

  if (snap) {
    const snapMap: Record<string, unknown[]> = {
      currencies: snap.currencies || [],
      measure_units: snap.measureUnits || [],
      produce_items: snap.produceItems || [],
      supplier_groups: snap.supplierGroups || [],
      customer_groups: snap.customerGroups || [],
      account_groups: snap.accountGroups || [],
      chart_accounts: snap.chartAccounts || [],
      cashboxes: snap.cashboxes || [],
      farmers: snap.farmers || [],
      customers: snap.customers || [],
      brokers: snap.brokers || [],
      consignments: snap.consignments || [],
      inventory_movements: snap.inventoryMovements || [],
      invoices: snap.invoices || [],
      loans: snap.loans || [],
      settlements: snap.settlements || [],
      vouchers: snap.vouchers || [],
      cashbox_closures: snap.cashboxClosures || [],
      journal_entries: snap.journalEntries || [],
    };
    for (const col of BACKUP_COLLECTIONS) {
      const list = snapMap[col] || [];
      collections[col] = list;
      recordCount += list.length;
    }
  } else {
    for (const col of BACKUP_COLLECTIONS) {
      collections[col] = [];
    }
  }

  return {
    jsonText: JSON.stringify(
      {
        app: 'FARMER TRUST ERP',
        version: '2.0',
        exportedAt: new Date().toISOString(),
        orgId,
        collections,
      },
      null,
      2
    ),
    recordCount,
  };
}

export async function runScheduledBackupNow(params: {
  orgId: string;
  triggerType: 'manual' | 'scheduled';
  schedule: ScheduledBackupConfig;
  createdBy?: string;
  isOffline?: boolean;
}): Promise<{ record: ScheduledBackupRecord; updatedSchedule: ScheduledBackupConfig }> {
  const normalized = normalizeBackupSchedule(params.schedule);
  const now = new Date();
  const nowIso = now.toISOString();
  const nextRunAt = computeNextBackupRunAt(normalized, now);
  const updatedSchedule: ScheduledBackupConfig = {
    ...normalized,
    lastRunAt: nowIso,
    nextRunAt,
  };

  if (getApiAuthToken()) {
    const res = await apiBackupFetch<{
      backup: ScheduledBackupRecord;
      backupSchedule?: ScheduledBackupConfig;
    }>('/api/backups/run-now', {
      method: 'POST',
      body: JSON.stringify({
        orgId: params.orgId,
        triggerType: params.triggerType,
        encrypt: normalized.encrypt,
        retentionCount: normalized.retentionCount,
        schedule: updatedSchedule,
      }),
    });
    const finalSchedule = res.backupSchedule
      ? normalizeBackupSchedule(res.backupSchedule)
      : updatedSchedule;
    writeLocalScheduleMeta(params.orgId, finalSchedule);
    return { record: res.backup, updatedSchedule: finalSchedule };
  }

  let plaintextJson = '';
  let recordCount = 0;

  if (!params.isOffline && auth.currentUser) {
    try {
      plaintextJson = await exportFullBackupJson();
      const parsed = JSON.parse(plaintextJson) as { collections?: Record<string, unknown[]> };
      recordCount = Object.values(parsed.collections || {}).reduce(
        (sum, arr) => sum + (Array.isArray(arr) ? arr.length : 0),
        0
      );
    } catch {
      const offline = await buildOfflineSnapshotBackupJson(params.orgId);
      plaintextJson = offline.jsonText;
      recordCount = offline.recordCount;
    }
  } else {
    const offline = await buildOfflineSnapshotBackupJson(params.orgId);
    plaintextJson = offline.jsonText;
    recordCount = offline.recordCount;
  }

  let payloadText = plaintextJson;
  let encrypted = false;
  if (normalized.encrypt && !params.isOffline && auth.currentUser) {
    try {
      const token = await getBearerAuthToken();
      if (token) {
        const res = await fetch('/api/backup/encrypt', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({ payload: plaintextJson }),
        });
        if (res.ok) {
          const data = (await res.json()) as { encrypted?: string };
          if (data.encrypted) {
            payloadText = data.encrypted;
            encrypted = true;
          }
        }
      }
    } catch {
      // Fallback to unencrypted local snapshot when encryption endpoint is unavailable
    }
  }

  const byteSize =
    typeof Blob !== 'undefined' ? new Blob([payloadText]).size : payloadText.length;

  const record: StoredLocalBackupRecord = {
    id: generateUuid(),
    orgId: params.orgId,
    triggerType: params.triggerType,
    status: 'success',
    recordCount,
    byteSize,
    encrypted,
    payloadText,
    createdBy: params.createdBy || auth.currentUser?.uid || 'local_scheduler',
    createdAt: nowIso,
  };

  await putLocalBackup(record);
  await pruneLocalBackups(params.orgId, normalized.retentionCount);
  writeLocalScheduleMeta(params.orgId, updatedSchedule);

  if (!params.isOffline && auth.currentUser) {
    try {
      const repo = getActiveRepository();
      await repo.updateFields('companies', params.orgId, {
        backupSchedule: stripUndefinedFields(updatedSchedule as unknown as Record<string, unknown>),
        updatedAt: repo.serverNow(),
      });
    } catch {
      // Local backup already succeeded; cloud schedule metadata will sync later
    }
  }

  const { payloadText: _omitted, ...meta } = record;
  return { record: meta, updatedSchedule };
}

export async function downloadScheduledBackup(
  id: string,
  orgId: string
): Promise<{ filename: string; content: string; encrypted: boolean }> {
  if (getApiAuthToken()) {
    return apiBackupFetch<{ filename: string; content: string; encrypted: boolean }>(
      `/api/backups/scheduled/${encodeURIComponent(id)}/download?orgId=${encodeURIComponent(orgId)}`
    );
  }
  const record = await getLocalBackupById(id);
  if (!record || record.orgId !== orgId) {
    throw new Error('تعذر العثور على النسخة الاحتياطية المطلوبة.');
  }
  const datePart = record.createdAt.slice(0, 16).replace(/[:T]/g, '-');
  return {
    filename: `farmer-trust-auto-backup-${datePart}${record.encrypted ? '.enc' : ''}.json`,
    content: record.payloadText,
    encrypted: record.encrypted,
  };
}

export async function restoreScheduledBackup(
  id: string,
  orgId: string
): Promise<{ restoredCount: number }> {
  if (getApiAuthToken()) {
    return apiBackupFetch<{ ok: boolean; restoredCount: number }>(
      `/api/backups/scheduled/${encodeURIComponent(id)}/restore`,
      {
        method: 'POST',
        body: JSON.stringify({ orgId }),
      }
    );
  }
  const record = await getLocalBackupById(id);
  if (!record || record.orgId !== orgId) {
    throw new Error('تعذر العثور على النسخة الاحتياطية المطلوبة للاستعادة.');
  }
  let plaintext = record.payloadText;
  if (record.encrypted) {
    const res = await apiBackupFetch<{ plaintext: string }>('/api/backup/decrypt', {
      method: 'POST',
      body: JSON.stringify({ envelope: record.payloadText }),
    });
    plaintext = res.plaintext;
  }
  const { restoredCount } = await restoreFullBackupJson(plaintext);
  return { restoredCount };
}

export async function deleteScheduledBackup(id: string, orgId: string): Promise<void> {
  if (getApiAuthToken()) {
    await apiBackupFetch<{ ok: boolean }>(
      `/api/backups/scheduled/${encodeURIComponent(id)}?orgId=${encodeURIComponent(orgId)}`,
      { method: 'DELETE' }
    );
    return;
  }
  const record = await getLocalBackupById(id);
  if (record && record.orgId !== orgId) {
    throw new Error('غير مصرح بحذف نسخة احتياطية تخص شركة أخرى.');
  }
  await deleteLocalBackupById(id);
}

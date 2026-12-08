import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Cloud,
  CloudOff,
  Copy,
  Database,
  Download,
  Eye,
  FileJson,
  HardDrive,
  History,
  LogIn,
  RefreshCw,
  RotateCcw,
  Search,
  ShieldCheck,
  Smartphone,
  Trash2,
  Wifi,
  WifiOff,
  X,
} from 'lucide-react';
import { useErp } from '../context/ErpContext';
import { usePWAInstall } from '../hooks/usePWAInstall';
import { MIGRATION_DEFINITIONS } from '../services/erpService';
import { loadOfflineSnapshot, OfflineSnapshotData } from '../services/offlineSync';
import { OfflineDraftItem, SyncHistoryAction } from '../types/accounting';
import { exportToCsv, formatNum } from '../utils/format';
import { PWAInstallButton } from './PWAInstallButton';
import { SearchableSelect } from './SearchableSelect';

type SyncTab = 'queue' | 'cache' | 'history';

const DRAFT_TYPE_LABELS: Record<OfflineDraftItem['entityType'], string> = {
  invoice: 'فاتورة مبيعات',
  consignment: 'سند استلام أمانة',
  voucher: 'سند قبض / صرف',
  journal: 'قيد محاسبي',
  loan: 'قرض / سلفة',
  inventory: 'حركة مخزنية',
  purchase_invoice: 'فاتورة مشتريات تجارية',
  commercial_sales_invoice: 'فاتورة مبيعات تجارية',
  cashbox_closure: 'إقفال يومية صندوق',
  company_settings: 'إعدادات النظام',
  master: 'سجل أساسي / طرف',
};

const HISTORY_ACTION_LABELS: Record<SyncHistoryAction, string> = {
  sync_drafts: 'مزامنة دفعة',
  sync_single: 'مزامنة مسودة',
  snapshot_save: 'تحديث اللقطة المحلية',
  connection_check: 'فحص الاتصال السحابي',
  queue_clear: 'تنظيف الطابور',
};

function formatDateTime(iso?: string | null): string {
  if (!iso) return '—';
  return iso.slice(0, 19).replace('T', ' ');
}

export const SyncManagementWorkspace: React.FC = () => {
  const {
    user,
    activeOrgId,
    activeCompany,
    activeBranch,
    isOnline,
    isOfflineSession,
    cloudReachable,
    lastConnectionCheckAt,
    lastSyncedAt,
    offlineDrafts,
    isSyncingOffline,
    syncHistory,
    schemaMigrations,
    syncOfflineDrafts,
    retryFailedOfflineDrafts,
    dismissOfflineDraft,
    checkCloudConnection,
    forceSaveLocalSnapshot,
    clearOrgOfflineDrafts,
    clearOrgSyncHistory,
    runMigrationsNow,
    signInWithGoogle,
    can,
    notify,
    // Live dataset collections for cache parity audit
    branches,
    currencies,
    measureUnits,
    produceItems,
    supplierGroups,
    customerGroups,
    accountGroups,
    chartAccounts,
    cashboxes,
    cashboxClosures,
    farmers,
    customers,
    brokers,
    consignments,
    inventoryMovements,
    invoices,
    loans,
    settlements,
    vouchers,
    journalEntries,
  } = useErp();

  const [tab, setTab] = useState<SyncTab>('queue');
  const [searchText, setSearchText] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'pending' | 'failed'>('all');
  const [typeFilter, setTypeFilter] = useState<'all' | OfflineDraftItem['entityType']>('all');
  const [historyFilter, setHistoryFilter] = useState<'all' | SyncHistoryAction>('all');

  const [checkingConnection, setCheckingConnection] = useState(false);
  const [savingSnapshot, setSavingSnapshot] = useState(false);
  const [runningMigrations, setRunningMigrations] = useState(false);
  const [confirmClearQueue, setConfirmClearQueue] = useState(false);
  const [confirmClearHistory, setConfirmClearHistory] = useState(false);
  const [inspectedDraft, setInspectedDraft] = useState<OfflineDraftItem | null>(null);
  const [snapshot, setSnapshot] = useState<OfflineSnapshotData | null>(null);
  const [snapshotLoading, setSnapshotLoading] = useState(false);

  const { isInstalled, offlineReady } = usePWAInstall();
  const [swState, setSwState] = useState<'unsupported' | 'unregistered' | 'active' | 'installing'>('unregistered');
  const [cacheCount, setCacheCount] = useState<number>(0);
  const [storagePersisted, setStoragePersisted] = useState<boolean | null>(null);
  const [storageUsageMb, setStorageUsageMb] = useState<string | null>(null);
  const [checkingPwa, setCheckingPwa] = useState(false);

  const isCloudReady = isOnline && !isOfflineSession && Boolean(user);

  const refreshPwaStatus = useCallback(async () => {
    setCheckingPwa(true);
    try {
      if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) {
        setSwState('unsupported');
      } else {
        const reg = await navigator.serviceWorker.getRegistration();
        if (!reg) {
          setSwState('unregistered');
        } else if (reg.active) {
          setSwState('active');
        } else {
          setSwState('installing');
        }
      }

      if (typeof caches !== 'undefined') {
        const keys = await caches.keys();
        setCacheCount(keys.length);
      }

      if (typeof navigator !== 'undefined' && navigator.storage) {
        if (typeof navigator.storage.persisted === 'function') {
          setStoragePersisted(await navigator.storage.persisted());
        }
        if (typeof navigator.storage.estimate === 'function') {
          const est = await navigator.storage.estimate();
          if (typeof est.usage === 'number') {
            setStorageUsageMb((est.usage / (1024 * 1024)).toFixed(2));
          }
        }
      }
    } catch {
      // Ignore unsupported browser storage diagnostics
    } finally {
      setCheckingPwa(false);
    }
  }, []);

  const requestPersistentStorage = useCallback(async () => {
    if (typeof navigator === 'undefined' || !navigator.storage?.persist) {
      notify('info', 'المتصفح الحالي لا يدعم طلب تثبيت مساحة التخزين تلقائياً.');
      return;
    }
    try {
      const granted = await navigator.storage.persist();
      setStoragePersisted(granted);
      if (granted) {
        notify('success', 'تم تفعيل حماية التخزين المحلي الدائم لمنع حذف البيانات عند امتلاء الذاكرة.');
      } else {
        notify('info', 'يُدار التخزين الدائم بواسطة إعدادات المتصفح أو بعد تثبيت التطبيق.');
      }
    } catch {
      notify('error', 'تعذر طلب تثبيت مساحة التخزين المحلي.');
    }
  }, [notify]);

  const refreshSnapshot = useCallback(async () => {
    setSnapshotLoading(true);
    try {
      const loaded = await loadOfflineSnapshot(activeOrgId);
      setSnapshot(loaded);
    } finally {
      setSnapshotLoading(false);
    }
  }, [activeOrgId]);

  useEffect(() => {
    void refreshSnapshot();
  }, [refreshSnapshot, lastSyncedAt]);

  useEffect(() => {
    void refreshPwaStatus();
  }, [refreshPwaStatus, offlineReady]);

  const pendingCount = useMemo(
    () => offlineDrafts.filter((d) => d.syncStatus === 'pending' || d.syncStatus === 'syncing').length,
    [offlineDrafts]
  );
  const failedCount = useMemo(
    () => offlineDrafts.filter((d) => d.syncStatus === 'failed').length,
    [offlineDrafts]
  );

  const filteredDrafts = useMemo(() => {
    const q = searchText.trim().toLowerCase();
    return offlineDrafts.filter((d) => {
      if (statusFilter === 'pending' && d.syncStatus === 'failed') return false;
      if (statusFilter === 'failed' && d.syncStatus !== 'failed') return false;
      if (typeFilter !== 'all' && d.entityType !== typeFilter) return false;
      if (!q) return true;
      return (
        d.title.toLowerCase().includes(q) ||
        d.idempotencyKey.toLowerCase().includes(q) ||
        (d.errorMessage || '').toLowerCase().includes(q)
      );
    });
  }, [offlineDrafts, searchText, statusFilter, typeFilter]);

  const filteredHistory = useMemo(() => {
    if (historyFilter === 'all') return syncHistory;
    return syncHistory.filter((entry) => entry.action === historyFilter);
  }, [syncHistory, historyFilter]);

  const parityRows = useMemo(() => {
    const defs: {
      key: string;
      label: string;
      liveCount: number;
      cachedCount: number | null;
    }[] = [
      { key: 'invoices', label: 'فواتير المبيعات', liveCount: invoices.length, cachedCount: snapshot ? snapshot.invoices.length : null },
      { key: 'consignments', label: 'استلام الأمانات', liveCount: consignments.length, cachedCount: snapshot ? snapshot.consignments.length : null },
      { key: 'inventoryMovements', label: 'حركات المخزون', liveCount: inventoryMovements.length, cachedCount: snapshot ? (snapshot.inventoryMovements?.length ?? 0) : null },
      { key: 'loans', label: 'القروض والسلف', liveCount: loans.length, cachedCount: snapshot ? snapshot.loans.length : null },
      { key: 'settlements', label: 'التسويات', liveCount: settlements.length, cachedCount: snapshot ? (snapshot.settlements?.length ?? 0) : null },
      { key: 'vouchers', label: 'السندات', liveCount: vouchers.length, cachedCount: snapshot ? snapshot.vouchers.length : null },
      { key: 'journalEntries', label: 'القيود المحاسبية', liveCount: journalEntries.length, cachedCount: snapshot ? snapshot.journalEntries.length : null },
      { key: 'cashboxClosures', label: 'إقفالات الصناديق', liveCount: cashboxClosures.length, cachedCount: snapshot ? (snapshot.cashboxClosures?.length ?? 0) : null },
      { key: 'farmers', label: 'المزارعون والموردون', liveCount: farmers.length, cachedCount: snapshot ? snapshot.farmers.length : null },
      { key: 'customers', label: 'العملاء', liveCount: customers.length, cachedCount: snapshot ? snapshot.customers.length : null },
      { key: 'brokers', label: 'الدلالون والموظفون', liveCount: brokers.length, cachedCount: snapshot ? snapshot.brokers.length : null },
      { key: 'produceItems', label: 'الأصناف الزراعية', liveCount: produceItems.length, cachedCount: snapshot ? snapshot.produceItems.length : null },
      { key: 'measureUnits', label: 'وحدات القياس', liveCount: measureUnits.length, cachedCount: snapshot ? snapshot.measureUnits.length : null },
      { key: 'currencies', label: 'العملات', liveCount: currencies.length, cachedCount: snapshot ? snapshot.currencies.length : null },
      { key: 'chartAccounts', label: 'دليل الحسابات', liveCount: chartAccounts.length, cachedCount: snapshot ? snapshot.chartAccounts.length : null },
      { key: 'cashboxes', label: 'الصناديق والبنوك', liveCount: cashboxes.length, cachedCount: snapshot ? snapshot.cashboxes.length : null },
      { key: 'supplierGroups', label: 'مجموعات الموردين', liveCount: supplierGroups.length, cachedCount: snapshot ? snapshot.supplierGroups.length : null },
      { key: 'customerGroups', label: 'مجموعات العملاء', liveCount: customerGroups.length, cachedCount: snapshot ? snapshot.customerGroups.length : null },
      { key: 'accountGroups', label: 'مجموعات الحسابات', liveCount: accountGroups.length, cachedCount: snapshot ? snapshot.accountGroups.length : null },
      { key: 'branches', label: 'الفروع', liveCount: branches.length, cachedCount: snapshot ? (snapshot.branches?.length ?? 0) : null },
    ];
    return defs;
  }, [
    snapshot,
    invoices.length,
    consignments.length,
    inventoryMovements.length,
    loans.length,
    settlements.length,
    vouchers.length,
    journalEntries.length,
    cashboxClosures.length,
    farmers.length,
    customers.length,
    brokers.length,
    produceItems.length,
    measureUnits.length,
    currencies.length,
    chartAccounts.length,
    cashboxes.length,
    supplierGroups.length,
    customerGroups.length,
    accountGroups.length,
    branches.length,
  ]);

  const totalLiveRecords = useMemo(
    () => parityRows.reduce((sum, r) => sum + r.liveCount, 0),
    [parityRows]
  );

  const totalCachedRecords = useMemo(
    () => (snapshot ? parityRows.reduce((sum, r) => sum + (r.cachedCount ?? 0), 0) : 0),
    [parityRows, snapshot]
  );

  const matchedCollectionsCount = useMemo(
    () =>
      snapshot
        ? parityRows.filter((r) => r.cachedCount !== null && r.cachedCount >= r.liveCount).length
        : 0,
    [parityRows, snapshot]
  );

  const downloadJson = (data: unknown, filename: string) => {
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const handleCheckConnection = async () => {
    setCheckingConnection(true);
    try {
      await checkCloudConnection();
    } finally {
      setCheckingConnection(false);
    }
  };

  const handleForceSnapshot = async () => {
    setSavingSnapshot(true);
    try {
      const saved = await forceSaveLocalSnapshot();
      setSnapshot(saved);
    } finally {
      setSavingSnapshot(false);
    }
  };

  const handleRunMigrations = async () => {
    setRunningMigrations(true);
    try {
      await runMigrationsNow();
    } finally {
      setRunningMigrations(false);
    }
  };

  const handleCopyPayload = async (draft: OfflineDraftItem) => {
    try {
      await navigator.clipboard.writeText(JSON.stringify(draft.payload, null, 2));
      notify('success', 'تم نسخ بيانات المسودة إلى الحافظة.');
    } catch {
      notify('error', 'تعذر النسخ التلقائي إلى الحافظة.');
    }
  };

  const handleExportHistoryCsv = () => {
    if (syncHistory.length === 0) {
      notify('info', 'لا يوجد سجل مزامنة لتصديره.');
      return;
    }
    const headers = ['التوقيت', 'العملية', 'الحالة', 'الناجحة', 'المتعترة', 'المدة (ms)', 'الملخص', 'التفاصيل'];
    const rows = syncHistory.map((h) => [
      formatDateTime(h.timestamp),
      HISTORY_ACTION_LABELS[h.action] || h.action,
      h.status === 'success' ? 'ناجحة' : h.status === 'partial' ? 'جزئية' : 'فشل',
      h.syncedCount,
      h.failedCount,
      h.durationMs ?? 0,
      h.summary,
      h.details || '',
    ]);
    exportToCsv(`sync-history-${activeOrgId}-${new Date().toISOString().slice(0, 10)}.csv`, headers, rows);
  };

  return (
    <div className="space-y-5" dir="rtl">
      {/* Header Control Bar */}
      <div className="bg-paper border border-slate-200 dark:border-[#263934] rounded-xl p-5 flex flex-wrap items-center justify-between gap-4">
        <div className="space-y-1 min-w-0">
          <div className="flex items-center gap-2">
            <Database className="w-5 h-5 text-teal-700 dark:text-emerald-400 shrink-0" />
            <h2 className="text-base font-bold text-slate-900 dark:text-[#e6ede9]">
              مركز إدارة المزامنة والمخزن المحلي
            </h2>
          </div>
          <div className="text-xs text-slate-500 dark:text-[#8fa59d] flex flex-wrap items-center gap-2">
            <span className="font-medium text-slate-700 dark:text-[#d0ded8]">
              {activeCompany?.name || activeOrgId}
            </span>
            {activeBranch && (
              <>
                <span>·</span>
                <span>{activeBranch.name}</span>
              </>
            )}
            <span>·</span>
            <span className="font-mono">{user?.email || 'offline_local'}</span>
            <span>·</span>
            <span>Firestore السحابي + IndexedDB المحلي</span>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={checkingConnection}
            onClick={() => void handleCheckConnection()}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-slate-700 dark:text-[#d0ded8] bg-slate-50 dark:bg-[#192723] border border-slate-200 dark:border-[#2a3f39] rounded-lg hover:bg-slate-100 dark:hover:bg-[#20332d] disabled:opacity-50 transition-colors cursor-pointer"
          >
            <Wifi className={`w-3.5 h-3.5 ${checkingConnection ? 'animate-spin' : ''}`} />
            <span>{checkingConnection ? 'جاري الفحص...' : 'فحص الاتصال السحابي'}</span>
          </button>

          <button
            type="button"
            disabled={savingSnapshot}
            onClick={() => void handleForceSnapshot()}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-slate-700 dark:text-[#d0ded8] bg-slate-50 dark:bg-[#192723] border border-slate-200 dark:border-[#2a3f39] rounded-lg hover:bg-slate-100 dark:hover:bg-[#20332d] disabled:opacity-50 transition-colors cursor-pointer"
          >
            <HardDrive className="w-3.5 h-3.5" />
            <span>{savingSnapshot ? 'جاري الحفظ...' : 'تحديث اللقطة المحلية'}</span>
          </button>

          {isOnline && isOfflineSession ? (
            <button
              type="button"
              onClick={() => void signInWithGoogle()}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold bg-teal-700 text-white rounded-lg hover:bg-teal-800 transition-colors cursor-pointer"
            >
              <LogIn className="w-3.5 h-3.5" />
              <span>دخول بحساب Google للمزامنة</span>
            </button>
          ) : (
            <button
              type="button"
              disabled={!isCloudReady || isSyncingOffline || offlineDrafts.length === 0}
              onClick={() => void syncOfflineDrafts()}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold bg-teal-700 text-white rounded-lg hover:bg-teal-800 disabled:opacity-50 transition-colors cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isSyncingOffline ? 'animate-spin' : ''}`} />
              <span>{isSyncingOffline ? 'جاري المزامنة...' : `مزامنة الكل (${offlineDrafts.length})`}</span>
            </button>
          )}
        </div>
      </div>

      {/* 4-Card Sync Health KPI Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <div className="bg-paper border border-slate-200 dark:border-[#263934] rounded-xl p-4 space-y-2">
          <div className="flex items-center justify-between text-xs text-slate-500 dark:text-[#8fa59d]">
            <span>حالة الاتصال السحابي</span>
            {isCloudReady ? (
              <Cloud className="w-4 h-4 text-teal-700 dark:text-emerald-400" />
            ) : (
              <CloudOff className="w-4 h-4 text-amber-700 dark:text-amber-400" />
            )}
          </div>
          <div
            className={`text-base font-bold ${
              isCloudReady
                ? 'text-teal-700 dark:text-emerald-400'
                : 'text-amber-700 dark:text-amber-300'
            }`}
          >
            {!isOnline
              ? 'غير متصل بالشبكة'
              : isOfflineSession
                ? 'جلسة محلية (تسجيل الدخول مطلوب)'
                : 'متصل بالسحابة'}
          </div>
          <div className="text-[11px] text-slate-500 dark:text-[#8fa59d] flex items-center gap-1.5 font-mono tabular-nums">
            <span>آخر فحص:</span>
            <span>{formatDateTime(lastConnectionCheckAt)}</span>
            {cloudReachable !== null && (
              <>
                <span>·</span>
                <span>{cloudReachable ? 'Firestore OK' : 'Offline'}</span>
              </>
            )}
          </div>
        </div>

        <div className="bg-paper border border-slate-200 dark:border-[#263934] rounded-xl p-4 space-y-2">
          <div className="flex items-center justify-between text-xs text-slate-500 dark:text-[#8fa59d]">
            <span>طابور المسودات المحلية</span>
            {failedCount > 0 ? (
              <AlertTriangle className="w-4 h-4 text-rose-600 dark:text-rose-400" />
            ) : (
              <CheckCircle2 className="w-4 h-4 text-teal-700 dark:text-emerald-400" />
            )}
          </div>
          <div className="text-xl font-bold text-slate-900 dark:text-[#e6ede9] tabular-nums">
            {formatNum(offlineDrafts.length)} <span className="text-xs font-medium text-slate-500 dark:text-[#8fa59d]">مسودة</span>
          </div>
          <div className="text-[11px] text-slate-500 dark:text-[#8fa59d] flex items-center gap-2 tabular-nums">
            <span>{formatNum(pendingCount)} بانتظار المزامنة</span>
            <span>·</span>
            <span className={failedCount > 0 ? 'text-rose-700 dark:text-rose-400 font-semibold' : ''}>
              {formatNum(failedCount)} متعثرة
            </span>
          </div>
        </div>

        <div className="bg-paper border border-slate-200 dark:border-[#263934] rounded-xl p-4 space-y-2">
          <div className="flex items-center justify-between text-xs text-slate-500 dark:text-[#8fa59d]">
            <span>المخزن المحلي (IndexedDB)</span>
            <HardDrive className="w-4 h-4 text-teal-700 dark:text-emerald-400" />
          </div>
          <div className="text-xl font-bold text-slate-900 dark:text-[#e6ede9] tabular-nums">
            {snapshot ? formatNum(totalCachedRecords) : '0'}{' '}
            <span className="text-xs font-medium text-slate-500 dark:text-[#8fa59d]">سجل محفوظ</span>
          </div>
          <div className="text-[11px] text-slate-500 dark:text-[#8fa59d] flex items-center gap-1.5 tabular-nums">
            <span>تطابق {matchedCollectionsCount}/{parityRows.length} جدول</span>
            <span>·</span>
            <span className="font-mono">{formatDateTime(snapshot?.savedAt || lastSyncedAt)}</span>
          </div>
        </div>

        <div className="bg-paper border border-slate-200 dark:border-[#263934] rounded-xl p-4 space-y-2">
          <div className="flex items-center justify-between text-xs text-slate-500 dark:text-[#8fa59d]">
            <span>سجل المزامنة والترحيل</span>
            <History className="w-4 h-4 text-slate-500 dark:text-[#8fa59d]" />
          </div>
          <div className="text-xl font-bold text-slate-900 dark:text-[#e6ede9] tabular-nums">
            {formatNum(syncHistory.length)}{' '}
            <span className="text-xs font-medium text-slate-500 dark:text-[#8fa59d]">عملية مسجلة</span>
          </div>
          <div className="text-[11px] text-slate-500 dark:text-[#8fa59d] flex items-center gap-1.5 tabular-nums">
            <span>ترحيلات البنية: {schemaMigrations.length}/{MIGRATION_DEFINITIONS.length}</span>
            {syncHistory[0] && (
              <>
                <span>·</span>
                <span className="font-mono">{formatDateTime(syncHistory[0].timestamp)}</span>
              </>
            )}
          </div>
        </div>
      </div>

      {/* Main Workspace Panel with Segmented Tabs */}
      <div className="bg-paper border border-slate-200 dark:border-[#263934] rounded-xl overflow-hidden">
        {/* Tab Header */}
        <div className="border-b border-slate-200 dark:border-[#263934] px-4 pt-3 flex flex-wrap items-center justify-between gap-3 bg-slate-50/70 dark:bg-[#15211d]">
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => setTab('queue')}
              className={`px-4 py-2.5 text-xs font-semibold border-b-2 transition-colors cursor-pointer ${
                tab === 'queue'
                  ? 'border-teal-700 text-teal-800 dark:border-emerald-400 dark:text-emerald-300'
                  : 'border-transparent text-slate-500 dark:text-[#8fa59d] hover:text-slate-800 dark:hover:text-[#e6ede9]'
              }`}
            >
              طابور المسودات المحلية ({offlineDrafts.length})
            </button>
            <button
              type="button"
              onClick={() => setTab('cache')}
              className={`px-4 py-2.5 text-xs font-semibold border-b-2 transition-colors cursor-pointer ${
                tab === 'cache'
                  ? 'border-teal-700 text-teal-800 dark:border-emerald-400 dark:text-emerald-300'
                  : 'border-transparent text-slate-500 dark:text-[#8fa59d] hover:text-slate-800 dark:hover:text-[#e6ede9]'
              }`}
            >
              التخزين المحلي والتطابق ({matchedCollectionsCount}/{parityRows.length})
            </button>
            <button
              type="button"
              onClick={() => setTab('history')}
              className={`px-4 py-2.5 text-xs font-semibold border-b-2 transition-colors cursor-pointer ${
                tab === 'history'
                  ? 'border-teal-700 text-teal-800 dark:border-emerald-400 dark:text-emerald-300'
                  : 'border-transparent text-slate-500 dark:text-[#8fa59d] hover:text-slate-800 dark:hover:text-[#e6ede9]'
              }`}
            >
              سجل عمليات المزامنة ({syncHistory.length})
            </button>
          </div>

          <div className="pb-2 text-[11px] text-slate-500 dark:text-[#8fa59d] flex items-center gap-2">
            {!isOnline && (
              <span className="inline-flex items-center gap-1 text-amber-700 dark:text-amber-300 font-medium">
                <WifiOff className="w-3.5 h-3.5" />
                وضع عدم الاتصال نشط — تحفظ التغييرات محلياً وتُرفع تلقائياً عند العودة
              </span>
            )}
          </div>
        </div>

        {/* TAB 1: Offline Draft Queue */}
        {tab === 'queue' && (
          <div className="p-4 space-y-4">
            {/* Toolbar */}
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2 flex-1 min-w-[260px]">
                <div className="relative flex-1 min-w-[200px] max-w-xs">
                  <Search className="w-3.5 h-3.5 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="text"
                    value={searchText}
                    onChange={(e) => setSearchText(e.target.value)}
                    placeholder="بحث بالعنوان، المعرّف، أو الخطأ..."
                    className="w-full pr-8 pl-3 py-1.5 text-xs bg-slate-50 dark:bg-[#192723] border border-slate-200 dark:border-[#2a3f39] rounded-lg text-slate-800 dark:text-[#e6ede9] focus:outline-none focus:border-teal-600"
                  />
                </div>

                <div className="w-40">
                  <SearchableSelect
                    variant="compact"
                    value={statusFilter}
                    onChange={(val) => setStatusFilter(val as typeof statusFilter)}
                    options={[
                      { value: 'all', label: 'جميع الحالات' },
                      { value: 'pending', label: 'بانتظار المزامنة' },
                      { value: 'failed', label: 'متعثرة فقط' },
                    ]}
                  />
                </div>

                <div className="w-44">
                  <SearchableSelect
                    variant="compact"
                    value={typeFilter}
                    onChange={(val) => setTypeFilter(val as typeof typeFilter)}
                    options={[
                      { value: 'all', label: 'جميع الأنواع' },
                      ...(Object.keys(DRAFT_TYPE_LABELS) as OfflineDraftItem['entityType'][]).map((k) => ({
                        value: k,
                        label: DRAFT_TYPE_LABELS[k],
                      })),
                    ]}
                  />
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {failedCount > 0 && isCloudReady && (
                  <button
                    type="button"
                    disabled={isSyncingOffline}
                    onClick={() => void retryFailedOfflineDrafts()}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-amber-800 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/50 rounded-lg hover:bg-amber-100 dark:hover:bg-amber-900/40 disabled:opacity-50 cursor-pointer"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    <span>إعادة محاولة المتعثر ({failedCount})</span>
                  </button>
                )}

                {offlineDrafts.length > 0 && (
                  <button
                    type="button"
                    onClick={() =>
                      downloadJson(
                        offlineDrafts,
                        `offline-queue-${activeOrgId}-${new Date().toISOString().slice(0, 10)}.json`
                      )
                    }
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-[#d0ded8] bg-slate-50 dark:bg-[#192723] border border-slate-200 dark:border-[#2a3f39] rounded-lg hover:bg-slate-100 dark:hover:bg-[#20332d] cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>تصدير JSON</span>
                  </button>
                )}

                {offlineDrafts.length > 0 && (
                  confirmClearQueue ? (
                    <div className="inline-flex items-center gap-1.5 bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800/50 rounded-lg px-2.5 py-1 text-xs">
                      <span className="text-rose-800 dark:text-rose-300 font-medium">تأكيد حذف الكل؟</span>
                      <button
                        type="button"
                        onClick={() => {
                          void clearOrgOfflineDrafts();
                          setConfirmClearQueue(false);
                        }}
                        className="px-2 py-0.5 bg-rose-700 text-white rounded font-semibold hover:bg-rose-800 cursor-pointer"
                      >
                        نعم، احذف
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmClearQueue(false)}
                        className="px-2 py-0.5 text-slate-600 dark:text-[#a8bcb4] hover:underline cursor-pointer"
                      >
                        إلغاء
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setConfirmClearQueue(true)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-rose-700 dark:text-rose-400 bg-rose-50/70 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-800/50 rounded-lg hover:bg-rose-100 dark:hover:bg-rose-950/50 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>تفريغ الطابور</span>
                    </button>
                  )
                )}
              </div>
            </div>

            {filteredDrafts.length === 0 ? (
              <div className="py-12 text-center space-y-2 border border-dashed border-slate-200 dark:border-[#263934] rounded-lg">
                <CheckCircle2 className="w-8 h-8 text-teal-600 dark:text-emerald-400 mx-auto opacity-80" />
                <div className="text-sm font-semibold text-slate-700 dark:text-[#d0ded8]">
                  {offlineDrafts.length === 0
                    ? 'جميع العمليات متزامنة — لا توجد مسودات معلقة محلياً'
                    : 'لا توجد مسودات تطابق معايير التصفية الحالية'}
                </div>
                <p className="text-xs text-slate-500 dark:text-[#8fa59d]">
                  عند العمل دون اتصال بالإنترنت، تُحفظ الفواتير والسندات والقيود تلقائياً هنا وتُرفع للسحابة فور عودة الاتصال.
                </p>
              </div>
            ) : (
              <div className="overflow-x-auto border border-slate-200 dark:border-[#263934] rounded-lg">
                <table className="w-full text-xs text-right border-collapse">
                  <thead className="bg-slate-50 dark:bg-[#192723] text-slate-600 dark:text-[#a8bcb4] border-b border-slate-200 dark:border-[#263934]">
                    <tr>
                      <th className="py-2.5 px-3 font-semibold">نوع السجل</th>
                      <th className="py-2.5 px-3 font-semibold">العنوان والمعرّف</th>
                      <th className="py-2.5 px-3 font-semibold">تاريخ الحفظ المحلي</th>
                      <th className="py-2.5 px-3 font-semibold">الحالة</th>
                      <th className="py-2.5 px-3 font-semibold text-left">الإجراءات</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-[#20332d]">
                    {filteredDrafts.map((d) => (
                      <tr key={d.idempotencyKey} className="hover:bg-slate-50/70 dark:hover:bg-[#192723]/60">
                        <td className="py-2.5 px-3 whitespace-nowrap font-medium text-slate-700 dark:text-[#d0ded8]">
                          {DRAFT_TYPE_LABELS[d.entityType]}
                        </td>
                        <td className="py-2.5 px-3">
                          <div className="font-semibold text-slate-900 dark:text-[#e6ede9]">{d.title}</div>
                          <div className="text-[11px] font-mono text-slate-500 dark:text-[#8fa59d] truncate max-w-md">
                            {d.idempotencyKey}
                            {d.collectionName ? ` · ${d.collectionName}` : ''}
                          </div>
                          {d.errorMessage && (
                            <div className="mt-1 text-[11px] text-rose-700 dark:text-rose-300 bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800/50 rounded px-2 py-1">
                              {d.errorMessage}
                            </div>
                          )}
                        </td>
                        <td className="py-2.5 px-3 whitespace-nowrap font-mono tabular-nums text-slate-600 dark:text-[#a8bcb4]">
                          {formatDateTime(d.createdAt)}
                        </td>
                        <td className="py-2.5 px-3 whitespace-nowrap">
                          <span
                            className={`font-semibold ${
                              d.syncStatus === 'failed'
                                ? 'text-rose-700 dark:text-rose-400'
                                : d.syncStatus === 'syncing'
                                  ? 'text-teal-700 dark:text-emerald-400'
                                  : 'text-amber-700 dark:text-amber-300'
                            }`}
                          >
                            {d.syncStatus === 'failed'
                              ? 'تعذرت المزامنة'
                              : d.syncStatus === 'syncing'
                                ? 'جاري الإرسال...'
                                : 'بانتظار المزامنة'}
                          </span>
                        </td>
                        <td className="py-2.5 px-3 whitespace-nowrap">
                          <div className="flex items-center justify-end gap-2">
                            <button
                              type="button"
                              onClick={() => setInspectedDraft(d)}
                              title="معاينة البيانات JSON"
                              className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium text-slate-700 dark:text-[#d0ded8] bg-slate-100 dark:bg-[#192723] rounded hover:bg-slate-200 dark:hover:bg-[#22352f] cursor-pointer"
                            >
                              <Eye className="w-3 h-3" />
                              <span>فحص</span>
                            </button>
                            {isCloudReady && (
                              <button
                                type="button"
                                disabled={isSyncingOffline}
                                onClick={() => void syncOfflineDrafts(d.idempotencyKey)}
                                className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold bg-teal-700 text-white rounded hover:bg-teal-800 disabled:opacity-50 cursor-pointer"
                              >
                                <RefreshCw className="w-3 h-3" />
                                <span>مزامنة</span>
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => void dismissOfflineDraft(d.idempotencyKey)}
                              className="px-2 py-1 text-[11px] font-medium text-rose-700 dark:text-rose-400 hover:underline cursor-pointer"
                            >
                              حذف
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}

        {/* TAB 2: Local Snapshot Cache & Data Parity */}
        {tab === 'cache' && (
          <div className="p-4 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3 bg-slate-50 dark:bg-[#192723] border border-slate-200 dark:border-[#263934] rounded-lg px-4 py-3 text-xs">
              <div className="space-y-0.5">
                <div className="font-semibold text-slate-800 dark:text-[#e6ede9]">
                  حالة اللقطة المحلية المخزنة للشركة: {activeCompany?.name || activeOrgId}
                </div>
                <div className="text-[11px] text-slate-500 dark:text-[#8fa59d] flex flex-wrap items-center gap-2 tabular-nums">
                  <span>إجمالي الجلسة الحية: {formatNum(totalLiveRecords)} سجل</span>
                  <span>·</span>
                  <span>المحفوظ محلياً: {formatNum(totalCachedRecords)} سجل</span>
                  <span>·</span>
                  <span className="font-mono">آخر حفظ: {formatDateTime(snapshot?.savedAt)}</span>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={snapshotLoading}
                  onClick={() => void refreshSnapshot()}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-[#d0ded8] bg-paper border border-slate-200 dark:border-[#2a3f39] rounded-lg hover:bg-slate-100 dark:hover:bg-[#20332d] cursor-pointer"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${snapshotLoading ? 'animate-spin' : ''}`} />
                  <span>إعادة فحص التطابق</span>
                </button>

                <button
                  type="button"
                  disabled={savingSnapshot}
                  onClick={() => void handleForceSnapshot()}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold bg-teal-700 text-white rounded-lg hover:bg-teal-800 disabled:opacity-50 cursor-pointer"
                >
                  <HardDrive className="w-3.5 h-3.5" />
                  <span>حفظ اللقطة الآن</span>
                </button>

                {snapshot && (
                  <button
                    type="button"
                    onClick={() =>
                      downloadJson(
                        snapshot,
                        `local-snapshot-${activeOrgId}-${new Date().toISOString().slice(0, 10)}.json`
                      )
                    }
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-[#d0ded8] bg-paper border border-slate-200 dark:border-[#2a3f39] rounded-lg hover:bg-slate-100 dark:hover:bg-[#20332d] cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>تنزيل اللقطة JSON</span>
                  </button>
                )}

                {can('manage') && isCloudReady && (
                  <button
                    type="button"
                    disabled={runningMigrations}
                    onClick={() => void handleRunMigrations()}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-[#d0ded8] bg-paper border border-slate-200 dark:border-[#2a3f39] rounded-lg hover:bg-slate-100 dark:hover:bg-[#20332d] disabled:opacity-50 cursor-pointer"
                  >
                    <Database className="w-3.5 h-3.5" />
                    <span>
                      {runningMigrations
                        ? 'جاري الترحيل...'
                        : `ترحيل البيانات (${schemaMigrations.length}/${MIGRATION_DEFINITIONS.length})`}
                    </span>
                  </button>
                )}
              </div>
            </div>

            {/* Real PWA & Offline Cache Diagnostics Strip */}
            <div className="border border-slate-200 dark:border-[#263934] rounded-lg divide-y sm:divide-y-0 sm:divide-x sm:divide-x-reverse divide-slate-200 dark:divide-[#263934] grid grid-cols-1 sm:grid-cols-3 text-xs bg-paper">
              <div className="p-3.5 space-y-2">
                <div className="flex items-center justify-between text-slate-500 dark:text-[#8fa59d]">
                  <span>تثبيت تطبيق الويب (PWA)</span>
                  <Smartphone className="w-4 h-4 text-teal-700 dark:text-emerald-400" />
                </div>
                <div className="font-semibold text-slate-900 dark:text-[#e6ede9]">
                  {isInstalled ? 'وضع التطبيق المستقل (Standalone)' : 'يعمل داخل نافذة المتصفح'}
                </div>
                <div className="pt-0.5">
                  <PWAInstallButton showStatusWhenUnavailable />
                </div>
              </div>

              <div className="p-3.5 space-y-2">
                <div className="flex items-center justify-between text-slate-500 dark:text-[#8fa59d]">
                  <span>عامل الخدمة وملفات التشغيل</span>
                  <RefreshCw className={`w-4 h-4 text-teal-700 dark:text-emerald-400 ${checkingPwa ? 'animate-spin' : ''}`} />
                </div>
                <div className="font-semibold text-slate-900 dark:text-[#e6ede9]">
                  {swState === 'active'
                    ? 'Service Worker نشط وجاهز دون اتصال'
                    : swState === 'installing'
                      ? 'جاري تفعيل عامل الخدمة...'
                      : swState === 'unsupported'
                        ? 'غير مدعوم في هذه البيئة'
                        : 'قيد التهيئة أو لم يُفعّل بعد'}
                </div>
                <div className="text-[11px] text-slate-500 dark:text-[#8fa59d] flex items-center justify-between gap-2 tabular-nums">
                  <span>مخازن الـ Cache: {cacheCount}</span>
                  <button
                    type="button"
                    onClick={() => void refreshPwaStatus()}
                    className="text-teal-700 dark:text-emerald-400 font-semibold hover:underline cursor-pointer"
                  >
                    إعادة التحقق
                  </button>
                </div>
              </div>

              <div className="p-3.5 space-y-2">
                <div className="flex items-center justify-between text-slate-500 dark:text-[#8fa59d]">
                  <span>حماية التخزين الدائم</span>
                  <ShieldCheck className="w-4 h-4 text-teal-700 dark:text-emerald-400" />
                </div>
                <div className="font-semibold text-slate-900 dark:text-[#e6ede9]">
                  {storagePersisted === true
                    ? 'محمي (Persistent Storage)'
                    : storagePersisted === false
                      ? 'تخزين قياسي للمتصفح'
                      : 'غير متاح للفحص'}
                </div>
                <div className="text-[11px] text-slate-500 dark:text-[#8fa59d] flex items-center justify-between gap-2 tabular-nums">
                  <span>{storageUsageMb !== null ? `المساحة المستخدمة: ${storageUsageMb} MB` : 'IndexedDB + LocalStorage'}</span>
                  {storagePersisted === false && (
                    <button
                      type="button"
                      onClick={() => void requestPersistentStorage()}
                      className="text-teal-700 dark:text-emerald-400 font-semibold hover:underline cursor-pointer"
                    >
                      تفعيل الحماية
                    </button>
                  )}
                </div>
              </div>
            </div>

            <div className="overflow-x-auto border border-slate-200 dark:border-[#263934] rounded-lg">
              <table className="w-full text-xs text-right border-collapse">
                <thead className="bg-slate-50 dark:bg-[#192723] text-slate-600 dark:text-[#a8bcb4] border-b border-slate-200 dark:border-[#263934]">
                  <tr>
                    <th className="py-2.5 px-3 font-semibold">الكيان / الجدول</th>
                    <th className="py-2.5 px-3 font-semibold">الجلسة الحية</th>
                    <th className="py-2.5 px-3 font-semibold">اللقطة المحلية (IndexedDB)</th>
                    <th className="py-2.5 px-3 font-semibold">الفارق</th>
                    <th className="py-2.5 px-3 font-semibold">حالة التطابق</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-[#20332d]">
                  {parityRows.map((row) => {
                    const cached = row.cachedCount;
                    const diff = cached === null ? null : row.liveCount - cached;
                    const synced = cached !== null && diff === 0;
                    return (
                      <tr key={row.key} className="hover:bg-slate-50/70 dark:hover:bg-[#192723]/60">
                        <td className="py-2 px-3 font-medium text-slate-800 dark:text-[#e6ede9]">
                          {row.label}
                          <span className="mr-2 text-[10px] font-mono text-slate-400">{row.key}</span>
                        </td>
                        <td className="py-2 px-3 font-mono tabular-nums text-slate-700 dark:text-[#d0ded8]">
                          {formatNum(row.liveCount)}
                        </td>
                        <td className="py-2 px-3 font-mono tabular-nums text-slate-700 dark:text-[#d0ded8]">
                          {cached === null ? 'غير محفوظة' : formatNum(cached)}
                        </td>
                        <td className="py-2 px-3 font-mono tabular-nums text-slate-600 dark:text-[#a8bcb4]">
                          {diff === null ? '—' : diff === 0 ? '0' : diff > 0 ? `+${diff}` : String(diff)}
                        </td>
                        <td className="py-2 px-3 whitespace-nowrap">
                          {cached === null ? (
                            <span className="text-amber-700 dark:text-amber-300 font-medium">لا توجد لقطة بعد</span>
                          ) : synced ? (
                            <span className="text-teal-700 dark:text-emerald-400 font-semibold">متطابق</span>
                          ) : (
                            <span className="text-amber-700 dark:text-amber-300 font-semibold">بحاجة لتحديث اللقطة</span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* TAB 3: Sync Execution History */}
        {tab === 'history' && (
          <div className="p-4 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <div className="w-48">
                  <SearchableSelect
                    variant="compact"
                    value={historyFilter}
                    onChange={(val) => setHistoryFilter(val as typeof historyFilter)}
                    options={[
                      { value: 'all', label: 'جميع العمليات' },
                      ...(Object.keys(HISTORY_ACTION_LABELS) as SyncHistoryAction[]).map((k) => ({
                        value: k,
                        label: HISTORY_ACTION_LABELS[k],
                      })),
                    ]}
                  />
                </div>
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={syncHistory.length === 0}
                  onClick={handleExportHistoryCsv}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-[#d0ded8] bg-slate-50 dark:bg-[#192723] border border-slate-200 dark:border-[#2a3f39] rounded-lg hover:bg-slate-100 dark:hover:bg-[#20332d] disabled:opacity-50 cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>تصدير CSV</span>
                </button>

                {syncHistory.length > 0 && (
                  confirmClearHistory ? (
                    <div className="inline-flex items-center gap-1.5 bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800/50 rounded-lg px-2.5 py-1 text-xs">
                      <span className="text-rose-800 dark:text-rose-300 font-medium">مسح السجل؟</span>
                      <button
                        type="button"
                        onClick={() => {
                          clearOrgSyncHistory();
                          setConfirmClearHistory(false);
                        }}
                        className="px-2 py-0.5 bg-rose-700 text-white rounded font-semibold hover:bg-rose-800 cursor-pointer"
                      >
                        تأكيد
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmClearHistory(false)}
                        className="px-2 py-0.5 text-slate-600 dark:text-[#a8bcb4] hover:underline cursor-pointer"
                      >
                        إلغاء
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setConfirmClearHistory(true)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-rose-700 dark:text-rose-400 bg-rose-50/70 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-800/50 rounded-lg hover:bg-rose-100 dark:hover:bg-rose-950/50 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>مسح السجل</span>
                    </button>
                  )
                )}
              </div>
            </div>

            {filteredHistory.length === 0 ? (
              <div className="py-12 text-center text-xs text-slate-500 dark:text-[#8fa59d] border border-dashed border-slate-200 dark:border-[#263934] rounded-lg">
                لم يتم تسجيل عمليات مزامنة أو فحص اتصال لهذه الشركة بعد.
              </div>
            ) : (
              <div className="overflow-x-auto border border-slate-200 dark:border-[#263934] rounded-lg">
                <table className="w-full text-xs text-right border-collapse">
                  <thead className="bg-slate-50 dark:bg-[#192723] text-slate-600 dark:text-[#a8bcb4] border-b border-slate-200 dark:border-[#263934]">
                    <tr>
                      <th className="py-2.5 px-3 font-semibold">التوقيت</th>
                      <th className="py-2.5 px-3 font-semibold">نوع العملية</th>
                      <th className="py-2.5 px-3 font-semibold">النتيجة</th>
                      <th className="py-2.5 px-3 font-semibold">الملخص والتفاصيل</th>
                      <th className="py-2.5 px-3 font-semibold">السجلات</th>
                      <th className="py-2.5 px-3 font-semibold">الزمن</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-[#20332d]">
                    {filteredHistory.map((h) => (
                      <tr key={h.id} className="hover:bg-slate-50/70 dark:hover:bg-[#192723]/60">
                        <td className="py-2.5 px-3 whitespace-nowrap font-mono tabular-nums text-slate-600 dark:text-[#a8bcb4]">
                          {formatDateTime(h.timestamp)}
                        </td>
                        <td className="py-2.5 px-3 whitespace-nowrap font-medium text-slate-800 dark:text-[#e6ede9]">
                          {HISTORY_ACTION_LABELS[h.action]}
                        </td>
                        <td className="py-2.5 px-3 whitespace-nowrap">
                          <span
                            className={`font-semibold ${
                              h.status === 'success'
                                ? 'text-teal-700 dark:text-emerald-400'
                                : h.status === 'partial'
                                  ? 'text-amber-700 dark:text-amber-300'
                                  : 'text-rose-700 dark:text-rose-400'
                            }`}
                          >
                            {h.status === 'success' ? 'ناجحة' : h.status === 'partial' ? 'جزئية' : 'فشل'}
                          </span>
                        </td>
                        <td className="py-2.5 px-3">
                          <div className="text-slate-800 dark:text-[#e6ede9]">{h.summary}</div>
                          {h.details && (
                            <div className="text-[11px] text-rose-700 dark:text-rose-300 mt-0.5">{h.details}</div>
                          )}
                        </td>
                        <td className="py-2.5 px-3 whitespace-nowrap font-mono tabular-nums text-slate-600 dark:text-[#a8bcb4]">
                          {h.syncedCount > 0 || h.failedCount > 0
                            ? `${h.syncedCount} ناجح / ${h.failedCount} فشل`
                            : '—'}
                        </td>
                        <td className="py-2.5 px-3 whitespace-nowrap font-mono tabular-nums text-slate-500 dark:text-[#8fa59d]">
                          {typeof h.durationMs === 'number' ? `${h.durationMs} ms` : '—'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Payload Inspector Modal */}
      {inspectedDraft && (
        <div className="no-print fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-[2px] flex items-center justify-center p-4">
          <div className="bg-paper border border-slate-200 dark:border-[#263934] rounded-xl max-w-2xl w-full p-5 space-y-4 shadow-xl">
            <div className="flex items-center justify-between border-b border-slate-200 dark:border-[#263934] pb-3">
              <div className="flex items-center gap-2 min-w-0">
                <FileJson className="w-4 h-4 text-teal-700 dark:text-emerald-400 shrink-0" />
                <h3 className="text-sm font-bold text-slate-900 dark:text-[#e6ede9] truncate">
                  فحص محتوى المسودة: {inspectedDraft.title}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setInspectedDraft(null)}
                className="p-1 text-slate-400 hover:text-slate-700 dark:hover:text-white rounded-md cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="text-xs text-slate-600 dark:text-[#a8bcb4] flex flex-wrap items-center gap-2 bg-slate-50 dark:bg-[#192723] border border-slate-200 dark:border-[#263934] rounded-lg px-3 py-2">
              <span className="font-semibold text-slate-800 dark:text-[#e6ede9]">
                {DRAFT_TYPE_LABELS[inspectedDraft.entityType]}
              </span>
              <span>·</span>
              <span className="font-mono">{inspectedDraft.idempotencyKey}</span>
              <span>·</span>
              <span className="font-mono">{formatDateTime(inspectedDraft.createdAt)}</span>
            </div>

            {inspectedDraft.errorMessage && (
              <div className="text-xs text-rose-700 dark:text-rose-300 bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800/50 rounded-lg px-3 py-2">
                سبب التعثر: {inspectedDraft.errorMessage}
              </div>
            )}

            <pre
              dir="ltr"
              className="text-[11px] font-mono bg-slate-950 text-emerald-300 p-4 rounded-lg overflow-auto max-h-80 leading-relaxed"
            >
              {JSON.stringify(inspectedDraft.payload, null, 2)}
            </pre>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
              <button
                type="button"
                onClick={() => void handleCopyPayload(inspectedDraft)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-[#d0ded8] bg-slate-50 dark:bg-[#192723] border border-slate-200 dark:border-[#2a3f39] rounded-lg hover:bg-slate-100 dark:hover:bg-[#20332d] cursor-pointer"
              >
                <Copy className="w-3.5 h-3.5" />
                <span>نسخ JSON</span>
              </button>

              <div className="flex items-center gap-2">
                {isCloudReady && (
                  <button
                    type="button"
                    disabled={isSyncingOffline}
                    onClick={() => {
                      const key = inspectedDraft.idempotencyKey;
                      setInspectedDraft(null);
                      void syncOfflineDrafts(key);
                    }}
                    className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold bg-teal-700 text-white rounded-lg hover:bg-teal-800 disabled:opacity-50 cursor-pointer"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                    <span>مزامنة هذه المسودة</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setInspectedDraft(null)}
                  className="px-3 py-1.5 text-xs font-medium text-slate-600 dark:text-[#a8bcb4] hover:text-slate-900 dark:hover:text-white cursor-pointer"
                >
                  إغلاق
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

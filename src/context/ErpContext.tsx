import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { getRedirectResult, onAuthStateChanged, signInWithPopup, signInWithRedirect, signOut, User } from 'firebase/auth';
import { buildSeedData, ORG_ID } from '../data/seedData';
import {
  auth,
  googleAuthProvider,
  testFirestoreConnection,
} from '../lib/firebase';
import {
  apiErpRepository,
  CollectionName,
  firestoreErpRepository,
  getActiveRepository,
  getApiAuthToken,
  setActiveRepository,
  setApiAuthToken,
} from '../repositories';
import {
  createAndPostLoan,
  ensureDefaultCompanyAndBranches,
  ensureSeedDataInitialized,
  runPendingMigrations,
  saveCashboxClosure,
  saveCommercialSalesInvoice,
  saveCompanySettings,
  saveConsignment,
  saveCurrencyWithHistory,
  saveInventoryMovement,
  saveInvoiceDraft,
  saveJournalEntry,
  saveMasterRecord,
  savePurchaseInvoice,
  saveUserCustomShortcuts,
  saveVoucherBatch,
  seedDemoData,
  setActiveTenantScope,
  syncUserProfileOnLogin,
} from '../services/erpService';
import { setActiveActor } from '../services/erp/tenant';
import { getEffectiveBackupSchedule, runScheduledBackupNow } from '../services/scheduledBackup';
import {
  appendSyncHistory,
  clearCachedUserProfile,
  clearOfflineDraftsForOrg,
  clearSyncHistory,
  getOfflineSessionFlag,
  isOfflineOrNetworkError,
  listOfflineDrafts,
  listSyncHistory,
  loadCachedUserProfile,
  loadOfflineSnapshot,
  OfflineSnapshotData,
  removeOfflineDraft,
  saveCachedUserProfile,
  saveOfflineDraft,
  saveOfflineSnapshot,
  setOfflineSessionFlag,
  updateOfflineDraftStatus,
} from '../services/offlineSync';
import {
  AccountGroup,
  AppTab,
  AuditLogEntry,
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
  DocumentSequence,
  DomainPermission,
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
  RecurringTemplate,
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
  SystemSettings,
  UserProfile,
  Voucher,
  Warehouse,
  WarehouseLocation,
} from '../types/accounting';
import {
  computeWarehouseStockPositions,
  WarehouseStockPosition,
} from '../utils/commercialInventory';
import {
  computePartyLastMovementWindow,
  resolveSystemSettings,
  shouldRunScheduledBackup,
} from '../utils/format';
import {
  ERP_CONTROL_SELECTOR,
  focusControlElement,
  getFocusableControls,
  getScopeRoot,
} from '../utils/focusNav';
import {
  canAccessTab,
  getPermittedBranches,
  hasDomainPermission,
  hasPermission,
  PermissionAction,
} from '../utils/rbac';
import { dispatchShortcutAction, useShortcutAction } from '../utils/shortcuts';
import { useErpKeyboardShortcuts } from './useErpKeyboardShortcuts';

export interface CreditBuyerOption extends CreditCustomer {
  sourceType: 'customer' | 'supplier';
}

export type ToastKind = 'success' | 'error' | 'warning' | 'info';

export interface ToastOptions {
  title?: string;
  durationMs?: number;
}

export interface ToastMessage {
  id: string;
  kind: ToastKind;
  title?: string;
  text: string;
  durationMs: number;
  createdAt: number;
}

export function extractErrorMessage(err: unknown, fallback = 'تعذر إتمام العملية. يرجى المحاولة مرة أخرى.'): string {
  const raw = err instanceof Error ? err.message : typeof err === 'string' ? err : '';
  let msg = raw.trim();

  if (msg.startsWith('{')) {
    try {
      const parsed = JSON.parse(msg) as { error?: unknown };
      if (typeof parsed.error === 'string' && parsed.error.trim()) {
        msg = parsed.error.trim();
      }
    } catch {
      // Keep original string if not valid JSON
    }
  }

  if (!msg) return fallback;
  if (msg.includes('Missing or insufficient permissions') || msg.includes('permission-denied')) {
    return 'ليس لديك صلاحية تنفيذ هذه العملية أو تم رفض الوصول من قاعدة البيانات.';
  }
  if (msg.includes('Quota exceeded')) {
    return 'تم تجاوز الحصة اليومية المتاحة لقاعدة البيانات. يرجى المحاولة لاحقاً.';
  }
  if (msg.includes('the client is offline') || msg.includes('network-request-failed') || msg.includes('Failed to get document because the client is offline')) {
    return 'تعذر الاتصال بقاعدة البيانات. تحقق من اتصال الإنترنت ثم أعد المحاولة.';
  }
  return msg;
}

export interface VoucherDraftTarget {
  type: 'receipt' | 'payment';
  partyType: 'customer' | 'supplier' | 'broker' | 'account';
  partyId: string;
  partyName: string;
  invoiceRef?: string;
}

export interface LedgerTarget {
  partyType: 'supplier' | 'customer' | 'broker' | 'account';
  partyId: string;
  fromDate?: string;
  toDate?: string;
}

export interface NavHistoryEntry {
  tab: AppTab;
  label?: string;
  currentInvoiceId?: string | null;
  preselectedLedgerTarget?: LedgerTarget | null;
  preselectedVoucherDraft?: VoucherDraftTarget | null;
  preselectedJournalDraft?: JournalEntry | null;
  onRestore?: () => void;
}

interface ErpContextValue {
  user: User | null;
  userProfile: UserProfile | null;
  authReady: boolean;
  dataLoading: boolean;
  isOnline: boolean;
  isOfflineSession: boolean;
  isPostgresSession: boolean;
  lastSyncedAt: string | null;
  activeTab: AppTab;
  setActiveTab: (tab: AppTab) => void;
  canGoBack: boolean;
  backTargetLabel?: string;
  pushNavHistory: (entry?: Partial<NavHistoryEntry>) => void;
  goBack: () => void;
  currentInvoiceId: string | null;
  setCurrentInvoiceId: (id: string | null) => void;
  isEditingInvoice: boolean;
  setIsEditingInvoice: (editing: boolean) => void;
  preselectedVoucherDraft: VoucherDraftTarget | null;
  setPreselectedVoucherDraft: (draft: VoucherDraftTarget | null) => void;
  preselectedLedgerTarget: LedgerTarget | null;
  setPreselectedLedgerTarget: (target: LedgerTarget | null) => void;
  preselectedJournalDraft: JournalEntry | null;
  setPreselectedJournalDraft: (entry: JournalEntry | null) => void;
  shortcutsOpen: boolean;
  setShortcutsOpen: React.Dispatch<React.SetStateAction<boolean>>;
  toasts: ToastMessage[];
  notify: (kind: ToastKind, text: string, options?: ToastOptions) => void;
  dismissToast: (id: string) => void;
  clearToasts: () => void;
  can: (action: PermissionAction) => boolean;
  canDomain: (perm: DomainPermission) => boolean;
  authError: string | null;
  clearAuthError: () => void;
  signInWithGoogle: () => Promise<void>;
  signInWithGoogleRedirect: () => Promise<void>;
  switchGoogleAccount: () => Promise<void>;
  signInWithPostgres: (input: { email?: string; password?: string; bootPasscode?: string; orgId?: string }) => Promise<void>;
  bootstrapPostgresAdmin: (input: { displayName: string; email: string; password: string; orgId?: string }) => Promise<void>;
  updateUserCustomShortcuts: (tabs: AppTab[]) => Promise<void>;
  enterOfflineMode: () => Promise<void>;
  exitOfflineMode: () => void;
  logout: () => Promise<void>;
  openInvoiceById: (id: string) => void;
  openLedgerForParty: (partyType: 'supplier' | 'customer' | 'broker' | 'account', partyId: string) => void;
  openVoucherForParty: (draft: VoucherDraftTarget) => void;
  openJournalEntryForEdit: (entry: JournalEntry) => void;
  // Multi-Company & Multi-Branch Tenant Isolation
  activeOrgId: string;
  activeBranchId: string;
  activeCompany: Company | null;
  activeBranch: Branch | null;
  companies: Company[];
  branches: Branch[];
  permittedBranches: Branch[];
  schemaMigrations: SchemaMigration[];
  switchCompany: (orgId: string) => void;
  setActiveBranchId: (branchId: string) => void;
  runMigrationsNow: () => Promise<void>;
  // Data (active non-deleted)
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
  creditBuyers: CreditBuyerOption[];
  systemSettings: SystemSettings;
  brokers: BrokerEmployee[];
  consignments: ConsignmentReceipt[];
  inventoryMovements: InventoryMovement[];
  invoices: ConsignmentInvoice[];
  loans: FarmerLoan[];
  settlements: FarmerSettlement[];
  vouchers: Voucher[];
  journalEntries: JournalEntry[];
  recurringTemplates: RecurringTemplate[];
  // Warehouses, Commercial Inventory, Purchasing & Commercial Sales
  warehouses: Warehouse[];
  warehouseLocations: WarehouseLocation[];
  productUnitConversions: ProductUnitConversion[];
  inventoryCostLayers: InventoryCostLayer[];
  stockReservations: StockReservation[];
  stockTransfers: StockTransfer[];
  stockCounts: StockCount[];
  inventoryAdjustments: InventoryAdjustment[];
  ownershipConversions: OwnershipConversion[];
  purchaseRequests: PurchaseRequest[];
  purchaseOrders: PurchaseOrder[];
  goodsReceipts: GoodsReceipt[];
  purchaseInvoices: PurchaseInvoice[];
  purchaseReturns: PurchaseReturn[];
  supplierNotes: SupplierNote[];
  salesQuotations: SalesQuotation[];
  salesOrders: SalesOrder[];
  salesDeliveries: SalesDelivery[];
  commercialSalesInvoices: CommercialSalesInvoice[];
  salesReturns: SalesReturn[];
  documentSequences: DocumentSequence[];
  warehouseStockPositions: WarehouseStockPosition[];
  auditLogs: AuditLogEntry[];
  usersList: UserProfile[];
  // All raw records (including soft-deleted for Recycle Bin)
  allDeletedRecords: { collectionName: string; label: string; id: string; deletedAt: string; deletionReason: string; raw: Record<string, unknown> }[];
  // Offline Drafts & Sync Management
  offlineDrafts: OfflineDraftItem[];
  isSyncingOffline: boolean;
  syncHistory: SyncHistoryEntry[];
  cloudReachable: boolean | null;
  lastConnectionCheckAt: string | null;
  queueOfflineDraft: (item: OfflineDraftItem) => Promise<void>;
  saveWithOfflineFallback: <T>(params: {
    onlineAction: () => Promise<T>;
    offlineDraft: OfflineDraftItem;
    timeoutMs?: number;
  }) => Promise<{ savedOffline: boolean; result?: T }>;
  dismissOfflineDraft: (key: string) => Promise<void>;
  syncOfflineDrafts: (targetKey?: string) => Promise<void>;
  retryFailedOfflineDrafts: () => Promise<void>;
  checkCloudConnection: () => Promise<boolean>;
  forceSaveLocalSnapshot: () => Promise<OfflineSnapshotData | null>;
  clearOrgOfflineDrafts: () => Promise<number>;
  clearOrgSyncHistory: () => void;
  loadDemoData: (restoreSoftDeleted?: boolean) => Promise<void>;
}

const ErpContext = createContext<ErpContextValue | null>(null);

const ACTIVE_ORG_STORAGE_KEY = 'farmer_trust_active_org';
const ACTIVE_BRANCH_STORAGE_KEY = 'farmer_trust_active_branch';
const USER_SHORTCUTS_STORAGE_PREFIX = 'farmer_trust_shortcuts_';

function readLocalUserShortcuts(uid: string): AppTab[] | undefined {
  try {
    if (typeof localStorage === 'undefined' || !uid) return undefined;
    const raw = localStorage.getItem(`${USER_SHORTCUTS_STORAGE_PREFIX}${uid}`);
    if (!raw) return undefined;
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as AppTab[]) : undefined;
  } catch {
    return undefined;
  }
}

function writeLocalUserShortcuts(uid: string, tabs: AppTab[]): void {
  try {
    if (typeof localStorage === 'undefined' || !uid) return;
    localStorage.setItem(`${USER_SHORTCUTS_STORAGE_PREFIX}${uid}`, JSON.stringify(tabs));
  } catch {
    // ignore
  }
}

export const ErpProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<User | null>(null);
  const [userProfile, setUserProfile] = useState<UserProfile | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [dataLoading, setDataLoading] = useState(true);
  const [isOnline, setIsOnline] = useState(typeof navigator !== 'undefined' ? navigator.onLine : true);
  const [isOfflineSession, setIsOfflineSession] = useState(false);
  const [isPostgresSession, setIsPostgresSession] = useState(false);
  const [lastSyncedAt, setLastSyncedAt] = useState<string | null>(null);

  const [activeOrgId, setActiveOrgIdState] = useState<string>(() => {
    try {
      return (typeof localStorage !== 'undefined' && localStorage.getItem(ACTIVE_ORG_STORAGE_KEY)) || ORG_ID;
    } catch {
      return ORG_ID;
    }
  });
  const [activeBranchId, setActiveBranchIdState] = useState<string>(() => {
    try {
      return (typeof localStorage !== 'undefined' && localStorage.getItem(ACTIVE_BRANCH_STORAGE_KEY)) || '';
    } catch {
      return '';
    }
  });

  const [activeTab, setActiveTabState] = useState<AppTab>('dashboard');
  const [navHistory, setNavHistory] = useState<NavHistoryEntry[]>([]);
  const [currentInvoiceId, setCurrentInvoiceId] = useState<string | null>(null);
  const [isEditingInvoice, setIsEditingInvoice] = useState(false);
  const [preselectedVoucherDraft, setPreselectedVoucherDraft] = useState<VoucherDraftTarget | null>(null);
  const [preselectedLedgerTarget, setPreselectedLedgerTarget] = useState<LedgerTarget | null>(null);
  const [preselectedJournalDraft, setPreselectedJournalDraft] = useState<JournalEntry | null>(null);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [toasts, setToasts] = useState<ToastMessage[]>([]);
  const [authError, setAuthError] = useState<string | null>(null);
  const [offlineDrafts, setOfflineDrafts] = useState<OfflineDraftItem[]>([]);
  const [isSyncingOffline, setIsSyncingOffline] = useState(false);
  const [syncHistory, setSyncHistory] = useState<SyncHistoryEntry[]>(() => listSyncHistory());
  const [cloudReachable, setCloudReachable] = useState<boolean | null>(null);
  const [lastConnectionCheckAt, setLastConnectionCheckAt] = useState<string | null>(null);
  const syncingOfflineRef = useRef(false);
  const runningAutoBackupRef = useRef(false);

  // Raw Firestore states
  const [rawCompanies, setRawCompanies] = useState<Company[]>([]);
  const [rawBranches, setRawBranches] = useState<Branch[]>([]);
  const [schemaMigrations, setSchemaMigrations] = useState<SchemaMigration[]>([]);
  const [rawCurrencies, setRawCurrencies] = useState<Currency[]>([]);
  const [exchangeRateLogs, setExchangeRateLogs] = useState<ExchangeRateLog[]>([]);
  const [rawUnits, setRawUnits] = useState<MeasureUnit[]>([]);
  const [rawItems, setRawItems] = useState<ProduceItem[]>([]);
  const [rawSupplierGroups, setRawSupplierGroups] = useState<SupplierGroup[]>([]);
  const [rawCustomerGroups, setRawCustomerGroups] = useState<CustomerGroup[]>([]);
  const [rawAccountGroups, setRawAccountGroups] = useState<AccountGroup[]>([]);
  const [rawChartAccounts, setRawChartAccounts] = useState<ChartAccount[]>([]);
  const [rawCashboxes, setRawCashboxes] = useState<Cashbox[]>([]);
  const [rawClosures, setRawClosures] = useState<CashboxClosure[]>([]);
  const [rawFarmers, setRawFarmers] = useState<FarmerSupplier[]>([]);
  const [rawCustomers, setRawCustomers] = useState<CreditCustomer[]>([]);
  const [rawBrokers, setRawBrokers] = useState<BrokerEmployee[]>([]);
  const [rawConsignments, setRawConsignments] = useState<ConsignmentReceipt[]>([]);
  const [rawMovements, setRawMovements] = useState<InventoryMovement[]>([]);
  const [rawInvoices, setRawInvoices] = useState<ConsignmentInvoice[]>([]);
  const [rawLoans, setRawLoans] = useState<FarmerLoan[]>([]);
  const [rawSettlements, setRawSettlements] = useState<FarmerSettlement[]>([]);
  const [rawVouchers, setRawVouchers] = useState<Voucher[]>([]);
  const [rawJournals, setRawJournals] = useState<JournalEntry[]>([]);
  const [rawRecurringTemplates, setRawRecurringTemplates] = useState<RecurringTemplate[]>([]);
  const [rawWarehouses, setRawWarehouses] = useState<Warehouse[]>([]);
  const [rawWarehouseLocations, setRawWarehouseLocations] = useState<WarehouseLocation[]>([]);
  const [rawProductUnitConversions, setRawProductUnitConversions] = useState<ProductUnitConversion[]>([]);
  const [rawInventoryCostLayers, setRawInventoryCostLayers] = useState<InventoryCostLayer[]>([]);
  const [rawStockReservations, setRawStockReservations] = useState<StockReservation[]>([]);
  const [rawStockTransfers, setRawStockTransfers] = useState<StockTransfer[]>([]);
  const [rawStockCounts, setRawStockCounts] = useState<StockCount[]>([]);
  const [rawInventoryAdjustments, setRawInventoryAdjustments] = useState<InventoryAdjustment[]>([]);
  const [rawOwnershipConversions, setRawOwnershipConversions] = useState<OwnershipConversion[]>([]);
  const [rawPurchaseRequests, setRawPurchaseRequests] = useState<PurchaseRequest[]>([]);
  const [rawPurchaseOrders, setRawPurchaseOrders] = useState<PurchaseOrder[]>([]);
  const [rawGoodsReceipts, setRawGoodsReceipts] = useState<GoodsReceipt[]>([]);
  const [rawPurchaseInvoices, setRawPurchaseInvoices] = useState<PurchaseInvoice[]>([]);
  const [rawPurchaseReturns, setRawPurchaseReturns] = useState<PurchaseReturn[]>([]);
  const [rawSupplierNotes, setRawSupplierNotes] = useState<SupplierNote[]>([]);
  const [rawSalesQuotations, setRawSalesQuotations] = useState<SalesQuotation[]>([]);
  const [rawSalesOrders, setRawSalesOrders] = useState<SalesOrder[]>([]);
  const [rawSalesDeliveries, setRawSalesDeliveries] = useState<SalesDelivery[]>([]);
  const [rawCommercialSalesInvoices, setRawCommercialSalesInvoices] = useState<CommercialSalesInvoice[]>([]);
  const [rawSalesReturns, setRawSalesReturns] = useState<SalesReturn[]>([]);
  const [rawDocumentSequences, setRawDocumentSequences] = useState<DocumentSequence[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLogEntry[]>([]);
  const [usersList, setUsersList] = useState<UserProfile[]>([]);

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const clearToasts = useCallback(() => {
    setToasts([]);
  }, []);

  const notify = useCallback((kind: ToastKind, text: string, options?: ToastOptions) => {
    const id = `t_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    const cleanText = kind === 'error' ? extractErrorMessage(text, text) : text;
    const defaultDuration = kind === 'error' ? 6500 : kind === 'warning' ? 5500 : 4500;
    const durationMs = options?.durationMs ?? defaultDuration;
    setToasts((prev) => [
      ...prev.slice(-4),
      {
        id,
        kind,
        title: options?.title,
        text: cleanText,
        durationMs,
        createdAt: Date.now(),
      },
    ]);
  }, []);

  const hydrateFromLocalSnapshotOrSeed = useCallback(async (orgId = activeOrgId) => {
    const snap = await loadOfflineSnapshot(orgId);
    if (snap && (snap.currencies.length > 0 || snap.invoices.length > 0 || snap.farmers.length > 0)) {
      if (snap.companies && snap.companies.length > 0) setRawCompanies(snap.companies);
      if (snap.branches && snap.branches.length > 0) setRawBranches(snap.branches);
      if (snap.schemaMigrations) setSchemaMigrations(snap.schemaMigrations);
      setRawCurrencies(snap.currencies);
      setExchangeRateLogs(snap.exchangeRateLogs || []);
      setRawUnits(snap.measureUnits);
      setRawItems(snap.produceItems);
      setRawSupplierGroups(snap.supplierGroups);
      setRawCustomerGroups(snap.customerGroups);
      setRawAccountGroups(snap.accountGroups);
      setRawChartAccounts(snap.chartAccounts);
      setRawCashboxes(snap.cashboxes);
      setRawClosures(snap.cashboxClosures || []);
      setRawFarmers(snap.farmers);
      setRawCustomers(snap.customers);
      setRawBrokers(snap.brokers);
      setRawConsignments(snap.consignments);
      setRawMovements(snap.inventoryMovements || []);
      setRawInvoices(snap.invoices);
      setRawLoans(snap.loans);
      setRawSettlements(snap.settlements || []);
      setRawVouchers(snap.vouchers);
      setRawJournals(snap.journalEntries);
      if (snap.warehouses) setRawWarehouses(snap.warehouses);
      if (snap.warehouseLocations) setRawWarehouseLocations(snap.warehouseLocations);
      if (snap.productUnitConversions) setRawProductUnitConversions(snap.productUnitConversions);
      if (snap.inventoryCostLayers) setRawInventoryCostLayers(snap.inventoryCostLayers);
      if (snap.stockReservations) setRawStockReservations(snap.stockReservations);
      if (snap.stockTransfers) setRawStockTransfers(snap.stockTransfers);
      if (snap.stockCounts) setRawStockCounts(snap.stockCounts);
      if (snap.inventoryAdjustments) setRawInventoryAdjustments(snap.inventoryAdjustments);
      if (snap.ownershipConversions) setRawOwnershipConversions(snap.ownershipConversions);
      if (snap.purchaseRequests) setRawPurchaseRequests(snap.purchaseRequests);
      if (snap.purchaseOrders) setRawPurchaseOrders(snap.purchaseOrders);
      if (snap.goodsReceipts) setRawGoodsReceipts(snap.goodsReceipts);
      if (snap.purchaseInvoices) setRawPurchaseInvoices(snap.purchaseInvoices);
      if (snap.purchaseReturns) setRawPurchaseReturns(snap.purchaseReturns);
      if (snap.supplierNotes) setRawSupplierNotes(snap.supplierNotes);
      if (snap.salesQuotations) setRawSalesQuotations(snap.salesQuotations);
      if (snap.salesOrders) setRawSalesOrders(snap.salesOrders);
      if (snap.salesDeliveries) setRawSalesDeliveries(snap.salesDeliveries);
      if (snap.commercialSalesInvoices) setRawCommercialSalesInvoices(snap.commercialSalesInvoices);
      if (snap.salesReturns) setRawSalesReturns(snap.salesReturns);
      setLastSyncedAt(snap.savedAt);
      return true;
    }

    const seed = buildSeedData('offline_local');
    setRawCompanies([
      {
        id: ORG_ID,
        orgId: ORG_ID,
        code: 'COMP-01',
        name: 'وكالة أمانة المزارعين الرئيسية',
        taxNo: '3000112233',
        phone: '01-445566',
        address: 'المركز الرئيسي',
        defaultCurrencyCode: 'YER',
        enableInvoiceFees: false,
        defaultInvoiceFee: 100,
        showInvoiceLineDate: true,
        postWithdrawalsAsLumpSum: false,
        showCollectorsInCashboxes: false,
        mainCashboxAccountId: 'acc_1101',
        cashShortageAccountId: '',
        cashSurplusAccountId: '',
        invoiceExpenseRules: [],
        isActive: true,
        schemaVersion: 2,
        createdBy: 'offline_local',
      },
    ]);
    setRawBranches([
      {
        id: 'branch_main',
        orgId: ORG_ID,
        code: 'BR-01',
        name: 'الوكالة',
        city: 'صنعاء',
        warehouseName: 'المخزن الرئيسي - الوكالة',
        isMain: true,
        isActive: true,
        createdBy: 'offline_local',
      },
      {
        id: 'branch_central',
        orgId: ORG_ID,
        code: 'BR-02',
        name: 'فرع السوق المركزي',
        city: 'صنعاء',
        warehouseName: 'مخزن التبريد المركزي',
        isMain: false,
        isActive: true,
        createdBy: 'offline_local',
      },
    ]);
    setSchemaMigrations([]);
    setRawCurrencies(seed.currencies);
    setExchangeRateLogs([]);
    setRawUnits(seed.measureUnits);
    setRawItems(seed.produceItems);
    setRawSupplierGroups(seed.supplierGroups);
    setRawCustomerGroups(seed.customerGroups);
    setRawAccountGroups(seed.accountGroups);
    setRawChartAccounts(seed.chartAccounts);
    setRawCashboxes(seed.cashboxes);
    setRawClosures([]);
    setRawFarmers(seed.farmers);
    setRawCustomers(seed.customers);
    setRawBrokers(seed.brokers);
    setRawConsignments(seed.consignments);
    setRawMovements(seed.inventoryMovements);
    setRawInvoices(seed.invoices);
    setRawLoans(seed.loans);
    setRawSettlements([]);
    setRawVouchers(seed.vouchers);
    setRawJournals(seed.journalEntries);
    setRawWarehouses(seed.warehouses || []);
    setRawWarehouseLocations(seed.warehouseLocations || []);
    setRawProductUnitConversions(seed.productUnitConversions || []);
    setRawInventoryCostLayers(seed.inventoryCostLayers || []);
    setRawStockReservations([]);
    setRawStockTransfers([]);
    setRawStockCounts([]);
    setRawInventoryAdjustments([]);
    setRawOwnershipConversions([]);
    setRawPurchaseRequests([]);
    setRawPurchaseOrders([]);
    setRawGoodsReceipts([]);
    setRawPurchaseInvoices([]);
    setRawPurchaseReturns([]);
    setRawSupplierNotes([]);
    setRawSalesQuotations([]);
    setRawSalesOrders([]);
    setRawSalesDeliveries([]);
    setRawCommercialSalesInvoices([]);
    setRawSalesReturns([]);
    setRawDocumentSequences([]);
    setLastSyncedAt(null);
    return false;
  }, [activeOrgId]);

  const createLocalOfflineProfile = useCallback((targetOrgId = ORG_ID): UserProfile => ({
    uid: 'offline_local',
    displayName: 'مستخدم محلي (دون اتصال)',
    role: 'SALES_CLERK',
    status: 'active',
    branch: 'الوكالة',
    branchId: 'branch_main',
    orgId: targetOrgId,
    allowedOrgIds: [targetOrgId],
  }), []);

  const enterOfflineMode = useCallback(async () => {
    const targetOrg = activeOrgId || ORG_ID;
    const targetBranch = activeBranchId || 'branch_main';
    setAuthError(null);
    setOfflineSessionFlag(true);
    setIsOfflineSession(true);
    setActiveOrgIdState(targetOrg);
    setActiveTenantScope(targetOrg, targetBranch);
    const hadSnapshot = await hydrateFromLocalSnapshotOrSeed(targetOrg);
    setUserProfile(createLocalOfflineProfile(targetOrg));
    setDataLoading(false);
    setAuthReady(true);
    notify(
      'info',
      hadSnapshot
        ? 'تم الدخول بوضع العمل دون اتصال باستخدام آخر نسخة مخزنة محلياً.'
        : 'تم الدخول بوضع العمل دون اتصال بالبيانات الافتراضية المحلية. يمكنك حفظ المسودات ومزامنتها لاحقاً بعد تسجيل الدخول.'
    );
  }, [activeOrgId, activeBranchId, createLocalOfflineProfile, hydrateFromLocalSnapshotOrSeed, notify]);

  const exitOfflineMode = useCallback(() => {
    setOfflineSessionFlag(false);
    setIsOfflineSession(false);
    setUserProfile(null);
  }, []);

  useEffect(() => {
    setActiveTenantScope(activeOrgId, activeBranchId);
  }, [activeOrgId, activeBranchId]);

  useEffect(() => {
    if (userProfile) {
      setActiveActor({
        uid: userProfile.uid,
        name: userProfile.displayName || userProfile.email || userProfile.uid,
        email: userProfile.email,
      });
    } else {
      setActiveActor(null);
    }
  }, [userProfile]);

  useEffect(() => {
    void listOfflineDrafts(activeOrgId).then(setOfflineDrafts);
    setSyncHistory(listSyncHistory(activeOrgId));
  }, [activeOrgId]);

  useEffect(() => {
    let active = true;
    void testFirestoreConnection().then((reachable) => {
      if (active) {
        setIsOnline(reachable);
        setCloudReachable(reachable);
        setLastConnectionCheckAt(new Date().toISOString());
      }
    });

    const onOnline = () => {
      void testFirestoreConnection().then((reachable) => {
        if (!active) return;
        setIsOnline(reachable);
        if (reachable) {
          notify('info', 'تمت استعادة الاتصال بالإنترنت.');
        }
      });
    };
    const onOffline = () => {
      setIsOnline(false);
      notify('warning', 'انقطع الاتصال بالإنترنت. يعمل التطبيق حالياً على البيانات المخزنة محلياً مع حفظ المسودات للمزامنة.');
    };
    const onPwaOfflineReady = () => {
      notify('success', 'تم تجهيز التطبيق للعمل دون اتصال بالإنترنت بنجاح.');
    };
    const onPwaNeedRefresh = () => {
      notify('info', 'تم تحديث ملفات التطبيق في الخلفية لنسخة أحدث.');
    };
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    window.addEventListener('pwa:offline-ready', onPwaOfflineReady);
    window.addEventListener('pwa:need-refresh', onPwaNeedRefresh);
    return () => {
      active = false;
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
      window.removeEventListener('pwa:offline-ready', onPwaOfflineReady);
      window.removeEventListener('pwa:need-refresh', onPwaNeedRefresh);
    };
  }, [notify]);

  const formatAuthError = (err: unknown): string => {
    const code = (err as { code?: string })?.code || '';
    const msg = err instanceof Error ? err.message : String(err);
    if (code === 'auth/popup-blocked' || msg.includes('popup-blocked')) {
      return 'تم حظر النافذة المنبثقة لتسجيل الدخول من المتصفح. استخدم زر "تسجيل الدخول بإعادة التوجيه" أدناه أو اسمح بالنوافذ المنبثقة.';
    }
    if (code === 'auth/popup-closed-by-user' || msg.includes('popup-closed-by-user')) {
      return 'تم إغلاق نافذة اختيار حساب Google قبل إتمام التسجيل. يمكنك المحاولة مرة أخرى.';
    }
    if (code === 'auth/cancelled-popup-request') {
      return 'تم إلغاء طلب تسجيل الدخول السابق. يرجى المحاولة مرة أخرى.';
    }
    if (code === 'auth/unauthorized-domain') {
      return `النطاق الحالي (${window.location.hostname}) غير مصرح به في Firebase Auth، أو استخدم إعادة التوجيه.`;
    }
    if (code === 'auth/network-request-failed') {
      return 'تعذر الاتصال بخدمة المصادقة بسبب الشبكة. تحقق من الاتصال أو استخدم وضع العمل دون اتصال.';
    }
    return msg || 'تعذر تسجيل الدخول عبر Google';
  };

  useEffect(() => {
    getRedirectResult(auth).catch((err) => {
      const code = (err as { code?: string })?.code || '';
      if (code === 'auth/network-request-failed' && !navigator.onLine) {
        return;
      }
      const formatted = formatAuthError(err);
      setAuthError(formatted);
      notify('error', formatted);
    });

    const unsub = onAuthStateChanged(auth, async (fbUser) => {
      setUser(fbUser);
      if (fbUser) {
        setAuthError(null);
        setIsOfflineSession(false);
        setOfflineSessionFlag(false);
        const cachedProfile = loadCachedUserProfile(fbUser.uid);
        if (cachedProfile) {
          setUserProfile(cachedProfile);
        }

        if (typeof navigator !== 'undefined' && !navigator.onLine) {
          await hydrateFromLocalSnapshotOrSeed();
          if (!cachedProfile) {
            const offlineFallback: UserProfile = {
              uid: fbUser.uid,
              displayName: fbUser.displayName || fbUser.email?.split('@')[0] || 'مستخدم محلي',
              email: fbUser.email || '',
              role: fbUser.email?.toLowerCase() === 'ydsolutions95@gmail.com' ? 'SYSTEM_ADMIN' : 'READ_ONLY',
              status: 'active',
              branch: 'الوكالة الرئيسية',
              orgId: ORG_ID,
            };
            setUserProfile(offlineFallback);
          }
          setDataLoading(false);
          setAuthReady(true);
          return;
        }

        try {
          const profile = await syncUserProfileOnLogin({
            uid: fbUser.uid,
            displayName: fbUser.displayName,
            email: fbUser.email,
          });
          const localShortcuts = readLocalUserShortcuts(profile.uid);
          const mergedProfile: UserProfile = {
            ...profile,
            customShortcuts:
              profile.customShortcuts && profile.customShortcuts.length > 0
                ? profile.customShortcuts
                : localShortcuts,
          };
          saveCachedUserProfile(mergedProfile);
          setUserProfile(mergedProfile);
          setAuthReady(true);
          if (profile.role !== 'READ_ONLY' && profile.status === 'active') {
            const canBootstrapTenants =
              profile.role === 'SYSTEM_ADMIN' ||
              profile.role === 'AGENCY_MANAGER' ||
              profile.email?.toLowerCase() === 'ydsolutions95@gmail.com';
            if (canBootstrapTenants) {
              ensureDefaultCompanyAndBranches(ORG_ID).catch((err) => {
                if (!navigator.onLine) return;
                console.error('Error initializing company/branches:', err);
              });
            }
            ensureSeedDataInitialized()
              .then((seeded) => {
                if (seeded) {
                  notify('success', 'تم تهيئة وتحميل البيانات التجريبية في قاعدة البيانات بنجاح');
                }
              })
              .catch((err) => {
                if (!navigator.onLine) return;
                console.error('Error seeding demo data:', err);
                notify('error', err instanceof Error ? err.message : 'تعذر مزامنة البيانات التجريبية');
              });
          }
        } catch (err) {
          if (isOfflineOrNetworkError(err)) {
            setIsOnline(false);
            await hydrateFromLocalSnapshotOrSeed(activeOrgId);
            if (!cachedProfile) {
              const offlineFallback: UserProfile = {
                uid: fbUser.uid,
                displayName: fbUser.displayName || fbUser.email?.split('@')[0] || 'مستخدم محلي',
                email: fbUser.email || '',
                role: fbUser.email?.toLowerCase() === 'ydsolutions95@gmail.com' ? 'SYSTEM_ADMIN' : 'READ_ONLY',
                status: 'active',
                branch: 'الوكالة الرئيسية',
                orgId: activeOrgId,
              };
              setUserProfile(offlineFallback);
            }
            setDataLoading(false);
          } else if (!cachedProfile) {
            console.error('Error syncing profile:', err);
            notify('error', err instanceof Error ? err.message : 'تعذر مزامنة ملف المستخدم');
          }
          setAuthReady(true);
        }
      } else {
        if (getOfflineSessionFlag()) {
          let storedOrg = ORG_ID;
          try {
            if (typeof localStorage !== 'undefined') {
              storedOrg = localStorage.getItem(ACTIVE_ORG_STORAGE_KEY) || ORG_ID;
            }
          } catch {
            storedOrg = ORG_ID;
          }
          await hydrateFromLocalSnapshotOrSeed(storedOrg);
          setIsOfflineSession(true);
          setUserProfile(createLocalOfflineProfile(storedOrg));
          setDataLoading(false);
          setAuthReady(true);
        } else {
          setIsOfflineSession(false);
          setUserProfile(null);
          setDataLoading(false);
          setAuthReady(true);
        }
      }
    });
    return () => unsub();
  }, [createLocalOfflineProfile, hydrateFromLocalSnapshotOrSeed, notify]);

  // Keep activeOrgId within user's allowed companies
  useEffect(() => {
    if (!userProfile) return;
    const isBootstrapAdmin = user?.email?.toLowerCase() === 'ydsolutions95@gmail.com';
    const allowed = userProfile.allowedOrgIds && userProfile.allowedOrgIds.length > 0
      ? userProfile.allowedOrgIds
      : [userProfile.orgId || ORG_ID];
    if (!isBootstrapAdmin && !allowed.includes(activeOrgId)) {
      const fallbackOrg = allowed[0] || ORG_ID;
      setActiveOrgIdState(fallbackOrg);
      setActiveBranchIdState('');
    }
  }, [user, userProfile, activeOrgId]);

  // Repository Real-Time Listeners (strictly scoped by activeOrgId)
  useEffect(() => {
    if (!authReady || (!user && !isPostgresSession)) return;
    setDataLoading(true);
    const repo = getActiveRepository();
    const isBootstrapAdmin = user?.email?.toLowerCase() === 'ydsolutions95@gmail.com';
    const profileAllowedOrgs = Array.from(
      new Set(
        [userProfile?.orgId || ORG_ID, ...(userProfile?.allowedOrgIds || [])]
          .map((id) => String(id || '').trim())
          .filter(Boolean)
      )
    );
    const cleanActiveOrg = String(activeOrgId || '').trim() || ORG_ID;
    const scopedOrgId =
      isBootstrapAdmin || isPostgresSession || !userProfile || profileAllowedOrgs.includes(cleanActiveOrg)
        ? cleanActiveOrg
        : profileAllowedOrgs[0] || ORG_ID;

    const subscribeCol = <T extends object>(
      colName: CollectionName,
      setter: React.Dispatch<React.SetStateAction<T[]>>,
      onLoaded?: () => void
    ) => {
      return repo.subscribeByOrg<T>(colName, scopedOrgId, (docs) => {
        setter(docs);
        if (onLoaded) onLoaded();
      });
    };

    const allowedCompanyIds = Array.from(
      new Set(
        isBootstrapAdmin || isPostgresSession || !userProfile
          ? [...profileAllowedOrgs, scopedOrgId]
          : profileAllowedOrgs
      )
    )
      .filter(Boolean)
      .slice(0, 10);

    const unsubCompanies = repo.subscribeFiltered<Company>(
      'companies',
      [{ field: 'orgId', op: 'in', value: allowedCompanyIds.length > 0 ? allowedCompanyIds : [ORG_ID] }],
      (docs) => setRawCompanies(docs)
    );

    const canListUsers =
      userProfile?.role === 'SYSTEM_ADMIN' ||
      userProfile?.role === 'AGENCY_MANAGER' ||
      userProfile?.role === 'AUDITOR';
    const currentUid = user?.uid || userProfile?.uid || '';
    const usersFilter = canListUsers
      ? scopedOrgId === ORG_ID
        ? [{ field: 'orgId', op: '==' as const, value: ORG_ID }]
        : [{ field: 'allowedOrgIds', op: 'array-contains' as const, value: scopedOrgId }]
      : [{ field: 'uid', op: '==' as const, value: currentUid }];
    const unsubUsers = repo.subscribeFiltered<UserProfile>(
      'users',
      usersFilter,
      (docs) => setUsersList(docs),
      () => {
        if (userProfile) setUsersList([userProfile]);
      },
      'uid'
    );

    let invoicesLoaded = false;
    const loadingFallbackTimer = window.setTimeout(async () => {
      if (invoicesLoaded) return;
      const reachable = await testFirestoreConnection(2500);
      if (!reachable && !invoicesLoaded) {
        setIsOnline(false);
        await hydrateFromLocalSnapshotOrSeed(activeOrgId);
        setDataLoading(false);
      }
    }, 4500);

    const unsubs = [
      unsubCompanies,
      unsubUsers,
      subscribeCol<Branch>('branches', setRawBranches),
      subscribeCol<SchemaMigration>('schema_migrations', setSchemaMigrations),
      subscribeCol<Currency>('currencies', setRawCurrencies),
      subscribeCol<ExchangeRateLog>('exchange_rate_logs', setExchangeRateLogs),
      subscribeCol<MeasureUnit>('measure_units', setRawUnits),
      subscribeCol<ProduceItem>('produce_items', setRawItems),
      subscribeCol<SupplierGroup>('supplier_groups', setRawSupplierGroups),
      subscribeCol<CustomerGroup>('customer_groups', setRawCustomerGroups),
      subscribeCol<AccountGroup>('account_groups', setRawAccountGroups),
      subscribeCol<ChartAccount>('chart_accounts', setRawChartAccounts),
      subscribeCol<Cashbox>('cashboxes', setRawCashboxes),
      subscribeCol<CashboxClosure>('cashbox_closures', setRawClosures),
      subscribeCol<FarmerSupplier>('farmers', setRawFarmers),
      subscribeCol<CreditCustomer>('customers', setRawCustomers),
      subscribeCol<BrokerEmployee>('brokers', setRawBrokers),
      subscribeCol<ConsignmentReceipt>('consignments', setRawConsignments),
      subscribeCol<InventoryMovement>('inventory_movements', setRawMovements),
      subscribeCol<ConsignmentInvoice>('invoices', setRawInvoices, () => {
        invoicesLoaded = true;
        window.clearTimeout(loadingFallbackTimer);
        setDataLoading(false);
      }),
      subscribeCol<FarmerLoan>('loans', setRawLoans),
      subscribeCol<FarmerSettlement>('settlements', setRawSettlements),
      subscribeCol<Voucher>('vouchers', setRawVouchers),
      subscribeCol<JournalEntry>('journal_entries', setRawJournals),
      subscribeCol<RecurringTemplate>('recurring_templates', setRawRecurringTemplates),
      subscribeCol<Warehouse>('warehouses', setRawWarehouses),
      subscribeCol<WarehouseLocation>('warehouse_locations', setRawWarehouseLocations),
      subscribeCol<ProductUnitConversion>('product_unit_conversions', setRawProductUnitConversions),
      subscribeCol<InventoryCostLayer>('inventory_cost_layers', setRawInventoryCostLayers),
      subscribeCol<StockReservation>('stock_reservations', setRawStockReservations),
      subscribeCol<StockTransfer>('stock_transfers', setRawStockTransfers),
      subscribeCol<StockCount>('stock_counts', setRawStockCounts),
      subscribeCol<InventoryAdjustment>('inventory_adjustments', setRawInventoryAdjustments),
      subscribeCol<OwnershipConversion>('ownership_conversions', setRawOwnershipConversions),
      subscribeCol<PurchaseRequest>('purchase_requests', setRawPurchaseRequests),
      subscribeCol<PurchaseOrder>('purchase_orders', setRawPurchaseOrders),
      subscribeCol<GoodsReceipt>('goods_receipts', setRawGoodsReceipts),
      subscribeCol<PurchaseInvoice>('purchase_invoices', setRawPurchaseInvoices),
      subscribeCol<PurchaseReturn>('purchase_returns', setRawPurchaseReturns),
      subscribeCol<SupplierNote>('supplier_notes', setRawSupplierNotes),
      subscribeCol<SalesQuotation>('sales_quotations', setRawSalesQuotations),
      subscribeCol<SalesOrder>('sales_orders', setRawSalesOrders),
      subscribeCol<SalesDelivery>('sales_deliveries', setRawSalesDeliveries),
      subscribeCol<CommercialSalesInvoice>('commercial_sales_invoices', setRawCommercialSalesInvoices),
      subscribeCol<SalesReturn>('sales_returns', setRawSalesReturns),
      subscribeCol<DocumentSequence>('document_sequences', setRawDocumentSequences),
      subscribeCol<AuditLogEntry>('audit_logs', setAuditLogs),
    ];

    return () => {
      window.clearTimeout(loadingFallbackTimer);
      unsubs.forEach((u) => u());
    };
  }, [authReady, user, isPostgresSession, activeOrgId, userProfile?.orgId, userProfile?.allowedOrgIds, hydrateFromLocalSnapshotOrSeed]);

  // Persist complete ERP snapshot to IndexedDB scoped by activeOrgId
  useEffect(() => {
    if ((!user && !isPostgresSession) || isOfflineSession || dataLoading || !isOnline) return;
    if (rawCurrencies.length === 0 && rawChartAccounts.length === 0 && rawInvoices.length === 0) return;

    const timer = window.setTimeout(() => {
      const nowIso = new Date().toISOString();
      void saveOfflineSnapshot(
        {
          orgId: activeOrgId,
          savedAt: nowIso,
          sourceUid: user?.uid || userProfile?.uid || 'postgres_user',
          companies: rawCompanies,
          branches: rawBranches,
          schemaMigrations,
          currencies: rawCurrencies,
          exchangeRateLogs,
          measureUnits: rawUnits,
          produceItems: rawItems,
          supplierGroups: rawSupplierGroups,
          customerGroups: rawCustomerGroups,
          accountGroups: rawAccountGroups,
          chartAccounts: rawChartAccounts,
          cashboxes: rawCashboxes,
          cashboxClosures: rawClosures,
          farmers: rawFarmers,
          customers: rawCustomers,
          brokers: rawBrokers,
          consignments: rawConsignments,
          inventoryMovements: rawMovements,
          invoices: rawInvoices,
          loans: rawLoans,
          settlements: rawSettlements,
          vouchers: rawVouchers,
          journalEntries: rawJournals,
          warehouses: rawWarehouses,
          warehouseLocations: rawWarehouseLocations,
          productUnitConversions: rawProductUnitConversions,
          inventoryCostLayers: rawInventoryCostLayers,
          stockReservations: rawStockReservations,
          stockTransfers: rawStockTransfers,
          stockCounts: rawStockCounts,
          inventoryAdjustments: rawInventoryAdjustments,
          ownershipConversions: rawOwnershipConversions,
          purchaseRequests: rawPurchaseRequests,
          purchaseOrders: rawPurchaseOrders,
          goodsReceipts: rawGoodsReceipts,
          purchaseInvoices: rawPurchaseInvoices,
          purchaseReturns: rawPurchaseReturns,
          supplierNotes: rawSupplierNotes,
          salesQuotations: rawSalesQuotations,
          salesOrders: rawSalesOrders,
          salesDeliveries: rawSalesDeliveries,
          commercialSalesInvoices: rawCommercialSalesInvoices,
          salesReturns: rawSalesReturns,
        },
        activeOrgId
      ).then(() => setLastSyncedAt(nowIso));
    }, 1200);

    return () => window.clearTimeout(timer);
  }, [
    user,
    isPostgresSession,
    userProfile?.uid,
    activeOrgId,
    isOfflineSession,
    dataLoading,
    isOnline,
    rawCompanies,
    rawBranches,
    schemaMigrations,
    rawCurrencies,
    exchangeRateLogs,
    rawUnits,
    rawItems,
    rawSupplierGroups,
    rawCustomerGroups,
    rawAccountGroups,
    rawChartAccounts,
    rawCashboxes,
    rawClosures,
    rawFarmers,
    rawCustomers,
    rawBrokers,
    rawConsignments,
    rawMovements,
    rawInvoices,
    rawLoans,
    rawSettlements,
    rawVouchers,
    rawJournals,
  ]);

  const pushNavHistory = useCallback(
    (entry?: Partial<NavHistoryEntry>) => {
      const snapshot: NavHistoryEntry = {
        tab: entry?.tab ?? activeTab,
        label: entry?.label,
        currentInvoiceId:
          entry && 'currentInvoiceId' in entry ? entry.currentInvoiceId : currentInvoiceId,
        preselectedLedgerTarget:
          entry && 'preselectedLedgerTarget' in entry
            ? entry.preselectedLedgerTarget
            : preselectedLedgerTarget,
        preselectedVoucherDraft:
          entry && 'preselectedVoucherDraft' in entry
            ? entry.preselectedVoucherDraft
            : preselectedVoucherDraft,
        preselectedJournalDraft:
          entry && 'preselectedJournalDraft' in entry
            ? entry.preselectedJournalDraft
            : preselectedJournalDraft,
        onRestore: entry?.onRestore,
      };
      setNavHistory((prev) => [...prev.slice(-24), snapshot]);
    },
    [
      activeTab,
      currentInvoiceId,
      preselectedLedgerTarget,
      preselectedVoucherDraft,
      preselectedJournalDraft,
    ]
  );

  const navigateToTab = useCallback(
    (nextTab: AppTab) => {
      if (userProfile && !canAccessTab(userProfile, nextTab)) {
        notify('error', 'ليس لديك صلاحية الوصول إلى هذه الشاشة.');
        return;
      }
      if (nextTab !== activeTab) {
        pushNavHistory({ tab: activeTab });
      }
      setActiveTabState(nextTab);
    },
    [userProfile, activeTab, pushNavHistory, notify]
  );

  const setActiveTab = navigateToTab;

  const goBack = useCallback(() => {
    setNavHistory((prev) => {
      if (prev.length === 0) return prev;
      const last = prev[prev.length - 1];
      if (last.tab !== activeTab) {
        setActiveTabState(last.tab);
      }
      if ('currentInvoiceId' in last) {
        setCurrentInvoiceId(last.currentInvoiceId ?? null);
      }
      if ('preselectedLedgerTarget' in last) {
        setPreselectedLedgerTarget(last.preselectedLedgerTarget ?? null);
      }
      if ('preselectedVoucherDraft' in last) {
        setPreselectedVoucherDraft(last.preselectedVoucherDraft ?? null);
      }
      if ('preselectedJournalDraft' in last) {
        setPreselectedJournalDraft(last.preselectedJournalDraft ?? null);
      }
      if (last.onRestore) {
        window.setTimeout(() => {
          last.onRestore?.();
        }, 0);
      }
      return prev.slice(0, -1);
    });
  }, [activeTab]);

  useShortcutAction(
    useCallback(
      (action) => {
        if (action === 'nav:back') {
          goBack();
        }
      },
      [goBack]
    )
  );

  useErpKeyboardShortcuts({
    shortcutsOpen,
    setShortcutsOpen,
    navigateToTab,
  });

  const filterActive = <T extends { deletedAt?: string | null }>(arr: T[]) =>
    arr.filter((item) => !item.deletedAt);

  const companies = useMemo(
    () => filterActive(rawCompanies).sort((a, b) => a.code.localeCompare(b.code)),
    [rawCompanies]
  );

  const branches = useMemo(
    () => filterActive(rawBranches).sort((a, b) => a.code.localeCompare(b.code)),
    [rawBranches]
  );

  const permittedBranches = useMemo(
    () => getPermittedBranches(userProfile ?? undefined, branches),
    [userProfile, branches]
  );

  const activeCompany = useMemo(
    () => companies.find((c) => c.orgId === activeOrgId || c.id === activeOrgId) || companies[0] || null,
    [companies, activeOrgId]
  );

  const systemSettings = useMemo<SystemSettings>(() => {
    const base = resolveSystemSettings(activeCompany);
    const pendingSettingsDraft = offlineDrafts
      .filter((d) => d.entityType === 'company_settings')
      .slice()
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt))
      .pop();
    if (pendingSettingsDraft && pendingSettingsDraft.payload && typeof pendingSettingsDraft.payload === 'object') {
      return resolveSystemSettings(pendingSettingsDraft.payload as Partial<Company>);
    }
    return base;
  }, [activeCompany, offlineDrafts]);

  const activeBranch = useMemo(
    () => branches.find((b) => b.id === activeBranchId) || branches.find((b) => b.isMain) || branches[0] || null,
    [branches, activeBranchId]
  );

  useEffect(() => {
    if (branches.length === 0) return;
    if (!activeBranchId || !branches.some((b) => b.id === activeBranchId)) {
      const mainId = branches.find((b) => b.isMain)?.id || branches[0]?.id || '';
      if (mainId) {
        setActiveBranchIdState(mainId);
        setActiveTenantScope(activeOrgId, mainId);
        try {
          if (typeof localStorage !== 'undefined') localStorage.setItem(ACTIVE_BRANCH_STORAGE_KEY, mainId);
        } catch {
          // ignore
        }
      }
    }
  }, [branches, activeBranchId, activeOrgId]);

  const switchCompany = useCallback(
    (nextOrgId: string) => {
      if (!nextOrgId || nextOrgId === activeOrgId) return;
      setActiveTenantScope(nextOrgId, '');
      setActiveOrgIdState(nextOrgId);
      setActiveBranchIdState('');
      setCurrentInvoiceId(null);
      setPreselectedVoucherDraft(null);
      setPreselectedLedgerTarget(null);
      setPreselectedJournalDraft(null);
      try {
        if (typeof localStorage !== 'undefined') {
          localStorage.setItem(ACTIVE_ORG_STORAGE_KEY, nextOrgId);
          localStorage.removeItem(ACTIVE_BRANCH_STORAGE_KEY);
        }
      } catch {
        // ignore
      }
      const targetName = companies.find((c) => c.orgId === nextOrgId)?.name || nextOrgId;
      notify('info', `تم التبديل إلى بيئة الشركة المعزولة: ${targetName}`);
    },
    [activeOrgId, companies, notify]
  );

  const setActiveBranchId = useCallback(
    (branchId: string) => {
      setActiveBranchIdState(branchId);
      setActiveTenantScope(activeOrgId, branchId);
      try {
        if (typeof localStorage !== 'undefined') localStorage.setItem(ACTIVE_BRANCH_STORAGE_KEY, branchId);
      } catch {
        // ignore
      }
    },
    [activeOrgId]
  );

  const runMigrationsNow = useCallback(async () => {
    if (isOfflineSession || !isOnline) {
      notify('warning', 'تشغيل ترحيلات المخطط يتطلب الاتصال بالإنترنت وتسجيل الدخول.');
      return;
    }
    try {
      const res = await runPendingMigrations(activeOrgId);
      if (res.appliedVersions.length === 0) {
        notify('info', 'جميع ترحيلات قاعدة البيانات لهذه الشركة مطبقة ومحدّثة بالكامل.');
      } else {
        notify(
          'success',
          `تم تطبيق ${res.appliedVersions.length} ترحيل (v${res.appliedVersions.join(', v')}) وتحديث ${res.totalAffected} سجل.`
        );
      }
    } catch (err) {
      notify('error', extractErrorMessage(err, 'تعذر تنفيذ ترحيلات قاعدة البيانات'));
    }
  }, [activeOrgId, isOfflineSession, isOnline, notify]);

  const overlaySingleEntityDrafts = useCallback(
    <T extends { id: string }>(
      baseList: T[],
      predicate: (draft: OfflineDraftItem) => boolean
    ): T[] => {
      const matching = offlineDrafts
        .filter(predicate)
        .slice()
        .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
      if (matching.length === 0) return baseList;
      const map = new Map<string, T>();
      for (const item of baseList) {
        map.set(item.id, item);
      }
      for (const draft of matching) {
        const record = draft.payload as T | null;
        if (record && record.id) {
          map.set(record.id, record);
        }
      }
      return Array.from(map.values());
    },
    [offlineDrafts]
  );

  const currencies = useMemo(
    () =>
      filterActive(
        overlaySingleEntityDrafts(
          rawCurrencies,
          (d) => d.entityType === 'master' && d.collectionName === 'currencies'
        )
      ),
    [rawCurrencies, overlaySingleEntityDrafts]
  );
  const measureUnits = useMemo(
    () =>
      filterActive(
        overlaySingleEntityDrafts(
          rawUnits,
          (d) => d.entityType === 'master' && d.collectionName === 'measure_units'
        )
      ),
    [rawUnits, overlaySingleEntityDrafts]
  );
  const produceItems = useMemo(
    () =>
      filterActive(
        overlaySingleEntityDrafts(
          rawItems,
          (d) => d.entityType === 'master' && d.collectionName === 'produce_items'
        )
      ),
    [rawItems, overlaySingleEntityDrafts]
  );
  const supplierGroups = useMemo(
    () =>
      filterActive(
        overlaySingleEntityDrafts(
          rawSupplierGroups,
          (d) => d.entityType === 'master' && d.collectionName === 'supplier_groups'
        )
      ),
    [rawSupplierGroups, overlaySingleEntityDrafts]
  );
  const customerGroups = useMemo(
    () =>
      filterActive(
        overlaySingleEntityDrafts(
          rawCustomerGroups,
          (d) => d.entityType === 'master' && d.collectionName === 'customer_groups'
        )
      ),
    [rawCustomerGroups, overlaySingleEntityDrafts]
  );
  const accountGroups = useMemo(
    () =>
      filterActive(
        overlaySingleEntityDrafts(
          rawAccountGroups,
          (d) => d.entityType === 'master' && d.collectionName === 'account_groups'
        )
      ),
    [rawAccountGroups, overlaySingleEntityDrafts]
  );
  const chartAccounts = useMemo(
    () =>
      filterActive(
        overlaySingleEntityDrafts(
          rawChartAccounts,
          (d) => d.entityType === 'master' && d.collectionName === 'chart_accounts'
        )
      ).sort((a, b) => a.code.localeCompare(b.code)),
    [rawChartAccounts, overlaySingleEntityDrafts]
  );
  const cashboxes = useMemo(
    () =>
      filterActive(
        overlaySingleEntityDrafts(
          rawCashboxes,
          (d) => d.entityType === 'master' && d.collectionName === 'cashboxes'
        )
      ),
    [rawCashboxes, overlaySingleEntityDrafts]
  );
  const cashboxClosures = useMemo(
    () =>
      filterActive(
        overlaySingleEntityDrafts(rawClosures, (d) => d.entityType === 'cashbox_closure')
      ).sort((a, b) => b.date.localeCompare(a.date)),
    [rawClosures, overlaySingleEntityDrafts]
  );
  const farmers = useMemo(
    () =>
      filterActive(
        overlaySingleEntityDrafts(
          rawFarmers,
          (d) => d.entityType === 'master' && d.collectionName === 'farmers'
        )
      ),
    [rawFarmers, overlaySingleEntityDrafts]
  );
  const customers = useMemo(
    () =>
      filterActive(
        overlaySingleEntityDrafts(
          rawCustomers,
          (d) => d.entityType === 'master' && d.collectionName === 'customers'
        )
      ),
    [rawCustomers, overlaySingleEntityDrafts]
  );

  const creditBuyers = useMemo<CreditBuyerOption[]>(() => {
    const regularBuyers: CreditBuyerOption[] = customers.map((c) => ({
      ...c,
      sourceType: 'customer',
    }));
    const supplierBuyers: CreditBuyerOption[] = farmers
      .filter((f) => Boolean(f.isAlsoCustomer))
      .map((f) => ({
        id: f.id,
        code: f.code,
        name: f.name,
        groupId: f.groupId,
        phone: f.phone,
        openingBalance: 0,
        creditLimit: 0,
        isSubjectToFees: Boolean(f.isSubjectToFees),
        feeAmount: f.feeAmount ?? null,
        orgId: f.orgId,
        branchId: f.branchId,
        createdBy: f.createdBy,
        sourceType: 'supplier',
      }));
    return [...regularBuyers, ...supplierBuyers];
  }, [customers, farmers]);
  const brokers = useMemo(
    () =>
      filterActive(
        overlaySingleEntityDrafts(
          rawBrokers,
          (d) => d.entityType === 'master' && d.collectionName === 'brokers'
        )
      ),
    [rawBrokers, overlaySingleEntityDrafts]
  );
  const consignments = useMemo(
    () =>
      filterActive(
        overlaySingleEntityDrafts(rawConsignments, (d) => d.entityType === 'consignment')
      ).sort((a, b) => b.date.localeCompare(a.date)),
    [rawConsignments, overlaySingleEntityDrafts]
  );
  const inventoryMovements = useMemo(() => {
    const invDrafts = offlineDrafts
      .filter((d) => d.entityType === 'inventory')
      .slice()
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
    if (invDrafts.length === 0) {
      return filterActive(rawMovements).sort((a, b) => b.date.localeCompare(a.date));
    }
    const map = new Map<string, InventoryMovement>();
    for (const m of rawMovements) {
      map.set(m.id, m);
    }
    for (const draft of invDrafts) {
      const items = Array.isArray(draft.payload)
        ? (draft.payload as InventoryMovement[])
        : [draft.payload as InventoryMovement];
      for (const m of items) {
        if (m && m.id) {
          map.set(m.id, m);
        }
      }
    }
    return filterActive(Array.from(map.values())).sort((a, b) => b.date.localeCompare(a.date));
  }, [rawMovements, offlineDrafts]);
  const invoices = useMemo(
    () =>
      filterActive(
        overlaySingleEntityDrafts(rawInvoices, (d) => d.entityType === 'invoice')
      ).sort((a, b) => a.refNo.localeCompare(b.refNo)),
    [rawInvoices, overlaySingleEntityDrafts]
  );
  const loans = useMemo(
    () =>
      filterActive(
        overlaySingleEntityDrafts(rawLoans, (d) => d.entityType === 'loan')
      ).sort((a, b) => b.date.localeCompare(a.date)),
    [rawLoans, overlaySingleEntityDrafts]
  );
  const settlements = useMemo(
    () => filterActive(rawSettlements).sort((a, b) => b.date.localeCompare(a.date)),
    [rawSettlements]
  );
  const vouchers = useMemo(() => {
    const voucherDrafts = offlineDrafts
      .filter((d) => d.entityType === 'voucher')
      .slice()
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
    if (voucherDrafts.length === 0) {
      return filterActive(rawVouchers).sort((a, b) => b.date.localeCompare(a.date));
    }
    const map = new Map<string, Voucher>();
    for (const v of rawVouchers) {
      map.set(v.id, v);
    }
    for (const draft of voucherDrafts) {
      const lines = Array.isArray(draft.payload) ? (draft.payload as Voucher[]) : [];
      for (const line of lines) {
        if (line && line.id) {
          map.set(line.id, line);
        }
      }
    }
    return filterActive(Array.from(map.values())).sort((a, b) => b.date.localeCompare(a.date));
  }, [rawVouchers, offlineDrafts]);
  const journalEntries = useMemo(
    () =>
      filterActive(
        overlaySingleEntityDrafts(rawJournals, (d) => d.entityType === 'journal')
      ).sort((a, b) => b.date.localeCompare(a.date)),
    [rawJournals, overlaySingleEntityDrafts]
  );
  const recurringTemplates = useMemo(
    () =>
      filterActive(rawRecurringTemplates).sort((a, b) =>
        a.nextRunDate.localeCompare(b.nextRunDate)
      ),
    [rawRecurringTemplates]
  );

  const warehouses = useMemo(
    () =>
      filterActive(
        overlaySingleEntityDrafts(
          rawWarehouses,
          (d) => d.entityType === 'master' && d.collectionName === 'warehouses'
        )
      ).sort((a, b) => a.code.localeCompare(b.code)),
    [rawWarehouses, overlaySingleEntityDrafts]
  );
  const warehouseLocations = useMemo(
    () =>
      filterActive(
        overlaySingleEntityDrafts(
          rawWarehouseLocations,
          (d) => d.entityType === 'master' && d.collectionName === 'warehouse_locations'
        )
      ).sort((a, b) => a.code.localeCompare(b.code)),
    [rawWarehouseLocations, overlaySingleEntityDrafts]
  );
  const productUnitConversions = useMemo(
    () =>
      filterActive(
        overlaySingleEntityDrafts(
          rawProductUnitConversions,
          (d) => d.entityType === 'master' && d.collectionName === 'product_unit_conversions'
        )
      ),
    [rawProductUnitConversions, overlaySingleEntityDrafts]
  );
  const inventoryCostLayers = useMemo(
    () => filterActive(rawInventoryCostLayers).sort((a, b) => a.date.localeCompare(b.date)),
    [rawInventoryCostLayers]
  );
  const stockReservations = useMemo(
    () => filterActive(rawStockReservations).sort((a, b) => b.date.localeCompare(a.date)),
    [rawStockReservations]
  );
  const stockTransfers = useMemo(
    () => filterActive(rawStockTransfers).sort((a, b) => b.date.localeCompare(a.date)),
    [rawStockTransfers]
  );
  const stockCounts = useMemo(
    () => filterActive(rawStockCounts).sort((a, b) => b.date.localeCompare(a.date)),
    [rawStockCounts]
  );
  const inventoryAdjustments = useMemo(
    () => filterActive(rawInventoryAdjustments).sort((a, b) => b.date.localeCompare(a.date)),
    [rawInventoryAdjustments]
  );
  const ownershipConversions = useMemo(
    () => filterActive(rawOwnershipConversions).sort((a, b) => b.date.localeCompare(a.date)),
    [rawOwnershipConversions]
  );
  const purchaseRequests = useMemo(
    () => filterActive(rawPurchaseRequests).sort((a, b) => b.date.localeCompare(a.date)),
    [rawPurchaseRequests]
  );
  const purchaseOrders = useMemo(
    () => filterActive(rawPurchaseOrders).sort((a, b) => b.date.localeCompare(a.date)),
    [rawPurchaseOrders]
  );
  const goodsReceipts = useMemo(
    () => filterActive(rawGoodsReceipts).sort((a, b) => b.date.localeCompare(a.date)),
    [rawGoodsReceipts]
  );
  const purchaseInvoices = useMemo(
    () =>
      filterActive(
        overlaySingleEntityDrafts(rawPurchaseInvoices, (d) => d.entityType === 'purchase_invoice')
      ).sort((a, b) => b.date.localeCompare(a.date)),
    [rawPurchaseInvoices, overlaySingleEntityDrafts]
  );
  const purchaseReturns = useMemo(
    () => filterActive(rawPurchaseReturns).sort((a, b) => b.date.localeCompare(a.date)),
    [rawPurchaseReturns]
  );
  const supplierNotes = useMemo(
    () => filterActive(rawSupplierNotes).sort((a, b) => b.date.localeCompare(a.date)),
    [rawSupplierNotes]
  );
  const salesQuotations = useMemo(
    () => filterActive(rawSalesQuotations).sort((a, b) => b.date.localeCompare(a.date)),
    [rawSalesQuotations]
  );
  const salesOrders = useMemo(
    () => filterActive(rawSalesOrders).sort((a, b) => b.date.localeCompare(a.date)),
    [rawSalesOrders]
  );
  const salesDeliveries = useMemo(
    () => filterActive(rawSalesDeliveries).sort((a, b) => b.date.localeCompare(a.date)),
    [rawSalesDeliveries]
  );
  const commercialSalesInvoices = useMemo(
    () =>
      filterActive(
        overlaySingleEntityDrafts(
          rawCommercialSalesInvoices,
          (d) => d.entityType === 'commercial_sales_invoice'
        )
      ).sort((a, b) => b.date.localeCompare(a.date)),
    [rawCommercialSalesInvoices, overlaySingleEntityDrafts]
  );
  const salesReturns = useMemo(
    () => filterActive(rawSalesReturns).sort((a, b) => b.date.localeCompare(a.date)),
    [rawSalesReturns]
  );
  const documentSequences = useMemo(
    () => filterActive(rawDocumentSequences),
    [rawDocumentSequences]
  );

  const warehouseStockPositions = useMemo(
    () =>
      computeWarehouseStockPositions({
        movements: inventoryMovements,
        reservations: stockReservations,
        warehouses,
        produceItems,
        costLayers: inventoryCostLayers,
      }),
    [inventoryMovements, stockReservations, warehouses, produceItems, inventoryCostLayers]
  );

  // Set default currentInvoiceId once invoices arrive
  useEffect(() => {
    if (!currentInvoiceId && invoices.length > 0) {
      setCurrentInvoiceId(invoices[invoices.length - 1].id);
    }
  }, [invoices, currentInvoiceId]);

  const allDeletedRecords = useMemo(() => {
    const collect = (colName: string, list: Record<string, unknown>[], getLabel: (r: Record<string, unknown>) => string) =>
      list
        .filter((r) => Boolean(r.deletedAt))
        .map((r) => ({
          collectionName: colName,
          id: String(r.id),
          label: getLabel(r),
          deletedAt: String(r.deletedAt || ''),
          deletionReason: String(r.deletionReason || 'بدون سبب محدد'),
          raw: r,
        }));

    return [
      ...collect('invoices', rawInvoices as unknown as Record<string, unknown>[], (r) => `فاتورة أمانة #${r.refNo} - ${r.farmerName}`),
      ...collect('consignments', rawConsignments as unknown as Record<string, unknown>[], (r) => `استلام أمانة #${r.receiptNo} - ${r.farmerName}`),
      ...collect('purchase_invoices', rawPurchaseInvoices as unknown as Record<string, unknown>[], (r) => `فاتورة شراء #${r.invoiceNo} - ${r.supplierName}`),
      ...collect('commercial_sales_invoices', rawCommercialSalesInvoices as unknown as Record<string, unknown>[], (r) => `فاتورة بيع تجاري #${r.invoiceNo} - ${r.customerName}`),
      ...collect('purchase_orders', rawPurchaseOrders as unknown as Record<string, unknown>[], (r) => `أمر شراء #${r.orderNo}`),
      ...collect('sales_orders', rawSalesOrders as unknown as Record<string, unknown>[], (r) => `أمر بيع #${r.orderNo}`),
      ...collect('vouchers', rawVouchers as unknown as Record<string, unknown>[], (r) => `سند #${r.voucherNo} - ${r.partyName}`),
      ...collect('loans', rawLoans as unknown as Record<string, unknown>[], (r) => `قرض #${r.loanNo} - ${r.farmerName}`),
      ...collect('journal_entries', rawJournals as unknown as Record<string, unknown>[], (r) => `قيد #${r.entryNo}`),
      ...collect('farmers', rawFarmers as unknown as Record<string, unknown>[], (r) => `مزارع/مورد: ${r.name}`),
      ...collect('customers', rawCustomers as unknown as Record<string, unknown>[], (r) => `عميل: ${r.name}`),
      ...collect('brokers', rawBrokers as unknown as Record<string, unknown>[], (r) => `دلال/موظف: ${r.name}`),
      ...collect('warehouses', rawWarehouses as unknown as Record<string, unknown>[], (r) => `مستودع: ${r.name}`),
      ...collect('produce_items', rawItems as unknown as Record<string, unknown>[], (r) => `صنف: ${r.name}`),
      ...collect('measure_units', rawUnits as unknown as Record<string, unknown>[], (r) => `وحدة: ${r.name}`),
      ...collect('currencies', rawCurrencies as unknown as Record<string, unknown>[], (r) => `عملة: ${r.name}`),
    ];
  }, [
    rawInvoices,
    rawConsignments,
    rawPurchaseInvoices,
    rawCommercialSalesInvoices,
    rawPurchaseOrders,
    rawSalesOrders,
    rawVouchers,
    rawLoans,
    rawJournals,
    rawFarmers,
    rawCustomers,
    rawBrokers,
    rawWarehouses,
    rawItems,
    rawUnits,
    rawCurrencies,
  ]);

  const can = useCallback(
    (action: PermissionAction) => hasPermission(userProfile ?? undefined, action),
    [userProfile]
  );

  const canDomain = useCallback(
    (perm: DomainPermission) => hasDomainPermission(userProfile ?? undefined, perm),
    [userProfile]
  );

  const clearAuthError = useCallback(() => setAuthError(null), []);

  const signInWithGoogle = useCallback(async () => {
    setAuthError(null);
    try {
      await signInWithPopup(auth, googleAuthProvider);
    } catch (err) {
      const formatted = formatAuthError(err);
      setAuthError(formatted);
      notify('error', formatted);
    }
  }, [notify]);

  const signInWithGoogleRedirect = useCallback(async () => {
    setAuthError(null);
    try {
      await signInWithRedirect(auth, googleAuthProvider);
    } catch (err) {
      const formatted = formatAuthError(err);
      setAuthError(formatted);
      notify('error', formatted);
    }
  }, [notify]);

  const switchGoogleAccount = useCallback(async () => {
    setAuthError(null);
    try {
      await signOut(auth);
      await signInWithPopup(auth, googleAuthProvider);
    } catch (err) {
      const formatted = formatAuthError(err);
      setAuthError(formatted);
      notify('error', formatted);
    }
  }, [notify]);

  const activatePostgresSession = useCallback(
    async (token: string, principal: {
      uid: string;
      email?: string;
      displayName?: string;
      orgId: string;
      allowedOrgIds?: string[];
      branch?: string;
      branchId?: string;
      role: UserProfile['role'];
      status: UserProfile['status'];
    }) => {
      setAuthError(null);
      setOfflineSessionFlag(false);
      setIsOfflineSession(false);
      setApiAuthToken(token);
      setActiveRepository(apiErpRepository);
      const targetOrg = principal.orgId || ORG_ID;
      setActiveOrgIdState(targetOrg);
      setActiveTenantScope(targetOrg, principal.branchId || '');
      const localShortcuts = readLocalUserShortcuts(principal.uid);
      const profile: UserProfile = {
        uid: principal.uid,
        displayName: principal.displayName || principal.email || 'مستخدم PostgreSQL',
        email: principal.email,
        role: principal.role,
        status: principal.status || 'active',
        branch: principal.branch || 'المركز الرئيسي',
        branchId: principal.branchId,
        orgId: targetOrg,
        allowedOrgIds: principal.allowedOrgIds?.length ? principal.allowedOrgIds : [targetOrg],
        customShortcuts: localShortcuts,
      };
      setUserProfile(profile);
      setIsPostgresSession(true);
      setIsOnline(true);
      setAuthReady(true);

      if (profile.role === 'SYSTEM_ADMIN' || profile.role === 'AGENCY_MANAGER') {
        ensureDefaultCompanyAndBranches(targetOrg).catch(() => {});
      }
      ensureSeedDataInitialized().catch(() => {});
    },
    []
  );

  const signInWithPostgres = useCallback(
    async (input: { email?: string; password?: string; bootPasscode?: string; orgId?: string }) => {
      setAuthError(null);
      const res = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(input),
      });
      const payload = (await res.json()) as {
        error?: string;
        token?: string;
        principal?: {
          uid: string;
          email?: string;
          displayName?: string;
          orgId: string;
          allowedOrgIds?: string[];
          branch?: string;
          branchId?: string;
          role: UserProfile['role'];
          status: UserProfile['status'];
        };
      };
      if (!res.ok || !payload.token || !payload.principal) {
        const msg = payload.error || 'تعذر تسجيل الدخول عبر PostgreSQL.';
        setAuthError(msg);
        throw new Error(msg);
      }
      await activatePostgresSession(payload.token, payload.principal);
      notify('success', `تم تسجيل الدخول عبر PostgreSQL (${payload.principal.displayName || payload.principal.email || payload.principal.uid}).`);
    },
    [activatePostgresSession, notify]
  );

  const bootstrapPostgresAdmin = useCallback(
    async (input: { displayName: string; email: string; password: string; orgId?: string }) => {
      setAuthError(null);
      const res = await fetch('/api/auth/bootstrap-admin', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(input),
      });
      const payload = (await res.json()) as {
        error?: string;
        token?: string;
        principal?: {
          uid: string;
          email?: string;
          displayName?: string;
          orgId: string;
          allowedOrgIds?: string[];
          branch?: string;
          branchId?: string;
          role: UserProfile['role'];
          status: UserProfile['status'];
        };
      };
      if (!res.ok || !payload.token || !payload.principal) {
        const msg = payload.error || 'تعذر إنشاء حساب المدير الرئيسي في PostgreSQL.';
        setAuthError(msg);
        throw new Error(msg);
      }
      await activatePostgresSession(payload.token, payload.principal);
      notify('success', 'تم إنشاء حساب المدير الرئيسي وتسجيل الدخول في PostgreSQL بنجاح.');
    },
    [activatePostgresSession, notify]
  );

  const updateUserCustomShortcuts = useCallback(
    async (tabs: AppTab[]) => {
      const clean = Array.from(new Set(tabs.filter(Boolean))).slice(0, 24);
      const uid = userProfile?.uid || '';
      if (uid) {
        writeLocalUserShortcuts(uid, clean);
      }
      setUserProfile((prev) => (prev ? { ...prev, customShortcuts: clean } : prev));
      if (
        uid &&
        uid !== 'offline_local' &&
        uid !== 'admin_boot' &&
        isOnline &&
        !isOfflineSession
      ) {
        try {
          await saveUserCustomShortcuts(uid, clean);
        } catch {
          // Local cache already updated for immediate per-user persistence
        }
      }
    },
    [userProfile?.uid, isOnline, isOfflineSession]
  );

  const logout = useCallback(async () => {
    if (isPostgresSession) {
      setApiAuthToken(null);
      setActiveRepository(firestoreErpRepository);
      setIsPostgresSession(false);
      setUserProfile(null);
      setDataLoading(false);
      return;
    }
    if (isOfflineSession) {
      exitOfflineMode();
      return;
    }
    if (auth.currentUser?.uid) {
      clearCachedUserProfile(auth.currentUser.uid);
    }
    await signOut(auth);
  }, [exitOfflineMode, isOfflineSession, isPostgresSession]);

  const openInvoiceById = useCallback(
    (id: string) => {
      pushNavHistory({ tab: activeTab });
      setCurrentInvoiceId(id);
      setIsEditingInvoice(false);
      setActiveTabState('invoices');
    },
    [activeTab, pushNavHistory]
  );

  const openLedgerForParty = useCallback(
    (partyType: 'supplier' | 'customer' | 'broker' | 'account', partyId: string) => {
      const dates: string[] = [];
      const brokerObj = partyType === 'broker' ? brokers.find((b) => b.id === partyId) : undefined;
      for (const inv of invoices) {
        if (inv.deletedAt || !inv.isPosted || inv.status !== 'posted') continue;
        if (partyType === 'supplier' && inv.farmerId === partyId) {
          dates.push(inv.date);
        } else if (partyType === 'customer') {
          for (const line of inv.creditLines) {
            if (line.customerId === partyId) {
              dates.push(line.date || inv.date);
            }
          }
        } else if (partyType === 'broker' && brokerObj) {
          for (const line of inv.cashLines) {
            if (line.brokerName === brokerObj.name) dates.push(line.date || inv.date);
          }
          if (inv.brokerName === brokerObj.name) {
            dates.push(inv.date);
          }
        }
      }
      for (const v of vouchers) {
        if (v.deletedAt || !v.isPosted || v.status !== 'posted') continue;
        if (v.partyType === partyType && v.partyId === partyId) {
          dates.push(v.date);
        } else if (partyType === 'broker' && v.cashboxId === `collector_${partyId}`) {
          dates.push(v.date);
        } else if (partyType === 'account') {
          const cb = cashboxes.find((c) => c.id === v.cashboxId);
          if (cb?.chartAccountId === partyId) {
            dates.push(v.date);
          }
        }
      }
      if (partyType === 'supplier') {
        for (const l of loans) {
          if (!l.deletedAt && l.isPosted && l.status === 'posted' && l.farmerId === partyId) {
            dates.push(l.date);
          }
        }
        for (const s of settlements) {
          if (!s.deletedAt && s.isPosted && s.status === 'posted' && s.farmerId === partyId) {
            dates.push(s.date);
          }
        }
      }
      for (const je of journalEntries) {
        if (je.deletedAt || !je.isPosted || je.status !== 'posted') continue;
        for (const line of je.lines) {
          if (
            (partyType === 'account' && line.accountId === partyId) ||
            (line.partyType === partyType && line.partyId === partyId)
          ) {
            dates.push(je.date);
          }
        }
      }
      const { fromDate, toDate } = computePartyLastMovementWindow(dates);
      pushNavHistory({ tab: activeTab });
      setPreselectedLedgerTarget({ partyType, partyId, fromDate, toDate });
      setActiveTabState('ledger');
    },
    [invoices, vouchers, loans, settlements, journalEntries, brokers, cashboxes, activeTab, pushNavHistory]
  );

  const openVoucherForParty = useCallback(
    (draft: VoucherDraftTarget) => {
      pushNavHistory({ tab: activeTab });
      setPreselectedVoucherDraft(draft);
      setActiveTabState('vouchers');
    },
    [activeTab, pushNavHistory]
  );

  const openJournalEntryForEdit = useCallback(
    (entry: JournalEntry) => {
      pushNavHistory({ tab: activeTab });
      setPreselectedJournalDraft(entry);
      setActiveTabState('journal-entries');
    },
    [activeTab, pushNavHistory]
  );

  const queueOfflineDraft = useCallback(
    async (item: OfflineDraftItem) => {
      const targetOrgId = item.orgId || activeOrgId || ORG_ID;
      const stampRecordScope = (rec: unknown): unknown => {
        if (rec && typeof rec === 'object' && !Array.isArray(rec)) {
          const obj = rec as Record<string, unknown>;
          return {
            ...obj,
            orgId: targetOrgId,
            branchId: obj.branchId || activeBranchId || undefined,
          };
        }
        return rec;
      };
      const normalizedPayload = Array.isArray(item.payload)
        ? item.payload.map(stampRecordScope)
        : stampRecordScope(item.payload);

      await saveOfflineDraft({
        ...item,
        orgId: targetOrgId,
        payload: normalizedPayload,
      });
      const all = await listOfflineDrafts(targetOrgId);
      setOfflineDrafts(all);
    },
    [activeOrgId, activeBranchId]
  );

  const saveWithOfflineFallback = useCallback(
    async <T,>({
      onlineAction,
      offlineDraft,
      timeoutMs = 8000,
    }: {
      onlineAction: () => Promise<T>;
      offlineDraft: OfflineDraftItem;
      timeoutMs?: number;
    }): Promise<{ savedOffline: boolean; result?: T }> => {
      if (!isOnline || isOfflineSession) {
        await queueOfflineDraft(offlineDraft);
        return { savedOffline: true };
      }
      let timerId: number | undefined;
      try {
        const result = await Promise.race([
          onlineAction(),
          new Promise<never>((_, reject) => {
            timerId = window.setTimeout(() => {
              reject(new Error('NETWORK_TIMEOUT_OFFLINE'));
            }, timeoutMs);
          }),
        ]);
        if (timerId !== undefined) window.clearTimeout(timerId);
        return { savedOffline: false, result };
      } catch (err) {
        if (timerId !== undefined) window.clearTimeout(timerId);
        if (isOfflineOrNetworkError(err)) {
          setIsOnline(false);
          await queueOfflineDraft(offlineDraft);
          return { savedOffline: true };
        }
        throw err;
      }
    },
    [isOnline, isOfflineSession, queueOfflineDraft]
  );

  const dismissOfflineDraft = useCallback(
    async (key: string) => {
      const target = offlineDrafts.find((d) => d.idempotencyKey === key);
      await removeOfflineDraft(key);
      const all = await listOfflineDrafts(activeOrgId);
      setOfflineDrafts(all);
      if (target) {
        setSyncHistory(
          appendSyncHistory({
            orgId: activeOrgId,
            action: 'queue_clear',
            status: 'success',
            syncedCount: 0,
            failedCount: 0,
            summary: `حذف مسودة محلية: ${target.title}`,
          })
        );
      }
    },
    [activeOrgId, offlineDrafts]
  );

  const executeDraftSyncBatch = useCallback(
    async (targets: OfflineDraftItem[], actionType: SyncHistoryEntry['action']) => {
      if (syncingOfflineRef.current) return;
      if (targets.length === 0) return;
      const startedAt = Date.now();

      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        setIsOnline(false);
        setCloudReachable(false);
        setLastConnectionCheckAt(new Date().toISOString());
        notify('warning', 'لا يوجد اتصال بالإنترنت حالياً. ستتم المزامنة فور عودة الشبكة.');
        return;
      }
      if (!auth.currentUser && !getApiAuthToken()) {
        notify('warning', 'يرجى تسجيل الدخول أولاً لمزامنة المسودات مع السحابة.');
        return;
      }
      const reachable = await testFirestoreConnection(3500);
      setCloudReachable(reachable);
      setLastConnectionCheckAt(new Date().toISOString());
      if (!reachable) {
        setIsOnline(false);
        setSyncHistory(
          appendSyncHistory({
            orgId: activeOrgId,
            action: actionType,
            status: 'error',
            syncedCount: 0,
            failedCount: targets.length,
            durationMs: Date.now() - startedAt,
            summary: 'تعذر الوصول إلى خادم Firestore أثناء محاولة المزامنة',
          })
        );
        notify('warning', 'لا يوجد اتصال فعلي بالإنترنت حالياً. ستتم المزامنة فور عودة الشبكة.');
        return;
      }
      setIsOnline(true);

      syncingOfflineRef.current = true;
      setIsSyncingOffline(true);
      let syncedCount = 0;
      let failedCount = 0;
      const failureDetails: string[] = [];

      // Sync oldest first so master records created offline arrive before dependent transactions
      const orderedTargets = targets.slice().sort((a, b) => {
        const order = (t: OfflineDraftItem['entityType']) => (t === 'master' ? 0 : 1);
        const diff = order(a.entityType) - order(b.entityType);
        return diff !== 0 ? diff : a.createdAt.localeCompare(b.createdAt);
      });

      try {
        for (const item of orderedTargets) {
          await updateOfflineDraftStatus(item.idempotencyKey, 'syncing');
          setOfflineDrafts(await listOfflineDrafts(activeOrgId));
          try {
            if (item.entityType === 'invoice') {
              await saveInvoiceDraft(item.payload as ConsignmentInvoice, item.isNew ?? true);
            } else if (item.entityType === 'consignment') {
              await saveConsignment(item.payload as ConsignmentReceipt, item.isNew ?? true);
            } else if (item.entityType === 'voucher') {
              await saveVoucherBatch(item.payload as Voucher[], false);
            } else if (item.entityType === 'journal') {
              await saveJournalEntry(item.payload as JournalEntry, false);
            } else if (item.entityType === 'loan') {
              await createAndPostLoan(item.payload as FarmerLoan, false);
            } else if (item.entityType === 'inventory') {
              const movs = Array.isArray(item.payload)
                ? (item.payload as InventoryMovement[])
                : [item.payload as InventoryMovement];
              for (const mov of movs) {
                await saveInventoryMovement(mov);
              }
            } else if (item.entityType === 'cashbox_closure') {
              await saveCashboxClosure(item.payload as CashboxClosure);
            } else if (item.entityType === 'company_settings') {
              await saveCompanySettings(item.payload as SystemSettings, item.orgId || activeOrgId);
            } else if (item.entityType === 'purchase_invoice') {
              await savePurchaseInvoice(item.payload as PurchaseInvoice, item.isNew ?? true);
            } else if (item.entityType === 'commercial_sales_invoice') {
              await saveCommercialSalesInvoice(
                item.payload as CommercialSalesInvoice,
                item.isNew ?? true
              );
            } else if (item.entityType === 'master' && item.collectionName === 'currencies') {
              const cur = item.payload as Currency;
              const prev = rawCurrencies.find((c) => c.id === cur.id);
              await saveCurrencyWithHistory(cur, prev ? prev.exchangeRate : null, rawCurrencies);
            } else if (item.entityType === 'master' && item.collectionName) {
              await saveMasterRecord(
                item.collectionName,
                item.payload as { id: string; name: string },
                item.isNew ?? true
              );
            }
            await removeOfflineDraft(item.idempotencyKey);
            syncedCount++;
          } catch (err) {
            failedCount++;
            const errMsg = extractErrorMessage(err, 'تعذر مزامنة المسودة');
            failureDetails.push(`${item.title}: ${errMsg}`);
            await updateOfflineDraftStatus(item.idempotencyKey, 'failed', errMsg);
          }
        }
        setOfflineDrafts(await listOfflineDrafts(activeOrgId));

        const durationMs = Date.now() - startedAt;
        const status: SyncHistoryEntry['status'] =
          failedCount === 0 ? 'success' : syncedCount > 0 ? 'partial' : 'error';
        const summary =
          actionType === 'sync_single' && orderedTargets.length === 1
            ? failedCount === 0
              ? `تمت مزامنة: ${orderedTargets[0].title}`
              : `تعذرت مزامنة: ${orderedTargets[0].title}`
            : failedCount === 0
              ? `مزامنة ناجحة لعدد ${syncedCount} مسودة محلية`
              : syncedCount > 0
                ? `مزامنة جزئية: نجحت ${syncedCount} وتعثرت ${failedCount}`
                : `تعذرت مزامنة ${failedCount} مسودة محلية`;

        setSyncHistory(
          appendSyncHistory({
            orgId: activeOrgId,
            action: actionType,
            status,
            syncedCount,
            failedCount,
            durationMs,
            summary,
            details: failureDetails.length > 0 ? failureDetails.slice(0, 3).join(' | ') : undefined,
          })
        );

        if (syncedCount > 0 && failedCount === 0) {
          notify('success', `تمت مزامنة ${syncedCount} مسودة محلية مع قاعدة البيانات بنجاح.`);
        } else if (syncedCount > 0 && failedCount > 0) {
          notify('warning', `تمت مزامنة ${syncedCount} مسودة، وتعذرت مزامنة ${failedCount} مسودة.`);
        } else if (failedCount > 0) {
          notify('error', `تعذرت مزامنة ${failedCount} مسودة محلية. راجع قائمة المسودات لمحاولة إعادة الإرسال.`);
        }
      } finally {
        syncingOfflineRef.current = false;
        setIsSyncingOffline(false);
      }
    },
    [activeOrgId, notify, rawCurrencies]
  );

  const syncOfflineDrafts = useCallback(
    async (targetKey?: string) => {
      const currentItems = await listOfflineDrafts(activeOrgId);
      const targets = targetKey
        ? currentItems.filter((item) => item.idempotencyKey === targetKey)
        : currentItems;
      if (targets.length === 0) return;
      await executeDraftSyncBatch(targets, targetKey ? 'sync_single' : 'sync_drafts');
    },
    [activeOrgId, executeDraftSyncBatch]
  );

  const retryFailedOfflineDrafts = useCallback(async () => {
    const currentItems = await listOfflineDrafts(activeOrgId);
    const failedTargets = currentItems.filter((item) => item.syncStatus === 'failed');
    if (failedTargets.length === 0) {
      notify('info', 'لا توجد مسودات متعثرة لإعادة المحاولة.');
      return;
    }
    await executeDraftSyncBatch(failedTargets, 'sync_drafts');
  }, [activeOrgId, executeDraftSyncBatch, notify]);

  const checkCloudConnection = useCallback(async (): Promise<boolean> => {
    const startedAt = Date.now();
    const browserOnline = typeof navigator === 'undefined' ? true : navigator.onLine;
    const reachable = browserOnline ? await testFirestoreConnection(3500) : false;
    const durationMs = Date.now() - startedAt;
    const checkedAt = new Date().toISOString();
    setIsOnline(reachable);
    setCloudReachable(reachable);
    setLastConnectionCheckAt(checkedAt);
    setSyncHistory(
      appendSyncHistory({
        orgId: activeOrgId,
        action: 'connection_check',
        status: reachable ? 'success' : 'error',
        syncedCount: 0,
        failedCount: 0,
        durationMs,
        summary: reachable
          ? `فحص الاتصال السحابي: متصل بخادم Firestore (${durationMs} ms)`
          : 'فحص الاتصال السحابي: تعذر الوصول إلى السحابة',
      })
    );
    if (reachable) {
      notify('success', `الاتصال السحابي مستقر ويعمل بشكل سليم (${durationMs} ms).`);
    } else {
      notify('warning', 'تعذر الوصول إلى خادم Firestore حالياً. التطبيق يعمل على التخزين المحلي.');
    }
    return reachable;
  }, [activeOrgId, notify]);

  const forceSaveLocalSnapshot = useCallback(async (): Promise<OfflineSnapshotData | null> => {
    const startedAt = Date.now();
    const nowIso = new Date().toISOString();
    const payload: Omit<OfflineSnapshotData, 'key'> = {
      orgId: activeOrgId,
      savedAt: nowIso,
      sourceUid: user?.uid || 'offline_local',
      companies: rawCompanies,
      branches: rawBranches,
      schemaMigrations,
      currencies: rawCurrencies,
      exchangeRateLogs,
      measureUnits: rawUnits,
      produceItems: rawItems,
      supplierGroups: rawSupplierGroups,
      customerGroups: rawCustomerGroups,
      accountGroups: rawAccountGroups,
      chartAccounts: rawChartAccounts,
      cashboxes: rawCashboxes,
      cashboxClosures: rawClosures,
      farmers: rawFarmers,
      customers: rawCustomers,
      brokers: rawBrokers,
      consignments: rawConsignments,
      inventoryMovements: rawMovements,
      invoices: rawInvoices,
      loans: rawLoans,
      settlements: rawSettlements,
      vouchers: rawVouchers,
      journalEntries: rawJournals,
      warehouses: rawWarehouses,
      warehouseLocations: rawWarehouseLocations,
      productUnitConversions: rawProductUnitConversions,
      inventoryCostLayers: rawInventoryCostLayers,
      stockReservations: rawStockReservations,
      stockTransfers: rawStockTransfers,
      stockCounts: rawStockCounts,
      inventoryAdjustments: rawInventoryAdjustments,
      ownershipConversions: rawOwnershipConversions,
      purchaseRequests: rawPurchaseRequests,
      purchaseOrders: rawPurchaseOrders,
      goodsReceipts: rawGoodsReceipts,
      purchaseInvoices: rawPurchaseInvoices,
      purchaseReturns: rawPurchaseReturns,
      supplierNotes: rawSupplierNotes,
      salesQuotations: rawSalesQuotations,
      salesOrders: rawSalesOrders,
      salesDeliveries: rawSalesDeliveries,
      commercialSalesInvoices: rawCommercialSalesInvoices,
      salesReturns: rawSalesReturns,
    };
    await saveOfflineSnapshot(payload, activeOrgId);
    const saved = await loadOfflineSnapshot(activeOrgId);
    setLastSyncedAt(nowIso);
    const totalRecords =
      rawInvoices.length +
      rawVouchers.length +
      rawJournals.length +
      rawConsignments.length +
      rawFarmers.length +
      rawCustomers.length;
    setSyncHistory(
      appendSyncHistory({
        orgId: activeOrgId,
        action: 'snapshot_save',
        status: 'success',
        syncedCount: totalRecords,
        failedCount: 0,
        durationMs: Date.now() - startedAt,
        summary: `تحديث اللقطة المحلية الفورية (${totalRecords} سجل رئيسي ومعاملة)`,
      })
    );
    notify('success', 'تم حفظ وتحديث اللقطة المحلية في المتصفح بنجاح.');
    return saved;
  }, [
    activeOrgId,
    user?.uid,
    rawCompanies,
    rawBranches,
    schemaMigrations,
    rawCurrencies,
    exchangeRateLogs,
    rawUnits,
    rawItems,
    rawSupplierGroups,
    rawCustomerGroups,
    rawAccountGroups,
    rawChartAccounts,
    rawCashboxes,
    rawClosures,
    rawFarmers,
    rawCustomers,
    rawBrokers,
    rawConsignments,
    rawMovements,
    rawInvoices,
    rawLoans,
    rawSettlements,
    rawVouchers,
    rawJournals,
    notify,
  ]);

  const clearOrgOfflineDrafts = useCallback(async (): Promise<number> => {
    const removed = await clearOfflineDraftsForOrg(activeOrgId);
    setOfflineDrafts(await listOfflineDrafts(activeOrgId));
    if (removed > 0) {
      setSyncHistory(
        appendSyncHistory({
          orgId: activeOrgId,
          action: 'queue_clear',
          status: 'success',
          syncedCount: 0,
          failedCount: 0,
          summary: `تفريغ قائمة الانتظار المحلية للشركة (${removed} مسودة)`,
        })
      );
      notify('success', `تم حذف ${removed} مسودة محلية من قائمة الانتظار لهذه الشركة.`);
    }
    return removed;
  }, [activeOrgId, notify]);

  const clearOrgSyncHistory = useCallback(() => {
    clearSyncHistory(activeOrgId);
    setSyncHistory([]);
    notify('info', 'تم مسح سجل عمليات المزامنة المحلي.');
  }, [activeOrgId, notify]);

  // Automatically sync pending offline drafts when online and authenticated
  useEffect(() => {
    if (!isOnline || !authReady || (!user && !isPostgresSession) || !userProfile || isOfflineSession) return;
    if (userProfile.role === 'READ_ONLY' || userProfile.status !== 'active') return;
    const hasPending = offlineDrafts.some((d) => d.syncStatus === 'pending');
    if (hasPending && !syncingOfflineRef.current) {
      void syncOfflineDrafts();
    }
  }, [isOnline, authReady, user, isPostgresSession, userProfile, isOfflineSession, offlineDrafts, syncOfflineDrafts]);

  // Req 9: Global Enter-key focus navigation across visible enabled controls & modals when enabled in settings
  useEffect(() => {
    if (typeof document !== 'undefined') {
      document.body.dataset.erpEnterNav = systemSettings.enterKeyNavigation ? '1' : '0';
    }
    if (!systemSettings.enterKeyNavigation) return;
    if (!user && !isPostgresSession && !isOfflineSession) return;

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Enter' || e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey || e.shiftKey) return;
      const rawTarget = e.target as HTMLElement | null;
      if (!rawTarget) return;
      if (
        rawTarget.closest('[data-enter-ignore="true"]') ||
        rawTarget.closest('[data-erp-dropdown="true"]') ||
        rawTarget.closest('[role="listbox"]') ||
        rawTarget.getAttribute('aria-expanded') === 'true'
      ) {
        return;
      }
      const tag = rawTarget.tagName;
      if (tag === 'TEXTAREA' || tag === 'A') return;
      if (tag === 'BUTTON' && !rawTarget.hasAttribute('data-erp-control')) return;
      if (tag === 'INPUT') {
        const inputType = (rawTarget as HTMLInputElement).type;
        if (inputType === 'submit' || inputType === 'button' || inputType === 'file') return;
      }

      const controlEl = (
        rawTarget.matches(ERP_CONTROL_SELECTOR)
          ? rawTarget
          : rawTarget.closest('[data-erp-control="true"]')
      ) as HTMLElement | null;
      if (!controlEl) return;

      const scopeRoot = getScopeRoot(controlEl);
      const candidates = getFocusableControls(scopeRoot);
      const idx = candidates.indexOf(controlEl);
      if (idx === -1 || idx + 1 >= candidates.length) return;

      e.preventDefault();
      focusControlElement(candidates[idx + 1]);
    };

    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [systemSettings.enterKeyNavigation, user, isPostgresSession, isOfflineSession]);

  // Req 25: Automatic scheduled database backup runner
  useEffect(() => {
    if (!userProfile || dataLoading) return;
    if (userProfile.role === 'READ_ONLY' || userProfile.status !== 'active') return;
    const schedule = getEffectiveBackupSchedule(activeOrgId, systemSettings.backupSchedule);
    if (!schedule.enabled) return;

    const checkAndRun = async () => {
      if (runningAutoBackupRef.current) return;
      const latestSchedule = getEffectiveBackupSchedule(activeOrgId, systemSettings.backupSchedule);
      if (!shouldRunScheduledBackup(latestSchedule, new Date())) return;

      runningAutoBackupRef.current = true;
      try {
        await runScheduledBackupNow({
          orgId: activeOrgId,
          triggerType: 'scheduled',
          schedule: latestSchedule,
          createdBy: userProfile.uid,
          isOffline: !isOnline || isOfflineSession,
        });
        notify('info', 'تم إنشاء النسخة الاحتياطية المجدولة تلقائياً.');
      } catch (err) {
        console.error('Scheduled backup failed:', err);
      } finally {
        runningAutoBackupRef.current = false;
      }
    };

    const bootTimer = window.setTimeout(() => {
      void checkAndRun();
    }, 12000);
    const intervalId = window.setInterval(() => {
      void checkAndRun();
    }, 60000);

    return () => {
      window.clearTimeout(bootTimer);
      window.clearInterval(intervalId);
    };
  }, [activeOrgId, systemSettings.backupSchedule, userProfile, dataLoading, isOnline, isOfflineSession, notify]);

  const loadDemoData = useCallback(
    async (restoreSoftDeleted = false) => {
      if (isOfflineSession || !isOnline) {
        notify('info', 'البيانات التجريبية محملة محلياً في وضع العمل دون اتصال. تتطلب المزامنة السحابية اتصالاً وتسجيل الدخول.');
        return;
      }
      try {
        const res = await seedDemoData({ restoreSoftDeleted });
        if (res.createdCount === 0 && res.restoredCount === 0) {
          notify('info', 'جميع البيانات التجريبية محملة ومكتملة بالفعل في قاعدة البيانات.');
        } else {
          notify(
            'success',
            `تم تحميل البيانات التجريبية (إضافة ${res.createdCount} سجل، استرجاع ${res.restoredCount} سجل).`
          );
        }
      } catch (err) {
        notify('error', err instanceof Error ? err.message : 'تعذر تحميل البيانات التجريبية');
      }
    },
    [isOfflineSession, isOnline, notify]
  );

  const value: ErpContextValue = {
    user,
    userProfile,
    authReady,
    dataLoading,
    isOnline,
    isOfflineSession,
    isPostgresSession,
    lastSyncedAt,
    activeTab,
    setActiveTab,
    canGoBack: navHistory.length > 0,
    backTargetLabel: navHistory[navHistory.length - 1]?.label,
    pushNavHistory,
    goBack,
    currentInvoiceId,
    setCurrentInvoiceId,
    isEditingInvoice,
    setIsEditingInvoice,
    preselectedVoucherDraft,
    setPreselectedVoucherDraft,
    preselectedLedgerTarget,
    setPreselectedLedgerTarget,
    preselectedJournalDraft,
    setPreselectedJournalDraft,
    shortcutsOpen,
    setShortcutsOpen,
    toasts,
    notify,
    dismissToast,
    clearToasts,
    can,
    canDomain,
    authError,
    clearAuthError,
    signInWithGoogle,
    signInWithGoogleRedirect,
    switchGoogleAccount,
    signInWithPostgres,
    bootstrapPostgresAdmin,
    updateUserCustomShortcuts,
    enterOfflineMode,
    exitOfflineMode,
    logout,
    openInvoiceById,
    openLedgerForParty,
    openVoucherForParty,
    openJournalEntryForEdit,
    activeOrgId,
    activeBranchId,
    activeCompany,
    activeBranch,
    companies,
    branches,
    permittedBranches,
    schemaMigrations,
    switchCompany,
    setActiveBranchId,
    runMigrationsNow,
    currencies,
    exchangeRateLogs,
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
    creditBuyers,
    systemSettings,
    brokers,
    consignments,
    inventoryMovements,
    invoices,
    loans,
    settlements,
    vouchers,
    journalEntries,
    recurringTemplates,
    warehouses,
    warehouseLocations,
    productUnitConversions,
    inventoryCostLayers,
    stockReservations,
    stockTransfers,
    stockCounts,
    inventoryAdjustments,
    ownershipConversions,
    purchaseRequests,
    purchaseOrders,
    goodsReceipts,
    purchaseInvoices,
    purchaseReturns,
    supplierNotes,
    salesQuotations,
    salesOrders,
    salesDeliveries,
    commercialSalesInvoices,
    salesReturns,
    documentSequences,
    warehouseStockPositions,
    auditLogs,
    usersList,
    allDeletedRecords,
    offlineDrafts,
    isSyncingOffline,
    syncHistory,
    cloudReachable,
    lastConnectionCheckAt,
    queueOfflineDraft,
    saveWithOfflineFallback,
    dismissOfflineDraft,
    syncOfflineDrafts,
    retryFailedOfflineDrafts,
    checkCloudConnection,
    forceSaveLocalSnapshot,
    clearOrgOfflineDrafts,
    clearOrgSyncHistory,
    loadDemoData,
  };

  return <ErpContext.Provider value={value}>{children}</ErpContext.Provider>;
};

export function useErp(): ErpContextValue {
  const ctx = useContext(ErpContext);
  if (!ctx) throw new Error('useErp must be used inside ErpProvider');
  return ctx;
}

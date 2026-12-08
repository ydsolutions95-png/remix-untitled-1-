import {
  Branch,
  BrokerEmployee,
  Cashbox,
  ChartAccount,
  CommercialSalesInvoice,
  Company,
  ConsignmentInvoice,
  CreditCustomer,
  Currency,
  CustomerGroup,
  FarmerLoan,
  FarmerSettlement,
  FarmerSupplier,
  InvoiceComputedTotals,
  InvoiceExpenseKey,
  InvoiceExpenseMode,
  InvoiceExpenseRule,
  InvoiceExpenses,
  InvoiceExpenseTier,
  JournalEntry,
  JournalEntryLine,
  PriceBreakdownRow,
  ProduceItem,
  SalesReturn,
  ScheduledBackupConfig,
  ScheduledBackupFrequency,
  SortState,
  SupplierGroup,
  SystemSettings,
  Voucher,
} from '../types/accounting';

export const DEFAULT_INVOICE_EXPENSE_RULES: InvoiceExpenseRule[] = [
  { key: 'bags', label: 'أكياس', mode: 'manual', value: 0, tierBasis: 'qty', tiers: [] },
  { key: 'worker', label: 'عمال', mode: 'manual', value: 0, tierBasis: 'qty', tiers: [] },
  { key: 'gate', label: 'بوابة', mode: 'manual', value: 0, tierBasis: 'qty', tiers: [] },
  { key: 'cash', label: 'نقد', mode: 'manual', value: 0, tierBasis: 'qty', tiers: [] },
  { key: 'guard', label: 'حراسة', mode: 'manual', value: 0, tierBasis: 'qty', tiers: [] },
];

export const DEFAULT_BACKUP_SCHEDULE: ScheduledBackupConfig = {
  enabled: false,
  frequency: 'daily',
  intervalHours: 24,
  timeOfDay: '23:00',
  retentionCount: 10,
  encrypt: true,
  lastRunAt: null,
  nextRunAt: null,
};

export const DEFAULT_SYSTEM_SETTINGS: SystemSettings = {
  enableInvoiceFees: false,
  allowEditInvoiceFees: false,
  defaultInvoiceFee: 100,
  showInvoiceLineDate: true,
  postWithdrawalsAsLumpSum: false,
  showCollectorsInCashboxes: false,
  enterKeyNavigation: false,
  autoPostEntries: false,
  mainCashboxAccountId: 'acc_1101',
  cashShortageAccountId: '',
  cashSurplusAccountId: '',
  invoiceExpenseRules: DEFAULT_INVOICE_EXPENSE_RULES,
  backupSchedule: DEFAULT_BACKUP_SCHEDULE,
  defaultDocumentFromDate: '',
  defaultDocumentToDate: '',
  defaultInventoryValuationMethod: 'moving_avg',
  allowNegativeCommercialStock: false,
  autoReserveOnSalesOrder: true,
  requireGrnBeforePurchaseInvoice: false,
  enableCommercialLineDiscount: true,
  enableCommercialLineTax: true,
  defaultCommercialInventoryAccountId: 'acc_1106',
  defaultCommercialApAccountId: 'acc_2103',
  defaultGrniAccountId: 'acc_2104',
  defaultCommercialSalesAccountId: 'acc_4103',
  defaultSalesReturnAccountId: 'acc_4104',
  defaultCogsAccountId: 'acc_5103',
  defaultInventoryVarianceAccountId: 'acc_5104',
};

const VALID_EXPENSE_MODES: InvoiceExpenseMode[] = [
  'manual',
  'percent_of_sales',
  'fixed_per_unit',
  'tiered',
];

export function normalizeInvoiceExpenseRules(raw?: unknown): InvoiceExpenseRule[] {
  const arr = Array.isArray(raw) ? raw : [];
  const byKey = new Map<InvoiceExpenseKey, Record<string, unknown>>();
  for (const item of arr) {
    if (item && typeof item === 'object' && !Array.isArray(item)) {
      const rec = item as Record<string, unknown>;
      const key = String(rec.key || '') as InvoiceExpenseKey;
      if (['bags', 'worker', 'gate', 'cash', 'guard'].includes(key)) {
        byKey.set(key, rec);
      }
    }
  }

  return DEFAULT_INVOICE_EXPENSE_RULES.map((def) => {
    const incoming = byKey.get(def.key);
    if (!incoming) {
      return { ...def, tiers: [] };
    }
    const label =
      typeof incoming.label === 'string' && incoming.label.trim()
        ? incoming.label.trim().slice(0, 60)
        : def.label;
    const rawMode = String(incoming.mode || 'manual') as InvoiceExpenseMode;
    const mode = VALID_EXPENSE_MODES.includes(rawMode) ? rawMode : 'manual';
    const rawVal = Number(incoming.value);
    const value = Number.isFinite(rawVal) && rawVal >= 0 ? roundDecimal(rawVal, 4) : 0;
    const tierBasis = incoming.tierBasis === 'sales' ? 'sales' : 'qty';
    const rawTiers = Array.isArray(incoming.tiers) ? incoming.tiers : [];
    const tiers: InvoiceExpenseTier[] = rawTiers
      .filter((t) => t && typeof t === 'object' && !Array.isArray(t))
      .map((t) => {
        const tierObj = t as Record<string, unknown>;
        const upTo = Math.max(0, roundDecimal(Number(tierObj.upTo) || 0, 2));
        const amount = Math.max(0, roundMoney(Number(tierObj.amount) || 0));
        return { upTo, amount };
      })
      .sort((a, b) => a.upTo - b.upTo);

    return { key: def.key, label, mode, value, tierBasis, tiers };
  });
}

export function normalizeBackupSchedule(raw?: unknown): ScheduledBackupConfig {
  const obj = raw && typeof raw === 'object' && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {};
  const freqRaw = String(obj.frequency || 'daily') as ScheduledBackupFrequency;
  const frequency: ScheduledBackupFrequency =
    freqRaw === 'hourly' || freqRaw === 'daily' || freqRaw === 'weekly' ? freqRaw : 'daily';
  const intervalHours = Math.max(1, Math.min(168, Math.round(Number(obj.intervalHours) || 24)));
  const rawTime = typeof obj.timeOfDay === 'string' && /^\d{2}:\d{2}$/.test(obj.timeOfDay) ? obj.timeOfDay : '23:00';
  const parsedRetention = Number(obj.retentionCount);
  const retentionCount =
    obj.retentionCount !== undefined &&
    obj.retentionCount !== null &&
    obj.retentionCount !== '' &&
    Number.isFinite(parsedRetention)
      ? Math.max(1, Math.min(100, Math.round(parsedRetention)))
      : 10;
  return {
    enabled: Boolean(obj.enabled),
    frequency,
    intervalHours,
    timeOfDay: rawTime,
    retentionCount,
    encrypt: obj.encrypt === undefined ? true : Boolean(obj.encrypt),
    lastRunAt: typeof obj.lastRunAt === 'string' && obj.lastRunAt ? obj.lastRunAt : null,
    nextRunAt: typeof obj.nextRunAt === 'string' && obj.nextRunAt ? obj.nextRunAt : null,
  };
}

export function resolveSystemSettings(company?: Partial<Company> | null): SystemSettings {
  const rawDefault = company?.defaultInvoiceFee;
  const defaultInvoiceFee =
    typeof rawDefault === 'number' && Number.isFinite(rawDefault) && rawDefault >= 0
      ? roundMoney(rawDefault)
      : DEFAULT_SYSTEM_SETTINGS.defaultInvoiceFee;
  return {
    enableInvoiceFees:
      typeof company?.enableInvoiceFees === 'boolean'
        ? company.enableInvoiceFees
        : DEFAULT_SYSTEM_SETTINGS.enableInvoiceFees,
    allowEditInvoiceFees:
      typeof company?.allowEditInvoiceFees === 'boolean'
        ? company.allowEditInvoiceFees
        : DEFAULT_SYSTEM_SETTINGS.allowEditInvoiceFees,
    defaultInvoiceFee,
    showInvoiceLineDate:
      typeof company?.showInvoiceLineDate === 'boolean'
        ? company.showInvoiceLineDate
        : DEFAULT_SYSTEM_SETTINGS.showInvoiceLineDate,
    postWithdrawalsAsLumpSum:
      typeof company?.postWithdrawalsAsLumpSum === 'boolean'
        ? company.postWithdrawalsAsLumpSum
        : DEFAULT_SYSTEM_SETTINGS.postWithdrawalsAsLumpSum,
    showCollectorsInCashboxes:
      typeof company?.showCollectorsInCashboxes === 'boolean'
        ? company.showCollectorsInCashboxes
        : DEFAULT_SYSTEM_SETTINGS.showCollectorsInCashboxes,
    enterKeyNavigation:
      typeof company?.enterKeyNavigation === 'boolean'
        ? company.enterKeyNavigation
        : DEFAULT_SYSTEM_SETTINGS.enterKeyNavigation,
    autoPostEntries:
      typeof company?.autoPostEntries === 'boolean'
        ? company.autoPostEntries
        : DEFAULT_SYSTEM_SETTINGS.autoPostEntries,
    mainCashboxAccountId:
      typeof company?.mainCashboxAccountId === 'string' && company.mainCashboxAccountId.trim()
        ? company.mainCashboxAccountId.trim()
        : DEFAULT_SYSTEM_SETTINGS.mainCashboxAccountId,
    cashShortageAccountId:
      typeof company?.cashShortageAccountId === 'string'
        ? company.cashShortageAccountId.trim()
        : DEFAULT_SYSTEM_SETTINGS.cashShortageAccountId,
    cashSurplusAccountId:
      typeof company?.cashSurplusAccountId === 'string'
        ? company.cashSurplusAccountId.trim()
        : DEFAULT_SYSTEM_SETTINGS.cashSurplusAccountId,
    invoiceExpenseRules: normalizeInvoiceExpenseRules(company?.invoiceExpenseRules),
    backupSchedule: normalizeBackupSchedule(company?.backupSchedule),
    defaultDocumentFromDate:
      typeof company?.defaultDocumentFromDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(company.defaultDocumentFromDate.trim())
        ? company.defaultDocumentFromDate.trim()
        : DEFAULT_SYSTEM_SETTINGS.defaultDocumentFromDate,
    defaultDocumentToDate:
      typeof company?.defaultDocumentToDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(company.defaultDocumentToDate.trim())
        ? company.defaultDocumentToDate.trim()
        : DEFAULT_SYSTEM_SETTINGS.defaultDocumentToDate,
    defaultInventoryValuationMethod:
      company?.defaultInventoryValuationMethod === 'fifo' ? 'fifo' : 'moving_avg',
    allowNegativeCommercialStock:
      typeof company?.allowNegativeCommercialStock === 'boolean'
        ? company.allowNegativeCommercialStock
        : DEFAULT_SYSTEM_SETTINGS.allowNegativeCommercialStock,
    autoReserveOnSalesOrder:
      typeof company?.autoReserveOnSalesOrder === 'boolean'
        ? company.autoReserveOnSalesOrder
        : DEFAULT_SYSTEM_SETTINGS.autoReserveOnSalesOrder,
    requireGrnBeforePurchaseInvoice:
      typeof company?.requireGrnBeforePurchaseInvoice === 'boolean'
        ? company.requireGrnBeforePurchaseInvoice
        : DEFAULT_SYSTEM_SETTINGS.requireGrnBeforePurchaseInvoice,
    enableCommercialLineDiscount:
      typeof company?.enableCommercialLineDiscount === 'boolean'
        ? company.enableCommercialLineDiscount
        : DEFAULT_SYSTEM_SETTINGS.enableCommercialLineDiscount,
    enableCommercialLineTax:
      typeof company?.enableCommercialLineTax === 'boolean'
        ? company.enableCommercialLineTax
        : DEFAULT_SYSTEM_SETTINGS.enableCommercialLineTax,
    defaultCommercialInventoryAccountId:
      typeof company?.defaultCommercialInventoryAccountId === 'string' &&
      company.defaultCommercialInventoryAccountId.trim()
        ? company.defaultCommercialInventoryAccountId.trim()
        : DEFAULT_SYSTEM_SETTINGS.defaultCommercialInventoryAccountId,
    defaultCommercialApAccountId:
      typeof company?.defaultCommercialApAccountId === 'string' &&
      company.defaultCommercialApAccountId.trim()
        ? company.defaultCommercialApAccountId.trim()
        : DEFAULT_SYSTEM_SETTINGS.defaultCommercialApAccountId,
    defaultGrniAccountId:
      typeof company?.defaultGrniAccountId === 'string' && company.defaultGrniAccountId.trim()
        ? company.defaultGrniAccountId.trim()
        : DEFAULT_SYSTEM_SETTINGS.defaultGrniAccountId,
    defaultCommercialSalesAccountId:
      typeof company?.defaultCommercialSalesAccountId === 'string' &&
      company.defaultCommercialSalesAccountId.trim()
        ? company.defaultCommercialSalesAccountId.trim()
        : DEFAULT_SYSTEM_SETTINGS.defaultCommercialSalesAccountId,
    defaultSalesReturnAccountId:
      typeof company?.defaultSalesReturnAccountId === 'string' &&
      company.defaultSalesReturnAccountId.trim()
        ? company.defaultSalesReturnAccountId.trim()
        : DEFAULT_SYSTEM_SETTINGS.defaultSalesReturnAccountId,
    defaultCogsAccountId:
      typeof company?.defaultCogsAccountId === 'string' && company.defaultCogsAccountId.trim()
        ? company.defaultCogsAccountId.trim()
        : DEFAULT_SYSTEM_SETTINGS.defaultCogsAccountId,
    defaultInventoryVarianceAccountId:
      typeof company?.defaultInventoryVarianceAccountId === 'string' &&
      company.defaultInventoryVarianceAccountId.trim()
        ? company.defaultInventoryVarianceAccountId.trim()
        : DEFAULT_SYSTEM_SETTINGS.defaultInventoryVarianceAccountId,
  };
}

export function getDefaultDocumentDateRange(
  settings?: Partial<SystemSettings> | null,
  fallbackFrom?: string,
  fallbackTo?: string
): { fromDate: string; toDate: string } {
  const today = new Date().toISOString().slice(0, 10);
  const monthStart = `${today.slice(0, 7)}-01`;
  const fromDate =
    settings?.defaultDocumentFromDate && /^\d{4}-\d{2}-\d{2}$/.test(settings.defaultDocumentFromDate)
      ? settings.defaultDocumentFromDate
      : fallbackFrom !== undefined
        ? fallbackFrom
        : monthStart;
  const toDate =
    settings?.defaultDocumentToDate && /^\d{4}-\d{2}-\d{2}$/.test(settings.defaultDocumentToDate)
      ? settings.defaultDocumentToDate
      : fallbackTo !== undefined
        ? fallbackTo
        : today;
  return { fromDate, toDate };
}

export function computeInvoiceExpenseRuleAmount(
  rule: InvoiceExpenseRule,
  totalSales: number,
  totalQty: number
): number {
  const safeSales = Math.max(0, Number(totalSales) || 0);
  const safeQty = Math.max(0, Number(totalQty) || 0);
  if (rule.mode === 'manual') return 0;
  if (rule.mode === 'percent_of_sales') {
    return roundMoney(safeSales * (Math.max(0, Number(rule.value) || 0) / 100));
  }
  if (rule.mode === 'fixed_per_unit') {
    return roundMoney(safeQty * Math.max(0, Number(rule.value) || 0));
  }
  // tiered
  const basis = rule.tierBasis === 'sales' ? safeSales : safeQty;
  if (basis <= 0) return 0;
  const sorted = (rule.tiers || []).slice().sort((a, b) => a.upTo - b.upTo);
  if (sorted.length === 0) return roundMoney(Math.max(0, Number(rule.value) || 0));
  const matched = sorted.find((t) => basis <= t.upTo);
  return roundMoney(Math.max(0, matched ? matched.amount : sorted[sorted.length - 1].amount));
}

export function computeInvoiceExpensesFromRules(
  rules: InvoiceExpenseRule[],
  currentExpenses: InvoiceExpenses,
  totalSales: number,
  totalQty: number
): InvoiceExpenses {
  const next: InvoiceExpenses = {
    bags: Number(currentExpenses?.bags) || 0,
    worker: Number(currentExpenses?.worker) || 0,
    gate: Number(currentExpenses?.gate) || 0,
    cash: Number(currentExpenses?.cash) || 0,
    guard: Number(currentExpenses?.guard) || 0,
  };
  for (const rule of normalizeInvoiceExpenseRules(rules)) {
    if (rule.mode !== 'manual') {
      next[rule.key] = computeInvoiceExpenseRuleAmount(rule, totalSales, totalQty);
    }
  }
  return next;
}

export function getInvoiceExpenseLabel(
  rules: InvoiceExpenseRule[] | undefined,
  key: InvoiceExpenseKey
): string {
  const list = rules && rules.length > 0 ? rules : DEFAULT_INVOICE_EXPENSE_RULES;
  return (
    list.find((r) => r.key === key)?.label ||
    DEFAULT_INVOICE_EXPENSE_RULES.find((r) => r.key === key)?.label ||
    key
  );
}

export const COLLECTOR_CASHBOX_PREFIX = 'collector_';

export function isCollectorCashboxId(id?: string | null): boolean {
  return typeof id === 'string' && id.startsWith(COLLECTOR_CASHBOX_PREFIX);
}

export function makeCollectorCashboxId(brokerId: string): string {
  return `${COLLECTOR_CASHBOX_PREFIX}${brokerId}`;
}

export function extractCollectorBrokerId(id?: string | null): string {
  if (!isCollectorCashboxId(id)) return '';
  return String(id).slice(COLLECTOR_CASHBOX_PREFIX.length);
}

export interface CashboxOrCollectorOption {
  id: string;
  label: string;
  kind: 'cashbox' | 'bank' | 'collector';
  currencyCode: string;
  brokerId?: string;
  chartAccountId?: string;
}

export function buildCashboxOrCollectorOptions(params: {
  cashboxes: Cashbox[];
  brokers: BrokerEmployee[];
  showCollectorsInCashboxes: boolean;
  defaultCurrencyCode?: string;
}): CashboxOrCollectorOption[] {
  const { cashboxes, brokers, showCollectorsInCashboxes, defaultCurrencyCode = 'YER' } = params;
  const opts: CashboxOrCollectorOption[] = cashboxes
    .filter((c) => !c.deletedAt)
    .map((cb) => ({
      id: cb.id,
      label: `${cb.name}${cb.kind === 'bank' ? ' (بنك)' : ''}`,
      kind: cb.kind === 'bank' ? 'bank' : 'cashbox',
      currencyCode: cb.currencyCode,
      chartAccountId: cb.chartAccountId,
    }));

  if (showCollectorsInCashboxes) {
    for (const br of brokers) {
      if (!br.deletedAt && br.role === 'متحصل') {
        opts.push({
          id: makeCollectorCashboxId(br.id),
          label: `متحصل: ${br.name}`,
          kind: 'collector',
          currencyCode: defaultCurrencyCode,
          brokerId: br.id,
        });
      }
    }
  }
  return opts;
}

export function normalizeInternationalPhone(raw: string): string {
  const stripped = String(raw || '').trim().replace(/[\s\-()]/g, '');
  if (!stripped) return '';
  if (stripped.startsWith('00')) {
    return `+${stripped.slice(2)}`;
  }
  return stripped;
}

export function isValidInternationalPhone(raw: string): boolean {
  const normalized = normalizeInternationalPhone(raw);
  return /^\+[1-9]\d{6,14}$/.test(normalized);
}

export function resolveInvoiceLineFee(params: {
  settings: SystemSettings;
  buyer?: { isSubjectToFees?: boolean; feeAmount?: number | null } | null;
  item?: { isSubjectToFees?: boolean } | null;
}): { enabled: boolean; amount: number } {
  const { settings, buyer, item } = params;
  if (!settings.enableInvoiceFees) {
    return { enabled: false, amount: 0 };
  }
  if (buyer?.isSubjectToFees !== true || item?.isSubjectToFees !== true) {
    return { enabled: false, amount: 0 };
  }
  const customFee = buyer.feeAmount;
  const amount =
    typeof customFee === 'number' && Number.isFinite(customFee) && customFee >= 0
      ? roundMoney(customFee)
      : roundMoney(Number(settings.defaultInvoiceFee) || 0);
  return { enabled: true, amount };
}

export function roundDecimal(val: number, scale = 2): number {
  const factor = Math.pow(10, scale);
  return Math.round((val + Number.EPSILON) * factor) / factor;
}

export function roundMoney(val: number): number {
  return roundDecimal(val, 2);
}

export function toDecimal(val: unknown, scale = 2): number {
  const num = Number(val ?? 0);
  if (!Number.isFinite(num)) return 0;
  return roundDecimal(num, scale);
}

export function formatNum(val: number | undefined | null): string {
  const num = Number(val ?? 0);
  if (Number.isNaN(num)) return '0';
  return num.toLocaleString('en-US', {
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  });
}

export function formatDateSlash(
  value?: string | Date | { seconds?: number; toDate?: () => Date } | null
): string {
  if (!value) return '';
  if (value instanceof Date) {
    if (Number.isNaN(value.getTime())) return '';
    const y = value.getFullYear();
    const m = String(value.getMonth() + 1).padStart(2, '0');
    const d = String(value.getDate()).padStart(2, '0');
    return `${y}/${m}/${d}`;
  }
  if (typeof value === 'object') {
    if (typeof value.toDate === 'function') {
      return formatDateSlash(value.toDate());
    }
    if (typeof value.seconds === 'number') {
      return formatDateSlash(new Date(value.seconds * 1000));
    }
    return '';
  }
  const str = String(value).trim();
  if (!str) return '';
  const isoMatch = str.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})/);
  if (isoMatch) {
    return `${isoMatch[1]}/${isoMatch[2].padStart(2, '0')}/${isoMatch[3].padStart(2, '0')}`;
  }
  const parsed = new Date(str);
  if (!Number.isNaN(parsed.getTime())) {
    const y = parsed.getFullYear();
    const m = String(parsed.getMonth() + 1).padStart(2, '0');
    const d = String(parsed.getDate()).padStart(2, '0');
    return `${y}/${m}/${d}`;
  }
  return str.slice(0, 10).replace(/-/g, '/');
}

export function formatDateTimeSlash(
  value?: string | Date | { seconds?: number; toDate?: () => Date } | null
): string {
  if (!value) return '';
  let d: Date | null = null;
  if (value instanceof Date) {
    d = value;
  } else if (typeof value === 'object') {
    if (typeof value.toDate === 'function') d = value.toDate();
    else if (typeof value.seconds === 'number') d = new Date(value.seconds * 1000);
  } else {
    const str = String(value).trim();
    if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(str)) {
      return `${str.slice(0, 10).replace(/-/g, '/')} ${str.slice(11, 16)}`;
    }
    const parsed = new Date(str);
    if (!Number.isNaN(parsed.getTime())) d = parsed;
  }
  if (!d || Number.isNaN(d.getTime())) return formatDateSlash(value);
  const yyyy = d.getFullYear();
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  const hh = String(d.getHours()).padStart(2, '0');
  const mi = String(d.getMinutes()).padStart(2, '0');
  return `${yyyy}/${mm}/${dd} ${hh}:${mi}`;
}

export function generateUuid(): string {
  if (typeof globalThis !== 'undefined' && globalThis.crypto && typeof globalThis.crypto.randomUUID === 'function') {
    return globalThis.crypto.randomUUID();
  }
  // RFC 4122 v4 fallback
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    const v = c === 'x' ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

export function isValidUuid(id: string): boolean {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(id);
}

export function generateId(_prefix = 'id'): string {
  return generateUuid();
}

export function generateUniqueDocCode(prefix: string): string {
  const token = generateUuid().replace(/-/g, '').slice(0, 6).toUpperCase();
  const stamp = new Date().toISOString().slice(2, 10).replace(/-/g, '');
  return `${prefix}-${stamp}-${token}`;
}

export function groupSalesByItemAndPrice(invoice: ConsignmentInvoice): PriceBreakdownRow[] {
  const invoiceRate = invoice.exchangeRate || 1;
  const map = new Map<string, PriceBreakdownRow>();

  for (const line of invoice.cashLines || []) {
    if (!line.qty && !line.price) continue;
    const lineRate = line.exchangeRate || invoiceRate;
    const effectivePrice = roundMoney((line.price * lineRate) / invoiceRate);
    const key = `${line.item}__${effectivePrice}`;
    const existing = map.get(key);
    const rowTotal = roundMoney(line.qty * effectivePrice);
    if (existing) {
      existing.qty += line.qty;
      existing.total = roundMoney(existing.total + rowTotal);
    } else {
      map.set(key, {
        item: line.item || invoice.defaultItem,
        price: effectivePrice,
        qty: line.qty,
        total: rowTotal,
      });
    }
  }

  for (const line of invoice.creditLines || []) {
    if (!line.qty && !line.price) continue;
    const lineRate = line.exchangeRate || invoiceRate;
    const effectivePrice = roundMoney((line.price * lineRate) / invoiceRate);
    const key = `${line.item}__${effectivePrice}`;
    const existing = map.get(key);
    const rowTotal = roundMoney(line.qty * effectivePrice);
    if (existing) {
      existing.qty += line.qty;
      existing.total = roundMoney(existing.total + rowTotal);
    } else {
      map.set(key, {
        item: line.item || invoice.defaultItem,
        price: effectivePrice,
        qty: line.qty,
        total: rowTotal,
      });
    }
  }

  return Array.from(map.values()).sort((a, b) => {
    const itemCmp = a.item.localeCompare(b.item, 'ar');
    if (itemCmp !== 0) return itemCmp;
    return a.price - b.price;
  });
}

export function calculateInvoiceTotals(invoice: ConsignmentInvoice): InvoiceComputedTotals {
  const invoiceRate = invoice.exchangeRate || 1;

  let cashQty = 0;
  let cashTotal = 0;
  for (const line of invoice.cashLines || []) {
    const lineRate = line.exchangeRate || invoiceRate;
    const qty = Number(line.qty) || 0;
    const price = Number(line.price) || 0;
    const lineVal = (qty * price * lineRate) / invoiceRate;
    cashQty += qty;
    cashTotal += lineVal;
  }

  let creditQty = 0;
  let creditFees = 0;
  let creditTotal = 0;
  for (const line of invoice.creditLines || []) {
    const lineRate = line.exchangeRate || invoiceRate;
    const qty = Number(line.qty) || 0;
    const price = Number(line.price) || 0;
    const fees = Number(line.fees) || 0;
    const lineVal = (qty * price * lineRate) / invoiceRate;
    const feeVal = (fees * lineRate) / invoiceRate;
    creditQty += qty;
    creditFees += feeVal;
    creditTotal += lineVal;
  }

  cashTotal = roundMoney(cashTotal);
  creditTotal = roundMoney(creditTotal);
  creditFees = roundMoney(creditFees);

  const totalQty = cashQty + creditQty;
  const totalSales = roundMoney(cashTotal + creditTotal);
  const suggestedCommission = Math.round(totalSales * ((Number(invoice.commissionRate) || 0) / 100));
  const appliedCommission = invoice.commissionEnabled
    ? invoice.manualCommission !== null && invoice.manualCommission !== undefined
      ? Number(invoice.manualCommission)
      : suggestedCommission
    : 0;

  const exp = invoice.expenses || { bags: 0, worker: 0, gate: 0, cash: 0, guard: 0 };
  const totalExpenses = roundMoney(
    (Number(exp.bags) || 0) +
      (Number(exp.worker) || 0) +
      (Number(exp.gate) || 0) +
      (Number(exp.cash) || 0) +
      (Number(exp.guard) || 0)
  );

  const discounts = Number(invoice.discounts) || 0;
  const paidAmount = Number(invoice.paidAmount) || 0;

  const netPayable = roundMoney(totalSales - appliedCommission - totalExpenses - discounts);
  const remainingBalance = roundMoney(netPayable - paidAmount);

  return {
    cashQty,
    cashTotal,
    creditQty,
    creditFees,
    creditTotal,
    totalQty,
    totalSales,
    suggestedCommission,
    appliedCommission,
    totalExpenses,
    netPayable,
    remainingBalance,
  };
}

export function calculateInvoiceTotalDeductions(invoice: ConsignmentInvoice): number {
  const totals = calculateInvoiceTotals(invoice);
  return roundMoney(totals.appliedCommission + totals.totalExpenses);
}

export interface BrokerComputedSummary {
  brokerId: string;
  brokerName: string;
  qty: number;
  cashSalesDebit: number;
  discountsCredit: number;
  withdrawals: number;
  fees: number;
  receiptVouchers: number;
  paymentVouchers: number;
  balance: number;
}

export function calculateBrokerSummary(
  broker: BrokerEmployee,
  invoices: ConsignmentInvoice[],
  vouchers: Voucher[]
): BrokerComputedSummary {
  let qty = 0;
  let cashSalesDebit = 0;
  let discountsCredit = 0;
  let withdrawals = 0;
  let fees = 0;

  const activeInvoices = invoices.filter(
    (inv) => !inv.deletedAt && inv.isPosted && inv.status === 'posted'
  );
  for (const inv of activeInvoices) {
    const invRate = Number(inv.exchangeRate) || 1;
    for (const line of inv.cashLines || []) {
      if (line.brokerName === broker.name) {
        const lineRate = Number(line.exchangeRate) || invRate;
        qty += Number(line.qty) || 0;
        cashSalesDebit += (Number(line.qty) || 0) * (Number(line.price) || 0) * lineRate;
      }
    }
    if (inv.brokerName === broker.name) {
      discountsCredit += (Number(inv.discounts) || 0) * invRate;
      withdrawals += (Number(inv.paidAmount) || 0) * invRate;
      for (const cLine of inv.creditLines || []) {
        const lineRate = Number(cLine.exchangeRate) || invRate;
        fees += (Number(cLine.fees) || 0) * lineRate;
      }
    }
  }

  let receiptVouchers = 0;
  let paymentVouchers = 0;
  const activeVouchers = vouchers.filter(
    (v) => !v.deletedAt && v.isPosted && v.status === 'posted'
  );
  for (const v of activeVouchers) {
    if (v.partyType === 'broker' && (v.partyId === broker.id || v.partyName === broker.name)) {
      const val = (Number(v.amount) || 0) * (Number(v.exchangeRate) || 1);
      if (v.type === 'receipt') receiptVouchers += val;
      else paymentVouchers += val;
    }
  }

  cashSalesDebit = roundMoney(cashSalesDebit);
  discountsCredit = roundMoney(discountsCredit);
  withdrawals = roundMoney(withdrawals);
  fees = roundMoney(fees);
  receiptVouchers = roundMoney(receiptVouchers);
  paymentVouchers = roundMoney(paymentVouchers);

  // Positive = owed by broker, Negative = owed to broker
  const balance = roundMoney(
    (Number(broker.openingBalance) || 0) +
      cashSalesDebit +
      paymentVouchers -
      discountsCredit -
      withdrawals -
      fees -
      receiptVouchers
  );

  return {
    brokerId: broker.id,
    brokerName: broker.name,
    qty,
    cashSalesDebit,
    discountsCredit,
    withdrawals,
    fees,
    receiptVouchers,
    paymentVouchers,
    balance,
  };
}

export function calculateJournalBalance(lines: JournalEntryLine[], entryRate = 1) {
  let totalDebit = 0;
  let totalCredit = 0;

  for (const line of lines) {
    const rate = line.exchangeRate || entryRate || 1;
    totalDebit += (Number(line.debit) || 0) * rate;
    totalCredit += (Number(line.credit) || 0) * rate;
  }

  totalDebit = roundMoney(totalDebit);
  totalCredit = roundMoney(totalCredit);
  const diff = roundMoney(totalDebit - totalCredit);
  const isBalanced = Math.abs(diff) < 0.01 && totalDebit > 0;

  return {
    totalDebit,
    totalCredit,
    diff,
    isBalanced,
  };
}

export function exportToCsv(filename: string, headers: string[], rows: (string | number)[][]) {
  const escapeCell = (cell: string | number) => {
    const s = String(cell ?? '');
    if (s.includes(',') || s.includes('"') || s.includes('\n')) {
      return `"${s.replace(/"/g, '""')}"`;
    }
    return s;
  };
  const csvContent =
    '\uFEFF' +
    [headers.map(escapeCell).join(','), ...rows.map((r) => r.map(escapeCell).join(','))].join('\n');
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

export interface LoanInstallmentAllocationResult {
  updatedInstallments: {
    id: string;
    dueDate: string;
    amount: number;
    paidAmount: number;
    status: 'pending' | 'partial' | 'paid';
  }[];
  allocated: number;
  unallocated: number;
}

export function allocateLoanRepayment(
  installments: {
    id: string;
    dueDate: string;
    amount: number;
    paidAmount: number;
    status: 'pending' | 'partial' | 'paid';
  }[],
  amount: number
): LoanInstallmentAllocationResult {
  let remToAllocate = Math.max(0, roundMoney(Number(amount) || 0));
  let allocated = 0;

  const updatedInstallments = installments.map((inst) => {
    if (remToAllocate <= 0 || inst.status === 'paid') return inst;
    const due = Math.max(0, roundMoney((Number(inst.amount) || 0) - (Number(inst.paidAmount) || 0)));
    const pay = Math.min(due, remToAllocate);
    remToAllocate = roundMoney(remToAllocate - pay);
    allocated = roundMoney(allocated + pay);
    const paidAmount = roundMoney((Number(inst.paidAmount) || 0) + pay);
    return {
      ...inst,
      paidAmount,
      status: paidAmount >= inst.amount ? ('paid' as const) : paidAmount > 0 ? ('partial' as const) : ('pending' as const),
    };
  });

  return {
    updatedInstallments,
    allocated,
    unallocated: remToAllocate,
  };
}

export function computeSettlementSummary(
  netReceivables: number,
  loansDeducted: number,
  paidNow: number
) {
  const safeNet = roundMoney(Number(netReceivables) || 0);
  const safeLoans = Math.max(0, roundMoney(Number(loansDeducted) || 0));
  const safePaid = Math.max(0, roundMoney(Number(paidNow) || 0));
  const totalAfterLoans = roundMoney(safeNet - safeLoans);
  const remainingCredit = roundMoney(totalAfterLoans - safePaid);
  return {
    netReceivables: safeNet,
    loansDeducted: safeLoans,
    paidNow: safePaid,
    totalAfterLoans,
    remainingCredit,
    isValid: safeLoans <= Math.max(0, safeNet) + 0.01 && safePaid >= 0,
  };
}

export interface CashboxStatementRow {
  id: string;
  date: string;
  refNo: string;
  sourceType: 'voucher' | 'transfer' | 'invoice' | 'loan' | 'loan_repayment' | 'settlement';
  description: string;
  cashIn: number;
  cashOut: number;
  runningBalance: number;
}

export interface CashboxStatementResult {
  cashboxId: string;
  currencyCode: string;
  initialOpeningBalance: number;
  periodOpeningBalance: number;
  totalIn: number;
  totalOut: number;
  netChange: number;
  closingBalance: number;
  allTimeIn: number;
  allTimeOut: number;
  allTimeClosing: number;
  rows: CashboxStatementRow[];
}

export function computeCashboxStatement(params: {
  cashbox: { id: string; currencyCode: string; openingBalance: number };
  vouchers: Voucher[];
  invoices: ConsignmentInvoice[];
  loans?: {
    id: string;
    loanNo: string;
    date: string;
    kind: 'cash' | 'in_kind';
    farmerName: string;
    amount: number;
    exchangeRate: number;
    cashboxId?: string;
    status: string;
    isPosted: boolean;
    deletedAt?: string | null;
    repayments?: { id: string; date: string; amount: number; method: string; refNo: string; notes: string }[];
  }[];
  settlements?: {
    id: string;
    settlementNo: string;
    date: string;
    farmerName: string;
    paidNow: number;
    exchangeRate: number;
    cashboxId: string;
    status: string;
    isPosted: boolean;
    deletedAt?: string | null;
  }[];
  fromDate?: string;
  toDate?: string;
}): CashboxStatementResult {
  const { cashbox, vouchers, invoices, loans = [], settlements = [], fromDate = '', toDate = '' } = params;
  const rawEvents: Omit<CashboxStatementRow, 'runningBalance'>[] = [];

  for (const v of vouchers) {
    if (v.deletedAt || !v.isPosted || v.status !== 'posted') continue;
    if (v.cashboxId !== cashbox.id) continue;
    const baseAmt = roundMoney((Number(v.amount) || 0) * (Number(v.exchangeRate) || 1));
    if (baseAmt <= 0) continue;
    const isTransfer = v.invoiceRef === 'TRANSFER' || v.voucherNo.startsWith('TR-');
    rawEvents.push({
      id: `v_${v.id}`,
      date: v.date,
      refNo: v.voucherNo,
      sourceType: isTransfer ? 'transfer' : 'voucher',
      description: `${v.type === 'receipt' ? 'قبض' : 'صرف'}: ${v.partyName}${v.notes ? ` — ${v.notes}` : ''}`,
      cashIn: v.type === 'receipt' ? baseAmt : 0,
      cashOut: v.type === 'payment' ? baseAmt : 0,
    });
  }

  for (const inv of invoices) {
    if (inv.deletedAt || inv.status !== 'posted' || !inv.isPosted) continue;
    if (inv.cashboxId !== cashbox.id) continue;
    const paid = roundMoney((Number(inv.paidAmount) || 0) * (Number(inv.exchangeRate) || 1));
    if (paid > 0) {
      rawEvents.push({
        id: `inv_${inv.id}`,
        date: inv.date,
        refNo: inv.refNo,
        sourceType: 'invoice',
        description: `دفعة مسلمة للمزارع (${inv.farmerName}) من فاتورة #${inv.refNo}`,
        cashIn: 0,
        cashOut: paid,
      });
    }
  }

  for (const ln of loans) {
    if (ln.deletedAt || ln.status !== 'posted' || !ln.isPosted) continue;
    if (ln.cashboxId !== cashbox.id) continue;
    const rate = Number(ln.exchangeRate) || 1;
    if (ln.kind === 'cash' && (Number(ln.amount) || 0) > 0) {
      rawEvents.push({
        id: `ln_${ln.id}`,
        date: ln.date,
        refNo: ln.loanNo,
        sourceType: 'loan',
        description: `صرف قرض نقدي للمزارع: ${ln.farmerName}`,
        cashIn: 0,
        cashOut: roundMoney((Number(ln.amount) || 0) * rate),
      });
    }
    for (const rep of ln.repayments || []) {
      if (rep.method === 'cash' && (Number(rep.amount) || 0) > 0) {
        rawEvents.push({
          id: `rep_${ln.id}_${rep.id}`,
          date: rep.date,
          refNo: rep.refNo || ln.loanNo,
          sourceType: 'loan_repayment',
          description: `تحصيل سداد قرض (${ln.loanNo}) من ${ln.farmerName}`,
          cashIn: roundMoney((Number(rep.amount) || 0) * rate),
          cashOut: 0,
        });
      }
    }
  }

  for (const st of settlements) {
    if (st.deletedAt || st.status !== 'posted' || !st.isPosted) continue;
    if (st.cashboxId !== cashbox.id) continue;
    const paid = roundMoney((Number(st.paidNow) || 0) * (Number(st.exchangeRate) || 1));
    if (paid > 0) {
      rawEvents.push({
        id: `st_${st.id}`,
        date: st.date,
        refNo: st.settlementNo,
        sourceType: 'settlement',
        description: `صرف تسوية مستحقات المزارع: ${st.farmerName}`,
        cashIn: 0,
        cashOut: paid,
      });
    }
  }

  rawEvents.sort((a, b) => {
    const cmp = a.date.localeCompare(b.date);
    return cmp !== 0 ? cmp : a.refNo.localeCompare(b.refNo);
  });

  const initialOpeningBalance = roundMoney(Number(cashbox.openingBalance) || 0);
  let periodOpeningBalance = initialOpeningBalance;
  let allTimeIn = 0;
  let allTimeOut = 0;
  let totalIn = 0;
  let totalOut = 0;
  let running = initialOpeningBalance;
  const rows: CashboxStatementRow[] = [];

  for (const ev of rawEvents) {
    allTimeIn = roundMoney(allTimeIn + ev.cashIn);
    allTimeOut = roundMoney(allTimeOut + ev.cashOut);

    if (fromDate && ev.date < fromDate) {
      periodOpeningBalance = roundMoney(periodOpeningBalance + ev.cashIn - ev.cashOut);
      running = periodOpeningBalance;
      continue;
    }
    if (toDate && ev.date > toDate) continue;

    running = roundMoney(running + ev.cashIn - ev.cashOut);
    totalIn = roundMoney(totalIn + ev.cashIn);
    totalOut = roundMoney(totalOut + ev.cashOut);
    rows.push({
      ...ev,
      runningBalance: running,
    });
  }

  const netChange = roundMoney(totalIn - totalOut);
  const closingBalance = roundMoney(periodOpeningBalance + netChange);
  const allTimeClosing = roundMoney(initialOpeningBalance + allTimeIn - allTimeOut);

  return {
    cashboxId: cashbox.id,
    currencyCode: cashbox.currencyCode,
    initialOpeningBalance,
    periodOpeningBalance,
    totalIn,
    totalOut,
    netChange,
    closingBalance,
    allTimeIn,
    allTimeOut,
    allTimeClosing,
    rows,
  };
}

export interface GeneralLedgerRow {
  id: string;
  date: string;
  docType: 'invoice' | 'journal';
  docId?: string;
  refNo: string;
  description: string;
  debit: number;
  credit: number;
  balance: number;
}

export function computeGeneralLedgerStatement(params: {
  account?: ChartAccount | null;
  journalEntries: JournalEntry[];
  fromDate?: string;
  toDate?: string;
  currencyCodes?: string[];
}) {
  const { account, journalEntries, fromDate = '', toDate = '', currencyCodes = [] } = params;
  if (!account) {
    return { acc: null, periodOpening: 0, rows: [] as GeneralLedgerRow[], closing: 0 };
  }

  const normalizedCurrencies = currencyCodes.map((c) => c.trim().toUpperCase()).filter(Boolean);
  const filterByCurrency = normalizedCurrencies.length > 0;

  const sign = account.nature === 'مدين' ? 1 : -1;
  let periodOpening = filterByCurrency ? 0 : roundMoney(Number(account.openingBalance) || 0);
  const rows: GeneralLedgerRow[] = [];

  for (const je of journalEntries) {
    if (je.deletedAt || !je.isPosted || je.status !== 'posted') continue;
    if (toDate && je.date > toDate) continue;

    for (const l of je.lines || []) {
      if (l.accountId !== account.id && l.accountCode !== account.code) continue;
      const lineCurrency = (l.currencyCode || je.currencyCode || 'YER').trim().toUpperCase();
      if (filterByCurrency && !normalizedCurrencies.includes(lineCurrency)) continue;

      const rate = Number(l.exchangeRate) || Number(je.exchangeRate) || 1;
      const debit = roundMoney((Number(l.debit) || 0) * rate);
      const credit = roundMoney((Number(l.credit) || 0) * rate);

      if (fromDate && je.date < fromDate) {
        periodOpening = roundMoney(periodOpening + (debit - credit) * sign);
        continue;
      }

      rows.push({
        id: `${je.id}_${l.id}`,
        date: je.date,
        docType: je.sourceType === 'invoice' ? 'invoice' : 'journal',
        docId: je.sourceType === 'invoice' ? je.sourceId : undefined,
        refNo: je.entryNo,
        description: `${l.description || je.description}${l.partyName ? ` (${l.partyName})` : ''}`,
        debit,
        credit,
        balance: 0,
      });
    }
  }

  rows.sort((a, b) => {
    const cmp = a.date.localeCompare(b.date);
    return cmp !== 0 ? cmp : a.refNo.localeCompare(b.refNo);
  });

  let running = periodOpening;
  const computed = rows.map((r) => {
    running = roundMoney(running + (r.debit - r.credit) * sign);
    return { ...r, balance: running };
  });

  return { acc: account, periodOpening, rows: computed, closing: running };
}

export interface TrialBalanceRow {
  acc: ChartAccount;
  openDeb: number;
  openCred: number;
  debitPeriod: number;
  creditPeriod: number;
  endingDebit: number;
  endingCredit: number;
}

export function computeTrialBalance(params: {
  chartAccounts: ChartAccount[];
  journalEntries: JournalEntry[];
  fromDate?: string;
  toDate?: string;
  currencyCodes?: string[];
  accountGroupIds?: string[];
}): TrialBalanceRow[] {
  const {
    chartAccounts,
    journalEntries,
    fromDate = '',
    toDate = '',
    currencyCodes = [],
    accountGroupIds = [],
  } = params;
  const normalizedCurrencies = currencyCodes.map((c) => c.trim().toUpperCase()).filter(Boolean);
  const filterByCurrency = normalizedCurrencies.length > 0;
  const filterByGroup = accountGroupIds.length > 0;

  const leafAccounts = chartAccounts.filter(
    (a) => !a.isGroup && !a.deletedAt && (!filterByGroup || accountGroupIds.includes(a.groupId))
  );

  return leafAccounts.map((acc) => {
    let priorDebit = 0;
    let priorCredit = 0;
    let debitPeriod = 0;
    let creditPeriod = 0;

    for (const je of journalEntries) {
      if (je.deletedAt || !je.isPosted || je.status !== 'posted') continue;
      if (toDate && je.date > toDate) continue;
      for (const l of je.lines || []) {
        if (l.accountId !== acc.id && l.accountCode !== acc.code) continue;
        const lineCurrency = (l.currencyCode || je.currencyCode || 'YER').trim().toUpperCase();
        if (filterByCurrency && !normalizedCurrencies.includes(lineCurrency)) continue;

        const rate = Number(l.exchangeRate) || Number(je.exchangeRate) || 1;
        const deb = (Number(l.debit) || 0) * rate;
        const cred = (Number(l.credit) || 0) * rate;
        if (fromDate && je.date < fromDate) {
          priorDebit += deb;
          priorCredit += cred;
        } else {
          debitPeriod += deb;
          creditPeriod += cred;
        }
      }
    }

    const baseOpeningSigned =
      (filterByCurrency
        ? 0
        : acc.nature === 'مدين'
          ? Number(acc.openingBalance) || 0
          : -(Number(acc.openingBalance) || 0)) +
      (priorDebit - priorCredit);
    const openDeb = baseOpeningSigned > 0 ? roundMoney(baseOpeningSigned) : 0;
    const openCred = baseOpeningSigned < 0 ? roundMoney(Math.abs(baseOpeningSigned)) : 0;

    const cleanDebitPeriod = roundMoney(debitPeriod);
    const cleanCreditPeriod = roundMoney(creditPeriod);
    const net = roundMoney(openDeb - openCred + (cleanDebitPeriod - cleanCreditPeriod));

    return {
      acc,
      openDeb,
      openCred,
      debitPeriod: cleanDebitPeriod,
      creditPeriod: cleanCreditPeriod,
      endingDebit: net > 0 ? net : 0,
      endingCredit: net < 0 ? Math.abs(net) : 0,
    };
  });
}

// Req #25: Scheduled backup next-run & due calculation
export function computeNextBackupRunAt(config: ScheduledBackupConfig, fromDate = new Date()): string | null {
  if (!config.enabled) return null;
  if (config.frequency === 'hourly') {
    const hours = Math.max(1, Number(config.intervalHours) || 1);
    return new Date(fromDate.getTime() + hours * 3600 * 1000).toISOString();
  }
  const [hhStr, mmStr] = (config.timeOfDay || '23:00').split(':');
  const hh = Math.max(0, Math.min(23, Number(hhStr) || 0));
  const mm = Math.max(0, Math.min(59, Number(mmStr) || 0));
  const candidate = new Date(fromDate.getTime());
  candidate.setHours(hh, mm, 0, 0);
  const stepDays = config.frequency === 'weekly' ? 7 : 1;
  if (candidate.getTime() <= fromDate.getTime()) {
    candidate.setDate(candidate.getDate() + stepDays);
  }
  return candidate.toISOString();
}

export function shouldRunScheduledBackup(config: ScheduledBackupConfig, now = new Date()): boolean {
  if (!config.enabled) return false;
  if (config.nextRunAt) {
    const nextMs = Date.parse(config.nextRunAt);
    if (Number.isFinite(nextMs)) {
      return now.getTime() >= nextMs;
    }
  }
  const lastMs = config.lastRunAt ? Date.parse(config.lastRunAt) : Number.NaN;
  if (!Number.isFinite(lastMs)) {
    if (config.frequency === 'hourly') return true;
    const [hhStr, mmStr] = (config.timeOfDay || '23:00').split(':');
    const scheduledToday = new Date(now.getTime());
    scheduledToday.setHours(Number(hhStr) || 0, Number(mmStr) || 0, 0, 0);
    return now.getTime() >= scheduledToday.getTime();
  }
  const intervalMs =
    config.frequency === 'hourly'
      ? Math.max(1, Number(config.intervalHours) || 1) * 3600 * 1000
      : config.frequency === 'weekly'
        ? 7 * 24 * 3600 * 1000
        : 24 * 3600 * 1000;
  return now.getTime() - lastMs >= intervalMs;
}

// Req #27: Cash supplier invoice sets paidAmount = netPayable so remainingBalance = 0 while leaving grid lines unconstrained
export function computeCashSaleNormalizedPaidAmount(
  saleType: ConsignmentInvoice['saleType'],
  netPayable: number,
  currentPaidAmount: number
): number {
  if (saleType === 'نقد') {
    return Math.max(0, roundMoney(Number(netPayable) || 0));
  }
  return Math.max(0, roundMoney(Number(currentPaidAmount) || 0));
}

// Req #7: Subtract 10 calendar days from last movement date to today
export function shiftIsoDateDays(isoDate: string, deltaDays: number): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec((isoDate || '').trim());
  if (!m) return '';
  const dt = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  dt.setUTCDate(dt.getUTCDate() + deltaDays);
  return dt.toISOString().slice(0, 10);
}

export function computePartyLastMovementWindow(
  movementDates: string[],
  todayIso = new Date().toISOString().slice(0, 10)
): { fromDate: string; toDate: string; lastMovementDate: string | null } {
  const validDates = movementDates
    .map((d) => String(d || '').slice(0, 10))
    .filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d))
    .sort();
  const lastMovementDate = validDates.length > 0 ? validDates[validDates.length - 1] : null;
  const anchor = lastMovementDate || todayIso;
  const fromDate = shiftIsoDateDays(anchor, -10) || todayIso;
  return {
    fromDate,
    toDate: todayIso,
    lastMovementDate,
  };
}

// Req #8: Generic column sorting for report tables
export function nextSortState<K extends string>(
  current: SortState<K> | null,
  key: K
): SortState<K> | null {
  if (!current || current.key !== key) {
    return { key, direction: 'asc' };
  }
  if (current.direction === 'asc') {
    return { key, direction: 'desc' };
  }
  return null;
}

export function sortTableRows<T>(
  rows: T[],
  sort: SortState<string> | null,
  accessors: Record<string, (row: T) => string | number | null | undefined>
): T[] {
  if (!sort) return rows;
  const accessor = accessors[sort.key];
  if (!accessor) return rows;
  const factor = sort.direction === 'asc' ? 1 : -1;
  return rows
    .map((row, index) => ({ row, index }))
    .sort((a, b) => {
      const va = accessor(a.row);
      const vb = accessor(b.row);
      if (va === vb) return a.index - b.index;
      if (va === null || va === undefined || va === '') return 1;
      if (vb === null || vb === undefined || vb === '') return -1;
      if (typeof va === 'number' && typeof vb === 'number') {
        if (va === vb) return a.index - b.index;
        return (va - vb) * factor;
      }
      const cmp = String(va).localeCompare(String(vb), 'ar', { numeric: true, sensitivity: 'base' });
      return cmp !== 0 ? cmp * factor : a.index - b.index;
    })
    .map((entry) => entry.row);
}

// ============================================================================
// Req #11: Pure Report Engines (Currencies, Fees, Customer Sales/Invoices, Supplier Invoices)
// ============================================================================

export interface CurrencyReportRow {
  code: string;
  name: string;
  symbol: string;
  exchangeRate: number;
  isDefault: boolean;
  invoiceCount: number;
  invoiceTotalNative: number;
  invoiceTotalBase: number;
  receiptVouchersBase: number;
  paymentVouchersBase: number;
  loansBase: number;
  settlementsBase: number;
  journalDebitBase: number;
  journalCreditBase: number;
  netMovementBase: number;
}

export function computeCurrenciesReport(params: {
  currencies: Currency[];
  invoices: ConsignmentInvoice[];
  vouchers: Voucher[];
  loans: FarmerLoan[];
  settlements: FarmerSettlement[];
  journalEntries: JournalEntry[];
  fromDate?: string;
  toDate?: string;
  currencyCodes?: string[];
}): CurrencyReportRow[] {
  const {
    currencies,
    invoices,
    vouchers,
    loans,
    settlements,
    journalEntries,
    fromDate = '',
    toDate = '',
    currencyCodes = [],
  } = params;
  const selectedCodes = currencyCodes.map((c) => c.trim().toUpperCase()).filter(Boolean);
  const inRange = (d: string) => (!fromDate || d >= fromDate) && (!toDate || d <= toDate);

  const buckets = new Map<string, CurrencyReportRow>();
  const ensureBucket = (codeRaw: string): CurrencyReportRow => {
    const code = (codeRaw || 'YER').trim().toUpperCase();
    const existing = buckets.get(code);
    if (existing) return existing;
    const meta = currencies.find((c) => c.code.toUpperCase() === code);
    const created: CurrencyReportRow = {
      code,
      name: meta?.name || code,
      symbol: meta?.symbol || code,
      exchangeRate: meta?.exchangeRate || 1,
      isDefault: Boolean(meta?.isDefault),
      invoiceCount: 0,
      invoiceTotalNative: 0,
      invoiceTotalBase: 0,
      receiptVouchersBase: 0,
      paymentVouchersBase: 0,
      loansBase: 0,
      settlementsBase: 0,
      journalDebitBase: 0,
      journalCreditBase: 0,
      netMovementBase: 0,
    };
    buckets.set(code, created);
    return created;
  };

  for (const c of currencies) {
    if (!c.deletedAt) ensureBucket(c.code);
  }

  for (const inv of invoices) {
    if (inv.deletedAt || !inv.isPosted || inv.status !== 'posted' || !inRange(inv.date)) continue;
    const row = ensureBucket(inv.currencyCode);
    const t = calculateInvoiceTotals(inv);
    const rate = Number(inv.exchangeRate) || row.exchangeRate || 1;
    row.invoiceCount += 1;
    row.invoiceTotalNative = roundMoney(row.invoiceTotalNative + t.totalSales);
    row.invoiceTotalBase = roundMoney(row.invoiceTotalBase + t.totalSales * rate);
  }

  for (const v of vouchers) {
    if (v.deletedAt || !v.isPosted || v.status !== 'posted' || !inRange(v.date)) continue;
    const row = ensureBucket(v.currencyCode);
    const base = (Number(v.amount) || 0) * (Number(v.exchangeRate) || 1);
    if (v.type === 'receipt') {
      row.receiptVouchersBase = roundMoney(row.receiptVouchersBase + base);
    } else {
      row.paymentVouchersBase = roundMoney(row.paymentVouchersBase + base);
    }
  }

  for (const ln of loans) {
    if (ln.deletedAt || !ln.isPosted || ln.status !== 'posted' || !inRange(ln.date)) continue;
    const row = ensureBucket(ln.currencyCode);
    row.loansBase = roundMoney(row.loansBase + (Number(ln.amount) || 0) * (Number(ln.exchangeRate) || 1));
  }

  for (const st of settlements) {
    if (st.deletedAt || !st.isPosted || st.status !== 'posted' || !inRange(st.date)) continue;
    const row = ensureBucket(st.currencyCode);
    row.settlementsBase = roundMoney(row.settlementsBase + (Number(st.paidNow) || 0) * (Number(st.exchangeRate) || 1));
  }

  for (const je of journalEntries) {
    if (je.deletedAt || !je.isPosted || je.status !== 'posted' || !inRange(je.date)) continue;
    for (const line of je.lines || []) {
      const code = (line.currencyCode || je.currencyCode || 'YER').trim().toUpperCase();
      const row = ensureBucket(code);
      const rate = Number(line.exchangeRate) || Number(je.exchangeRate) || 1;
      row.journalDebitBase = roundMoney(row.journalDebitBase + (Number(line.debit) || 0) * rate);
      row.journalCreditBase = roundMoney(row.journalCreditBase + (Number(line.credit) || 0) * rate);
    }
  }

  return Array.from(buckets.values())
    .filter((r) => selectedCodes.length === 0 || selectedCodes.includes(r.code))
    .map((r) => ({
      ...r,
      netMovementBase: roundMoney(
        r.invoiceTotalBase + r.receiptVouchersBase - r.paymentVouchersBase - r.loansBase - r.settlementsBase
      ),
    }))
    .sort((a, b) => (a.isDefault === b.isDefault ? a.code.localeCompare(b.code) : a.isDefault ? -1 : 1));
}

export interface FeesReportRow {
  id: string;
  invoiceId: string;
  refNo: string;
  date: string;
  farmerId: string;
  farmerName: string;
  brokerName: string;
  customerId: string;
  customerName: string;
  item: string;
  qty: number;
  price: number;
  lineTotalNative: number;
  feeNative: number;
  feeBase: number;
  currencyCode: string;
  exchangeRate: number;
  branchId?: string;
}

export function computeFeesReport(params: {
  invoices: ConsignmentInvoice[];
  fromDate?: string;
  toDate?: string;
  customerIds?: string[];
  supplierIds?: string[];
  brokerNames?: string[];
  branchIds?: string[];
  currencyCodes?: string[];
}): FeesReportRow[] {
  const {
    invoices,
    fromDate = '',
    toDate = '',
    customerIds = [],
    supplierIds = [],
    brokerNames = [],
    branchIds = [],
    currencyCodes = [],
  } = params;
  const normCurr = currencyCodes.map((c) => c.trim().toUpperCase()).filter(Boolean);
  const normBrokers = brokerNames.map((b) => b.trim()).filter(Boolean);
  const rows: FeesReportRow[] = [];

  for (const inv of invoices) {
    if (inv.deletedAt || !inv.isPosted || inv.status !== 'posted') continue;
    if (fromDate && inv.date < fromDate) continue;
    if (toDate && inv.date > toDate) continue;
    if (branchIds.length > 0) {
      const invBranch = inv.branchId || 'branch_main';
      if (!branchIds.includes(invBranch)) continue;
    }
    if (supplierIds.length > 0 && !supplierIds.includes(inv.farmerId)) continue;
    const invBroker = (inv.brokerName || '').trim();
    if (normBrokers.length > 0 && !normBrokers.includes(invBroker)) continue;
    const invRate = Number(inv.exchangeRate) || 1;

    for (const line of inv.creditLines || []) {
      const feeNative = roundMoney(Number(line.fees) || 0);
      if (feeNative <= 0) continue;
      if (customerIds.length > 0 && !customerIds.includes(line.customerId)) continue;
      const curr = (line.currencyCode || inv.currencyCode || 'YER').trim().toUpperCase();
      if (normCurr.length > 0 && !normCurr.includes(curr)) continue;
      const rate = Number(line.exchangeRate) || invRate || 1;
      rows.push({
        id: `${inv.id}_${line.id}`,
        invoiceId: inv.id,
        refNo: inv.refNo,
        date: line.date || inv.date,
        farmerId: inv.farmerId,
        farmerName: inv.farmerName,
        brokerName: invBroker || '-',
        customerId: line.customerId,
        customerName: line.customerName,
        item: line.item,
        qty: Number(line.qty) || 0,
        price: Number(line.price) || 0,
        lineTotalNative: roundMoney((Number(line.qty) || 0) * (Number(line.price) || 0)),
        feeNative,
        feeBase: roundMoney(feeNative * rate),
        currencyCode: curr,
        exchangeRate: rate,
        branchId: inv.branchId,
      });
    }
  }

  return rows.sort((a, b) => {
    const cmp = b.date.localeCompare(a.date);
    return cmp !== 0 ? cmp : b.refNo.localeCompare(a.refNo);
  });
}

export interface CustomerSalesSummaryRow {
  customerId: string;
  code: string;
  name: string;
  groupId: string;
  groupName: string;
  invoiceCount: number;
  lineCount: number;
  totalQty: number;
  grossCreditSalesBase: number;
  feesBase: number;
  totalDebitBase: number;
  receiptsBase: number;
  openingBalance: number;
  closingBalance: number;
}

export function computeCustomerSalesSummaryReport(params: {
  customers: CreditCustomer[];
  customerGroups: CustomerGroup[];
  invoices: ConsignmentInvoice[];
  vouchers: Voucher[];
  fromDate?: string;
  toDate?: string;
  customerIds?: string[];
  groupIds?: string[];
  currencyCodes?: string[];
}): CustomerSalesSummaryRow[] {
  const {
    customers,
    customerGroups,
    invoices,
    vouchers,
    fromDate = '',
    toDate = '',
    customerIds = [],
    groupIds = [],
    currencyCodes = [],
  } = params;
  const normCurr = currencyCodes.map((c) => c.trim().toUpperCase()).filter(Boolean);
  const groupNameMap = new Map(customerGroups.map((g) => [g.id, g.name]));

  const targetCustomers = customers.filter((c) => {
    if (c.deletedAt) return false;
    if (customerIds.length > 0 && !customerIds.includes(c.id)) return false;
    if (groupIds.length > 0 && !groupIds.includes(c.groupId)) return false;
    return true;
  });

  const rows: CustomerSalesSummaryRow[] = [];
  for (const cust of targetCustomers) {
    let lineCount = 0;
    let totalQty = 0;
    let grossCreditSalesBase = 0;
    let feesBase = 0;
    let receiptsBase = 0;
    const invoiceSet = new Set<string>();
    const openingBalance = normCurr.length > 0 ? 0 : roundMoney(Number(cust.openingBalance) || 0);

    for (const inv of invoices) {
      if (inv.deletedAt || !inv.isPosted || inv.status !== 'posted') continue;
      if (fromDate && inv.date < fromDate) continue;
      if (toDate && inv.date > toDate) continue;
      const invRate = Number(inv.exchangeRate) || 1;

      for (const line of inv.creditLines || []) {
        if (line.customerId !== cust.id && line.customerName !== cust.name) continue;
        const curr = (line.currencyCode || inv.currencyCode || 'YER').trim().toUpperCase();
        if (normCurr.length > 0 && !normCurr.includes(curr)) continue;
        const rate = Number(line.exchangeRate) || invRate || 1;
        invoiceSet.add(inv.id);
        lineCount += 1;
        totalQty = roundDecimal(totalQty + (Number(line.qty) || 0), 3);
        grossCreditSalesBase = roundMoney(
          grossCreditSalesBase + (Number(line.qty) || 0) * (Number(line.price) || 0) * rate
        );
        feesBase = roundMoney(feesBase + (Number(line.fees) || 0) * rate);
      }
    }

    for (const v of vouchers) {
      if (v.deletedAt || !v.isPosted || v.status !== 'posted') continue;
      if (v.partyType !== 'customer') continue;
      if (v.partyId !== cust.id && v.partyName !== cust.name) continue;
      if (fromDate && v.date < fromDate) continue;
      if (toDate && v.date > toDate) continue;
      const curr = (v.currencyCode || 'YER').trim().toUpperCase();
      if (normCurr.length > 0 && !normCurr.includes(curr)) continue;
      const base = (Number(v.amount) || 0) * (Number(v.exchangeRate) || 1);
      if (v.type === 'receipt') receiptsBase = roundMoney(receiptsBase + base);
      else receiptsBase = roundMoney(receiptsBase - base);
    }

    const totalDebitBase = roundMoney(grossCreditSalesBase + feesBase);
    const closingBalance = roundMoney(openingBalance + totalDebitBase - receiptsBase);
    rows.push({
      customerId: cust.id,
      code: cust.code,
      name: cust.name,
      groupId: cust.groupId,
      groupName: groupNameMap.get(cust.groupId) || '-',
      invoiceCount: invoiceSet.size,
      lineCount,
      totalQty,
      grossCreditSalesBase,
      feesBase,
      totalDebitBase,
      receiptsBase,
      openingBalance,
      closingBalance,
    });
  }

  return rows;
}

export interface CustomerSalesDetailedRow {
  id: string;
  invoiceId: string;
  refNo: string;
  date: string;
  farmerName: string;
  customerId: string;
  customerName: string;
  item: string;
  qty: number;
  price: number;
  lineTotalNative: number;
  feesNative: number;
  totalWithFeesNative: number;
  totalWithFeesBase: number;
  currencyCode: string;
  exchangeRate: number;
}

export function computeCustomerSalesDetailedReport(params: {
  invoices: ConsignmentInvoice[];
  fromDate?: string;
  toDate?: string;
  customerIds?: string[];
  currencyCodes?: string[];
  itemSearch?: string;
}): CustomerSalesDetailedRow[] {
  const { invoices, fromDate = '', toDate = '', customerIds = [], currencyCodes = [], itemSearch = '' } = params;
  const normCurr = currencyCodes.map((c) => c.trim().toUpperCase()).filter(Boolean);
  const qItem = itemSearch.trim().toLowerCase();
  const rows: CustomerSalesDetailedRow[] = [];

  for (const inv of invoices) {
    if (inv.deletedAt || !inv.isPosted || inv.status !== 'posted') continue;
    if (fromDate && inv.date < fromDate) continue;
    if (toDate && inv.date > toDate) continue;
    const invRate = Number(inv.exchangeRate) || 1;

    for (const line of inv.creditLines || []) {
      if (customerIds.length > 0 && !customerIds.includes(line.customerId)) continue;
      const curr = (line.currencyCode || inv.currencyCode || 'YER').trim().toUpperCase();
      if (normCurr.length > 0 && !normCurr.includes(curr)) continue;
      if (qItem && !(line.item || '').toLowerCase().includes(qItem)) continue;

      const rate = Number(line.exchangeRate) || invRate || 1;
      const qty = Number(line.qty) || 0;
      const price = Number(line.price) || 0;
      const lineTotalNative = roundMoney(qty * price);
      const feesNative = roundMoney(Number(line.fees) || 0);
      const totalWithFeesNative = roundMoney(lineTotalNative + feesNative);
      rows.push({
        id: `${inv.id}_${line.id}`,
        invoiceId: inv.id,
        refNo: inv.refNo,
        date: line.date || inv.date,
        farmerName: inv.farmerName,
        customerId: line.customerId,
        customerName: line.customerName,
        item: line.item,
        qty,
        price,
        lineTotalNative,
        feesNative,
        totalWithFeesNative,
        totalWithFeesBase: roundMoney(totalWithFeesNative * rate),
        currencyCode: curr,
        exchangeRate: rate,
      });
    }
  }

  return rows.sort((a, b) => {
    const cmp = b.date.localeCompare(a.date);
    return cmp !== 0 ? cmp : b.refNo.localeCompare(a.refNo);
  });
}

export interface CustomerInvoiceRow {
  id: string;
  invoiceId: string;
  refNo: string;
  entryNo: string;
  date: string;
  farmerName: string;
  customerId: string;
  customerName: string;
  itemsSummary: string;
  lineCount: number;
  totalQty: number;
  creditSalesBase: number;
  feesBase: number;
  totalWithFeesBase: number;
  currencyCode: string;
}

export function computeCustomerInvoicesReport(params: {
  invoices: ConsignmentInvoice[];
  fromDate?: string;
  toDate?: string;
  customerIds?: string[];
  currencyCodes?: string[];
}): CustomerInvoiceRow[] {
  const { invoices, fromDate = '', toDate = '', customerIds = [], currencyCodes = [] } = params;
  const normCurr = currencyCodes.map((c) => c.trim().toUpperCase()).filter(Boolean);
  const rows: CustomerInvoiceRow[] = [];

  for (const inv of invoices) {
    if (inv.deletedAt || !inv.isPosted || inv.status !== 'posted') continue;
    if (fromDate && inv.date < fromDate) continue;
    if (toDate && inv.date > toDate) continue;
    const invRate = Number(inv.exchangeRate) || 1;

    const byCustomer = new Map<
      string,
      {
        customerId: string;
        customerName: string;
        items: Set<string>;
        lineCount: number;
        totalQty: number;
        creditSalesBase: number;
        feesBase: number;
        currencySet: Set<string>;
      }
    >();

    for (const line of inv.creditLines || []) {
      if (customerIds.length > 0 && !customerIds.includes(line.customerId)) continue;
      const curr = (line.currencyCode || inv.currencyCode || 'YER').trim().toUpperCase();
      if (normCurr.length > 0 && !normCurr.includes(curr)) continue;
      const key = line.customerId || line.customerName;
      const rate = Number(line.exchangeRate) || invRate || 1;
      const bucket = byCustomer.get(key) || {
        customerId: line.customerId,
        customerName: line.customerName,
        items: new Set<string>(),
        lineCount: 0,
        totalQty: 0,
        creditSalesBase: 0,
        feesBase: 0,
        currencySet: new Set<string>(),
      };
      if (line.item) bucket.items.add(line.item);
      bucket.currencySet.add(curr);
      bucket.lineCount += 1;
      bucket.totalQty = roundDecimal(bucket.totalQty + (Number(line.qty) || 0), 3);
      bucket.creditSalesBase = roundMoney(
        bucket.creditSalesBase + (Number(line.qty) || 0) * (Number(line.price) || 0) * rate
      );
      bucket.feesBase = roundMoney(bucket.feesBase + (Number(line.fees) || 0) * rate);
      byCustomer.set(key, bucket);
    }

    for (const [key, b] of byCustomer.entries()) {
      rows.push({
        id: `${inv.id}_${key}`,
        invoiceId: inv.id,
        refNo: inv.refNo,
        entryNo: inv.entryNo || '-',
        date: inv.date,
        farmerName: inv.farmerName,
        customerId: b.customerId,
        customerName: b.customerName,
        itemsSummary: Array.from(b.items).join('، ') || inv.defaultItem,
        lineCount: b.lineCount,
        totalQty: b.totalQty,
        creditSalesBase: b.creditSalesBase,
        feesBase: b.feesBase,
        totalWithFeesBase: roundMoney(b.creditSalesBase + b.feesBase),
        currencyCode: Array.from(b.currencySet).join('/'),
      });
    }
  }

  return rows.sort((a, b) => {
    const cmp = b.date.localeCompare(a.date);
    return cmp !== 0 ? cmp : b.refNo.localeCompare(a.refNo);
  });
}

export interface SupplierInvoiceSummaryRow {
  farmerId: string;
  code: string;
  name: string;
  groupId: string;
  groupName: string;
  invoiceCount: number;
  totalQty: number;
  cashTotalBase: number;
  creditTotalBase: number;
  totalSalesBase: number;
  commissionBase: number;
  expensesBase: number;
  discountsBase: number;
  netPayableBase: number;
  paidAmountBase: number;
  remainingBalanceBase: number;
}

export function computeSupplierInvoicesSummaryReport(params: {
  farmers: FarmerSupplier[];
  supplierGroups: SupplierGroup[];
  invoices: ConsignmentInvoice[];
  fromDate?: string;
  toDate?: string;
  supplierIds?: string[];
  groupIds?: string[];
  currencyCodes?: string[];
}): SupplierInvoiceSummaryRow[] {
  const {
    farmers,
    supplierGroups,
    invoices,
    fromDate = '',
    toDate = '',
    supplierIds = [],
    groupIds = [],
    currencyCodes = [],
  } = params;
  const normCurr = currencyCodes.map((c) => c.trim().toUpperCase()).filter(Boolean);
  const groupNameMap = new Map(supplierGroups.map((g) => [g.id, g.name]));

  const targetFarmers = farmers.filter((f) => {
    if (f.deletedAt) return false;
    if (supplierIds.length > 0 && !supplierIds.includes(f.id)) return false;
    if (groupIds.length > 0 && !groupIds.includes(f.groupId)) return false;
    return true;
  });

  return targetFarmers.map((farmer) => {
    let invoiceCount = 0;
    let totalQty = 0;
    let cashTotalBase = 0;
    let creditTotalBase = 0;
    let totalSalesBase = 0;
    let commissionBase = 0;
    let expensesBase = 0;
    let discountsBase = 0;
    let netPayableBase = 0;
    let paidAmountBase = 0;
    let remainingBalanceBase = 0;

    for (const inv of invoices) {
      if (inv.deletedAt || !inv.isPosted || inv.status !== 'posted') continue;
      if (inv.farmerId !== farmer.id) continue;
      if (fromDate && inv.date < fromDate) continue;
      if (toDate && inv.date > toDate) continue;
      const curr = (inv.currencyCode || 'YER').trim().toUpperCase();
      if (normCurr.length > 0 && !normCurr.includes(curr)) continue;

      const rate = Number(inv.exchangeRate) || 1;
      const t = calculateInvoiceTotals(inv);
      invoiceCount += 1;
      totalQty = roundDecimal(totalQty + t.totalQty, 3);
      cashTotalBase = roundMoney(cashTotalBase + t.cashTotal * rate);
      creditTotalBase = roundMoney(creditTotalBase + t.creditTotal * rate);
      totalSalesBase = roundMoney(totalSalesBase + t.totalSales * rate);
      commissionBase = roundMoney(commissionBase + t.appliedCommission * rate);
      expensesBase = roundMoney(expensesBase + t.totalExpenses * rate);
      discountsBase = roundMoney(discountsBase + (Number(inv.discounts) || 0) * rate);
      netPayableBase = roundMoney(netPayableBase + t.netPayable * rate);
      paidAmountBase = roundMoney(paidAmountBase + (Number(inv.paidAmount) || 0) * rate);
      remainingBalanceBase = roundMoney(remainingBalanceBase + t.remainingBalance * rate);
    }

    return {
      farmerId: farmer.id,
      code: farmer.code,
      name: farmer.name,
      groupId: farmer.groupId,
      groupName: groupNameMap.get(farmer.groupId) || '-',
      invoiceCount,
      totalQty,
      cashTotalBase,
      creditTotalBase,
      totalSalesBase,
      commissionBase,
      expensesBase,
      discountsBase,
      netPayableBase,
      paidAmountBase,
      remainingBalanceBase,
    };
  });
}

export interface SupplierInvoiceDetailedRow {
  invoiceId: string;
  refNo: string;
  entryNo: string;
  date: string;
  farmerId: string;
  farmerName: string;
  groupName: string;
  brokerName: string;
  defaultItem: string;
  saleType: string;
  currencyCode: string;
  exchangeRate: number;
  totalQty: number;
  cashTotal: number;
  creditTotal: number;
  totalSales: number;
  appliedCommission: number;
  totalExpenses: number;
  discounts: number;
  netPayable: number;
  paidAmount: number;
  remainingBalance: number;
  netPayableBase: number;
  status: string;
}

export function computeSupplierInvoicesDetailedReport(params: {
  invoices: ConsignmentInvoice[];
  farmers: FarmerSupplier[];
  supplierGroups: SupplierGroup[];
  fromDate?: string;
  toDate?: string;
  supplierIds?: string[];
  groupIds?: string[];
  currencyCodes?: string[];
  includeDrafts?: boolean;
}): SupplierInvoiceDetailedRow[] {
  const {
    invoices,
    farmers,
    supplierGroups,
    fromDate = '',
    toDate = '',
    supplierIds = [],
    groupIds = [],
    currencyCodes = [],
    includeDrafts = false,
  } = params;
  const normCurr = currencyCodes.map((c) => c.trim().toUpperCase()).filter(Boolean);
  const farmerMap = new Map(farmers.map((f) => [f.id, f]));
  const groupMap = new Map(supplierGroups.map((g) => [g.id, g.name]));

  const rows: SupplierInvoiceDetailedRow[] = [];
  for (const inv of invoices) {
    if (inv.deletedAt) continue;
    if (!includeDrafts && (!inv.isPosted || inv.status !== 'posted')) continue;
    if (fromDate && inv.date < fromDate) continue;
    if (toDate && inv.date > toDate) continue;
    if (supplierIds.length > 0 && !supplierIds.includes(inv.farmerId)) continue;

    const farmer = farmerMap.get(inv.farmerId);
    if (groupIds.length > 0 && (!farmer || !groupIds.includes(farmer.groupId))) continue;
    const curr = (inv.currencyCode || 'YER').trim().toUpperCase();
    if (normCurr.length > 0 && !normCurr.includes(curr)) continue;

    const rate = Number(inv.exchangeRate) || 1;
    const t = calculateInvoiceTotals(inv);
    rows.push({
      invoiceId: inv.id,
      refNo: inv.refNo,
      entryNo: inv.entryNo || '-',
      date: inv.date,
      farmerId: inv.farmerId,
      farmerName: inv.farmerName,
      groupName: farmer ? groupMap.get(farmer.groupId) || '-' : '-',
      brokerName: inv.brokerName || '-',
      defaultItem: inv.defaultItem || '-',
      saleType: inv.saleType,
      currencyCode: curr,
      exchangeRate: rate,
      totalQty: t.totalQty,
      cashTotal: t.cashTotal,
      creditTotal: t.creditTotal,
      totalSales: t.totalSales,
      appliedCommission: t.appliedCommission,
      totalExpenses: t.totalExpenses,
      discounts: roundMoney(Number(inv.discounts) || 0),
      netPayable: t.netPayable,
      paidAmount: roundMoney(Number(inv.paidAmount) || 0),
      remainingBalance: t.remainingBalance,
      netPayableBase: roundMoney(t.netPayable * rate),
      status: inv.status,
    });
  }

  return rows.sort((a, b) => {
    const cmp = b.date.localeCompare(a.date);
    return cmp !== 0 ? cmp : b.refNo.localeCompare(a.refNo);
  });
}

export interface ItemProfitReportRow {
  productId: string;
  itemCode: string;
  itemName: string;
  category: string;
  baseUnit: string;
  invoiceCount: number;
  soldBaseQty: number;
  returnedBaseQty: number;
  netSoldBaseQty: number;
  grossSalesBase: number;
  discountBase: number;
  netSalesBase: number;
  cogsBase: number;
  netProfitBase: number;
  marginPercent: number;
}

export function computeItemProfitsReport(params: {
  salesInvoices: CommercialSalesInvoice[];
  salesReturns: SalesReturn[];
  produceItems: ProduceItem[];
  fromDate?: string;
  toDate?: string;
  branchIds?: string[];
  warehouseIds?: string[];
  customerIds?: string[];
  productIds?: string[];
  currencyCodes?: string[];
}): ItemProfitReportRow[] {
  const {
    salesInvoices,
    salesReturns,
    produceItems,
    fromDate = '',
    toDate = '',
    branchIds = [],
    warehouseIds = [],
    customerIds = [],
    productIds = [],
    currencyCodes = [],
  } = params;

  const normCurr = currencyCodes.map((c) => c.trim().toUpperCase()).filter(Boolean);
  const itemMetaMap = new Map(produceItems.map((p) => [p.id, p]));
  const accMap = new Map<
    string,
    ItemProfitReportRow & { invoiceSet: Set<string> }
  >();

  const ensureAcc = (productId: string, itemName: string, baseUnit: string) => {
    const existing = accMap.get(productId);
    if (existing) return existing;
    const meta = itemMetaMap.get(productId);
    const created: ItemProfitReportRow & { invoiceSet: Set<string> } = {
      productId,
      itemCode: meta?.code || '-',
      itemName: meta?.name || itemName || productId,
      category: meta?.category || '-',
      baseUnit: meta?.defaultUnit || baseUnit || '-',
      invoiceCount: 0,
      soldBaseQty: 0,
      returnedBaseQty: 0,
      netSoldBaseQty: 0,
      grossSalesBase: 0,
      discountBase: 0,
      netSalesBase: 0,
      cogsBase: 0,
      netProfitBase: 0,
      marginPercent: 0,
      invoiceSet: new Set<string>(),
    };
    accMap.set(productId, created);
    return created;
  };

  for (const inv of salesInvoices) {
    if (inv.deletedAt || !inv.isPosted || inv.status !== 'posted') continue;
    if (fromDate && inv.date < fromDate) continue;
    if (toDate && inv.date > toDate) continue;
    if (branchIds.length > 0 && !branchIds.includes(inv.branchId || 'branch_main')) continue;
    if (customerIds.length > 0 && !customerIds.includes(inv.customerId)) continue;
    const curr = (inv.currencyCode || 'YER').trim().toUpperCase();
    if (normCurr.length > 0 && !normCurr.includes(curr)) continue;
    const rate = Number(inv.exchangeRate) || 1;

    const invGrossAfterLineDisc = (inv.lines || []).reduce(
      (s, l) => s + Math.max(0, (Number(l.qty) || 0) * (Number(l.unitPrice) || 0) - (Number(l.discountAmount) || 0)),
      0
    );
    const headerDisc = Number(inv.headerDiscount) || 0;

    for (const line of inv.lines || []) {
      const whId = line.warehouseId || inv.warehouseId;
      if (warehouseIds.length > 0 && !warehouseIds.includes(whId)) continue;
      if (productIds.length > 0 && !productIds.includes(line.productId)) continue;

      const row = ensureAcc(line.productId, line.itemName, line.baseUnit || line.unit);
      row.invoiceSet.add(inv.id);
      const grossLine = roundMoney((Number(line.qty) || 0) * (Number(line.unitPrice) || 0));
      const lineDisc = roundMoney(Number(line.discountAmount) || 0);
      const netBeforeHeader = Math.max(0, grossLine - lineDisc);
      const shareOfHeaderDisc =
        invGrossAfterLineDisc > 0 ? (netBeforeHeader / invGrossAfterLineDisc) * headerDisc : 0;
      const netLineRev = Math.max(0, netBeforeHeader - shareOfHeaderDisc);
      const cogs = Number(line.cogsAmount) || 0;

      row.soldBaseQty = roundDecimal(row.soldBaseQty + (Number(line.baseQty) || Number(line.qty) || 0), 3);
      row.grossSalesBase = roundMoney(row.grossSalesBase + grossLine * rate);
      row.discountBase = roundMoney(row.discountBase + (lineDisc + shareOfHeaderDisc) * rate);
      row.netSalesBase = roundMoney(row.netSalesBase + netLineRev * rate);
      row.cogsBase = roundMoney(row.cogsBase + cogs * rate);
    }
  }

  for (const ret of salesReturns) {
    if (ret.deletedAt || !ret.isPosted || ret.status !== 'posted') continue;
    if (fromDate && ret.date < fromDate) continue;
    if (toDate && ret.date > toDate) continue;
    if (branchIds.length > 0 && !branchIds.includes(ret.branchId || 'branch_main')) continue;
    if (customerIds.length > 0 && !customerIds.includes(ret.customerId)) continue;
    const curr = (ret.currencyCode || 'YER').trim().toUpperCase();
    if (normCurr.length > 0 && !normCurr.includes(curr)) continue;
    const rate = Number(ret.exchangeRate) || 1;

    for (const line of ret.lines || []) {
      const whId = line.warehouseId || ret.warehouseId;
      if (warehouseIds.length > 0 && !warehouseIds.includes(whId)) continue;
      if (productIds.length > 0 && !productIds.includes(line.productId)) continue;

      const row = ensureAcc(line.productId, line.itemName, line.baseUnit || line.unit);
      const grossRet = roundMoney((Number(line.qty) || 0) * (Number(line.unitPrice) || 0));
      const discRet = roundMoney(Number(line.discountAmount) || 0);
      const netRet = Math.max(0, grossRet - discRet);
      const restoredCogs = Number(line.cogsAmount) || 0;

      row.returnedBaseQty = roundDecimal(
        row.returnedBaseQty + (Number(line.baseQty) || Number(line.qty) || 0),
        3
      );
      row.netSalesBase = roundMoney(row.netSalesBase - netRet * rate);
      row.cogsBase = roundMoney(row.cogsBase - restoredCogs * rate);
    }
  }

  return Array.from(accMap.values())
    .map((r) => {
      const netSoldBaseQty = roundDecimal(r.soldBaseQty - r.returnedBaseQty, 3);
      const netProfitBase = roundMoney(r.netSalesBase - r.cogsBase);
      const marginPercent =
        r.netSalesBase > 0 ? roundDecimal((netProfitBase / r.netSalesBase) * 100, 2) : 0;
      return {
        productId: r.productId,
        itemCode: r.itemCode,
        itemName: r.itemName,
        category: r.category,
        baseUnit: r.baseUnit,
        invoiceCount: r.invoiceSet.size,
        soldBaseQty: r.soldBaseQty,
        returnedBaseQty: r.returnedBaseQty,
        netSoldBaseQty,
        grossSalesBase: r.grossSalesBase,
        discountBase: r.discountBase,
        netSalesBase: r.netSalesBase,
        cogsBase: r.cogsBase,
        netProfitBase,
        marginPercent,
      };
    })
    .sort((a, b) => b.netProfitBase - a.netProfitBase);
}

export function isBranchAllowedForRecord(
  recordBranchId: string | undefined,
  selectedBranchIds: string[],
  permittedBranches: Branch[]
): boolean {
  const effectiveBranch = recordBranchId || 'branch_main';
  if (selectedBranchIds.length > 0) {
    return selectedBranchIds.includes(effectiveBranch);
  }
  if (permittedBranches.length > 0) {
    return permittedBranches.some((b) => b.id === effectiveBranch);
  }
  return true;
}





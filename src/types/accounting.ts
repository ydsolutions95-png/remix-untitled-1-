export type SaleType = 'آجل' | 'نقد' | 'مختلط';

export type DocumentStatus =
  | 'draft'
  | 'pending_review'
  | 'approved'
  | 'posted'
  | 'cancelled'
  | 'reversed';

export type CommercialDocumentStatus =
  | DocumentStatus
  | 'partially_received'
  | 'received'
  | 'partially_delivered'
  | 'delivered'
  | 'closed'
  | 'rejected'
  | 'completed';

export type UserRole =
  | 'SYSTEM_ADMIN'
  | 'AGENCY_MANAGER'
  | 'BRANCH_MANAGER'
  | 'RECEIVING_CLERK'
  | 'SALES_CLERK'
  | 'INVENTORY_MANAGER'
  | 'ACCOUNTANT'
  | 'CASHIER'
  | 'LOANS_OFFICER'
  | 'SETTLEMENTS_OFFICER'
  | 'BROKERS_OFFICER'
  | 'AUDITOR'
  | 'READ_ONLY'
  | 'PURCHASING_MANAGER'
  | 'PURCHASING_CLERK'
  | 'SALES_MANAGER'
  | 'STOREKEEPER'
  | 'INVENTORY_AUDITOR'
  | 'FINANCE_REVIEWER';

export type DomainPermission =
  | 'warehouses.view'
  | 'warehouses.manage'
  | 'inventory.view'
  | 'inventory.adjust'
  | 'inventory.transfer'
  | 'inventory.count'
  | 'inventory.count_approve'
  | 'inventory.convert_ownership'
  | 'inventory.cost.view'
  | 'inventory.valuation.view'
  | 'inventory.negative_stock'
  | 'purchases.view'
  | 'purchases.request'
  | 'purchases.order'
  | 'purchases.order_approve'
  | 'purchases.receipt'
  | 'purchases.invoice'
  | 'purchases.post'
  | 'purchases.return'
  | 'purchases.reverse'
  | 'sales.view'
  | 'sales.quote'
  | 'sales.order'
  | 'sales.order_approve'
  | 'sales.delivery'
  | 'sales.invoice'
  | 'sales.post'
  | 'sales.return'
  | 'sales.reverse'
  | 'sales.discount'
  | 'reports.commercial.view'
  | 'reports.profit.view'
  | 'reports.reconcile.view'
  | 'accounting.post'
  | 'accounting.reverse'
  | 'admin.manage';

export type UserStatus = 'active' | 'inactive' | 'suspended';

export interface OrgMetadata {
  orgId: string;
  branchId?: string;
  schemaVersion?: number;
  createdBy: string;
  createdAt?: unknown;
  updatedAt?: unknown;
  deletedAt?: string | null;
  deletedBy?: string | null;
  deletionReason?: string | null;
}

export type InvoiceExpenseKey = 'bags' | 'worker' | 'gate' | 'cash' | 'guard';

export type InvoiceExpenseMode = 'manual' | 'percent_of_sales' | 'fixed_per_unit' | 'tiered';

export type InvoiceExpenseTierBasis = 'qty' | 'sales';

export interface InvoiceExpenseTier {
  upTo: number;
  amount: number;
}

export interface InvoiceExpenseRule {
  key: InvoiceExpenseKey;
  label: string;
  mode: InvoiceExpenseMode;
  value: number;
  tierBasis?: InvoiceExpenseTierBasis;
  tiers: InvoiceExpenseTier[];
}

export type ScheduledBackupFrequency = 'hourly' | 'daily' | 'weekly';

export interface ScheduledBackupConfig {
  enabled: boolean;
  frequency: ScheduledBackupFrequency;
  intervalHours: number;
  timeOfDay: string;
  retentionCount: number;
  encrypt: boolean;
  lastRunAt?: string | null;
  nextRunAt?: string | null;
}

export interface ScheduledBackupRecord {
  id: string;
  orgId: string;
  createdBy: string;
  triggerType: 'manual' | 'scheduled';
  status?: 'success' | 'failed';
  encrypted: boolean;
  recordCount: number;
  byteSize: number;
  sizeBytes?: number;
  createdAt: string;
  notes?: string;
}

export type SortDirection = 'asc' | 'desc';

export interface SortState<K extends string = string> {
  key: K;
  direction: SortDirection;
}

export type InventoryValuationMethod = 'moving_avg' | 'fifo';

export interface SystemSettings {
  enableInvoiceFees: boolean;
  allowEditInvoiceFees: boolean;
  defaultInvoiceFee: number;
  showInvoiceLineDate: boolean;
  postWithdrawalsAsLumpSum: boolean;
  showCollectorsInCashboxes: boolean;
  enterKeyNavigation: boolean;
  autoPostEntries: boolean;
  mainCashboxAccountId: string;
  cashShortageAccountId: string;
  cashSurplusAccountId: string;
  invoiceExpenseRules: InvoiceExpenseRule[];
  backupSchedule?: ScheduledBackupConfig;
  defaultDocumentFromDate?: string;
  defaultDocumentToDate?: string;
  defaultInventoryValuationMethod?: InventoryValuationMethod;
  allowNegativeCommercialStock?: boolean;
  autoReserveOnSalesOrder?: boolean;
  requireGrnBeforePurchaseInvoice?: boolean;
  enableCommercialLineDiscount?: boolean;
  enableCommercialLineTax?: boolean;
  defaultCommercialInventoryAccountId?: string;
  defaultCommercialApAccountId?: string;
  defaultGrniAccountId?: string;
  defaultCommercialSalesAccountId?: string;
  defaultSalesReturnAccountId?: string;
  defaultCogsAccountId?: string;
  defaultInventoryVarianceAccountId?: string;
}

export interface Company {
  id: string;
  orgId: string;
  code: string;
  name: string;
  taxNo: string;
  phone: string;
  address: string;
  defaultCurrencyCode: string;
  enableInvoiceFees?: boolean;
  allowEditInvoiceFees?: boolean;
  defaultInvoiceFee?: number;
  showInvoiceLineDate?: boolean;
  postWithdrawalsAsLumpSum?: boolean;
  showCollectorsInCashboxes?: boolean;
  enterKeyNavigation?: boolean;
  autoPostEntries?: boolean;
  mainCashboxAccountId?: string;
  cashShortageAccountId?: string;
  cashSurplusAccountId?: string;
  invoiceExpenseRules?: InvoiceExpenseRule[];
  backupSchedule?: ScheduledBackupConfig;
  defaultDocumentFromDate?: string;
  defaultDocumentToDate?: string;
  defaultInventoryValuationMethod?: InventoryValuationMethod;
  allowNegativeCommercialStock?: boolean;
  autoReserveOnSalesOrder?: boolean;
  requireGrnBeforePurchaseInvoice?: boolean;
  enableCommercialLineDiscount?: boolean;
  enableCommercialLineTax?: boolean;
  defaultCommercialInventoryAccountId?: string;
  defaultCommercialApAccountId?: string;
  defaultGrniAccountId?: string;
  defaultCommercialSalesAccountId?: string;
  defaultSalesReturnAccountId?: string;
  defaultCogsAccountId?: string;
  defaultInventoryVarianceAccountId?: string;
  isActive: boolean;
  schemaVersion?: number;
  createdBy: string;
  createdAt?: unknown;
  updatedAt?: unknown;
  deletedAt?: string | null;
  deletedBy?: string | null;
  deletionReason?: string | null;
}

export interface Branch extends OrgMetadata {
  id: string;
  code: string;
  name: string;
  city: string;
  warehouseName: string;
  isMain: boolean;
  isActive: boolean;
}

export interface SchemaMigration {
  id: string;
  orgId: string;
  version: number;
  name: string;
  description: string;
  appliedAt: string;
  appliedBy: string;
  affectedCount: number;
  status: 'applied';
}

export interface UserProfile {
  uid: string;
  displayName: string;
  role: UserRole;
  status: UserStatus;
  branch?: string;
  branchId?: string;
  orgId: string;
  allowedOrgIds?: string[];
  allowedBranchIds?: string[];
  allowedWarehouseIds?: string[];
  maxDiscountPercent?: number | null;
  maxApprovalAmount?: number | null;
  customPermissions?: DomainPermission[];
  customShortcuts?: AppTab[];
  email?: string;
  phone?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface CashSaleLine {
  id: string;
  item: string;
  brokerName: string;
  qty: number;
  price: number;
  currencyCode: string;
  exchangeRate: number;
  date: string;
  sortOrder: number;
}

export interface CreditSaleLine {
  id: string;
  item: string;
  customerId: string;
  customerName: string;
  qty: number;
  price: number;
  fees: number;
  currencyCode: string;
  exchangeRate: number;
  date: string;
  sortOrder: number;
}

export interface InvoiceExpenses {
  bags: number;
  worker: number;
  gate: number;
  cash: number;
  guard: number;
}

export interface PriceBreakdownRow {
  item: string;
  price: number;
  qty: number;
  total: number;
}

export interface InvoiceComputedTotals {
  cashQty: number;
  cashTotal: number;
  creditQty: number;
  creditFees: number;
  creditTotal: number;
  totalQty: number;
  totalSales: number;
  suggestedCommission: number;
  appliedCommission: number;
  totalExpenses: number;
  netPayable: number;
  remainingBalance: number;
}

export interface ConsignmentInvoice extends OrgMetadata {
  id: string;
  refNo: string;
  entryNo: string;
  date: string;
  center: string;
  saleType: SaleType;
  accountNo: string;
  extraNo: string;
  farmerId: string;
  farmerName: string;
  brokerName: string;
  driverName: string;
  defaultItem: string;
  unit: string;
  cashboxId: string;
  currencyCode: string;
  exchangeRate: number;
  commissionRate: number;
  commissionEnabled: boolean;
  manualCommission: number | null;
  isSuspended: boolean;
  isPosted: boolean;
  status: DocumentStatus;
  pinItem: boolean;
  expenses: InvoiceExpenses;
  discounts: number;
  paidAmount: number;
  notes: string;
  consignmentId?: string;
  settlementId?: string;
  journalEntryId?: string;
  cashLines: CashSaleLine[];
  creditLines: CreditSaleLine[];
}

export interface SupplierGroup extends OrgMetadata {
  id: string;
  code: string;
  name: string;
  defaultCommissionRate: number;
  region: string;
  notes: string;
  isActive: boolean;
}

export interface CustomerGroup extends OrgMetadata {
  id: string;
  code: string;
  name: string;
  defaultCreditLimit: number;
  defaultDiscountRate: number;
  notes: string;
  isActive: boolean;
}

export type AccountCategory = 'أصول' | 'التزامات' | 'حقوق ملكية' | 'إيرادات' | 'مصروفات';
export type AccountNature = 'مدين' | 'دائن';

export interface AccountGroup extends OrgMetadata {
  id: string;
  code: string;
  name: string;
  category: AccountCategory;
  nature: AccountNature;
  parentAccountId?: string;
  notes: string;
  isActive: boolean;
}

export type SupplierKind = 'farmer_consignment' | 'commercial' | 'both';
export type CustomerKind = 'agency' | 'commercial' | 'both';

export interface FarmerSupplier extends OrgMetadata {
  id: string;
  code: string;
  externalRef: string;
  name: string;
  phone: string;
  region: string;
  groupId: string;
  openingBalance: number;
  commissionRate?: number | null;
  isAlsoCustomer?: boolean;
  isSubjectToFees?: boolean;
  feeAmount?: number | null;
  enableSms?: boolean;
  enableWhatsapp?: boolean;
  supplierKind?: SupplierKind;
  taxNo?: string;
  address?: string;
  paymentTermsDays?: number;
  contactPerson?: string;
}

export interface CreditCustomer extends OrgMetadata {
  id: string;
  code: string;
  name: string;
  phone: string;
  groupId: string;
  creditLimit?: number;
  openingBalance: number;
  isSubjectToFees?: boolean;
  feeAmount?: number | null;
  enableSms?: boolean;
  enableWhatsapp?: boolean;
  customerKind?: CustomerKind;
  taxNo?: string;
  address?: string;
  paymentTermsDays?: number;
}

export type BrokerRole = 'دلال / مندوب' | 'محاسب' | 'أمين صندوق' | 'مشرف بوابة' | 'متحصل';

export interface BrokerEmployee extends OrgMetadata {
  id: string;
  code: string;
  name: string;
  role: BrokerRole;
  phone: string;
  commissionShare: number;
  openingBalance: number;
  enableSms?: boolean;
  enableWhatsapp?: boolean;
}

export interface Voucher extends OrgMetadata {
  id: string;
  voucherNo: string;
  batchId: string;
  type: 'receipt' | 'payment';
  partyType: 'customer' | 'supplier' | 'broker' | 'account';
  date: string;
  partyId: string;
  partyName: string;
  amount: number;
  currencyCode: string;
  exchangeRate: number;
  cashboxId: string;
  notes: string;
  invoiceRef?: string;
  status: DocumentStatus;
  isPosted: boolean;
  journalEntryId?: string;
}

export interface Cashbox extends OrgMetadata {
  id: string;
  name: string;
  kind?: 'cashbox' | 'bank';
  accountNumber?: string;
  bankName?: string;
  chartAccountId?: string;
  currencyCode: string;
  openingBalance: number;
}

export interface CashboxClosure extends OrgMetadata {
  id: string;
  closureNo: string;
  cashboxId: string;
  cashboxName: string;
  date: string;
  currencyCode: string;
  openingBalance: number;
  totalReceipts: number;
  totalPayments: number;
  expectedClosing: number;
  actualCounted: number;
  variance: number;
  bankStatementRef?: string;
  notes: string;
  status: DocumentStatus;
}

export interface Currency extends OrgMetadata {
  id: string;
  code: string;
  name: string;
  symbol: string;
  fractionName: string;
  exchangeRate: number;
  isDefault: boolean;
  isActive: boolean;
}

export interface ExchangeRateLog extends OrgMetadata {
  id: string;
  name: string;
  currencyCode: string;
  previousRate: number;
  newRate: number;
  effectiveDate: string;
  notes: string;
}

export type LinkedEntityType =
  | 'cashbox'
  | 'customer'
  | 'supplier'
  | 'broker'
  | 'commission'
  | 'fees'
  | 'loans'
  | 'inventory'
  | 'commercial_supplier'
  | 'grni'
  | 'commercial_sales'
  | 'cogs'
  | 'inventory_variance'
  | 'none';

export interface ChartAccount extends OrgMetadata {
  id: string;
  code: string;
  name: string;
  parentId: string | null;
  groupId: string;
  category: AccountCategory;
  nature: AccountNature;
  isGroup: boolean;
  isSystem: boolean;
  openingBalance: number;
  linkedEntity: LinkedEntityType;
}

export type ItemCategory =
  | 'خضروات'
  | 'فواكه'
  | 'ورقيات'
  | 'حبوب وبقوليات'
  | 'مواد تغليف'
  | 'مستلزمات زراعية'
  | 'منتجات أخرى';

export type ProductType = 'agricultural' | 'commercial' | 'packaging' | 'supplies';

export interface ProduceItem extends OrgMetadata {
  id: string;
  code: string;
  name: string;
  nameEn?: string;
  barcode?: string;
  sku?: string;
  category: ItemCategory;
  productType?: ProductType;
  defaultUnit: string;
  defaultPrice: number;
  defaultPurchasePrice?: number;
  defaultSellingPrice?: number;
  valuationMethod?: InventoryValuationMethod;
  minStock?: number;
  reorderPoint?: number;
  maxStock?: number;
  trackBatches?: boolean;
  trackExpiry?: boolean;
  sellByWeight?: boolean;
  allowFractional?: boolean;
  purchaseAccountId?: string;
  salesAccountId?: string;
  cogsAccountId?: string;
  notes: string;
  isSubjectToFees?: boolean;
  isActive: boolean;
}

export interface MeasureUnit extends OrgMetadata {
  id: string;
  code: string;
  name: string;
  symbol: string;
  approxKg: number;
  notes: string;
}

export type JournalEntryType = 'daily' | 'adjustment' | 'opening' | 'closing';

export interface JournalEntryLine {
  id: string;
  accountId: string;
  accountCode: string;
  accountName: string;
  partyType?: 'supplier' | 'customer' | 'broker' | 'cashbox' | 'none';
  partyId?: string;
  partyName?: string;
  currencyCode: string;
  exchangeRate: number;
  debit: number;
  credit: number;
  description: string;
}

export type JournalSourceType =
  | 'manual'
  | 'invoice'
  | 'voucher'
  | 'loan'
  | 'settlement'
  | 'consignment'
  | 'purchase_receipt'
  | 'purchase_invoice'
  | 'purchase_return'
  | 'supplier_note'
  | 'commercial_sales'
  | 'sales_delivery'
  | 'sales_return'
  | 'inventory_count'
  | 'inventory_adjustment'
  | 'ownership_conversion';

export interface JournalEntry extends OrgMetadata {
  id: string;
  entryNo: string;
  date: string;
  type: JournalEntryType;
  currencyCode: string;
  exchangeRate: number;
  reference: string;
  sourceType?: JournalSourceType;
  sourceId?: string;
  description: string;
  isPosted: boolean;
  status: DocumentStatus;
  lines: JournalEntryLine[];
}

export interface ConsignmentReceipt extends OrgMetadata {
  id: string;
  receiptNo: string;
  date: string;
  time: string;
  farmerId: string;
  farmerName: string;
  brokerName: string;
  branch: string;
  center: string;
  warehouse: string;
  item: string;
  grade: string;
  packageType: string;
  packageCount: number;
  soldCount: number;
  remainingCount: number;
  grossWeight: number;
  netWeight: number;
  unit: string;
  batchNo: string;
  notes: string;
  attachmentNote?: string;
  status: DocumentStatus;
  isPosted: boolean;
}

export type InventoryMovementType =
  | 'receive'
  | 'issue'
  | 'transfer'
  | 'stocktake'
  | 'adjustment'
  | 'damage'
  | 'loss'
  | 'return'
  | 'conversion';

export type StockOwnership = 'consignment' | 'agency_owned';

export type StockQualityStatus = 'available' | 'under_inspection' | 'damaged' | 'non_sellable';

export type InventorySourceType =
  | 'consignment'
  | 'invoice'
  | 'loan'
  | 'manual'
  | 'purchase_receipt'
  | 'purchase_invoice'
  | 'purchase_return'
  | 'sales_delivery'
  | 'sales_invoice'
  | 'sales_return'
  | 'transfer'
  | 'stock_count'
  | 'adjustment'
  | 'ownership_conversion';

export interface InventoryMovement extends OrgMetadata {
  id: string;
  movementNo: string;
  date: string;
  type: InventoryMovementType;
  ownership: StockOwnership;
  warehouse: string;
  warehouseId?: string;
  locationId?: string;
  locationName?: string;
  targetWarehouse?: string;
  targetWarehouseId?: string;
  targetLocationId?: string;
  batchNo: string;
  expiryDate?: string;
  item: string;
  productId?: string;
  unit: string;
  baseUnit?: string;
  conversionFactor?: number;
  qtyIn: number;
  qtyOut: number;
  baseQtyIn?: number;
  baseQtyOut?: number;
  unitCost: number;
  cogsAmount?: number;
  qualityStatus?: StockQualityStatus;
  costLayerId?: string;
  reversedMovementId?: string;
  farmerId?: string;
  farmerName?: string;
  sourceType: InventorySourceType;
  sourceId?: string;
  sourceRef?: string;
  notes: string;
  status: DocumentStatus;
}

// ============================================================================
// Multi-Warehouse, Unit Conversions, Cost Layers & Inventory Operations
// ============================================================================

export type WarehouseType = 'main' | 'branch' | 'cold_storage' | 'consignment_yard' | 'commercial' | 'transit';

export interface Warehouse extends OrgMetadata {
  id: string;
  code: string;
  name: string;
  warehouseType: WarehouseType;
  address?: string;
  managerName?: string;
  phone?: string;
  allowConsignment: boolean;
  allowCommercial: boolean;
  isDefault: boolean;
  isActive: boolean;
  notes?: string;
}

export type LocationKind = 'aisle' | 'rack' | 'shelf' | 'bin' | 'cold_room' | 'receiving_bay' | 'damaged_bay';

export interface WarehouseLocation extends OrgMetadata {
  id: string;
  warehouseId: string;
  warehouseName: string;
  code: string;
  name: string;
  kind: LocationKind;
  isQuarantine?: boolean;
  isDamagedBay?: boolean;
  isActive: boolean;
  notes?: string;
}

export interface ProductUnitConversion extends OrgMetadata {
  id: string;
  name: string;
  productId: string;
  productName: string;
  unitName: string;
  baseUnitName: string;
  conversionFactor: number;
  barcode?: string;
  isDefaultPurchaseUnit?: boolean;
  isDefaultSalesUnit?: boolean;
  isActive: boolean;
}

export interface InventoryCostLayer extends OrgMetadata {
  id: string;
  date: string;
  warehouseId: string;
  warehouseName: string;
  locationId?: string;
  productId: string;
  itemName: string;
  ownership: 'agency_owned';
  batchNo: string;
  expiryDate?: string;
  sourceType: 'purchase_receipt' | 'purchase_invoice' | 'adjustment' | 'opening' | 'ownership_conversion' | 'sales_return' | 'transfer';
  sourceId: string;
  sourceRef: string;
  originalBaseQty: number;
  remainingBaseQty: number;
  unitCost: number;
  allocatedExtraCostPerUnit: number;
  totalValueRemaining: number;
  currencyCode: string;
  status: 'active' | 'exhausted' | 'reversed';
}

export interface StockReservation extends OrgMetadata {
  id: string;
  reservationNo: string;
  date: string;
  warehouseId: string;
  warehouseName: string;
  locationId?: string;
  productId: string;
  itemName: string;
  ownership: 'agency_owned';
  batchNo: string;
  unit: string;
  conversionFactor: number;
  reservedQty: number;
  reservedBaseQty: number;
  consumedBaseQty: number;
  remainingBaseQty: number;
  sourceType: 'sales_order' | 'manual';
  sourceId: string;
  sourceRef: string;
  status: 'active' | 'partially_consumed' | 'consumed' | 'released' | 'cancelled';
  expiresAt?: string;
  notes?: string;
}

export interface StockTransferLine {
  id: string;
  productId: string;
  itemName: string;
  unit: string;
  baseUnit: string;
  conversionFactor: number;
  qty: number;
  baseQty: number;
  unitCost: number;
  totalCost: number;
  batchNo: string;
  fromLocationId?: string;
  toLocationId?: string;
  notes?: string;
}

export interface StockTransfer extends OrgMetadata {
  id: string;
  transferNo: string;
  date: string;
  ownership: StockOwnership;
  fromWarehouseId: string;
  fromWarehouseName: string;
  toWarehouseId: string;
  toWarehouseName: string;
  driverName?: string;
  status: 'draft' | 'in_transit' | 'received' | 'cancelled';
  isPosted: boolean;
  notes: string;
  lines: StockTransferLine[];
}

export interface StockCountLine {
  id: string;
  productId: string;
  itemName: string;
  locationId?: string;
  locationName?: string;
  batchNo: string;
  unit: string;
  baseUnit: string;
  conversionFactor: number;
  bookQty: number;
  countedQty: number;
  varianceQty: number;
  unitCost: number;
  varianceValue: number;
  reason?: string;
}

export interface StockCount extends OrgMetadata {
  id: string;
  countNo: string;
  date: string;
  warehouseId: string;
  warehouseName: string;
  ownership: StockOwnership;
  scopeNote: string;
  status: 'draft' | 'counted' | 'approved' | 'posted' | 'cancelled';
  isPosted: boolean;
  journalEntryId?: string;
  notes: string;
  lines: StockCountLine[];
}

export interface InventoryAdjustmentLine {
  id: string;
  productId: string;
  itemName: string;
  locationId?: string;
  batchNo: string;
  unit: string;
  baseUnit: string;
  conversionFactor: number;
  qty: number;
  baseQty: number;
  unitCost: number;
  totalCost: number;
  reason?: string;
}

export interface InventoryAdjustment extends OrgMetadata {
  id: string;
  adjustmentNo: string;
  date: string;
  warehouseId: string;
  warehouseName: string;
  adjustmentKind: 'surplus' | 'shortage' | 'damage' | 'expiry' | 'opening_balance';
  ownership: StockOwnership;
  status: DocumentStatus;
  isPosted: boolean;
  journalEntryId?: string;
  notes: string;
  lines: InventoryAdjustmentLine[];
}

export interface OwnershipConversion extends OrgMetadata {
  id: string;
  conversionNo: string;
  date: string;
  warehouseId: string;
  warehouseName: string;
  consignmentId?: string;
  consignmentRef?: string;
  farmerId: string;
  farmerName: string;
  productId: string;
  itemName: string;
  batchNo: string;
  unit: string;
  baseUnit: string;
  conversionFactor: number;
  qty: number;
  baseQty: number;
  agreedUnitPrice: number;
  totalAmount: number;
  currencyCode: string;
  exchangeRate: number;
  paymentMode: 'credit_ap' | 'cash';
  cashboxId?: string;
  status: DocumentStatus;
  isPosted: boolean;
  journalEntryId?: string;
  notes: string;
}

// ============================================================================
// Purchasing Cycle (Requests, Orders, Goods Receipts, Invoices, Returns, Notes)
// ============================================================================

export interface PurchaseLineBase {
  id: string;
  productId: string;
  itemName: string;
  unit: string;
  baseUnit: string;
  conversionFactor: number;
  qty: number;
  baseQty: number;
  unitPrice: number;
  discountPercent: number;
  discountAmount: number;
  taxRate: number;
  taxAmount: number;
  lineTotal: number;
  allocatedExtraCost?: number;
  effectiveUnitCost?: number;
  warehouseId?: string;
  warehouseName?: string;
  locationId?: string;
  batchNo?: string;
  expiryDate?: string;
  qualityStatus?: StockQualityStatus;
  notes?: string;
}

export interface PurchaseRequest extends OrgMetadata {
  id: string;
  requestNo: string;
  date: string;
  requiredDate?: string;
  requesterName: string;
  warehouseId: string;
  warehouseName: string;
  status: 'draft' | 'pending_review' | 'approved' | 'rejected' | 'closed';
  notes: string;
  lines: PurchaseLineBase[];
}

export interface PurchaseOrder extends OrgMetadata {
  id: string;
  orderNo: string;
  date: string;
  expectedDate?: string;
  supplierId: string;
  supplierName: string;
  warehouseId: string;
  warehouseName: string;
  purchaseRequestId?: string;
  purchaseRequestNo?: string;
  currencyCode: string;
  exchangeRate: number;
  subtotal: number;
  discountTotal: number;
  taxTotal: number;
  netTotal: number;
  status: 'draft' | 'pending_review' | 'approved' | 'partially_received' | 'received' | 'closed' | 'cancelled';
  notes: string;
  lines: PurchaseLineBase[];
}

export interface GoodsReceipt extends OrgMetadata {
  id: string;
  receiptNo: string;
  date: string;
  supplierId: string;
  supplierName: string;
  warehouseId: string;
  warehouseName: string;
  purchaseOrderId?: string;
  purchaseOrderNo?: string;
  deliveryNoteNo?: string;
  currencyCode: string;
  exchangeRate: number;
  totalAmount: number;
  status: DocumentStatus;
  isPosted: boolean;
  journalEntryId?: string;
  notes: string;
  lines: PurchaseLineBase[];
}

export type ExpenseAllocationMethod = 'value' | 'qty' | 'weight' | 'manual';

export interface PurchaseAdditionalExpense {
  id: string;
  label: string;
  category: 'freight' | 'customs' | 'loading' | 'insurance' | 'other';
  amount: number;
  accountId?: string;
  allocationMethod: ExpenseAllocationMethod;
}

export interface PurchaseInvoice extends OrgMetadata {
  id: string;
  invoiceNo: string;
  supplierInvoiceNo: string;
  date: string;
  dueDate?: string;
  supplierId: string;
  supplierName: string;
  warehouseId: string;
  warehouseName: string;
  purchaseOrderId?: string;
  goodsReceiptId?: string;
  goodsReceiptNo?: string;
  paymentType: SaleType;
  cashboxId?: string;
  currencyCode: string;
  exchangeRate: number;
  subtotal: number;
  discountTotal: number;
  taxTotal: number;
  additionalExpensesTotal: number;
  expenseAllocationMethod: ExpenseAllocationMethod;
  netTotal: number;
  paidAmount: number;
  remainingAmount: number;
  idempotencyKey?: string;
  status: DocumentStatus;
  isPosted: boolean;
  journalEntryId?: string;
  reversedById?: string;
  notes: string;
  lines: PurchaseLineBase[];
  additionalExpenses: PurchaseAdditionalExpense[];
}

export interface PurchaseReturn extends OrgMetadata {
  id: string;
  returnNo: string;
  date: string;
  supplierId: string;
  supplierName: string;
  warehouseId: string;
  warehouseName: string;
  originalInvoiceId?: string;
  originalInvoiceNo?: string;
  settlementMode: 'reduce_ap' | 'cash_refund';
  cashboxId?: string;
  currencyCode: string;
  exchangeRate: number;
  subtotal: number;
  taxTotal: number;
  netTotal: number;
  status: DocumentStatus;
  isPosted: boolean;
  journalEntryId?: string;
  notes: string;
  lines: PurchaseLineBase[];
}

export interface SupplierNote extends OrgMetadata {
  id: string;
  noteNo: string;
  date: string;
  noteType: 'debit' | 'credit';
  supplierId: string;
  supplierName: string;
  purchaseInvoiceId?: string;
  purchaseInvoiceNo?: string;
  currencyCode: string;
  exchangeRate: number;
  amount: number;
  reason: string;
  accountId?: string;
  status: DocumentStatus;
  isPosted: boolean;
  journalEntryId?: string;
}

// ============================================================================
// Commercial Sales Cycle (Quotations, Orders, Deliveries, Invoices, Returns)
// ============================================================================

export interface CommercialSalesLine {
  id: string;
  productId: string;
  itemName: string;
  unit: string;
  baseUnit: string;
  conversionFactor: number;
  qty: number;
  baseQty: number;
  unitPrice: number;
  discountPercent: number;
  discountAmount: number;
  taxRate: number;
  taxAmount: number;
  lineTotal: number;
  unitCost: number;
  cogsAmount: number;
  grossProfit: number;
  warehouseId?: string;
  warehouseName?: string;
  locationId?: string;
  batchNo?: string;
  reservationId?: string;
  deliveryCondition?: 'saleable' | 'damaged';
  notes?: string;
}

export interface SalesQuotation extends OrgMetadata {
  id: string;
  quotationNo: string;
  date: string;
  validUntil?: string;
  customerId: string;
  customerName: string;
  warehouseId: string;
  warehouseName: string;
  currencyCode: string;
  exchangeRate: number;
  subtotal: number;
  discountTotal: number;
  taxTotal: number;
  netTotal: number;
  status: 'draft' | 'approved' | 'rejected' | 'closed' | 'cancelled';
  notes: string;
  lines: CommercialSalesLine[];
}

export interface SalesOrder extends OrgMetadata {
  id: string;
  orderNo: string;
  date: string;
  deliveryDate?: string;
  customerId: string;
  customerName: string;
  warehouseId: string;
  warehouseName: string;
  quotationId?: string;
  quotationNo?: string;
  currencyCode: string;
  exchangeRate: number;
  subtotal: number;
  discountTotal: number;
  taxTotal: number;
  netTotal: number;
  autoReserveStock: boolean;
  status: 'draft' | 'approved' | 'partially_delivered' | 'delivered' | 'closed' | 'cancelled';
  notes: string;
  lines: CommercialSalesLine[];
}

export interface SalesDelivery extends OrgMetadata {
  id: string;
  deliveryNo: string;
  date: string;
  customerId: string;
  customerName: string;
  warehouseId: string;
  warehouseName: string;
  salesOrderId?: string;
  salesOrderNo?: string;
  currencyCode: string;
  exchangeRate: number;
  totalCogs: number;
  status: DocumentStatus;
  isPosted: boolean;
  journalEntryId?: string;
  notes: string;
  lines: CommercialSalesLine[];
}

export interface CommercialSalesInvoice extends OrgMetadata {
  id: string;
  invoiceNo: string;
  date: string;
  dueDate?: string;
  customerId: string;
  customerName: string;
  warehouseId: string;
  warehouseName: string;
  salesOrderId?: string;
  salesDeliveryId?: string;
  salesDeliveryNo?: string;
  salespersonName?: string;
  paymentType: SaleType;
  cashboxId?: string;
  currencyCode: string;
  exchangeRate: number;
  subtotal: number;
  lineDiscountTotal: number;
  headerDiscount: number;
  taxTotal: number;
  additionalFees: number;
  netTotal: number;
  paidAmount: number;
  remainingAmount: number;
  totalCogs: number;
  grossProfit: number;
  profitMarginPercent: number;
  idempotencyKey?: string;
  status: DocumentStatus;
  isPosted: boolean;
  journalEntryId?: string;
  reversedById?: string;
  notes: string;
  lines: CommercialSalesLine[];
}

export interface SalesReturn extends OrgMetadata {
  id: string;
  returnNo: string;
  date: string;
  customerId: string;
  customerName: string;
  warehouseId: string;
  warehouseName: string;
  originalInvoiceId?: string;
  originalInvoiceNo?: string;
  refundMode: 'reduce_ar' | 'cash_refund';
  cashboxId?: string;
  currencyCode: string;
  exchangeRate: number;
  subtotal: number;
  taxTotal: number;
  netTotal: number;
  totalCogsRestored: number;
  status: DocumentStatus;
  isPosted: boolean;
  journalEntryId?: string;
  notes: string;
  lines: CommercialSalesLine[];
}

export interface DocumentSequence extends OrgMetadata {
  id: string;
  docType: string;
  prefix: string;
  nextNumber: number;
  padding: number;
  fiscalYear?: string;
}

export interface LoanInstallment {
  id: string;
  dueDate: string;
  amount: number;
  paidAmount: number;
  status: 'pending' | 'partial' | 'paid';
}

export interface LoanRepayment {
  id: string;
  date: string;
  amount: number;
  method: 'cash' | 'settlement' | 'voucher';
  refNo: string;
  notes: string;
}

export interface FarmerLoan extends OrgMetadata {
  id: string;
  loanNo: string;
  kind: 'cash' | 'in_kind';
  farmerId: string;
  farmerName: string;
  date: string;
  currencyCode: string;
  exchangeRate: number;
  amount: number;
  reason: string;
  cashboxId?: string;
  item?: string;
  qty?: number;
  unit?: string;
  unitCost?: number;
  warehouse?: string;
  paidAmount: number;
  remainingAmount: number;
  status: DocumentStatus;
  isPosted: boolean;
  settlementId?: string;
  journalEntryId?: string;
  installments: LoanInstallment[];
  repayments: LoanRepayment[];
}

export interface FarmerSettlement extends OrgMetadata {
  id: string;
  settlementNo: string;
  mode: 'instant' | 'periodic';
  date: string;
  periodFrom: string;
  periodTo: string;
  farmerId: string;
  farmerName: string;
  currencyCode: string;
  exchangeRate: number;
  invoiceIds: string[];
  loanIds: string[];
  grossSales: number;
  discounts: number;
  agencyCommission: number;
  brokerCommission: number;
  expenses: number;
  advances: number;
  loansDeducted: number;
  previousPayments: number;
  creditAdjustments: number;
  netPayable: number;
  paidNow: number;
  remainingBalance: number;
  cashboxId: string;
  notes: string;
  status: DocumentStatus;
  isPosted: boolean;
  journalEntryId?: string;
}

export interface AuditLogEntry {
  id: string;
  orgId: string;
  actorUid: string;
  actorName?: string;
  action: string;
  entityType: string;
  entityId: string;
  summary: string;
  reason?: string;
  beforeSnapshot?: string;
  afterSnapshot?: string;
  createdAt?: unknown;
}

export type OfflineMasterCollection =
  | 'farmers'
  | 'customers'
  | 'brokers'
  | 'produce_items'
  | 'measure_units'
  | 'currencies'
  | 'supplier_groups'
  | 'customer_groups'
  | 'account_groups'
  | 'chart_accounts'
  | 'cashboxes'
  | 'warehouses'
  | 'warehouse_locations'
  | 'product_unit_conversions';

export interface OfflineDraftItem {
  idempotencyKey: string;
  orgId?: string;
  entityType:
    | 'invoice'
    | 'consignment'
    | 'voucher'
    | 'journal'
    | 'loan'
    | 'master'
    | 'inventory'
    | 'cashbox_closure'
    | 'company_settings'
    | 'purchase_invoice'
    | 'commercial_sales_invoice';
  collectionName?: OfflineMasterCollection;
  title: string;
  payload: unknown;
  isNew?: boolean;
  createdAt: string;
  syncStatus: 'pending' | 'syncing' | 'failed';
  errorMessage?: string;
}

export type SyncHistoryAction =
  | 'sync_drafts'
  | 'sync_single'
  | 'snapshot_save'
  | 'connection_check'
  | 'queue_clear';

export interface SyncHistoryEntry {
  id: string;
  orgId: string;
  timestamp: string;
  action: SyncHistoryAction;
  status: 'success' | 'partial' | 'error';
  syncedCount: number;
  failedCount: number;
  durationMs?: number;
  summary: string;
  details?: string;
}

export type AppTab =
  | 'dashboard'
  | 'consignments'
  | 'inventory'
  | 'warehouses'
  | 'inventory-operations'
  | 'commercial-purchases'
  | 'commercial-sales'
  | 'commercial-reports'
  | 'invoices'
  | 'loans'
  | 'settlements'
  | 'parties'
  | 'party-balances'
  | 'items'
  | 'units'
  | 'currencies'
  | 'account-groups'
  | 'customer-groups'
  | 'supplier-groups'
  | 'chart-of-accounts'
  | 'ledger'
  | 'vouchers'
  | 'journal-entries'
  | 'journal-report'
  | 'reports'
  | 'ai-assistant'
  | 'settings'
  | 'invoice-expenses'
  | 'sync-management'
  | 'recycle-bin'
  | 'users-rbac'
  | 'backup';

export type PartyType = Voucher['partyType'];
export type VoucherType = Voucher['type'];
export type RecurringFrequency = 'weekly' | 'monthly' | 'quarterly' | 'custom_days';

export interface RecurringVoucherItem {
  id: string;
  partyType: PartyType;
  partyId: string;
  partyName: string;
  amount: number;
  notes: string;
}

export interface RecurringTemplate extends OrgMetadata {
  id: string;
  title: string;
  targetType: 'journal' | 'voucher';
  frequency: RecurringFrequency;
  intervalDays?: number;
  startDate: string;
  nextRunDate: string;
  endDate?: string;
  lastRunAt?: string | null;
  runCount: number;
  isActive: boolean;
  autoPost: boolean;
  journalPayload?: {
    type: JournalEntryType;
    currencyCode: string;
    exchangeRate: number;
    reference: string;
    description: string;
    lines: JournalEntryLine[];
  };
  voucherPayload?: {
    type: VoucherType;
    cashboxId: string;
    currencyCode: string;
    exchangeRate: number;
    invoiceRef?: string;
    items: RecurringVoucherItem[];
  };
}


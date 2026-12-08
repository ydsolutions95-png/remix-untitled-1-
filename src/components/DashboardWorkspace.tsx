import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowDown,
  ArrowLeftRight,
  ArrowUp,
  ArrowUpLeft,
  BarChart3,
  BookOpen,
  Boxes,
  Calculator,
  Calendar,
  Clock,
  Coins,
  DatabaseBackup,
  FileCheck2,
  FileSpreadsheet,
  HandCoins,
  Package,
  Plus,
  RefreshCw,
  Scale,
  Settings,
  Shield,
  ShoppingBag,
  ShoppingCart,
  SlidersHorizontal,
  Sparkles,
  Sprout,
  TrendingUp,
  Users,
  Wallet,
  Warehouse as WarehouseIcon,
  X,
} from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { useErp } from '../context/ErpContext';
import { useTheme } from '../context/ThemeContext';
import { AppTab } from '../types/accounting';
import { calculateBrokerSummary, calculateInvoiceTotals, formatNum, roundMoney } from '../utils/format';
import { canAccessTab, canViewInventoryCosts, canViewProfitReports } from '../utils/rbac';
import { dispatchShortcutAction } from '../utils/shortcuts';

interface ShortcutDef {
  id: AppTab;
  label: string;
  description: string;
  icon: React.ComponentType<{ className?: string }>;
  isNewInvoice?: boolean;
}

const SHORTCUT_CATALOG: ShortcutDef[] = [
  { id: 'invoices', label: 'فاتورة مبيعات جديدة', description: 'إنشاء وتحصيل فواتير الموردين', icon: Plus, isNewInvoice: true },
  { id: 'consignments', label: 'استلام أمانة', description: 'تسجيل الأمانات والعبوات الواردة', icon: Package },
  { id: 'vouchers', label: 'سندات الصندوق', description: 'سندات القبض والصرف والتحويل', icon: Wallet },
  { id: 'party-balances', label: 'أرصدة العملاء والموردين', description: 'استعراض الأرصدة المفصولة وفتح الكشف', icon: Users },
  { id: 'ledger', label: 'كشوف الحسابات', description: 'كشف حساب تفصيلي وميزان المراجعة', icon: BookOpen },
  { id: 'loans', label: 'القروض والسلف', description: 'صرف القروض النقدية والعينية والأقساط', icon: HandCoins },
  { id: 'settlements', label: 'تسويات المزارعين', description: 'تسوية المستحقات والخصميات', icon: FileCheck2 },
  { id: 'inventory', label: 'إدارة المخزون', description: 'متابعة أرصدة الدفعات والمستودعات', icon: Boxes },
  { id: 'journal-entries', label: 'إدخال القيود', description: 'قيود اليومية والتسويات المحاسبية', icon: Scale },
  { id: 'reports', label: 'مركز التقارير', description: 'تقارير المبيعات والعملات والرسوم', icon: ArrowUpLeft },
  { id: 'parties', label: 'دليل الأطراف', description: 'المزارعون والعملاء والدلالون', icon: Sprout },
  { id: 'ai-assistant', label: 'المساعد المالي الذكي', description: 'تحليل واستفسارات محاسبية', icon: Sparkles },
  { id: 'settings', label: 'إعدادات النظام', description: 'تخصيص سلوك الفواتير والنظام', icon: Settings },
  { id: 'invoice-expenses', label: 'مصروفات الفاتورة', description: 'قواعد المصروفات التلقائية والشرائح', icon: Calculator },
  { id: 'users-rbac', label: 'المستخدمون والصلاحيات', description: 'إدارة الحسابات والأدوار', icon: Shield },
  { id: 'backup', label: 'النسخ الاحتياطي', description: 'النسخ الاحتياطي الآلي واليدوي', icon: DatabaseBackup },
  { id: 'sync-management', label: 'إدارة المزامنة', description: 'المسودات المحلية والاتصال', icon: RefreshCw },
  { id: 'commercial-sales', label: 'المبيعات التجارية', description: 'عروض الأسعار وأوامر البيع والفواتير', icon: ShoppingCart },
  { id: 'commercial-purchases', label: 'المشتريات التجارية', description: 'طلبات الشراء والاستلام والفواتير', icon: ShoppingBag },
  { id: 'warehouses', label: 'المستودعات والمواقع', description: 'إدارة المخازن والمواقع والتحويلات', icon: WarehouseIcon },
  { id: 'inventory-operations', label: 'الجرد والتسويات والتحويل', description: 'الجرد الفعلي وتحويل ملكية الأمانات', icon: SlidersHorizontal },
  { id: 'commercial-reports', label: 'التقارير التجارية', description: 'الربحية والمخزون والمطابقة المحاسبية', icon: BarChart3 },
];

const DEFAULT_DASHBOARD_SHORTCUTS: AppTab[] = [
  'invoices',
  'consignments',
  'vouchers',
  'party-balances',
  'reports',
];

export const DashboardWorkspace: React.FC = () => {
  const {
    consignments,
    inventoryMovements,
    invoices,
    farmers,
    customers,
    brokers,
    loans,
    vouchers,
    cashboxes,
    produceItems,
    purchaseInvoices,
    commercialSalesInvoices,
    purchaseOrders,
    salesOrders,
    warehouseStockPositions,
    userProfile,
    setActiveTab,
    openInvoiceById,
    loadDemoData,
    updateUserCustomShortcuts,
    notify,
    can,
    dataLoading,
  } = useErp();

  const showCosts = canViewInventoryCosts(userProfile ?? undefined);
  const showProfits = canViewProfitReports(userProfile ?? undefined);

  const { activeTheme, isDark } = useTheme();
  const [seeding, setSeeding] = useState(false);
  const [customizeOpen, setCustomizeOpen] = useState(false);
  const [draftShortcuts, setDraftShortcuts] = useState<AppTab[]>([]);
  const [savingShortcuts, setSavingShortcuts] = useState(false);

  const allowedCatalog = useMemo(
    () => SHORTCUT_CATALOG.filter((item) => canAccessTab(userProfile?.role, item.id)),
    [userProfile?.role]
  );

  const activeShortcuts = useMemo(() => {
    const saved = (userProfile?.customShortcuts || []).filter((id): id is AppTab =>
      allowedCatalog.some((c) => c.id === id)
    );
    const chosenIds =
      saved.length > 0
        ? saved
        : DEFAULT_DASHBOARD_SHORTCUTS.filter((id) => allowedCatalog.some((c) => c.id === id));
    return chosenIds
      .map((id) => allowedCatalog.find((c) => c.id === id))
      .filter((x): x is ShortcutDef => Boolean(x));
  }, [userProfile?.customShortcuts, allowedCatalog]);

  const openCustomizeModal = () => {
    setDraftShortcuts(activeShortcuts.map((s) => s.id));
    setCustomizeOpen(true);
  };

  const toggleShortcutInDraft = (tabId: AppTab) => {
    setDraftShortcuts((prev) =>
      prev.includes(tabId) ? prev.filter((id) => id !== tabId) : [...prev, tabId]
    );
  };

  const moveShortcutInDraft = (index: number, delta: -1 | 1) => {
    setDraftShortcuts((prev) => {
      const target = index + delta;
      if (target < 0 || target >= prev.length) return prev;
      const copy = [...prev];
      const [item] = copy.splice(index, 1);
      copy.splice(target, 0, item);
      return copy;
    });
  };

  const today = new Date().toISOString().slice(0, 10);
  const formattedToday = new Intl.DateTimeFormat('ar-EG', {
    weekday: 'long',
    year: 'numeric',
    month: 'long',
    day: 'numeric',
  }).format(new Date());

  const metrics = useMemo(() => {
    const activeInvoices = invoices.filter((i) => !i.deletedAt && i.isPosted && i.status === 'posted');
    let totalSales = 0;
    let dailySales = 0;
    let totalExpenses = 0;
    let agencyCommissions = 0;
    let totalFarmerNet = 0;
    let totalFarmerPaid = 0;
    let totalCreditSales = 0;
    let totalCreditFees = 0;

    for (const inv of activeInvoices) {
      const t = calculateInvoiceTotals(inv);
      const rate = Number(inv.exchangeRate) || 1;
      totalSales += t.totalSales * rate;
      if (inv.date === today) dailySales += t.totalSales * rate;
      totalExpenses += t.totalExpenses * rate;
      agencyCommissions += t.appliedCommission * rate;
      totalFarmerNet += t.netPayable * rate;
      totalFarmerPaid += (inv.paidAmount || 0) * rate;
      totalCreditSales += t.creditTotal * rate;
      totalCreditFees += t.creditFees * rate;
    }

    const farmerOpening = farmers.reduce((s, f) => s + (f.openingBalance || 0), 0);
    const farmerPaymentVouchers = vouchers
      .filter((v) => !v.deletedAt && v.partyType === 'supplier' && v.isPosted && v.status === 'posted')
      .reduce((s, v) => s + (v.type === 'payment' ? v.amount * v.exchangeRate : -v.amount * v.exchangeRate), 0);
    const farmerPayables = roundMoney(farmerOpening + totalFarmerNet - totalFarmerPaid - farmerPaymentVouchers);

    const customerOpening = customers.reduce((s, c) => s + (c.openingBalance || 0), 0);
    const customerReceipts = vouchers
      .filter((v) => !v.deletedAt && v.partyType === 'customer' && v.isPosted && v.status === 'posted')
      .reduce((s, v) => s + (v.type === 'receipt' ? v.amount * v.exchangeRate : -v.amount * v.exchangeRate), 0);
    const customerReceivables = roundMoney(customerOpening + totalCreditSales + totalCreditFees - customerReceipts);

    const activeLoansTotal = roundMoney(
      loans
        .filter((l) => !l.deletedAt && l.isPosted && l.status === 'posted')
        .reduce((s, l) => s + (Number(l.remainingAmount) || 0) * (Number(l.exchangeRate) || 1), 0)
    );

    let cashboxBalance = cashboxes.reduce((s, cb) => s + (cb.openingBalance || 0), 0);
    for (const v of vouchers.filter((x) => !x.deletedAt && x.isPosted && x.status === 'posted')) {
      const val = (v.amount || 0) * (v.exchangeRate || 1);
      cashboxBalance += v.type === 'receipt' ? val : -val;
    }
    cashboxBalance = roundMoney(cashboxBalance);

    const stockMap = new Map<string, { qty: number; cost: number }>();
    for (const mov of inventoryMovements) {
      if (mov.deletedAt || mov.status === 'cancelled' || mov.status === 'reversed') continue;
      const key = mov.item;
      const prev = stockMap.get(key) || { qty: 0, cost: 0 };
      const itemRef = produceItems.find((p) => p.name === mov.item);
      const unitCost = mov.unitCost || itemRef?.defaultPrice || 0;
      stockMap.set(key, {
        qty: prev.qty + (mov.qtyIn || 0) - (mov.qtyOut || 0),
        cost: unitCost,
      });
    }
    let remainingStockQty = 0;
    let remainingStockValue = 0;
    for (const v of stockMap.values()) {
      if (v.qty > 0) {
        remainingStockQty += v.qty;
        remainingStockValue += v.qty * v.cost;
      }
    }

    const brokerCommissions = roundMoney(
      brokers.reduce((sum, b) => {
        const s = calculateBrokerSummary(b, invoices, vouchers);
        return sum + Math.round((s.cashSalesDebit * (b.commissionShare || 0)) / 100);
      }, 0)
    );

    const totalConsignmentsQty = consignments.reduce((s, c) => s + (c.packageCount || 0), 0);
    const pendingInvoices = invoices.filter((i) => !i.isPosted || i.isSuspended || i.status === 'pending_review');
    const pendingConsignments = consignments.filter((c) => !c.isPosted);
    const pendingVouchers = vouchers.filter((v) => !v.isPosted);

    const itemChartMap = new Map<string, { item: string; sales: number; qty: number }>();
    for (const inv of activeInvoices) {
      for (const cl of inv.cashLines) {
        const cur = itemChartMap.get(cl.item) || { item: cl.item, sales: 0, qty: 0 };
        cur.sales += cl.qty * cl.price * (cl.exchangeRate || 1);
        cur.qty += cl.qty;
        itemChartMap.set(cl.item, cur);
      }
      for (const crl of inv.creditLines) {
        const cur = itemChartMap.get(crl.item) || { item: crl.item, sales: 0, qty: 0 };
        cur.sales += crl.qty * crl.price * (crl.exchangeRate || 1);
        cur.qty += crl.qty;
        itemChartMap.set(crl.item, cur);
      }
    }

    return {
      totalConsignmentsCount: consignments.length,
      totalConsignmentsQty,
      remainingStockQty,
      remainingStockValue: roundMoney(remainingStockValue),
      dailySales: roundMoney(dailySales),
      totalSales: roundMoney(totalSales),
      farmerPayables,
      customerReceivables,
      activeLoansTotal,
      totalExpenses: roundMoney(totalExpenses),
      agencyCommissions: roundMoney(agencyCommissions),
      brokerCommissions,
      cashboxBalance,
      pendingInvoices,
      pendingConsignments,
      pendingVouchers,
      itemChartData: Array.from(itemChartMap.values()).sort((a, b) => b.sales - a.sales),
    };
  }, [consignments, inventoryMovements, invoices, farmers, customers, brokers, loans, vouchers, cashboxes, produceItems, today]);

  const commercialMetrics = useMemo(() => {
    const postedSales = commercialSalesInvoices.filter((s) => !s.deletedAt && s.isPosted && s.status === 'posted');
    const postedPurchases = purchaseInvoices.filter((p) => !p.deletedAt && p.isPosted && p.status === 'posted');
    const salesTotal = roundMoney(postedSales.reduce((s, inv) => s + (Number(inv.netTotal) || 0) * (Number(inv.exchangeRate) || 1), 0));
    const salesGrossProfit = roundMoney(postedSales.reduce((s, inv) => s + (Number(inv.grossProfit) || 0) * (Number(inv.exchangeRate) || 1), 0));
    const purchasesTotal = roundMoney(postedPurchases.reduce((s, inv) => s + (Number(inv.netTotal) || 0) * (Number(inv.exchangeRate) || 1), 0));

    const ownedPositions = warehouseStockPositions.filter((p) => p.ownership === 'agency_owned');
    const ownedStockValue = roundMoney(ownedPositions.reduce((s, p) => s + p.totalStockValue, 0));
    const ownedStockQty = roundMoney(ownedPositions.reduce((s, p) => s + p.physicalAvailableQty, 0));
    const consignmentCustodyQty = roundMoney(
      warehouseStockPositions.filter((p) => p.ownership === 'consignment').reduce((s, p) => s + p.physicalAvailableQty, 0)
    );
    const lowStockAlerts = ownedPositions.filter((p) => p.belowMin || p.atReorder).length;
    const openPurchaseOrders = purchaseOrders.filter((o) => !o.deletedAt && o.status !== 'closed' && o.status !== 'cancelled' && o.status !== 'received').length;
    const openSalesOrders = salesOrders.filter((o) => !o.deletedAt && o.status !== 'closed' && o.status !== 'cancelled' && o.status !== 'delivered').length;

    return {
      salesCount: postedSales.length,
      salesTotal,
      salesGrossProfit,
      marginPct: salesTotal > 0 ? roundMoney((salesGrossProfit / salesTotal) * 100) : 0,
      purchasesCount: postedPurchases.length,
      purchasesTotal,
      ownedStockValue,
      ownedStockQty,
      consignmentCustodyQty,
      lowStockAlerts,
      openPurchaseOrders,
      openSalesOrders,
    };
  }, [commercialSalesInvoices, purchaseInvoices, warehouseStockPositions, purchaseOrders, salesOrders]);

  if (dataLoading) {
    return (
      <div className="space-y-5">
        <div className="h-20 bg-paper border border-slate-200 dark:border-[#263934] rounded-xl animate-pulse" />
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {Array.from({ length: 8 }).map((_, i) => (
            <div key={i} className="h-28 bg-paper border border-slate-200 dark:border-[#263934] rounded-xl animate-pulse" />
          ))}
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Executive Welcome & Quick Actions Strip */}
      <div className="erp-card p-5 flex flex-wrap items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-[#8fa59d]">
            <Calendar className="w-3.5 h-3.5 text-teal-700 dark:text-emerald-400" />
            <span>{formattedToday}</span>
            <span>·</span>
            <span>{userProfile?.branch || 'الوكالة الرئيسية'}</span>
          </div>
          <h2 className="text-lg font-bold text-slate-900 dark:text-[#e6ede9]">
            مرحباً، {userProfile?.displayName || 'مدير النظام'} — الملخص التنفيذي للوكالة
          </h2>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {activeShortcuts.map((sc, idx) => {
            const Icon = sc.icon;
            const isPrimary = idx === 0;
            return (
              <button
                key={sc.id}
                type="button"
                onClick={() => {
                  if (sc.id === 'invoices' && sc.isNewInvoice && can('create')) {
                    setActiveTab('invoices');
                    setTimeout(() => dispatchShortcutAction('nav:new-invoice'), 40);
                  } else {
                    setActiveTab(sc.id);
                  }
                }}
                className={
                  isPrimary
                    ? 'inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold bg-teal-700 text-white rounded-lg hover:bg-teal-800 transition-colors cursor-pointer whitespace-nowrap'
                    : 'inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium bg-slate-50 dark:bg-[#192723] text-slate-700 dark:text-[#d0ded8] border border-slate-200 dark:border-[#2a3f39] rounded-lg hover:bg-slate-100 dark:hover:bg-[#20332d] transition-colors cursor-pointer whitespace-nowrap'
                }
              >
                <Icon className={`w-3.5 h-3.5 ${isPrimary ? '' : 'text-teal-700 dark:text-emerald-400'}`} />
                {sc.label}
              </button>
            );
          })}
          <button
            type="button"
            onClick={openCustomizeModal}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium border border-dashed border-slate-300 dark:border-[#324942] text-slate-600 dark:text-[#a8bcb4] rounded-lg hover:bg-slate-50 dark:hover:bg-[#192723] cursor-pointer whitespace-nowrap"
            title="تخصيص لوحة الاختصارات الخاصة بك"
          >
            <SlidersHorizontal className="w-3.5 h-3.5" />
            تخصيص الاختصارات
          </button>
        </div>
      </div>

      {invoices.length === 0 && farmers.length === 0 && (
        <div className="bg-teal-50 dark:bg-emerald-950/40 border border-teal-200 dark:border-emerald-800/60 rounded-xl p-5 flex flex-wrap items-center justify-between gap-4">
          <div className="space-y-0.5">
            <div className="font-bold text-teal-900 dark:text-emerald-200 text-sm">لا توجد بيانات تشغيلية حالياً في قاعدة البيانات</div>
            <div className="text-xs text-teal-800 dark:text-emerald-300/80">
              يمكنك تحميل البيانات التجريبية المتكاملة للوكالة (فواتير، أمانات، مزارعين، عملاء، سندات، ودليل حسابات) بنقرة واحدة.
            </div>
          </div>
          {can('create') && (
            <button
              disabled={seeding}
              onClick={async () => {
                setSeeding(true);
                try {
                  await loadDemoData(true);
                } finally {
                  setSeeding(false);
                }
              }}
              className="inline-flex items-center gap-2 px-4 py-2 bg-teal-700 text-white text-xs font-semibold rounded-lg hover:bg-teal-800 disabled:opacity-60 cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${seeding ? 'animate-spin' : ''}`} />
              {seeding ? 'جاري تحميل البيانات...' : 'تحميل البيانات التجريبية الآن'}
            </button>
          )}
        </div>
      )}

      {/* Primary Financial Pulse — 4 Elevated KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4 tabular-nums">
        <div className="erp-card erp-card-interactive p-5 space-y-3">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-slate-500 dark:text-[#8fa59d]">إجمالي المبيعات</span>
            <div className="w-9 h-9 rounded-lg bg-teal-50 dark:bg-emerald-950/50 border border-teal-100 dark:border-emerald-800/50 text-teal-700 dark:text-emerald-400 flex items-center justify-center shrink-0">
              <TrendingUp className="w-4 h-4" />
            </div>
          </div>
          <div className="text-2xl font-bold text-slate-900 dark:text-[#e6ede9] tracking-tight">
            {formatNum(metrics.totalSales)} <span className="text-xs font-medium text-slate-500 dark:text-[#8fa59d]">ر.ي</span>
          </div>
          <div className="text-xs text-slate-500 dark:text-[#8fa59d] border-t border-slate-100 dark:border-[#22342f] pt-2.5">
            مبيعات اليوم: <span className="font-semibold text-slate-700 dark:text-[#c7d5cf]">{formatNum(metrics.dailySales)} ر.ي</span>
          </div>
        </div>

        <div className="erp-card erp-card-interactive p-5 space-y-3">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-slate-500 dark:text-[#8fa59d]">مستحقات المزارعين</span>
            <div className="w-9 h-9 rounded-lg bg-slate-100 dark:bg-[#1b2b26] border border-slate-200 dark:border-[#2a3f39] text-slate-700 dark:text-[#c7d5cf] flex items-center justify-center shrink-0">
              <Users className="w-4 h-4" />
            </div>
          </div>
          <div className="text-2xl font-bold text-slate-900 dark:text-[#e6ede9] tracking-tight">
            {formatNum(metrics.farmerPayables)} <span className="text-xs font-medium text-slate-500 dark:text-[#8fa59d]">ر.ي</span>
          </div>
          <div className="text-xs text-slate-500 dark:text-[#8fa59d] border-t border-slate-100 dark:border-[#22342f] pt-2.5">
            {farmers.length} مزارع ومورد نشط · حسابات جارية
          </div>
        </div>

        <div className="erp-card erp-card-interactive p-5 space-y-3">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-slate-500 dark:text-[#8fa59d]">مديونية العملاء والتجار</span>
            <div className="w-9 h-9 rounded-lg bg-amber-50 dark:bg-amber-950/40 border border-amber-100 dark:border-amber-800/50 text-amber-700 dark:text-amber-400 flex items-center justify-center shrink-0">
              <FileSpreadsheet className="w-4 h-4" />
            </div>
          </div>
          <div className="text-2xl font-bold text-slate-900 dark:text-[#e6ede9] tracking-tight">
            {formatNum(metrics.customerReceivables)} <span className="text-xs font-medium text-slate-500 dark:text-[#8fa59d]">ر.ي</span>
          </div>
          <div className="text-xs text-slate-500 dark:text-[#8fa59d] border-t border-slate-100 dark:border-[#22342f] pt-2.5">
            {customers.length} عميل آجل · قيد التحصيل
          </div>
        </div>

        <div className="erp-card erp-card-interactive p-5 space-y-3">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-slate-500 dark:text-[#8fa59d]">رصيد الصناديق والبنوك</span>
            <div className="w-9 h-9 rounded-lg bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800/50 text-emerald-700 dark:text-emerald-400 flex items-center justify-center shrink-0">
              <Wallet className="w-4 h-4" />
            </div>
          </div>
          <div className="text-2xl font-bold text-teal-800 dark:text-emerald-400 tracking-tight">
            {formatNum(metrics.cashboxBalance)} <span className="text-xs font-medium text-teal-700/70 dark:text-emerald-400/70">ر.ي</span>
          </div>
          <div className="text-xs text-slate-500 dark:text-[#8fa59d] border-t border-slate-100 dark:border-[#22342f] pt-2.5">
            {cashboxes.length} صناديق وحسابات بنكية معتمدة
          </div>
        </div>
      </div>

      {/* Operational & Treasury Strip — 4 Compact Metric Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4 tabular-nums">
        <div className="erp-card p-4 flex items-center justify-between gap-3">
          <div className="space-y-1 min-w-0">
            <div className="text-xs text-slate-500 dark:text-[#8fa59d]">إجمالي الأمانات المستلمة</div>
            <div className="text-lg font-bold text-slate-900 dark:text-[#e6ede9]">{formatNum(metrics.totalConsignmentsQty)} عبوة</div>
            <div className="text-[11px] text-slate-500 dark:text-[#8fa59d]">{metrics.totalConsignmentsCount} سند استلام أمانة</div>
          </div>
          <div className="w-10 h-10 rounded-lg bg-slate-50 dark:bg-[#192723] border border-slate-200 dark:border-[#2a3f39] text-slate-600 dark:text-[#a8bcb4] flex items-center justify-center shrink-0">
            <Package className="w-4 h-4" />
          </div>
        </div>

        <div className="erp-card p-4 flex items-center justify-between gap-3">
          <div className="space-y-1 min-w-0">
            <div className="text-xs text-slate-500 dark:text-[#8fa59d]">قيمة المخزون المتبقي</div>
            <div className="text-lg font-bold text-slate-900 dark:text-[#e6ede9]">{formatNum(metrics.remainingStockValue)} ر.ي</div>
            <div className="text-[11px] text-slate-500 dark:text-[#8fa59d]">الكمية المتبقية: {formatNum(metrics.remainingStockQty)}</div>
          </div>
          <div className="w-10 h-10 rounded-lg bg-slate-50 dark:bg-[#192723] border border-slate-200 dark:border-[#2a3f39] text-slate-600 dark:text-[#a8bcb4] flex items-center justify-center shrink-0">
            <Boxes className="w-4 h-4" />
          </div>
        </div>

        <div className="erp-card p-4 flex items-center justify-between gap-3">
          <div className="space-y-1 min-w-0">
            <div className="text-xs text-slate-500 dark:text-[#8fa59d]">القروض والسلف القائمة</div>
            <div className="text-lg font-bold text-slate-900 dark:text-[#e6ede9]">{formatNum(metrics.activeLoansTotal)} ر.ي</div>
            <div className="text-[11px] text-slate-500 dark:text-[#8fa59d]">قروض نقدية وعينية قيد السداد</div>
          </div>
          <div className="w-10 h-10 rounded-lg bg-slate-50 dark:bg-[#192723] border border-slate-200 dark:border-[#2a3f39] text-slate-600 dark:text-[#a8bcb4] flex items-center justify-center shrink-0">
            <HandCoins className="w-4 h-4" />
          </div>
        </div>

        <div className="erp-card p-4 flex items-center justify-between gap-3">
          <div className="space-y-1 min-w-0">
            <div className="text-xs text-slate-500 dark:text-[#8fa59d]">عمولات الوكالة والدلالين</div>
            <div className="text-lg font-bold text-teal-800 dark:text-emerald-400">{formatNum(metrics.agencyCommissions)} ر.ي</div>
            <div className="text-[11px] text-slate-500 dark:text-[#8fa59d] truncate">
              دلالة: {formatNum(metrics.brokerCommissions)} · مصاريف: {formatNum(metrics.totalExpenses)}
            </div>
          </div>
          <div className="w-10 h-10 rounded-lg bg-teal-50 dark:bg-emerald-950/50 border border-teal-100 dark:border-emerald-800/50 text-teal-700 dark:text-emerald-400 flex items-center justify-center shrink-0">
            <Coins className="w-4 h-4" />
          </div>
        </div>
      </div>

      {/* Dual-Activity Executive Split: Agency Consignment vs Commercial Trading */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 tabular-nums">
        <div className="erp-card p-5 space-y-3 border-r-4 border-r-emerald-600">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-bold text-slate-900 dark:text-[#e6ede9]">النشاط التعاوني (أمانات المزارعين)</h3>
              <p className="text-[11px] text-slate-500 dark:text-[#8fa59d]">بضاعة بالوكالة بقيمة أصل صفرية على الوكالة وتُسوى بالمبيعات والعمولات</p>
            </div>
            {canAccessTab(userProfile?.role, 'consignments') && (
              <button
                type="button"
                onClick={() => setActiveTab('consignments')}
                className="text-xs font-semibold text-teal-700 dark:text-emerald-400 hover:underline cursor-pointer whitespace-nowrap"
              >
                سجل الأمانات
              </button>
            )}
          </div>
          <div className="grid grid-cols-3 gap-2.5 text-xs">
            <div className="p-2.5 rounded-lg bg-slate-50 dark:bg-[#192723] border border-slate-200 dark:border-[#263934]">
              <div className="text-slate-500 dark:text-[#8fa59d]">رصيد عهدة الأمانات</div>
              <div className="font-bold text-slate-900 dark:text-[#e6ede9] mt-0.5">{formatNum(commercialMetrics.consignmentCustodyQty)}</div>
            </div>
            <div className="p-2.5 rounded-lg bg-slate-50 dark:bg-[#192723] border border-slate-200 dark:border-[#263934]">
              <div className="text-slate-500 dark:text-[#8fa59d]">مبيعات الوكالة</div>
              <div className="font-bold text-slate-900 dark:text-[#e6ede9] mt-0.5">{formatNum(metrics.totalSales)}</div>
            </div>
            <div className="p-2.5 rounded-lg bg-slate-50 dark:bg-[#192723] border border-slate-200 dark:border-[#263934]">
              <div className="text-slate-500 dark:text-[#8fa59d]">عمولات الوكالة</div>
              <div className="font-bold text-teal-700 dark:text-emerald-400 mt-0.5">{formatNum(metrics.agencyCommissions)}</div>
            </div>
          </div>
        </div>

        <div className="erp-card p-5 space-y-3 border-r-4 border-r-sky-600">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-bold text-slate-900 dark:text-[#e6ede9]">النشاط التجاري المستقل (المشتريات والمبيعات والمخزون)</h3>
              <p className="text-[11px] text-slate-500 dark:text-[#8fa59d]">مخزون مملوك للوكالة بتقييم مستقل · أوامر الشراء المفتوحة: {commercialMetrics.openPurchaseOrders} · أوامر البيع: {commercialMetrics.openSalesOrders}</p>
            </div>
            <div className="flex items-center gap-2 text-xs">
              {canAccessTab(userProfile?.role, 'commercial-purchases') && (
                <button type="button" onClick={() => setActiveTab('commercial-purchases')} className="font-semibold text-teal-700 dark:text-emerald-400 hover:underline cursor-pointer">المشتريات</button>
              )}
              {canAccessTab(userProfile?.role, 'commercial-sales') && (
                <button type="button" onClick={() => setActiveTab('commercial-sales')} className="font-semibold text-teal-700 dark:text-emerald-400 hover:underline cursor-pointer">المبيعات</button>
              )}
              {canAccessTab(userProfile?.role, 'commercial-reports') && (
                <button type="button" onClick={() => setActiveTab('commercial-reports')} className="font-semibold text-teal-700 dark:text-emerald-400 hover:underline cursor-pointer">التقارير</button>
              )}
            </div>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-xs">
            <div className="p-2.5 rounded-lg bg-slate-50 dark:bg-[#192723] border border-slate-200 dark:border-[#263934]">
              <div className="text-slate-500 dark:text-[#8fa59d]">مشتريات تجارية ({commercialMetrics.purchasesCount})</div>
              <div className="font-bold text-slate-900 dark:text-[#e6ede9] mt-0.5">{formatNum(commercialMetrics.purchasesTotal)}</div>
            </div>
            <div className="p-2.5 rounded-lg bg-slate-50 dark:bg-[#192723] border border-slate-200 dark:border-[#263934]">
              <div className="text-slate-500 dark:text-[#8fa59d]">مبيعات تجارية ({commercialMetrics.salesCount})</div>
              <div className="font-bold text-slate-900 dark:text-[#e6ede9] mt-0.5">{formatNum(commercialMetrics.salesTotal)}</div>
            </div>
            <div className="p-2.5 rounded-lg bg-slate-50 dark:bg-[#192723] border border-slate-200 dark:border-[#263934]">
              <div className="text-slate-500 dark:text-[#8fa59d]">مخزون تجاري ({formatNum(commercialMetrics.ownedStockQty)})</div>
              <div className="font-bold text-slate-900 dark:text-[#e6ede9] mt-0.5">
                {showCosts ? formatNum(commercialMetrics.ownedStockValue) : 'مقيد'}
              </div>
              {commercialMetrics.lowStockAlerts > 0 && (
                <div className="text-[10px] text-amber-600 dark:text-amber-400 mt-0.5">{commercialMetrics.lowStockAlerts} تنبيه نقص</div>
              )}
            </div>
            <div className="p-2.5 rounded-lg bg-slate-50 dark:bg-[#192723] border border-slate-200 dark:border-[#263934]">
              <div className="text-slate-500 dark:text-[#8fa59d]">مجمل الربح التجاري</div>
              <div className="font-bold text-emerald-700 dark:text-emerald-400 mt-0.5">
                {showProfits ? `${formatNum(commercialMetrics.salesGrossProfit)} (${commercialMetrics.marginPct}%)` : 'مقيد'}
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Analytics + Pending Approvals */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
        <div className="lg:col-span-7 erp-card p-5 flex flex-col justify-between">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-5 pb-3 border-b border-slate-100 dark:border-[#22342f]">
            <div>
              <h3 className="text-sm font-bold text-slate-900 dark:text-[#e6ede9]">توزيع المبيعات حسب الصنف الزراعي</h3>
              <p className="text-xs text-slate-500 dark:text-[#8fa59d] mt-0.5">تحليل فعلي لإجمالي قيم المبيعات من واقع الفواتير النشطة</p>
            </div>
            <button
              type="button"
              onClick={() => setActiveTab('reports')}
              className="text-xs font-semibold text-teal-700 dark:text-emerald-400 hover:underline inline-flex items-center gap-1 cursor-pointer"
            >
              <span>عرض كافة التقارير</span>
              <ArrowUpLeft className="w-3.5 h-3.5" />
            </button>
          </div>

          {metrics.itemChartData.length === 0 ? (
            <div className="h-64 flex flex-col items-center justify-center text-xs text-slate-500 dark:text-[#8fa59d] space-y-2">
              <p>لا توجد مبيعات مسجلة لعرض الرسم البياني حالياً.</p>
            </div>
          ) : (
            <div className="h-72 w-full" dir="ltr">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={metrics.itemChartData} margin={{ top: 10, right: 12, left: 10, bottom: 8 }}>
                  <defs>
                    <linearGradient id="emeraldBarGradient" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%" stopColor={activeTheme.accentHex} stopOpacity={0.95} />
                      <stop offset="100%" stopColor={activeTheme.accentHex} stopOpacity={0.6} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid strokeDasharray="3 3" stroke={isDark ? '#243732' : '#e6ecea'} vertical={false} />
                  <XAxis
                    dataKey="item"
                    tick={{ fontSize: 12, fill: isDark ? '#c7d5cf' : '#33423c', fontWeight: 500 }}
                    axisLine={{ stroke: isDark ? '#263934' : '#dfe5e2' }}
                    tickLine={false}
                  />
                  <YAxis
                    tick={{ fontSize: 11, fill: isDark ? '#8fa59d' : '#64756e' }}
                    axisLine={false}
                    tickLine={false}
                    tickFormatter={(v) => formatNum(Number(v))}
                  />
                  <Tooltip
                    cursor={{ fill: isDark ? 'rgba(16, 185, 129, 0.08)' : 'rgba(4, 120, 87, 0.06)' }}
                    formatter={(value: unknown) => [`${formatNum(Number(value))} ر.ي`, 'إجمالي المبيعات']}
                    contentStyle={{
                      fontSize: '12px',
                      borderRadius: '10px',
                      backgroundColor: isDark ? '#14201d' : '#ffffff',
                      borderColor: isDark ? '#2b3f3a' : '#dfe5e2',
                      color: isDark ? '#e6ede9' : '#0e221d',
                      boxShadow: '0 8px 20px rgba(14, 34, 29, 0.16)',
                      direction: 'rtl',
                    }}
                  />
                  <Bar dataKey="sales" fill="url(#emeraldBarGradient)" radius={[6, 6, 0, 0]} maxBarSize={52} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>

        <div className="lg:col-span-5 erp-card p-5 flex flex-col justify-between space-y-4">
          <div className="space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100 dark:border-[#22342f]">
              <div className="flex items-center gap-2">
                <div className="w-7 h-7 rounded-md bg-amber-50 dark:bg-amber-950/40 border border-amber-100 dark:border-amber-800/50 text-amber-700 dark:text-amber-400 flex items-center justify-center">
                  <Clock className="w-3.5 h-3.5" />
                </div>
                <h3 className="text-sm font-bold text-slate-900 dark:text-[#e6ede9]">العمليات المعلقة وتنتظر الاعتماد</h3>
              </div>
              <span className="text-xs font-mono font-semibold text-slate-500 dark:text-[#8fa59d] tabular-nums">
                {metrics.pendingInvoices.length + metrics.pendingConsignments.length + metrics.pendingVouchers.length} عملية
              </span>
            </div>

            <div className="divide-y divide-slate-100 dark:divide-[#22342f] max-h-60 overflow-y-auto">
              {metrics.pendingInvoices.map((inv) => {
                const t = calculateInvoiceTotals(inv);
                return (
                  <div key={inv.id} className="py-2.5 flex items-center justify-between gap-3 text-xs">
                    <div className="min-w-0">
                      <div className="font-semibold text-slate-800 dark:text-[#e6ede9] truncate">
                        فاتورة #{inv.refNo} · {inv.farmerName}
                      </div>
                      <div className="text-slate-500 dark:text-[#8fa59d] mt-0.5 tabular-nums">
                        {inv.isSuspended ? 'معلقة للمراجعة' : 'مسودة غير مرحلة'} · الإجمالي {formatNum(t.totalSales)} ر.ي
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => openInvoiceById(inv.id)}
                      className="px-3 py-1.5 text-xs font-semibold text-teal-700 dark:text-emerald-400 bg-teal-50 dark:bg-emerald-950/50 border border-teal-200 dark:border-emerald-800/60 rounded-lg hover:bg-teal-100 dark:hover:bg-emerald-900/50 transition-colors cursor-pointer whitespace-nowrap shrink-0"
                    >
                      فتح
                    </button>
                  </div>
                );
              })}
              {metrics.pendingConsignments.map((c) => (
                <div key={c.id} className="py-2.5 flex items-center justify-between gap-3 text-xs">
                  <div className="min-w-0">
                    <div className="font-semibold text-slate-800 dark:text-[#e6ede9] truncate">
                      استلام أمانة #{c.receiptNo} · {c.farmerName}
                    </div>
                    <div className="text-slate-500 dark:text-[#8fa59d] mt-0.5 tabular-nums">
                      {c.item} · {formatNum(c.packageCount)} {c.unit} · بانتظار الترحيل
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setActiveTab('consignments')}
                    className="px-3 py-1.5 text-xs font-semibold text-teal-700 dark:text-emerald-400 bg-teal-50 dark:bg-emerald-950/50 border border-teal-200 dark:border-emerald-800/60 rounded-lg hover:bg-teal-100 dark:hover:bg-emerald-900/50 transition-colors cursor-pointer whitespace-nowrap shrink-0"
                  >
                    اعتماد
                  </button>
                </div>
              ))}
              {metrics.pendingInvoices.length === 0 && metrics.pendingConsignments.length === 0 && (
                <div className="py-10 text-center text-xs text-slate-500 dark:text-[#8fa59d]">
                  جميع الفواتير وسندات الأمانة مرحلة ومطابقة.
                </div>
              )}
            </div>
          </div>

          {/* Compliance Alerts */}
          <div className="pt-3.5 border-t border-slate-100 dark:border-[#22342f] bg-slate-50/70 dark:bg-[#192723] -mx-5 -mb-5 px-5 py-3.5 rounded-b-xl space-y-1.5">
            <div className="flex items-center gap-2 text-xs font-semibold text-slate-800 dark:text-[#e6ede9]">
              <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" />
              <span>ملخص الرقابة والمطابقة</span>
            </div>
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-600 dark:text-[#a8bcb4] tabular-nums">
              <span>سندات غير مرحلة: <strong className="text-slate-900 dark:text-[#e6ede9]">{metrics.pendingVouchers.length}</strong></span>
              <span>·</span>
              <span>قروض برصيد قائم: <strong className="text-slate-900 dark:text-[#e6ede9]">{loans.filter((l) => l.remainingAmount > 0).length}</strong></span>
            </div>
          </div>
        </div>
      </div>

      {/* Per-user Shortcuts Customization Modal */}
      {customizeOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-[2px] flex items-center justify-center p-4">
          <div className="bg-paper border border-slate-200 dark:border-[#263934] rounded-xl w-full max-w-2xl p-5 space-y-4 shadow-xl max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between border-b border-slate-200 dark:border-[#263934] pb-3">
              <div>
                <h3 className="text-sm font-bold text-slate-900 dark:text-[#e6ede9]">تخصيص لوحة الاختصارات الشخصية</h3>
                <p className="text-xs text-slate-500 dark:text-[#8fa59d] mt-0.5">
                  اختر الشاشات الأكثر استخداماً لحسابك ({userProfile?.displayName}) ورتّب أولوية ظهورها.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setCustomizeOpen(false)}
                className="text-slate-400 hover:text-slate-700 dark:hover:text-[#e6ede9] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
              {/* Available list */}
              <div className="space-y-2">
                <div className="font-bold text-slate-800 dark:text-[#e6ede9]">الشاشات المتاحة لصلاحيتك</div>
                <div className="border border-slate-200 dark:border-[#263934] rounded-lg divide-y divide-slate-100 dark:divide-[#22342f] max-h-72 overflow-y-auto">
                  {allowedCatalog.map((item) => {
                    const checked = draftShortcuts.includes(item.id);
                    return (
                      <label
                        key={item.id}
                        className="flex items-start gap-2.5 p-2.5 hover:bg-slate-50 dark:hover:bg-[#192723] cursor-pointer"
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => toggleShortcutInDraft(item.id)}
                          className="mt-0.5 rounded text-teal-700"
                        />
                        <div className="min-w-0">
                          <div className="font-semibold text-slate-900 dark:text-[#e6ede9]">{item.label}</div>
                          <div className="text-[11px] text-slate-500 dark:text-[#8fa59d]">{item.description}</div>
                        </div>
                      </label>
                    );
                  })}
                </div>
              </div>

              {/* Selected ordered list */}
              <div className="space-y-2">
                <div className="font-bold text-slate-800 dark:text-[#e6ede9]">
                  ترتيب الاختصارات المختارة ({draftShortcuts.length})
                </div>
                <div className="border border-slate-200 dark:border-[#263934] rounded-lg divide-y divide-slate-100 dark:divide-[#22342f] max-h-72 overflow-y-auto">
                  {draftShortcuts.length === 0 ? (
                    <div className="p-6 text-center text-slate-400 dark:text-[#738a82]">
                      اختر اختصاراً واحداً على الأقل من القائمة المقابلة
                    </div>
                  ) : (
                    draftShortcuts.map((tabId, idx) => {
                      const def = allowedCatalog.find((c) => c.id === tabId);
                      if (!def) return null;
                      return (
                        <div
                          key={tabId}
                          className="flex items-center justify-between gap-2 p-2.5 bg-slate-50/50 dark:bg-[#192723]/40"
                        >
                          <div className="flex items-center gap-2 min-w-0">
                            <span className="font-mono text-[11px] text-slate-400 w-4">{idx + 1}</span>
                            <span className="font-semibold text-slate-900 dark:text-[#e6ede9] truncate">{def.label}</span>
                          </div>
                          <div className="flex items-center gap-1 shrink-0">
                            <button
                              type="button"
                              disabled={idx === 0}
                              onClick={() => moveShortcutInDraft(idx, -1)}
                              className="p-1 border border-slate-200 dark:border-[#324942] rounded disabled:opacity-30 cursor-pointer"
                              title="تحريك لأعلى"
                            >
                              <ArrowUp className="w-3 h-3" />
                            </button>
                            <button
                              type="button"
                              disabled={idx === draftShortcuts.length - 1}
                              onClick={() => moveShortcutInDraft(idx, 1)}
                              className="p-1 border border-slate-200 dark:border-[#324942] rounded disabled:opacity-30 cursor-pointer"
                              title="تحريك لأسفل"
                            >
                              <ArrowDown className="w-3 h-3" />
                            </button>
                            <button
                              type="button"
                              onClick={() => toggleShortcutInDraft(tabId)}
                              className="p-1 text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 rounded cursor-pointer"
                              title="إزالة"
                            >
                              <X className="w-3 h-3" />
                            </button>
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-slate-200 dark:border-[#263934]">
              <button
                type="button"
                onClick={() =>
                  setDraftShortcuts(
                    DEFAULT_DASHBOARD_SHORTCUTS.filter((id) => allowedCatalog.some((c) => c.id === id))
                  )
                }
                className="px-3 py-1.5 text-xs border border-slate-300 dark:border-[#324942] text-slate-700 dark:text-[#c7d5cf] rounded-lg hover:bg-slate-50 dark:hover:bg-[#192723] cursor-pointer"
              >
                استعادة الافتراضي
              </button>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setCustomizeOpen(false)}
                  className="px-4 py-1.5 text-xs border border-slate-300 dark:border-[#324942] text-slate-700 dark:text-[#c7d5cf] rounded-lg cursor-pointer"
                >
                  إلغاء
                </button>
                <button
                  type="button"
                  disabled={savingShortcuts || draftShortcuts.length === 0}
                  onClick={async () => {
                    setSavingShortcuts(true);
                    try {
                      await updateUserCustomShortcuts(draftShortcuts);
                      notify('success', 'تم حفظ تفضيلات لوحة الاختصارات بنجاح');
                      setCustomizeOpen(false);
                    } catch (err) {
                      notify('error', err instanceof Error ? err.message : 'تعذر حفظ الاختصارات');
                    } finally {
                      setSavingShortcuts(false);
                    }
                  }}
                  className="px-4 py-1.5 text-xs font-semibold bg-teal-700 text-white rounded-lg hover:bg-teal-800 disabled:opacity-50 cursor-pointer"
                >
                  {savingShortcuts ? 'جارٍ الحفظ...' : 'حفظ الاختصارات'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

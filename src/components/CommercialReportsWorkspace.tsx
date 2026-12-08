import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Award,
  BarChart3,
  CheckCircle2,
  Download,
  Layers,
  Printer,
  Scale,
  ShoppingBag,
  TrendingUp,
} from 'lucide-react';
import { useErp } from '../context/ErpContext';
import { SortState } from '../types/accounting';
import { computeInventoryGlReconciliation } from '../utils/commercialInventory';
import {
  computeItemProfitsReport,
  exportToCsv,
  formatDateSlash,
  formatNum,
  getDefaultDocumentDateRange,
  isBranchAllowedForRecord,
  nextSortState,
  roundDecimal,
  roundMoney,
  sortTableRows,
} from '../utils/format';
import { canAccessWarehouse, canViewInventoryCosts, canViewProfitReports } from '../utils/rbac';
import { useShortcutAction } from '../utils/shortcuts';
import { PaginationControls, usePagination } from './PaginationControls';
import { ReportLetterhead } from './PrintableVoucher';
import { MultiSelectDropdown, SearchableSelect } from './SearchableSelect';
import { SortableTh } from './SortableTh';

type CommercialReportTab =
  | 'purchases'
  | 'sales-profit'
  | 'item-profits'
  | 'valuation'
  | 'ownership'
  | 'reconciliation';

export const CommercialReportsWorkspace: React.FC = () => {
  const {
    purchaseInvoices,
    purchaseReturns,
    commercialSalesInvoices,
    salesReturns,
    warehouseStockPositions,
    warehouses,
    produceItems,
    currencies,
    farmers,
    creditBuyers,
    chartAccounts,
    journalEntries,
    systemSettings,
    userProfile,
    permittedBranches,
    can,
    canDomain,
    notify,
  } = useErp();

  const initialDateRange = useMemo(
    () => getDefaultDocumentDateRange(systemSettings, '2026-01-01', new Date().toISOString().slice(0, 10)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    []
  );

  const [subTab, setSubTab] = useState<CommercialReportTab>('purchases');
  const [fromDate, setFromDate] = useState(initialDateRange.fromDate);
  const [toDate, setToDate] = useState(initialDateRange.toDate);
  const [supplierFilter, setSupplierFilter] = useState('ALL');
  const [warehouseFilter, setWarehouseFilter] = useState('ALL');
  const [selectedBranchIds, setSelectedBranchIds] = useState<string[]>([]);
  const [selectedCustomerIds, setSelectedCustomerIds] = useState<string[]>([]);
  const [selectedProductIds, setSelectedProductIds] = useState<string[]>([]);
  const [selectedCurrencies, setSelectedCurrencies] = useState<string[]>([]);
  const [itemProfitSort, setItemProfitSort] = useState<SortState<string> | null>(null);

  const showCosts = canViewInventoryCosts(userProfile ?? undefined);
  const showProfits = canViewProfitReports(userProfile ?? undefined);
  const canViewReconcile = canDomain('reports.reconcile.view');

  const warehouseBranchMap = useMemo(
    () => new Map(warehouses.map((w) => [w.id, w.branchId || 'branch_main'])),
    [warehouses]
  );

  const permittedWarehouses = useMemo(
    () =>
      warehouses.filter(
        (w) =>
          !w.deletedAt &&
          canAccessWarehouse(userProfile ?? undefined, w.id) &&
          isBranchAllowedForRecord(w.branchId, selectedBranchIds, permittedBranches)
      ),
    [warehouses, userProfile, selectedBranchIds, permittedBranches]
  );

  const isDocScopeAllowed = useMemo(
    () => (branchId: string | undefined, warehouseId: string) => {
      if (!canAccessWarehouse(userProfile ?? undefined, warehouseId)) return false;
      const effectiveBranch = branchId || warehouseBranchMap.get(warehouseId);
      return isBranchAllowedForRecord(effectiveBranch, selectedBranchIds, permittedBranches);
    },
    [userProfile, warehouseBranchMap, selectedBranchIds, permittedBranches]
  );

  // 1. Purchases Summary
  const filteredPurchaseInvoices = useMemo(
    () =>
      purchaseInvoices
        .filter((inv) => {
          if (inv.deletedAt || inv.status !== 'posted' || !inv.isPosted) return false;
          if (!isDocScopeAllowed(inv.branchId, inv.warehouseId)) return false;
          if (fromDate && inv.date < fromDate) return false;
          if (toDate && inv.date > toDate) return false;
          if (supplierFilter !== 'ALL' && inv.supplierId !== supplierFilter) return false;
          if (warehouseFilter !== 'ALL' && inv.warehouseId !== warehouseFilter) return false;
          return true;
        })
        .sort((a, b) => b.date.localeCompare(a.date)),
    [purchaseInvoices, isDocScopeAllowed, fromDate, toDate, supplierFilter, warehouseFilter]
  );

  const filteredPurchaseReturns = useMemo(
    () =>
      purchaseReturns.filter((ret) => {
        if (ret.deletedAt || ret.status !== 'posted' || !ret.isPosted) return false;
        if (!isDocScopeAllowed(ret.branchId, ret.warehouseId)) return false;
        if (fromDate && ret.date < fromDate) return false;
        if (toDate && ret.date > toDate) return false;
        if (supplierFilter !== 'ALL' && ret.supplierId !== supplierFilter) return false;
        if (warehouseFilter !== 'ALL' && ret.warehouseId !== warehouseFilter) return false;
        return true;
      }),
    [purchaseReturns, isDocScopeAllowed, fromDate, toDate, supplierFilter, warehouseFilter]
  );

  const purchasesMetrics = useMemo(() => {
    let grossTotal = 0;
    let extraExpenses = 0;
    let netPurchases = 0;
    let paid = 0;
    let remaining = 0;
    for (const inv of filteredPurchaseInvoices) {
      const rate = Number(inv.exchangeRate) || 1;
      grossTotal += (inv.subtotal - inv.discountTotal + inv.taxTotal) * rate;
      extraExpenses += (inv.additionalExpensesTotal || 0) * rate;
      netPurchases += inv.netTotal * rate;
      paid += (inv.paidAmount || 0) * rate;
      remaining += (inv.remainingAmount || 0) * rate;
    }
    const returnsTotal = filteredPurchaseReturns.reduce(
      (s, r) => s + r.netTotal * (Number(r.exchangeRate) || 1),
      0
    );
    return {
      count: filteredPurchaseInvoices.length,
      returnsCount: filteredPurchaseReturns.length,
      grossTotal: roundMoney(grossTotal),
      extraExpenses: roundMoney(extraExpenses),
      netPurchases: roundMoney(netPurchases),
      returnsTotal: roundMoney(returnsTotal),
      netAfterReturns: roundMoney(netPurchases - returnsTotal),
      paid: roundMoney(paid),
      remaining: roundMoney(remaining),
    };
  }, [filteredPurchaseInvoices, filteredPurchaseReturns]);

  // 2. Commercial Sales & Profitability
  const scopedSalesInvoices = useMemo(
    () =>
      commercialSalesInvoices.filter(
        (inv) => !inv.deletedAt && inv.status === 'posted' && inv.isPosted && isDocScopeAllowed(inv.branchId, inv.warehouseId)
      ),
    [commercialSalesInvoices, isDocScopeAllowed]
  );

  const scopedSalesReturns = useMemo(
    () =>
      salesReturns.filter(
        (ret) => !ret.deletedAt && ret.status === 'posted' && ret.isPosted && isDocScopeAllowed(ret.branchId, ret.warehouseId)
      ),
    [salesReturns, isDocScopeAllowed]
  );

  const filteredSalesInvoices = useMemo(
    () =>
      scopedSalesInvoices
        .filter((inv) => {
          if (fromDate && inv.date < fromDate) return false;
          if (toDate && inv.date > toDate) return false;
          if (warehouseFilter !== 'ALL' && inv.warehouseId !== warehouseFilter) return false;
          return true;
        })
        .sort((a, b) => b.date.localeCompare(a.date)),
    [scopedSalesInvoices, fromDate, toDate, warehouseFilter]
  );

  const filteredSalesReturns = useMemo(
    () =>
      scopedSalesReturns.filter((ret) => {
        if (fromDate && ret.date < fromDate) return false;
        if (toDate && ret.date > toDate) return false;
        if (warehouseFilter !== 'ALL' && ret.warehouseId !== warehouseFilter) return false;
        return true;
      }),
    [scopedSalesReturns, fromDate, toDate, warehouseFilter]
  );

  const salesMetrics = useMemo(() => {
    let grossRevenue = 0;
    let totalCogs = 0;
    let totalTax = 0;
    let totalCollected = 0;
    const byCustomer = new Map<string, { name: string; revenue: number; cogs: number; profit: number; count: number }>();
    const byItem = new Map<string, { name: string; qty: number; revenue: number; cogs: number; profit: number }>();

    for (const inv of filteredSalesInvoices) {
      const rate = Number(inv.exchangeRate) || 1;
      const net = inv.netTotal * rate;
      const tax = (inv.taxTotal || 0) * rate;
      const revExTax = Math.max(0, net - tax);
      const cogs = (inv.totalCogs || 0) * rate;
      const prof = revExTax - cogs;
      grossRevenue += net;
      totalTax += tax;
      totalCogs += cogs;
      totalCollected += (inv.paidAmount || 0) * rate;

      const curC = byCustomer.get(inv.customerId) || {
        name: inv.customerName,
        revenue: 0,
        cogs: 0,
        profit: 0,
        count: 0,
      };
      curC.revenue = roundMoney(curC.revenue + revExTax);
      curC.cogs = roundMoney(curC.cogs + cogs);
      curC.profit = roundMoney(curC.profit + prof);
      curC.count += 1;
      byCustomer.set(inv.customerId, curC);

      for (const l of inv.lines) {
        const lRev = Math.max(0, (l.lineTotal - l.taxAmount) * rate);
        const lCogs = (l.cogsAmount || 0) * rate;
        const curI = byItem.get(l.itemName) || {
          name: l.itemName,
          qty: 0,
          revenue: 0,
          cogs: 0,
          profit: 0,
        };
        curI.qty = roundDecimal(curI.qty + (l.baseQty || l.qty), 4);
        curI.revenue = roundMoney(curI.revenue + lRev);
        curI.cogs = roundMoney(curI.cogs + lCogs);
        curI.profit = roundMoney(curI.profit + (lRev - lCogs));
        byItem.set(l.itemName, curI);
      }
    }

    const returnsTotal = filteredSalesReturns.reduce(
      (s, r) => s + r.netTotal * (Number(r.exchangeRate) || 1),
      0
    );
    const returnsCogsRestored = filteredSalesReturns.reduce(
      (s, r) => s + (r.totalCogsRestored || 0) * (Number(r.exchangeRate) || 1),
      0
    );

    const netRevenueExTax = roundMoney(Math.max(0, grossRevenue - totalTax - returnsTotal));
    const netCogs = roundMoney(Math.max(0, totalCogs - returnsCogsRestored));
    const grossProfit = roundMoney(netRevenueExTax - netCogs);
    const marginPercent = netRevenueExTax > 0 ? roundDecimal((grossProfit / netRevenueExTax) * 100, 2) : 0;

    return {
      count: filteredSalesInvoices.length,
      returnsCount: filteredSalesReturns.length,
      grossRevenue: roundMoney(grossRevenue),
      returnsTotal: roundMoney(returnsTotal),
      netRevenueExTax,
      netCogs,
      grossProfit,
      marginPercent,
      totalCollected: roundMoney(totalCollected),
      topCustomers: Array.from(byCustomer.values()).sort((a, b) => b.revenue - a.revenue).slice(0, 10),
      topItems: Array.from(byItem.values()).sort((a, b) => b.revenue - a.revenue).slice(0, 12),
    };
  }, [filteredSalesInvoices, filteredSalesReturns]);

  // 2b. Item Profits Report
  const itemProfitRows = useMemo(() => {
    if (!showProfits) return [];
    const raw = computeItemProfitsReport({
      salesInvoices: scopedSalesInvoices,
      salesReturns: scopedSalesReturns,
      produceItems,
      fromDate,
      toDate,
      branchIds: selectedBranchIds,
      warehouseIds: warehouseFilter !== 'ALL' ? [warehouseFilter] : [],
      customerIds: selectedCustomerIds,
      productIds: selectedProductIds,
      currencyCodes: selectedCurrencies,
    });
    return sortTableRows(raw, itemProfitSort, {
      itemCode: (r) => r.itemCode,
      itemName: (r) => r.itemName,
      category: (r) => r.category,
      invoiceCount: (r) => r.invoiceCount,
      soldBaseQty: (r) => r.soldBaseQty,
      returnedBaseQty: (r) => r.returnedBaseQty,
      netSoldBaseQty: (r) => r.netSoldBaseQty,
      grossSalesBase: (r) => r.grossSalesBase,
      discountBase: (r) => r.discountBase,
      netSalesBase: (r) => r.netSalesBase,
      cogsBase: (r) => r.cogsBase,
      netProfitBase: (r) => r.netProfitBase,
      marginPercent: (r) => r.marginPercent,
    });
  }, [
    showProfits,
    scopedSalesInvoices,
    scopedSalesReturns,
    produceItems,
    fromDate,
    toDate,
    selectedBranchIds,
    warehouseFilter,
    selectedCustomerIds,
    selectedProductIds,
    selectedCurrencies,
    itemProfitSort,
  ]);

  const itemProfitMetrics = useMemo(() => {
    let grossSalesBase = 0;
    let discountBase = 0;
    let netSalesBase = 0;
    let cogsBase = 0;
    let netProfitBase = 0;
    let netSoldBaseQty = 0;
    for (const r of itemProfitRows) {
      grossSalesBase += r.grossSalesBase;
      discountBase += r.discountBase;
      netSalesBase += r.netSalesBase;
      cogsBase += r.cogsBase;
      netProfitBase += r.netProfitBase;
      netSoldBaseQty += r.netSoldBaseQty;
    }
    const netSalesRounded = roundMoney(netSalesBase);
    const netProfitRounded = roundMoney(netProfitBase);
    const marginPercent = netSalesRounded > 0 ? roundDecimal((netProfitRounded / netSalesRounded) * 100, 2) : 0;
    return {
      itemCount: itemProfitRows.length,
      netSoldBaseQty: roundDecimal(netSoldBaseQty, 3),
      grossSalesBase: roundMoney(grossSalesBase),
      discountBase: roundMoney(discountBase),
      netSalesBase: netSalesRounded,
      cogsBase: roundMoney(cogsBase),
      netProfitBase: netProfitRounded,
      marginPercent,
    };
  }, [itemProfitRows]);

  const scopedStockPositions = useMemo(
    () =>
      warehouseStockPositions.filter((p) =>
        isDocScopeAllowed(warehouseBranchMap.get(p.warehouseId), p.warehouseId)
      ),
    [warehouseStockPositions, warehouseBranchMap, isDocScopeAllowed]
  );

  // 3. Valuation & Alerts
  const ownedPositions = useMemo(
    () =>
      scopedStockPositions.filter(
        (p) =>
          p.ownership === 'agency_owned' &&
          (warehouseFilter === 'ALL' || p.warehouseId === warehouseFilter)
      ),
    [scopedStockPositions, warehouseFilter]
  );

  const valuationMetrics = useMemo(() => {
    const nowMs = Date.now();
    const soonThresholdMs = nowMs + 30 * 24 * 60 * 60 * 1000;
    let totalQty = 0;
    let totalReserved = 0;
    let totalValue = 0;
    let belowMinCount = 0;
    let reorderCount = 0;
    let expiringSoonCount = 0;

    for (const pos of ownedPositions) {
      totalQty = roundDecimal(totalQty + pos.physicalAvailableQty, 4);
      totalReserved = roundDecimal(totalReserved + pos.reservedQty, 4);
      totalValue = roundMoney(totalValue + pos.totalStockValue);
      if (pos.belowMin) belowMinCount += 1;
      if (pos.atReorder) reorderCount += 1;
      if (pos.expiryDate) {
        const expMs = Date.parse(pos.expiryDate);
        if (Number.isFinite(expMs) && expMs <= soonThresholdMs) {
          expiringSoonCount += 1;
        }
      }
    }

    return {
      totalQty,
      totalReserved,
      totalValue,
      belowMinCount,
      reorderCount,
      expiringSoonCount,
    };
  }, [ownedPositions]);

  // 4. Ownership Separation Matrix
  const ownershipComparison = useMemo(() => {
    const map = new Map<
      string,
      {
        warehouseName: string;
        itemName: string;
        baseUnit: string;
        ownedQty: number;
        ownedValue: number;
        consignmentQty: number;
      }
    >();
    for (const pos of scopedStockPositions) {
      if (warehouseFilter !== 'ALL' && pos.warehouseId !== warehouseFilter) continue;
      const key = `${pos.warehouseId}::${pos.productId}`;
      const cur = map.get(key) || {
        warehouseName: pos.warehouseName,
        itemName: pos.itemName,
        baseUnit: pos.baseUnit,
        ownedQty: 0,
        ownedValue: 0,
        consignmentQty: 0,
      };
      if (pos.ownership === 'agency_owned') {
        cur.ownedQty = roundDecimal(cur.ownedQty + pos.totalPhysicalQty, 4);
        cur.ownedValue = roundMoney(cur.ownedValue + pos.totalStockValue);
      } else {
        cur.consignmentQty = roundDecimal(cur.consignmentQty + pos.totalPhysicalQty, 4);
      }
      map.set(key, cur);
    }
    return Array.from(map.values()).sort(
      (a, b) => a.warehouseName.localeCompare(b.warehouseName, 'ar') || a.itemName.localeCompare(b.itemName, 'ar')
    );
  }, [scopedStockPositions, warehouseFilter]);

  // 5. Inventory-to-GL 1106 Reconciliation
  const reconciliation = useMemo(() => {
    const branchEntries = journalEntries.filter((je) =>
      isBranchAllowedForRecord(je.branchId, selectedBranchIds, permittedBranches)
    );
    return computeInventoryGlReconciliation({
      stockPositions: scopedStockPositions,
      chartAccounts,
      journalEntries: branchEntries,
      targetInventoryAccountIds: systemSettings.defaultCommercialInventoryAccountId
        ? [systemSettings.defaultCommercialInventoryAccountId]
        : undefined,
    });
  }, [scopedStockPositions, chartAccounts, journalEntries, selectedBranchIds, permittedBranches, systemSettings.defaultCommercialInventoryAccountId]);

  const purchasesPagination = usePagination(filteredPurchaseInvoices, 20);
  const salesPagination = usePagination(filteredSalesInvoices, 20);
  const itemProfitsPagination = usePagination(itemProfitRows, 25);
  const valuationPagination = usePagination(ownedPositions, 25);
  const ownershipPagination = usePagination(ownershipComparison, 25);

  const handleExportCurrentCsv = () => {
    if (!can('export')) {
      notify('error', 'ليس لديك صلاحية تصدير التقارير');
      return;
    }
    if (subTab === 'purchases') {
      exportToCsv(
        `ملخص_المشتريات_${fromDate}_${toDate}.csv`,
        ['رقم الفاتورة', 'فاتورة المورد', 'التاريخ', 'المورد', 'المخزن', 'مصاريف إضافية', 'الصافي', 'المدفوع', 'المتبقي'],
        filteredPurchaseInvoices.map((i) => [
          i.invoiceNo,
          i.supplierInvoiceNo,
          formatDateSlash(i.date),
          i.supplierName,
          i.warehouseName,
          i.additionalExpensesTotal || 0,
          i.netTotal,
          i.paidAmount,
          i.remainingAmount,
        ])
      );
    } else if (subTab === 'sales-profit') {
      exportToCsv(
        `المبيعات_التجارية_${fromDate}_${toDate}.csv`,
        showProfits
          ? ['رقم الفاتورة', 'التاريخ', 'العميل', 'المخزن', 'الصافي', 'التكلفة', 'مجمل الربح', 'الهامش %']
          : ['رقم الفاتورة', 'التاريخ', 'العميل', 'المخزن', 'الصافي', 'المدفوع', 'المتبقي'],
        filteredSalesInvoices.map((i) =>
          showProfits
            ? [i.invoiceNo, formatDateSlash(i.date), i.customerName, i.warehouseName, i.netTotal, i.totalCogs, i.grossProfit, i.profitMarginPercent]
            : [i.invoiceNo, formatDateSlash(i.date), i.customerName, i.warehouseName, i.netTotal, i.paidAmount, i.remainingAmount]
        )
      );
    } else if (subTab === 'item-profits') {
      if (!showProfits) {
        notify('error', 'ليس لديك صلاحية عرض تقارير الأرباح');
        return;
      }
      exportToCsv(
        `أرباح_الأصناف_${fromDate}_${toDate}.csv`,
        ['الكود', 'الصنف', 'الفئة', 'الوحدة', 'الفواتير', 'الكمية المباعة', 'المرتجع', 'صافي الكمية', 'إجمالي المبيعات', 'الخصومات', 'صافي المبيعات', 'التكلفة COGS', 'صافي الربح', 'الهامش %'],
        itemProfitRows.map((r) => [
          r.itemCode,
          r.itemName,
          r.category,
          r.baseUnit,
          r.invoiceCount,
          r.soldBaseQty,
          r.returnedBaseQty,
          r.netSoldBaseQty,
          r.grossSalesBase,
          r.discountBase,
          r.netSalesBase,
          r.cogsBase,
          r.netProfitBase,
          r.marginPercent,
        ])
      );
    } else if (subTab === 'valuation') {
      exportToCsv(
        `تقييم_المخزون_التجاري_${toDate}.csv`,
        showCosts
          ? ['المخزن', 'الصنف', 'الدفعة', 'الوحدة', 'الرصيد الفعلي', 'المحجوز', 'المتاح للبيع', 'متوسط التكلفة', 'إجمالي القيمة', 'التنبيه']
          : ['المخزن', 'الصنف', 'الدفعة', 'الوحدة', 'الرصيد الفعلي', 'المحجوز', 'المتاح للبيع', 'التنبيه'],
        ownedPositions.map((p) => {
          const alert = p.belowMin ? 'تحت الحد الأدنى' : p.atReorder ? 'نقطة إعادة الطلب' : p.aboveMax ? 'فوق الحد الأقصى' : 'طبيعي';
          return showCosts
            ? [p.warehouseName, p.itemName, p.batchNo, p.baseUnit, p.physicalAvailableQty, p.reservedQty, p.availableToSellQty, p.avgUnitCost, p.totalStockValue, alert]
            : [p.warehouseName, p.itemName, p.batchNo, p.baseUnit, p.physicalAvailableQty, p.reservedQty, p.availableToSellQty, alert];
        })
      );
    } else if (subTab === 'ownership') {
      exportToCsv(
        `تقرير_فصل_الملكية_${toDate}.csv`,
        ['المخزن', 'الصنف', 'الوحدة', 'كمية مملوك للوكالة', ...(showCosts ? ['قيمة المملوك'] : []), 'كمية أمانات المزارعين', 'القيمة الدفترية للأمانات'],
        ownershipComparison.map((r) => [
          r.warehouseName,
          r.itemName,
          r.baseUnit,
          r.ownedQty,
          ...(showCosts ? [r.ownedValue] : []),
          r.consignmentQty,
          0,
        ])
      );
    } else if (subTab === 'reconciliation') {
      exportToCsv(
        `مطابقة_المخزون_مع_الأستاذ_${toDate}.csv`,
        ['المخزن', 'كمية المملوك', 'قيمة المخزون الدفتري', 'كمية أمانات المزارعين (خارج الميزانية)'],
        [
          ...reconciliation.breakdownByWarehouse.map((w) => [w.warehouseName, w.ownedQty, w.ownedValue, w.consignmentQty]),
          ['الإجمالي مقارنة بالأستاذ العام 1106', '', reconciliation.ownedStockTotalValue, reconciliation.consignmentStockCount],
          ['رصيد حساب 1106 بالأستاذ العام', '', reconciliation.glInventoryBalance, ''],
          ['الفرق (المخزون - الأستاذ)', '', reconciliation.variance, ''],
        ]
      );
    }
    notify('success', 'تم تصدير التقرير بصيغة CSV');
  };

  useShortcutAction((action) => {
    if (action === 'action:export') handleExportCurrentCsv();
    if (action === 'action:print') {
      if (!can('print')) {
        notify('error', 'ليس لديك صلاحية طباعة التقارير');
        return;
      }
      window.print();
    }
  });

  return (
    <div className="space-y-5">
      {/* Header & Sub-Tabs */}
      <div className="erp-card p-4 space-y-3 no-print">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-1.5 p-1 bg-slate-100 dark:bg-[#192723] rounded-lg text-xs">
            <button
              type="button"
              onClick={() => setSubTab('purchases')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md cursor-pointer ${
                subTab === 'purchases'
                  ? 'bg-paper font-semibold shadow-sm text-teal-800 dark:text-emerald-300'
                  : 'text-slate-600 dark:text-[#a8bcb4]'
              }`}
            >
              <ShoppingBag className="w-3.5 h-3.5" />
              ملخص المشتريات
            </button>
            <button
              type="button"
              onClick={() => setSubTab('sales-profit')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md cursor-pointer whitespace-nowrap shrink-0 ${
                subTab === 'sales-profit'
                  ? 'bg-paper font-semibold shadow-sm text-teal-800 dark:text-emerald-300'
                  : 'text-slate-600 dark:text-[#a8bcb4]'
              }`}
            >
              <TrendingUp className="w-3.5 h-3.5" />
              المبيعات والربحية
            </button>
            {showProfits && (
              <button
                type="button"
                onClick={() => setSubTab('item-profits')}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md cursor-pointer whitespace-nowrap shrink-0 ${
                  subTab === 'item-profits'
                    ? 'bg-paper font-semibold shadow-sm text-teal-800 dark:text-emerald-300'
                    : 'text-slate-600 dark:text-[#a8bcb4]'
                }`}
              >
                <Award className="w-3.5 h-3.5" />
                أرباح الأصناف
              </button>
            )}
            <button
              type="button"
              onClick={() => setSubTab('valuation')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md cursor-pointer whitespace-nowrap shrink-0 ${
                subTab === 'valuation'
                  ? 'bg-paper font-semibold shadow-sm text-teal-800 dark:text-emerald-300'
                  : 'text-slate-600 dark:text-[#a8bcb4]'
              }`}
            >
              <BarChart3 className="w-3.5 h-3.5" />
              تقييم المخزون والتنبيهات
            </button>
            <button
              type="button"
              onClick={() => setSubTab('ownership')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md cursor-pointer whitespace-nowrap shrink-0 ${
                subTab === 'ownership'
                  ? 'bg-paper font-semibold shadow-sm text-teal-800 dark:text-emerald-300'
                  : 'text-slate-600 dark:text-[#a8bcb4]'
              }`}
            >
              <Layers className="w-3.5 h-3.5" />
              فصل الملكية
            </button>
            {canViewReconcile && (
              <button
                type="button"
                onClick={() => setSubTab('reconciliation')}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md cursor-pointer whitespace-nowrap shrink-0 ${
                  subTab === 'reconciliation'
                    ? 'bg-paper font-semibold shadow-sm text-teal-800 dark:text-emerald-300'
                    : 'text-slate-600 dark:text-[#a8bcb4]'
                }`}
              >
                <Scale className="w-3.5 h-3.5" />
                مطابقة المخزون 1106
              </button>
            )}
          </div>

          <div className="flex items-center gap-2">
            {can('export') && (
              <button
                type="button"
                onClick={handleExportCurrentCsv}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 border border-slate-300 dark:border-[#324942] text-slate-700 dark:text-[#c7d5cf] text-xs font-semibold rounded-lg hover:bg-slate-50 dark:hover:bg-[#192723] cursor-pointer whitespace-nowrap shrink-0"
              >
                <Download className="w-3.5 h-3.5 text-teal-700 dark:text-emerald-400" />
                تصدير CSV (Alt+E)
              </button>
            )}
            {can('print') && (
              <button
                type="button"
                onClick={() => window.print()}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-slate-900 dark:bg-teal-700 text-white text-xs font-semibold rounded-lg hover:bg-slate-800 dark:hover:bg-teal-600 cursor-pointer whitespace-nowrap shrink-0"
              >
                <Printer className="w-3.5 h-3.5" />
                طباعة PDF (F8)
              </button>
            )}
          </div>
        </div>

        {/* Filters */}
        <div className="flex flex-wrap items-center gap-2.5 pt-2 border-t border-slate-100 dark:border-[#22342f] text-xs">
          {(subTab === 'purchases' || subTab === 'sales-profit' || subTab === 'item-profits') && (
            <>
              <div className="flex items-center gap-1.5">
                <span className="text-slate-500 dark:text-[#8fa59d]">من:</span>
                <input
                  type="date"
                  value={fromDate}
                  onChange={(e) => setFromDate(e.target.value)}
                  className="bg-paper border border-slate-300 dark:border-[#324942] rounded-lg px-2.5 py-1.5 tabular-nums"
                />
              </div>
              <div className="flex items-center gap-1.5">
                <span className="text-slate-500 dark:text-[#8fa59d]">إلى:</span>
                <input
                  type="date"
                  value={toDate}
                  onChange={(e) => setToDate(e.target.value)}
                  className="bg-paper border border-slate-300 dark:border-[#324942] rounded-lg px-2.5 py-1.5 tabular-nums"
                />
              </div>
            </>
          )}

          {permittedBranches.length > 0 && (
            <div className="w-44">
              <MultiSelectDropdown
                values={selectedBranchIds}
                onChange={setSelectedBranchIds}
                allLabel="كل الفروع المصرح بها"
                searchPlaceholder="بحث الفرع..."
                ariaLabel="تصفية بالفروع"
                options={permittedBranches.map((b) => ({
                  value: b.id,
                  label: b.name,
                  subLabel: b.code,
                }))}
              />
            </div>
          )}

          {subTab !== 'reconciliation' && (
            <div className="w-48">
              <SearchableSelect
                variant="compact"
                ariaLabel="تصفية بالمخزن"
                value={warehouseFilter}
                onChange={setWarehouseFilter}
                options={[
                  { value: 'ALL', label: 'كل المستودعات المصرح بها' },
                  ...permittedWarehouses.map((w) => ({ value: w.id, label: w.name })),
                ]}
              />
            </div>
          )}

          {subTab === 'purchases' && (
            <div className="w-56">
              <SearchableSelect
                variant="compact"
                ariaLabel="تصفية بالمورد"
                value={supplierFilter}
                onChange={setSupplierFilter}
                options={[
                  { value: 'ALL', label: 'كل الموردين' },
                  ...farmers.map((f) => ({ value: f.id, label: f.name, subLabel: f.code })),
                ]}
              />
            </div>
          )}

          {subTab === 'item-profits' && (
            <>
              <div className="w-48">
                <MultiSelectDropdown
                  values={selectedCustomerIds}
                  onChange={setSelectedCustomerIds}
                  allLabel="كل العملاء"
                  searchPlaceholder="بحث العميل..."
                  ariaLabel="تصفية بالعملاء"
                  options={creditBuyers.map((c) => ({
                    value: c.id,
                    label: `${c.code} - ${c.name}`,
                  }))}
                />
              </div>
              <div className="w-48">
                <MultiSelectDropdown
                  values={selectedProductIds}
                  onChange={setSelectedProductIds}
                  allLabel="كل الأصناف"
                  searchPlaceholder="بحث الصنف..."
                  ariaLabel="تصفية بالأصناف"
                  options={produceItems.map((p) => ({
                    value: p.id,
                    label: `${p.code} - ${p.name}`,
                    subLabel: p.category,
                  }))}
                />
              </div>
              <div className="w-40">
                <MultiSelectDropdown
                  values={selectedCurrencies}
                  onChange={setSelectedCurrencies}
                  allLabel="كل العملات"
                  searchPlaceholder="بحث العملة..."
                  ariaLabel="تصفية بالعملات"
                  options={currencies.map((c) => ({
                    value: c.code,
                    label: `${c.code} - ${c.name}`,
                    subLabel: c.symbol,
                  }))}
                />
              </div>
            </>
          )}
        </div>
      </div>

      {/* TAB 1: PURCHASES SUMMARY */}
      {subTab === 'purchases' && (
        <div className="space-y-4">
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 tabular-nums">
            <div className="erp-card p-4">
              <div className="text-xs text-slate-500 dark:text-[#8fa59d]">إجمالي فواتير الشراء ({purchasesMetrics.count})</div>
              <div className="text-xl font-bold text-slate-900 dark:text-[#e6ede9] mt-1">{formatNum(purchasesMetrics.netPurchases)}</div>
            </div>
            <div className="erp-card p-4">
              <div className="text-xs text-slate-500 dark:text-[#8fa59d]">المصاريف الإضافية المرسملة</div>
              <div className="text-xl font-bold text-teal-700 dark:text-emerald-400 mt-1">{formatNum(purchasesMetrics.extraExpenses)}</div>
            </div>
            <div className="erp-card p-4">
              <div className="text-xs text-slate-500 dark:text-[#8fa59d]">مرتجعات المشتريات ({purchasesMetrics.returnsCount})</div>
              <div className="text-xl font-bold text-rose-700 dark:text-rose-400 mt-1">{formatNum(purchasesMetrics.returnsTotal)}</div>
            </div>
            <div className="erp-card p-4">
              <div className="text-xs text-slate-500 dark:text-[#8fa59d]">صافي المشتريات بعد المرتجع</div>
              <div className="text-xl font-bold text-slate-900 dark:text-[#e6ede9] mt-1">{formatNum(purchasesMetrics.netAfterReturns)}</div>
            </div>
          </div>

          <div className="erp-card overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-xs text-right tabular-nums">
                <thead className="bg-slate-50 dark:bg-[#192723] border-b border-slate-200 dark:border-[#263934] text-slate-600 dark:text-[#a8bcb4]">
                  <tr>
                    <th className="px-3 py-3">رقم الفاتورة</th>
                    <th className="px-3 py-3">مرجع المورد</th>
                    <th className="px-3 py-3">التاريخ</th>
                    <th className="px-3 py-3">المورد</th>
                    <th className="px-3 py-3">المخزن</th>
                    <th className="px-3 py-3 text-left">مصاريف إضافية</th>
                    <th className="px-3 py-3 text-left">الإجمالي</th>
                    <th className="px-3 py-3 text-left">المدفوع</th>
                    <th className="px-3 py-3 text-left">المتبقي</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-[#22342f]">
                  {purchasesPagination.paginatedItems.map((inv) => (
                    <tr key={inv.id} className="hover:bg-slate-50 dark:hover:bg-[#192723]">
                      <td className="px-3 py-2.5 font-mono font-semibold">{inv.invoiceNo}</td>
                      <td className="px-3 py-2.5 font-mono text-slate-500">{inv.supplierInvoiceNo || '—'}</td>
                      <td className="px-3 py-2.5">{formatDateSlash(inv.date)}</td>
                      <td className="px-3 py-2.5 font-medium text-slate-900 dark:text-[#e6ede9]">{inv.supplierName}</td>
                      <td className="px-3 py-2.5 text-slate-600 dark:text-[#a8bcb4]">{inv.warehouseName}</td>
                      <td className="px-3 py-2.5 text-left">{formatNum(inv.additionalExpensesTotal || 0)}</td>
                      <td className="px-3 py-2.5 text-left font-bold text-slate-900 dark:text-[#e6ede9]">{formatNum(inv.netTotal)}</td>
                      <td className="px-3 py-2.5 text-left text-emerald-700 dark:text-emerald-400">{formatNum(inv.paidAmount)}</td>
                      <td className="px-3 py-2.5 text-left text-amber-700 dark:text-amber-300">{formatNum(inv.remainingAmount)}</td>
                    </tr>
                  ))}
                  {filteredPurchaseInvoices.length === 0 && (
                    <tr>
                      <td colSpan={9} className="px-4 py-10 text-center text-slate-400">لا توجد فواتير مشتريات مرحلة ضمن النطاق المحدد</td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
            <PaginationControls
              page={purchasesPagination.page}
              pageSize={purchasesPagination.pageSize}
              totalItems={purchasesPagination.totalItems}
              totalPages={purchasesPagination.totalPages}
              onPageChange={purchasesPagination.setPage}
              onPageSizeChange={purchasesPagination.setPageSize}
            />
          </div>
        </div>
      )}

      {/* TAB 2: COMMERCIAL SALES & PROFITABILITY */}
      {subTab === 'sales-profit' && (
        <div className="space-y-4">
          {!showProfits ? (
            <div className="erp-card p-6 text-center text-xs text-amber-800 dark:text-amber-300">
              صلاحيتك الحالية لا تشمل عرض تقارير التكلفة وهوامش الربح التفصيلية. سيتم إخفاء أعمدة التكلفة والربح أدناه.
            </div>
          ) : null}

          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 tabular-nums">
            <div className="erp-card p-4">
              <div className="text-xs text-slate-500 dark:text-[#8fa59d]">صافي المبيعات التجارية ({salesMetrics.count})</div>
              <div className="text-xl font-bold text-slate-900 dark:text-[#e6ede9] mt-1">{formatNum(salesMetrics.netRevenueExTax)}</div>
              <div className="text-[11px] text-slate-500 mt-0.5">المرتجعات: {formatNum(salesMetrics.returnsTotal)}</div>
            </div>
            <div className="erp-card p-4">
              <div className="text-xs text-slate-500 dark:text-[#8fa59d]">التحصيل النقدي الفوري</div>
              <div className="text-xl font-bold text-emerald-700 dark:text-emerald-400 mt-1">{formatNum(salesMetrics.totalCollected)}</div>
            </div>
            {showProfits && (
              <>
                <div className="erp-card p-4">
                  <div className="text-xs text-slate-500 dark:text-[#8fa59d]">صافي تكلفة المبيعات (COGS)</div>
                  <div className="text-xl font-bold text-slate-900 dark:text-[#e6ede9] mt-1">{formatNum(salesMetrics.netCogs)}</div>
                </div>
                <div className="erp-card p-4">
                  <div className="text-xs text-slate-500 dark:text-[#8fa59d]">مجمل الربح والهامش</div>
                  <div className="text-xl font-bold text-teal-700 dark:text-emerald-400 mt-1">
                    {formatNum(salesMetrics.grossProfit)}{' '}
                    <span className="text-xs font-semibold">({salesMetrics.marginPercent}%)</span>
                  </div>
                </div>
              </>
            )}
          </div>

          {showProfits && (salesMetrics.topItems.length > 0 || salesMetrics.topCustomers.length > 0) && (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              <div className="erp-card p-4 space-y-2">
                <h3 className="text-xs font-bold text-slate-800 dark:text-[#e6ede9]">الأصناف الأعلى مبيعاً وربحية</h3>
                <table className="w-full text-xs tabular-nums">
                  <thead className="bg-slate-50 dark:bg-[#192723] text-slate-500">
                    <tr>
                      <th className="px-2.5 py-2 text-right">الصنف</th>
                      <th className="px-2.5 py-2 text-left">الكمية</th>
                      <th className="px-2.5 py-2 text-left">الإيراد</th>
                      <th className="px-2.5 py-2 text-left">الربح</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-[#22342f]">
                    {salesMetrics.topItems.map((it) => (
                      <tr key={it.name}>
                        <td className="px-2.5 py-2 font-medium">{it.name}</td>
                        <td className="px-2.5 py-2 text-left">{formatNum(it.qty)}</td>
                        <td className="px-2.5 py-2 text-left">{formatNum(it.revenue)}</td>
                        <td className="px-2.5 py-2 text-left font-bold text-teal-700 dark:text-emerald-400">{formatNum(it.profit)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div className="erp-card p-4 space-y-2">
                <h3 className="text-xs font-bold text-slate-800 dark:text-[#e6ede9]">العملاء الأعلى مبيعاً وربحية</h3>
                <table className="w-full text-xs tabular-nums">
                  <thead className="bg-slate-50 dark:bg-[#192723] text-slate-500">
                    <tr>
                      <th className="px-2.5 py-2 text-right">العميل</th>
                      <th className="px-2.5 py-2 text-center">الفواتير</th>
                      <th className="px-2.5 py-2 text-left">المبيعات</th>
                      <th className="px-2.5 py-2 text-left">الربح</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-[#22342f]">
                    {salesMetrics.topCustomers.map((cu) => (
                      <tr key={cu.name}>
                        <td className="px-2.5 py-2 font-medium">{cu.name}</td>
                        <td className="px-2.5 py-2 text-center">{cu.count}</td>
                        <td className="px-2.5 py-2 text-left">{formatNum(cu.revenue)}</td>
                        <td className="px-2.5 py-2 text-left font-bold text-teal-700 dark:text-emerald-400">{formatNum(cu.profit)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          <div className="erp-card overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-xs text-right tabular-nums">
                <thead className="bg-slate-50 dark:bg-[#192723] border-b border-slate-200 dark:border-[#263934] text-slate-600 dark:text-[#a8bcb4]">
                  <tr>
                    <th className="px-3 py-3">رقم الفاتورة</th>
                    <th className="px-3 py-3">التاريخ</th>
                    <th className="px-3 py-3">العميل</th>
                    <th className="px-3 py-3">المخزن</th>
                    <th className="px-3 py-3 text-left">الصافي</th>
                    {showProfits && <th className="px-3 py-3 text-left">التكلفة</th>}
                    {showProfits && <th className="px-3 py-3 text-left">الربح</th>}
                    {showProfits && <th className="px-3 py-3 text-center">الهامش %</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-[#22342f]">
                  {salesPagination.paginatedItems.map((inv) => (
                    <tr key={inv.id} className="hover:bg-slate-50 dark:hover:bg-[#192723]">
                      <td className="px-3 py-2.5 font-mono font-semibold">{inv.invoiceNo}</td>
                      <td className="px-3 py-2.5">{formatDateSlash(inv.date)}</td>
                      <td className="px-3 py-2.5 font-medium text-slate-900 dark:text-[#e6ede9]">
                        {inv.customerName || creditBuyers.find((c) => c.id === inv.customerId)?.name || '—'}
                      </td>
                      <td className="px-3 py-2.5 text-slate-600 dark:text-[#a8bcb4]">{inv.warehouseName}</td>
                      <td className="px-3 py-2.5 text-left font-bold">{formatNum(inv.netTotal)}</td>
                      {showProfits && <td className="px-3 py-2.5 text-left">{formatNum(inv.totalCogs)}</td>}
                      {showProfits && (
                        <td className="px-3 py-2.5 text-left font-bold text-teal-700 dark:text-emerald-400">
                          {formatNum(inv.grossProfit)}
                        </td>
                      )}
                      {showProfits && <td className="px-3 py-2.5 text-center font-mono">{inv.profitMarginPercent}%</td>}
                    </tr>
                  ))}
                  {filteredSalesInvoices.length === 0 && (
                    <tr>
                      <td colSpan={showProfits ? 8 : 5} className="px-4 py-10 text-center text-slate-400">
                        لا توجد فواتير مبيعات تجارية مرحلة ضمن النطاق المحدد
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
            <PaginationControls
              page={salesPagination.page}
              pageSize={salesPagination.pageSize}
              totalItems={salesPagination.totalItems}
              totalPages={salesPagination.totalPages}
              onPageChange={salesPagination.setPage}
              onPageSizeChange={salesPagination.setPageSize}
            />
          </div>
        </div>
      )}

      {/* TAB 2B: ITEM PROFITS REPORT */}
      {subTab === 'item-profits' && showProfits && (
        <div className="space-y-4">
          <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-3 tabular-nums no-print">
            <div className="erp-card p-4">
              <div className="text-xs text-slate-500 dark:text-[#8fa59d]">إجمالي المبيعات ({itemProfitMetrics.itemCount} صنف)</div>
              <div className="text-lg font-bold text-slate-900 dark:text-[#e6ede9] mt-1">{formatNum(itemProfitMetrics.grossSalesBase)}</div>
              <div className="text-[11px] text-slate-500 mt-0.5">صافي الكمية: {formatNum(itemProfitMetrics.netSoldBaseQty)}</div>
            </div>
            <div className="erp-card p-4">
              <div className="text-xs text-slate-500 dark:text-[#8fa59d]">الخصومات والمرتجعات</div>
              <div className="text-lg font-bold text-amber-700 dark:text-amber-300 mt-1">{formatNum(itemProfitMetrics.discountBase)}</div>
            </div>
            <div className="erp-card p-4">
              <div className="text-xs text-slate-500 dark:text-[#8fa59d]">صافي المبيعات</div>
              <div className="text-lg font-bold text-slate-900 dark:text-[#e6ede9] mt-1">{formatNum(itemProfitMetrics.netSalesBase)}</div>
            </div>
            <div className="erp-card p-4">
              <div className="text-xs text-slate-500 dark:text-[#8fa59d]">تكلفة المبيعات (COGS)</div>
              <div className="text-lg font-bold text-slate-900 dark:text-[#e6ede9] mt-1">{formatNum(itemProfitMetrics.cogsBase)}</div>
            </div>
            <div className="erp-card p-4">
              <div className="text-xs text-slate-500 dark:text-[#8fa59d]">صافي الربح</div>
              <div className={`text-lg font-bold mt-1 ${itemProfitMetrics.netProfitBase >= 0 ? 'text-teal-700 dark:text-emerald-400' : 'text-rose-700 dark:text-rose-400'}`}>
                {formatNum(itemProfitMetrics.netProfitBase)}
              </div>
            </div>
            <div className="erp-card p-4">
              <div className="text-xs text-slate-500 dark:text-[#8fa59d]">هامش الربح %</div>
              <div className="text-lg font-bold text-teal-800 dark:text-emerald-300 mt-1">{itemProfitMetrics.marginPercent}%</div>
            </div>
          </div>

          <div className="erp-card overflow-hidden no-print">
            <div className="overflow-x-auto">
              <table className="w-full text-xs text-right tabular-nums">
                <thead className="bg-slate-50 dark:bg-[#192723] border-b border-slate-200 dark:border-[#263934] text-slate-600 dark:text-[#a8bcb4]">
                  <tr>
                    <SortableTh label="الكود" sortKey="itemCode" sort={itemProfitSort} onSort={(k) => setItemProfitSort((p) => nextSortState(p, k))} className="px-3 py-3 text-right" />
                    <SortableTh label="الصنف" sortKey="itemName" sort={itemProfitSort} onSort={(k) => setItemProfitSort((p) => nextSortState(p, k))} className="px-3 py-3 text-right" />
                    <SortableTh label="الفئة" sortKey="category" sort={itemProfitSort} onSort={(k) => setItemProfitSort((p) => nextSortState(p, k))} className="px-3 py-3 text-right" />
                    <SortableTh label="الفواتير" sortKey="invoiceCount" sort={itemProfitSort} onSort={(k) => setItemProfitSort((p) => nextSortState(p, k))} align="center" className="px-3 py-3 text-center" />
                    <SortableTh label="المباع" sortKey="soldBaseQty" sort={itemProfitSort} onSort={(k) => setItemProfitSort((p) => nextSortState(p, k))} align="left" className="px-3 py-3 text-left" />
                    <SortableTh label="المرتجع" sortKey="returnedBaseQty" sort={itemProfitSort} onSort={(k) => setItemProfitSort((p) => nextSortState(p, k))} align="left" className="px-3 py-3 text-left" />
                    <SortableTh label="صافي الكمية" sortKey="netSoldBaseQty" sort={itemProfitSort} onSort={(k) => setItemProfitSort((p) => nextSortState(p, k))} align="left" className="px-3 py-3 text-left" />
                    <SortableTh label="إجمالي المبيعات" sortKey="grossSalesBase" sort={itemProfitSort} onSort={(k) => setItemProfitSort((p) => nextSortState(p, k))} align="left" className="px-3 py-3 text-left" />
                    <SortableTh label="الخصومات" sortKey="discountBase" sort={itemProfitSort} onSort={(k) => setItemProfitSort((p) => nextSortState(p, k))} align="left" className="px-3 py-3 text-left" />
                    <SortableTh label="صافي المبيعات" sortKey="netSalesBase" sort={itemProfitSort} onSort={(k) => setItemProfitSort((p) => nextSortState(p, k))} align="left" className="px-3 py-3 text-left" />
                    <SortableTh label="التكلفة COGS" sortKey="cogsBase" sort={itemProfitSort} onSort={(k) => setItemProfitSort((p) => nextSortState(p, k))} align="left" className="px-3 py-3 text-left" />
                    <SortableTh label="صافي الربح" sortKey="netProfitBase" sort={itemProfitSort} onSort={(k) => setItemProfitSort((p) => nextSortState(p, k))} align="left" className="px-3 py-3 text-left" />
                    <SortableTh label="الهامش %" sortKey="marginPercent" sort={itemProfitSort} onSort={(k) => setItemProfitSort((p) => nextSortState(p, k))} align="center" className="px-3 py-3 text-center" />
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-[#22342f]">
                  {itemProfitsPagination.paginatedItems.map((r) => (
                    <tr key={r.productId} className="hover:bg-slate-50 dark:hover:bg-[#192723]">
                      <td className="px-3 py-2.5 font-mono">{r.itemCode}</td>
                      <td className="px-3 py-2.5 font-semibold text-slate-900 dark:text-[#e6ede9]">
                        {r.itemName} <span className="text-slate-400 font-normal">({r.baseUnit})</span>
                      </td>
                      <td className="px-3 py-2.5 text-slate-600 dark:text-[#a8bcb4]">{r.category}</td>
                      <td className="px-3 py-2.5 text-center">{r.invoiceCount}</td>
                      <td className="px-3 py-2.5 text-left">{formatNum(r.soldBaseQty)}</td>
                      <td className="px-3 py-2.5 text-left text-rose-700 dark:text-rose-400">{formatNum(r.returnedBaseQty)}</td>
                      <td className="px-3 py-2.5 text-left font-medium">{formatNum(r.netSoldBaseQty)}</td>
                      <td className="px-3 py-2.5 text-left">{formatNum(r.grossSalesBase)}</td>
                      <td className="px-3 py-2.5 text-left text-amber-700 dark:text-amber-300">{formatNum(r.discountBase)}</td>
                      <td className="px-3 py-2.5 text-left font-semibold">{formatNum(r.netSalesBase)}</td>
                      <td className="px-3 py-2.5 text-left">{formatNum(r.cogsBase)}</td>
                      <td className={`px-3 py-2.5 text-left font-bold ${r.netProfitBase >= 0 ? 'text-teal-700 dark:text-emerald-400' : 'text-rose-700 dark:text-rose-400'}`}>
                        {formatNum(r.netProfitBase)}
                      </td>
                      <td className="px-3 py-2.5 text-center font-mono">{r.marginPercent}%</td>
                    </tr>
                  ))}
                  {itemProfitRows.length === 0 && (
                    <tr>
                      <td colSpan={13} className="px-4 py-10 text-center text-slate-400">
                        لا توجد حركات مبيعات تجارية للأصناف ضمن الفلاتر المحددة
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
            <PaginationControls
              page={itemProfitsPagination.page}
              pageSize={itemProfitsPagination.pageSize}
              totalItems={itemProfitsPagination.totalItems}
              totalPages={itemProfitsPagination.totalPages}
              onPageChange={itemProfitsPagination.setPage}
              onPageSizeChange={itemProfitsPagination.setPageSize}
            />
          </div>

          <div className="print-only-table bg-white text-slate-900 p-4">
            <ReportLetterhead
              title="تقرير أرباح الأصناف التجارية"
              subtitle={`الفترة من ${formatDateSlash(fromDate)} إلى ${formatDateSlash(toDate)}`}
            />
            <table className="w-full text-xs border-collapse border border-slate-300 tabular-nums">
              <thead className="bg-slate-100">
                <tr>
                  <th className="border border-slate-300 px-2 py-1.5 text-right">الصنف</th>
                  <th className="border border-slate-300 px-2 py-1.5 text-center">الفواتير</th>
                  <th className="border border-slate-300 px-2 py-1.5 text-left">صافي الكمية</th>
                  <th className="border border-slate-300 px-2 py-1.5 text-left">صافي المبيعات</th>
                  <th className="border border-slate-300 px-2 py-1.5 text-left">الخصومات</th>
                  <th className="border border-slate-300 px-2 py-1.5 text-left">التكلفة COGS</th>
                  <th className="border border-slate-300 px-2 py-1.5 text-left">صافي الربح</th>
                  <th className="border border-slate-300 px-2 py-1.5 text-center">الهامش %</th>
                </tr>
              </thead>
              <tbody>
                {itemProfitRows.map((r) => (
                  <tr key={r.productId}>
                    <td className="border border-slate-300 px-2 py-1">{r.itemCode} - {r.itemName} ({r.baseUnit})</td>
                    <td className="border border-slate-300 px-2 py-1 text-center">{r.invoiceCount}</td>
                    <td className="border border-slate-300 px-2 py-1 text-left">{formatNum(r.netSoldBaseQty)}</td>
                    <td className="border border-slate-300 px-2 py-1 text-left">{formatNum(r.netSalesBase)}</td>
                    <td className="border border-slate-300 px-2 py-1 text-left">{formatNum(r.discountBase)}</td>
                    <td className="border border-slate-300 px-2 py-1 text-left">{formatNum(r.cogsBase)}</td>
                    <td className="border border-slate-300 px-2 py-1 text-left font-bold">{formatNum(r.netProfitBase)}</td>
                    <td className="border border-slate-300 px-2 py-1 text-center">{r.marginPercent}%</td>
                  </tr>
                ))}
              </tbody>
              <tfoot className="bg-slate-100 font-bold">
                <tr>
                  <td colSpan={3} className="border border-slate-300 px-2 py-1.5">الإجمالي</td>
                  <td className="border border-slate-300 px-2 py-1.5 text-left">{formatNum(itemProfitMetrics.netSalesBase)}</td>
                  <td className="border border-slate-300 px-2 py-1.5 text-left">{formatNum(itemProfitMetrics.discountBase)}</td>
                  <td className="border border-slate-300 px-2 py-1.5 text-left">{formatNum(itemProfitMetrics.cogsBase)}</td>
                  <td className="border border-slate-300 px-2 py-1.5 text-left">{formatNum(itemProfitMetrics.netProfitBase)}</td>
                  <td className="border border-slate-300 px-2 py-1.5 text-center">{itemProfitMetrics.marginPercent}%</td>
                </tr>
              </tfoot>
            </table>
          </div>
        </div>
      )}

      {/* TAB 3: INVENTORY VALUATION & ALERTS */}
      {subTab === 'valuation' && (
        <div className="space-y-4">
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 tabular-nums">
            <div className="erp-card p-4">
              <div className="text-xs text-slate-500 dark:text-[#8fa59d]">إجمالي الرصيد التجاري المملوك</div>
              <div className="text-xl font-bold text-slate-900 dark:text-[#e6ede9] mt-1">{formatNum(valuationMetrics.totalQty)}</div>
              <div className="text-[11px] text-slate-500 mt-0.5">محجوز لأوامر البيع: {formatNum(valuationMetrics.totalReserved)}</div>
            </div>
            <div className="erp-card p-4">
              <div className="text-xs text-slate-500 dark:text-[#8fa59d]">القيمة الدفترية للمخزون المملوك</div>
              <div className="text-xl font-bold text-teal-700 dark:text-emerald-400 mt-1">
                {showCosts ? formatNum(valuationMetrics.totalValue) : '— (مخفي حسب الصلاحية)'}
              </div>
            </div>
            <div className="erp-card p-4">
              <div className="text-xs text-slate-500 dark:text-[#8fa59d]">أصناف تحت الحد الأدنى / إعادة الطلب</div>
              <div className="text-xl font-bold text-amber-700 dark:text-amber-300 mt-1">
                {valuationMetrics.belowMinCount} / {valuationMetrics.reorderCount}
              </div>
            </div>
            <div className="erp-card p-4">
              <div className="text-xs text-slate-500 dark:text-[#8fa59d]">دفعات تقارب الانتهاء (خلال 30 يوم)</div>
              <div className="text-xl font-bold text-rose-700 dark:text-rose-400 mt-1">{valuationMetrics.expiringSoonCount}</div>
            </div>
          </div>

          <div className="erp-card overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-xs text-right tabular-nums">
                <thead className="bg-slate-50 dark:bg-[#192723] border-b border-slate-200 dark:border-[#263934] text-slate-600 dark:text-[#a8bcb4]">
                  <tr>
                    <th className="px-3 py-3">المخزن</th>
                    <th className="px-3 py-3">الصنف</th>
                    <th className="px-3 py-3">الدفعة / الانتهاء</th>
                    <th className="px-3 py-3 text-left">الفعلي المتاح</th>
                    <th className="px-3 py-3 text-left">المحجوز</th>
                    <th className="px-3 py-3 text-left">المتاح للبيع</th>
                    {showCosts && <th className="px-3 py-3 text-left">متوسط التكلفة</th>}
                    {showCosts && <th className="px-3 py-3 text-left">إجمالي القيمة</th>}
                    <th className="px-3 py-3 text-center">حالة المخزون</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-[#22342f]">
                  {valuationPagination.paginatedItems.map((pos) => (
                    <tr key={pos.key} className="hover:bg-slate-50 dark:hover:bg-[#192723]">
                      <td className="px-3 py-2.5 font-medium">{pos.warehouseName}</td>
                      <td className="px-3 py-2.5 font-semibold text-slate-900 dark:text-[#e6ede9]">
                        {pos.itemName} <span className="text-slate-400 font-normal">({pos.baseUnit})</span>
                      </td>
                      <td className="px-3 py-2.5 font-mono text-slate-500">
                        {pos.batchNo || '—'} {pos.expiryDate ? `· ${formatDateSlash(pos.expiryDate)}` : ''}
                      </td>
                      <td className="px-3 py-2.5 text-left">{formatNum(pos.physicalAvailableQty)}</td>
                      <td className="px-3 py-2.5 text-left text-amber-700 dark:text-amber-300">{formatNum(pos.reservedQty)}</td>
                      <td className="px-3 py-2.5 text-left font-bold text-teal-800 dark:text-emerald-300">
                        {formatNum(pos.availableToSellQty)}
                      </td>
                      {showCosts && <td className="px-3 py-2.5 text-left">{formatNum(pos.avgUnitCost)}</td>}
                      {showCosts && <td className="px-3 py-2.5 text-left font-bold">{formatNum(pos.totalStockValue)}</td>}
                      <td className="px-3 py-2.5 text-center">
                        {pos.belowMin ? (
                          <span className="text-rose-700 dark:text-rose-400 font-bold">نقص عن الحد الأدنى</span>
                        ) : pos.atReorder ? (
                          <span className="text-amber-700 dark:text-amber-300 font-semibold">يحتاج إعادة طلب</span>
                        ) : pos.aboveMax ? (
                          <span className="text-slate-500 font-medium">فوق الحد الأقصى</span>
                        ) : (
                          <span className="text-emerald-700 dark:text-emerald-400">متوازن</span>
                        )}
                      </td>
                    </tr>
                  ))}
                  {ownedPositions.length === 0 && (
                    <tr>
                      <td colSpan={showCosts ? 9 : 7} className="px-4 py-10 text-center text-slate-400">
                        لا توجد أرصدة مخزون تجاري مملوك مسجلة حالياً
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
            <PaginationControls
              page={valuationPagination.page}
              pageSize={valuationPagination.pageSize}
              totalItems={valuationPagination.totalItems}
              totalPages={valuationPagination.totalPages}
              onPageChange={valuationPagination.setPage}
              onPageSizeChange={valuationPagination.setPageSize}
            />
          </div>
        </div>
      )}

      {/* TAB 4: OWNERSHIP SEPARATION */}
      {subTab === 'ownership' && (
        <div className="space-y-4">
          <div className="erp-card p-4 text-xs text-slate-600 dark:text-[#a8bcb4]">
            يؤكد هذا التقرير الفصل التام بين البضاعة المملوكة للوكالة (التي تدخل في تقييم الأصول وحساب المخزون التجاري 1106) وبضاعة أمانات المزارعين (التي تبقى بقيمة دفترية صفرية للوكالة ولا تُصرف في فواتير البيع التجاري).
          </div>
          <div className="erp-card overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-xs text-right tabular-nums">
                <thead className="bg-slate-50 dark:bg-[#192723] border-b border-slate-200 dark:border-[#263934] text-slate-600 dark:text-[#a8bcb4]">
                  <tr>
                    <th className="px-3 py-3">المخزن</th>
                    <th className="px-3 py-3">الصنف</th>
                    <th className="px-3 py-3">الوحدة</th>
                    <th className="px-3 py-3 text-left">مملوك للوكالة (كمية)</th>
                    {showCosts && <th className="px-3 py-3 text-left">قيمة المملوك دفترياً</th>}
                    <th className="px-3 py-3 text-left">أمانات المزارعين (كمية)</th>
                    <th className="px-3 py-3 text-left">القيمة الدفترية للأمانات</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-[#22342f]">
                  {ownershipPagination.paginatedItems.map((r) => (
                    <tr key={`${r.warehouseName}_${r.itemName}`} className="hover:bg-slate-50 dark:hover:bg-[#192723]">
                      <td className="px-3 py-2.5 font-medium">{r.warehouseName}</td>
                      <td className="px-3 py-2.5 font-semibold text-slate-900 dark:text-[#e6ede9]">{r.itemName}</td>
                      <td className="px-3 py-2.5 text-slate-500">{r.baseUnit}</td>
                      <td className="px-3 py-2.5 text-left font-bold text-slate-900 dark:text-[#e6ede9]">{formatNum(r.ownedQty)}</td>
                      {showCosts && (
                        <td className="px-3 py-2.5 text-left font-bold text-teal-800 dark:text-emerald-300">
                          {formatNum(r.ownedValue)}
                        </td>
                      )}
                      <td className="px-3 py-2.5 text-left font-bold text-amber-700 dark:text-amber-300">{formatNum(r.consignmentQty)}</td>
                      <td className="px-3 py-2.5 text-left text-slate-400">0.00 (عهدة للغير)</td>
                    </tr>
                  ))}
                  {ownershipComparison.length === 0 && (
                    <tr>
                      <td colSpan={showCosts ? 7 : 6} className="px-4 py-10 text-center text-slate-400">لا توجد أرصدة مخزنية لعرضها</td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
            <PaginationControls
              page={ownershipPagination.page}
              pageSize={ownershipPagination.pageSize}
              totalItems={ownershipPagination.totalItems}
              totalPages={ownershipPagination.totalPages}
              onPageChange={ownershipPagination.setPage}
              onPageSizeChange={ownershipPagination.setPageSize}
            />
          </div>
        </div>
      )}

      {/* TAB 5: INVENTORY TO GL 1106 RECONCILIATION */}
      {subTab === 'reconciliation' && canViewReconcile && (
        <div className="space-y-4">
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 tabular-nums">
            <div className="erp-card p-4">
              <div className="text-xs text-slate-500 dark:text-[#8fa59d]">تقييم المخزون الدفتري الفعلي</div>
              <div className="text-xl font-bold text-slate-900 dark:text-[#e6ede9] mt-1">
                {formatNum(reconciliation.ownedStockTotalValue)}
              </div>
            </div>
            <div className="erp-card p-4">
              <div className="text-xs text-slate-500 dark:text-[#8fa59d]">رصيد حساب المخزون (1106) بالأستاذ العام</div>
              <div className="text-xl font-bold text-slate-900 dark:text-[#e6ede9] mt-1">
                {formatNum(reconciliation.glInventoryBalance)}
              </div>
            </div>
            <div className="erp-card p-4">
              <div className="text-xs text-slate-500 dark:text-[#8fa59d]">الفارق (المخزون - الأستاذ)</div>
              <div
                className={`text-xl font-bold mt-1 ${
                  reconciliation.isMatched
                    ? 'text-emerald-700 dark:text-emerald-400'
                    : 'text-rose-700 dark:text-rose-400'
                }`}
              >
                {formatNum(reconciliation.variance)}
              </div>
            </div>
            <div className="erp-card p-4 flex items-center justify-between">
              <div>
                <div className="text-xs text-slate-500 dark:text-[#8fa59d]">حالة المطابقة</div>
                <div
                  className={`text-sm font-bold mt-1 flex items-center gap-1.5 ${
                    reconciliation.isMatched
                      ? 'text-emerald-700 dark:text-emerald-400'
                      : 'text-rose-700 dark:text-rose-400'
                  }`}
                >
                  {reconciliation.isMatched ? (
                    <>
                      <CheckCircle2 className="w-4 h-4" />
                      مطابق تماماً
                    </>
                  ) : (
                    <>
                      <AlertTriangle className="w-4 h-4" />
                      يوجد فرق يحتاج مراجعة
                    </>
                  )}
                </div>
              </div>
              <div className="text-left text-[11px] text-slate-500 tabular-nums">
                كمية الأمانات المستبعدة: <strong>{formatNum(reconciliation.consignmentStockCount)}</strong>
              </div>
            </div>
          </div>

          <div className="erp-card overflow-hidden">
            <table className="w-full text-xs text-right tabular-nums">
              <thead className="bg-slate-50 dark:bg-[#192723] border-b border-slate-200 dark:border-[#263934] text-slate-600 dark:text-[#a8bcb4]">
                <tr>
                  <th className="px-4 py-3">المستودع</th>
                  <th className="px-4 py-3 text-left">كمية المخزون التجاري المملوك</th>
                  <th className="px-4 py-3 text-left">قيمة المخزون الدفتري</th>
                  <th className="px-4 py-3 text-left">كمية أمانات المزارعين (مستبعدة من قيمة الأصول)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-[#22342f]">
                {reconciliation.breakdownByWarehouse.map((w) => (
                  <tr key={w.warehouseId} className="hover:bg-slate-50 dark:hover:bg-[#192723]">
                    <td className="px-4 py-2.5 font-semibold text-slate-900 dark:text-[#e6ede9]">{w.warehouseName}</td>
                    <td className="px-4 py-2.5 text-left">{formatNum(w.ownedQty)}</td>
                    <td className="px-4 py-2.5 text-left font-bold text-teal-800 dark:text-emerald-300">{formatNum(w.ownedValue)}</td>
                    <td className="px-4 py-2.5 text-left text-amber-700 dark:text-amber-300">{formatNum(w.consignmentQty)}</td>
                  </tr>
                ))}
                {reconciliation.breakdownByWarehouse.length === 0 && (
                  <tr>
                    <td colSpan={4} className="px-4 py-8 text-center text-slate-400">لا توجد بيانات مستودعات لمطابقتها حالياً</td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
};

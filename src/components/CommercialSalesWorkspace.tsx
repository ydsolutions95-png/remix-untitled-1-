import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArrowRightLeft,
  CheckCircle2,
  FileText,
  Pencil,
  Plus,
  Printer,
  RotateCcw,
  Search,
  Trash2,
  Truck,
  X,
} from 'lucide-react';
import { useErp } from '../context/ErpContext';
import { ORG_ID } from '../data/seedData';
import type { CommercialDraftCollection } from '../services/erp/commercialDraftService';
import {
  approveSalesOrder,
  convertQuotationToOrder,
  generateNextSequenceNumber,
  postCommercialSalesInvoice,
  postSalesDelivery,
  postSalesReturn,
  reverseCommercialSalesInvoice,
  saveCommercialSalesInvoice,
  saveSalesDelivery,
  saveSalesOrder,
  saveSalesQuotation,
  saveSalesReturn,
  softDeleteCommercialDraft,
} from '../services/erpService';
import {
  CommercialSalesInvoice,
  CommercialSalesLine,
  SalesDelivery,
  SalesOrder,
  SalesQuotation,
  SalesReturn,
  SaleType,
} from '../types/accounting';
import {
  calculateCommercialSalesInvoiceTotals,
  calculateCommercialSalesLineTotals,
  resolveConversionFactor,
} from '../utils/commercialInventory';
import {
  formatDateSlash,
  formatNum,
  generateId,
  getDefaultDocumentDateRange,
} from '../utils/format';
import {
  canAccessBranch,
  canAccessWarehouse,
  canViewInventoryCosts,
  canViewProfitReports,
  getEffectiveMaxDiscountPercent,
} from '../utils/rbac';
import { ShortcutAction, useShortcutAction } from '../utils/shortcuts';
import { PaginationControls, usePagination } from './PaginationControls';
import { SearchableSelect } from './SearchableSelect';

type SalesTab = 'quotations' | 'orders' | 'deliveries' | 'invoices' | 'returns';

export const CommercialSalesWorkspace: React.FC = () => {
  const {
    salesQuotations,
    salesOrders,
    salesDeliveries,
    commercialSalesInvoices,
    salesReturns,
    creditBuyers,
    warehouses,
    produceItems,
    measureUnits,
    productUnitConversions,
    warehouseStockPositions,
    cashboxes,
    currencies,
    activeOrgId,
    activeBranchId,
    activeCompany,
    systemSettings,
    userProfile,
    can,
    canDomain,
    saveWithOfflineFallback,
    notify,
  } = useErp();

  const [tab, setTab] = useState<SalesTab>('invoices');
  const [search, setSearch] = useState('');
  const defaultDateRange = useMemo(
    () => getDefaultDocumentDateRange(systemSettings, '', ''),
    [systemSettings]
  );
  const [fromDate, setFromDate] = useState(defaultDateRange.fromDate);
  const [toDate, setToDate] = useState(defaultDateRange.toDate);
  useEffect(() => {
    setFromDate(defaultDateRange.fromDate);
    setToDate(defaultDateRange.toDate);
  }, [defaultDateRange.fromDate, defaultDateRange.toDate]);

  const defaultCurrency = activeCompany?.defaultCurrencyCode || currencies.find((c) => c.isDefault)?.code || 'YER';
  const showCosts = canViewInventoryCosts(userProfile ?? undefined);
  const showProfits = canViewProfitReports(userProfile ?? undefined);
  const maxDiscountPct = getEffectiveMaxDiscountPercent(userProfile ?? undefined);
  const canGrantDiscount = canDomain('sales.discount') && maxDiscountPct > 0;
  const showLineDiscount = systemSettings.enableCommercialLineDiscount !== false;
  const showLineTax = systemSettings.enableCommercialLineTax !== false;

  const commercialWarehouses = useMemo(
    () =>
      warehouses.filter(
        (w) =>
          w.isActive &&
          w.allowCommercial &&
          canAccessWarehouse(userProfile ?? undefined, w.id) &&
          canAccessBranch(userProfile ?? undefined, w.branchId)
      ),
    [warehouses, userProfile]
  );

  const makeDefaultSalesLine = useCallback((): CommercialSalesLine => {
    const first = produceItems[0];
    return calculateCommercialSalesLineTotals({
      id: generateId('csl'),
      productId: first?.id || '',
      itemName: first?.name || '',
      unit: first?.defaultUnit || '',
      baseUnit: first?.defaultUnit || '',
      conversionFactor: 1,
      qty: 1,
      unitPrice: first?.defaultSellingPrice || first?.defaultPrice || 0,
      discountPercent: 0,
      taxRate: 0,
      unitCost: first?.defaultPurchasePrice || 0,
      deliveryCondition: 'saleable',
    });
  }, [produceItems]);

  // Modals
  const [qModal, setQModal] = useState(false);
  const [qForm, setQForm] = useState<SalesQuotation>({
    id: '',
    orgId: activeOrgId || ORG_ID,
    quotationNo: '',
    date: new Date().toISOString().slice(0, 10),
    customerId: '',
    customerName: '',
    warehouseId: '',
    warehouseName: '',
    currencyCode: defaultCurrency,
    exchangeRate: 1,
    subtotal: 0,
    discountTotal: 0,
    taxTotal: 0,
    netTotal: 0,
    status: 'draft',
    notes: '',
    lines: [],
    createdBy: userProfile?.uid || '',
  });

  const [soModal, setSoModal] = useState(false);
  const [soForm, setSoForm] = useState<SalesOrder>({
    id: '',
    orgId: activeOrgId || ORG_ID,
    orderNo: '',
    date: new Date().toISOString().slice(0, 10),
    customerId: '',
    customerName: '',
    warehouseId: '',
    warehouseName: '',
    currencyCode: defaultCurrency,
    exchangeRate: 1,
    subtotal: 0,
    discountTotal: 0,
    taxTotal: 0,
    netTotal: 0,
    autoReserveStock: true,
    status: 'draft',
    notes: '',
    lines: [],
    createdBy: userProfile?.uid || '',
  });

  const [delModal, setDelModal] = useState(false);
  const [delForm, setDelForm] = useState<SalesDelivery>({
    id: '',
    orgId: activeOrgId || ORG_ID,
    deliveryNo: '',
    date: new Date().toISOString().slice(0, 10),
    customerId: '',
    customerName: '',
    warehouseId: '',
    warehouseName: '',
    currencyCode: defaultCurrency,
    exchangeRate: 1,
    totalCogs: 0,
    status: 'draft',
    isPosted: false,
    notes: '',
    lines: [],
    createdBy: userProfile?.uid || '',
  });

  const [invModal, setInvModal] = useState(false);
  const [invForm, setInvForm] = useState<CommercialSalesInvoice>({
    id: '',
    orgId: activeOrgId || ORG_ID,
    invoiceNo: '',
    date: new Date().toISOString().slice(0, 10),
    customerId: '',
    customerName: '',
    warehouseId: '',
    warehouseName: '',
    salespersonName: userProfile?.displayName || '',
    paymentType: 'نقد',
    cashboxId: '',
    currencyCode: defaultCurrency,
    exchangeRate: 1,
    subtotal: 0,
    lineDiscountTotal: 0,
    headerDiscount: 0,
    taxTotal: 0,
    additionalFees: 0,
    netTotal: 0,
    paidAmount: 0,
    remainingAmount: 0,
    totalCogs: 0,
    grossProfit: 0,
    profitMarginPercent: 0,
    status: 'draft',
    isPosted: false,
    notes: '',
    lines: [],
    createdBy: userProfile?.uid || '',
  });

  const [retModal, setRetModal] = useState(false);
  const [retForm, setRetForm] = useState<SalesReturn>({
    id: '',
    orgId: activeOrgId || ORG_ID,
    returnNo: '',
    date: new Date().toISOString().slice(0, 10),
    customerId: '',
    customerName: '',
    warehouseId: '',
    warehouseName: '',
    refundMode: 'reduce_ar',
    cashboxId: '',
    currencyCode: defaultCurrency,
    exchangeRate: 1,
    subtotal: 0,
    taxTotal: 0,
    netTotal: 0,
    totalCogsRestored: 0,
    status: 'draft',
    isPosted: false,
    notes: '',
    lines: [],
    createdBy: userProfile?.uid || '',
  });

  const [qIsNew, setQIsNew] = useState(true);
  const [soIsNew, setSoIsNew] = useState(true);
  const [delIsNew, setDelIsNew] = useState(true);
  const [invIsNew, setInvIsNew] = useState(true);
  const [retIsNew, setRetIsNew] = useState(true);
  const [activeLineIdx, setActiveLineIdx] = useState<number>(0);
  const [pendingDelete, setPendingDelete] = useState<{
    collectionName: CommercialDraftCollection;
    docId: string;
    label: string;
  } | null>(null);
  const [deleteBusy, setDeleteBusy] = useState(false);

  const [printInv, setPrintInv] = useState<CommercialSalesInvoice | null>(null);

  const handleSalesGridShortcut = useCallback(
    (action: ShortcutAction) => {
      if (action !== 'grid:add-row' && action !== 'grid:delete-row') return;
      const updateLines = (
        lines: CommercialSalesLine[],
        setter: (next: CommercialSalesLine[]) => void
      ) => {
        if (action === 'grid:add-row') {
          setter([...lines, makeDefaultSalesLine()]);
        } else if (action === 'grid:delete-row' && lines.length > 1) {
          const removeAt = Math.min(Math.max(0, activeLineIdx), lines.length - 1);
          setter(lines.filter((_, i) => i !== removeAt));
        }
      };
      if (qModal) {
        updateLines(qForm.lines, (lines) => setQForm((prev) => ({ ...prev, lines })));
      } else if (soModal) {
        updateLines(soForm.lines, (lines) => setSoForm((prev) => ({ ...prev, lines })));
      } else if (delModal) {
        updateLines(delForm.lines, (lines) => setDelForm((prev) => ({ ...prev, lines })));
      } else if (invModal) {
        updateLines(invForm.lines, (lines) => setInvForm((prev) => ({ ...prev, lines })));
      } else if (retModal) {
        updateLines(retForm.lines, (lines) => setRetForm((prev) => ({ ...prev, lines })));
      }
    },
    [
      qModal,
      soModal,
      delModal,
      invModal,
      retModal,
      qForm.lines,
      soForm.lines,
      delForm.lines,
      invForm.lines,
      retForm.lines,
      activeLineIdx,
      makeDefaultSalesLine,
    ]
  );
  useShortcutAction(handleSalesGridShortcut);

  const invLiveTotals = useMemo(
    () =>
      calculateCommercialSalesInvoiceTotals({
        lines: invForm.lines,
        headerDiscount: invForm.headerDiscount,
        additionalFees: invForm.additionalFees,
        paidAmount: invForm.paymentType === 'نقد' ? invForm.netTotal : invForm.paidAmount,
      }),
    [invForm.lines, invForm.headerDiscount, invForm.additionalFees, invForm.paymentType, invForm.paidAmount, invForm.netTotal]
  );

  const selectedCustomer = creditBuyers.find((c) => c.id === invForm.customerId);
  const effectiveDiscountPct =
    invLiveTotals.subtotal > 0
      ? ((invLiveTotals.lineDiscountTotal + invLiveTotals.headerDiscount) / invLiveTotals.subtotal) * 100
      : 0;

  const qStr = search.trim().toLowerCase();
  const matchDateAndBranch = useCallback(
    (date: string, branchId?: string, warehouseId?: string) => {
      if (fromDate && date < fromDate) return false;
      if (toDate && date > toDate) return false;
      if (!canAccessBranch(userProfile ?? undefined, branchId)) return false;
      if (warehouseId && !canAccessWarehouse(userProfile ?? undefined, warehouseId)) return false;
      return true;
    },
    [fromDate, toDate, userProfile]
  );
  const filteredQuotations = useMemo(
    () =>
      salesQuotations.filter(
        (x) =>
          matchDateAndBranch(x.date, x.branchId, x.warehouseId) &&
          (!qStr || x.quotationNo.toLowerCase().includes(qStr) || x.customerName.toLowerCase().includes(qStr))
      ),
    [salesQuotations, qStr, matchDateAndBranch]
  );
  const filteredOrders = useMemo(
    () =>
      salesOrders.filter(
        (x) =>
          matchDateAndBranch(x.date, x.branchId, x.warehouseId) &&
          (!qStr || x.orderNo.toLowerCase().includes(qStr) || x.customerName.toLowerCase().includes(qStr))
      ),
    [salesOrders, qStr, matchDateAndBranch]
  );
  const filteredDeliveries = useMemo(
    () =>
      salesDeliveries.filter(
        (x) =>
          matchDateAndBranch(x.date, x.branchId, x.warehouseId) &&
          (!qStr || x.deliveryNo.toLowerCase().includes(qStr) || x.customerName.toLowerCase().includes(qStr))
      ),
    [salesDeliveries, qStr, matchDateAndBranch]
  );
  const filteredInvoices = useMemo(
    () =>
      commercialSalesInvoices.filter(
        (x) =>
          matchDateAndBranch(x.date, x.branchId, x.warehouseId) &&
          (!qStr || x.invoiceNo.toLowerCase().includes(qStr) || x.customerName.toLowerCase().includes(qStr))
      ),
    [commercialSalesInvoices, qStr, matchDateAndBranch]
  );
  const filteredReturns = useMemo(
    () =>
      salesReturns.filter(
        (x) =>
          matchDateAndBranch(x.date, x.branchId, x.warehouseId) &&
          (!qStr || x.returnNo.toLowerCase().includes(qStr) || x.customerName.toLowerCase().includes(qStr))
      ),
    [salesReturns, qStr, matchDateAndBranch]
  );

  const qPag = usePagination(filteredQuotations, 20);
  const soPag = usePagination(filteredOrders, 20);
  const delPag = usePagination(filteredDeliveries, 20);
  const invPag = usePagination(filteredInvoices, 20);
  const retPag = usePagination(filteredReturns, 20);

  const buildUnitOptions = (productId: string) => {
    const prod = produceItems.find((p) => p.id === productId);
    const set = new Set<string>();
    if (prod?.defaultUnit) set.add(prod.defaultUnit);
    for (const c of productUnitConversions) {
      if (c.productId === productId && c.isActive) set.add(c.unitName);
    }
    for (const u of measureUnits) {
      if (set.size < 6) set.add(u.name);
    }
    return Array.from(set);
  };

  const getOwnedAvailableForLine = (warehouseId: string, productId: string) => {
    return warehouseStockPositions
      .filter((p) => p.ownership === 'agency_owned' && p.warehouseId === warehouseId && p.productId === productId)
      .reduce((s, p) => s + p.availableToSellQty, 0);
  };

  const handleLineUpdate = (
    lines: CommercialSalesLine[],
    idx: number,
    patch: Partial<CommercialSalesLine>
  ): CommercialSalesLine[] => {
    const next = lines.slice();
    const cur = { ...next[idx], ...patch };
    const prod = produceItems.find((p) => p.id === cur.productId);
    if (patch.productId && prod) {
      cur.itemName = prod.name;
      cur.unit = prod.defaultUnit;
      cur.baseUnit = prod.defaultUnit;
      cur.conversionFactor = 1;
      if (patch.unitPrice === undefined) {
        cur.unitPrice = prod.defaultSellingPrice || prod.defaultPrice || 0;
      }
      cur.unitCost = prod.defaultPurchasePrice || 0;
    }
    if (patch.unit && prod) {
      const { factor, baseUnit } = resolveConversionFactor({
        productId: prod.id,
        itemName: prod.name,
        unitName: patch.unit,
        defaultUnit: prod.defaultUnit,
        conversions: productUnitConversions,
        measureUnits,
      });
      cur.conversionFactor = factor;
      cur.baseUnit = baseUnit;
    }
    next[idx] = calculateCommercialSalesLineTotals(cur);
    return next;
  };

  const renderLinesEditor = (
    warehouseId: string,
    lines: CommercialSalesLine[],
    onChange: (next: CommercialSalesLine[]) => void,
    options?: { showCondition?: boolean }
  ) => (
    <div className="space-y-2">
      <div className="flex items-center justify-between">
        <span className="font-semibold">أصناف البيع التجاري (متاح مملوك للوكالة فقط)</span>
        <button
          type="button"
          onClick={() => onChange([...lines, makeDefaultSalesLine()])}
          className="inline-flex items-center gap-1 text-teal-700 dark:text-emerald-400 font-semibold cursor-pointer"
        >
          <Plus className="w-3.5 h-3.5" />
          إضافة صنف
        </button>
      </div>
      <div className="overflow-x-auto border border-slate-200 dark:border-[#263934] rounded-lg">
        <table className="w-full text-xs text-right tabular-nums">
          <thead className="bg-slate-50 dark:bg-[#192723]">
            <tr>
              <th className="px-2 py-2">الصنف</th>
              <th className="px-2 py-2 text-left">متاح مملوك</th>
              <th className="px-2 py-2">الوحدة</th>
              <th className="px-2 py-2">الكمية</th>
              <th className="px-2 py-2">السعر</th>
              {showLineDiscount && <th className="px-2 py-2">خصم %</th>}
              {showLineTax && <th className="px-2 py-2">ضريبة %</th>}
              {options?.showCondition && <th className="px-2 py-2">حالة المرتجع</th>}
              <th className="px-2 py-2 text-left">الإجمالي</th>
              <th className="px-2 py-2">حذف</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 dark:divide-[#22342f]">
            {lines.map((l, idx) => {
              const avail = getOwnedAvailableForLine(warehouseId, l.productId);
              return (
                <tr key={l.id} onFocus={() => setActiveLineIdx(idx)}>
                  <td className="p-2 min-w-[155px]">
                    <SearchableSelect
                      variant="compact"
                      value={l.productId}
                      onChange={(val) => onChange(handleLineUpdate(lines, idx, { productId: val }))}
                      options={produceItems.map((p) => ({ value: p.id, label: p.name }))}
                    />
                  </td>
                  <td className={`p-2 text-left font-semibold ${avail > 0 ? 'text-teal-700 dark:text-emerald-400' : 'text-rose-600'}`}>
                    {formatNum(avail)} {l.baseUnit}
                  </td>
                  <td className="p-2 w-28">
                    <SearchableSelect
                      variant="compact"
                      value={l.unit}
                      onChange={(val) => onChange(handleLineUpdate(lines, idx, { unit: val }))}
                      options={buildUnitOptions(l.productId).map((u) => ({ value: u, label: u }))}
                    />
                  </td>
                  <td className="p-2 w-24">
                    <input
                      type="number"
                      min={0.01}
                      step="any"
                      value={l.qty}
                      onChange={(e) => onChange(handleLineUpdate(lines, idx, { qty: Number(e.target.value) }))}
                      className="w-full px-2 py-1 border border-slate-200 dark:border-[#263934] bg-paper rounded"
                    />
                  </td>
                  <td className="p-2 w-24">
                    <input
                      type="number"
                      min={0}
                      step="any"
                      value={l.unitPrice}
                      onChange={(e) => onChange(handleLineUpdate(lines, idx, { unitPrice: Number(e.target.value) }))}
                      className="w-full px-2 py-1 border border-slate-200 dark:border-[#263934] bg-paper rounded"
                    />
                  </td>
                  {showLineDiscount && (
                    <td className="p-2 w-20">
                      <input
                        type="number"
                        min={0}
                        max={maxDiscountPct}
                        step="any"
                        disabled={!canGrantDiscount}
                        value={l.discountPercent}
                        onChange={(e) =>
                          onChange(handleLineUpdate(lines, idx, { discountPercent: Number(e.target.value) }))
                        }
                        className="w-full px-2 py-1 border border-slate-200 dark:border-[#263934] bg-paper rounded disabled:opacity-50"
                      />
                    </td>
                  )}
                  {showLineTax && (
                    <td className="p-2 w-20">
                      <input
                        type="number"
                        min={0}
                        max={100}
                        step="any"
                        value={l.taxRate}
                        onChange={(e) =>
                          onChange(handleLineUpdate(lines, idx, { taxRate: Number(e.target.value) }))
                        }
                        className="w-full px-2 py-1 border border-slate-200 dark:border-[#263934] bg-paper rounded"
                      />
                    </td>
                  )}
                  {options?.showCondition && (
                    <td className="p-2 w-32">
                      <SearchableSelect
                        variant="compact"
                        value={l.deliveryCondition || 'saleable'}
                        onChange={(val) =>
                          onChange(
                            handleLineUpdate(lines, idx, {
                              deliveryCondition: val as 'saleable' | 'damaged',
                            })
                          )
                        }
                        options={[
                          { value: 'saleable', label: 'صالح لإعادة البيع' },
                          { value: 'damaged', label: 'تالف (خسارة)' },
                        ]}
                      />
                    </td>
                  )}
                  <td className="p-2 text-left font-bold">{formatNum(l.lineTotal)}</td>
                  <td className="p-2">
                    <button
                      type="button"
                      disabled={lines.length <= 1}
                      onClick={() => onChange(lines.filter((_, i) => i !== idx))}
                      className="text-rose-600 cursor-pointer disabled:opacity-30"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );

  // KPI metrics
  const postedSales = commercialSalesInvoices.filter((i) => i.isPosted && i.status === 'posted');
  const netSalesTotal = postedSales.reduce((s, i) => s + i.netTotal * (i.exchangeRate || 1), 0);
  const grossProfitTotal = postedSales.reduce((s, i) => s + i.grossProfit * (i.exchangeRate || 1), 0);
  const marginAvg = netSalesTotal > 0 ? (grossProfitTotal / netSalesTotal) * 100 : 0;

  return (
    <div className="space-y-5">
      {/* KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="bg-paper border border-slate-200 dark:border-[#263934] rounded-xl p-4">
          <div className="text-xs text-slate-500 dark:text-[#8fa59d]">عروض الأسعار / أوامر البيع</div>
          <div className="text-xl font-bold text-slate-900 dark:text-[#e6ede9] mt-1 tabular-nums">
            {salesQuotations.length} / {salesOrders.length}
          </div>
        </div>
        <div className="bg-paper border border-slate-200 dark:border-[#263934] rounded-xl p-4">
          <div className="text-xs text-slate-500 dark:text-[#8fa59d]">أذون التسليم المرحلة</div>
          <div className="text-xl font-bold text-slate-900 dark:text-[#e6ede9] mt-1 tabular-nums">
            {salesDeliveries.filter((d) => d.isPosted).length}
          </div>
        </div>
        <div className="bg-paper border border-slate-200 dark:border-[#263934] rounded-xl p-4">
          <div className="text-xs text-slate-500 dark:text-[#8fa59d]">صافي المبيعات التجارية</div>
          <div className="text-xl font-bold text-teal-700 dark:text-emerald-400 mt-1 tabular-nums">
            {formatNum(netSalesTotal)}
          </div>
        </div>
        <div className="bg-paper border border-slate-200 dark:border-[#263934] rounded-xl p-4">
          <div className="text-xs text-slate-500 dark:text-[#8fa59d]">
            {showProfits ? 'مجمل الربح التجاري (الهامش %)' : 'عدد فواتير المبيعات'}
          </div>
          <div className="text-xl font-bold text-emerald-700 dark:text-emerald-400 mt-1 tabular-nums">
            {showProfits
              ? `${formatNum(grossProfitTotal)} (${marginAvg.toFixed(1)}%)`
              : postedSales.length}
          </div>
        </div>
      </div>

      {/* Tabs & Toolbar */}
      <div className="bg-paper border border-slate-200 dark:border-[#263934] rounded-xl p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 dark:bg-[#192723] rounded-lg">
          {[
            { id: 'quotations' as const, label: `عروض الأسعار (${salesQuotations.length})` },
            { id: 'orders' as const, label: `أوامر البيع والحجز (${salesOrders.length})` },
            { id: 'deliveries' as const, label: `أذون التسليم (${salesDeliveries.length})` },
            { id: 'invoices' as const, label: `فواتير المبيعات التجارية (${commercialSalesInvoices.length})` },
            { id: 'returns' as const, label: `مرتجعات المبيعات (${salesReturns.length})` },
          ].map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id)}
              className={`px-3 py-1.5 text-xs font-medium rounded-md cursor-pointer ${
                tab === t.id
                  ? 'bg-paper text-slate-900 dark:text-[#e6ede9] shadow-sm font-semibold'
                  : 'text-slate-600 dark:text-[#a8bcb4]'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <input
            type="date"
            value={fromDate}
            onChange={(e) => setFromDate(e.target.value)}
            title="من تاريخ"
            className="px-2.5 py-1.5 text-xs bg-paper border border-slate-200 dark:border-[#263934] rounded-lg tabular-nums"
          />
          <input
            type="date"
            value={toDate}
            onChange={(e) => setToDate(e.target.value)}
            title="إلى تاريخ"
            className="px-2.5 py-1.5 text-xs bg-paper border border-slate-200 dark:border-[#263934] rounded-lg tabular-nums"
          />
          <div className="relative">
            <Search className="w-4 h-4 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="بحث بالرقم أو العميل..."
              className="pr-9 pl-3 py-1.5 text-xs bg-paper border border-slate-200 dark:border-[#263934] rounded-lg w-44"
            />
          </div>

          {tab === 'quotations' && can('create') && canDomain('sales.quote') && (
            <button
              type="button"
              onClick={async () => {
                const num = await generateNextSequenceNumber('sales_quotation', 'SQ', activeOrgId || ORG_ID).catch(
                  () => `SQ-${Date.now().toString().slice(-4)}`
                );
                const wh = commercialWarehouses[0] || warehouses[0];
                const cust = creditBuyers[0];
                setQIsNew(true);
                setQForm({
                  id: generateId('sq'),
                  orgId: activeOrgId || ORG_ID,
                  branchId: activeBranchId || undefined,
                  quotationNo: num,
                  date: new Date().toISOString().slice(0, 10),
                  customerId: cust?.id || '',
                  customerName: cust?.name || '',
                  warehouseId: wh?.id || '',
                  warehouseName: wh?.name || '',
                  currencyCode: defaultCurrency,
                  exchangeRate: 1,
                  subtotal: 0,
                  discountTotal: 0,
                  taxTotal: 0,
                  netTotal: 0,
                  status: 'draft',
                  notes: '',
                  lines: [makeDefaultSalesLine()],
                  createdBy: userProfile?.uid || '',
                });
                setQModal(true);
              }}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold bg-teal-700 text-white rounded-lg hover:bg-teal-800 cursor-pointer whitespace-nowrap shrink-0"
            >
              <Plus className="w-4 h-4" />
              عرض سعر جديد
            </button>
          )}

          {tab === 'orders' && can('create') && canDomain('sales.order') && (
            <button
              type="button"
              onClick={async () => {
                const num = await generateNextSequenceNumber('sales_order', 'SO', activeOrgId || ORG_ID).catch(
                  () => `SO-${Date.now().toString().slice(-4)}`
                );
                const wh = commercialWarehouses[0] || warehouses[0];
                const cust = creditBuyers[0];
                setSoIsNew(true);
                setSoForm({
                  id: generateId('so'),
                  orgId: activeOrgId || ORG_ID,
                  branchId: activeBranchId || undefined,
                  orderNo: num,
                  date: new Date().toISOString().slice(0, 10),
                  customerId: cust?.id || '',
                  customerName: cust?.name || '',
                  warehouseId: wh?.id || '',
                  warehouseName: wh?.name || '',
                  currencyCode: defaultCurrency,
                  exchangeRate: 1,
                  subtotal: 0,
                  discountTotal: 0,
                  taxTotal: 0,
                  netTotal: 0,
                  autoReserveStock: true,
                  status: 'draft',
                  notes: '',
                  lines: [makeDefaultSalesLine()],
                  createdBy: userProfile?.uid || '',
                });
                setSoModal(true);
              }}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold bg-teal-700 text-white rounded-lg hover:bg-teal-800 cursor-pointer whitespace-nowrap shrink-0"
            >
              <Plus className="w-4 h-4" />
              أمر بيع جديد
            </button>
          )}

          {tab === 'deliveries' && can('create') && canDomain('sales.delivery') && (
            <button
              type="button"
              onClick={async () => {
                const num = await generateNextSequenceNumber('sales_delivery', 'SD', activeOrgId || ORG_ID).catch(
                  () => `SD-${Date.now().toString().slice(-4)}`
                );
                const wh = commercialWarehouses[0] || warehouses[0];
                const cust = creditBuyers[0];
                setDelIsNew(true);
                setDelForm({
                  id: generateId('sd'),
                  orgId: activeOrgId || ORG_ID,
                  branchId: activeBranchId || undefined,
                  deliveryNo: num,
                  date: new Date().toISOString().slice(0, 10),
                  customerId: cust?.id || '',
                  customerName: cust?.name || '',
                  warehouseId: wh?.id || '',
                  warehouseName: wh?.name || '',
                  currencyCode: defaultCurrency,
                  exchangeRate: 1,
                  totalCogs: 0,
                  status: 'draft',
                  isPosted: false,
                  notes: '',
                  lines: [makeDefaultSalesLine()],
                  createdBy: userProfile?.uid || '',
                });
                setDelModal(true);
              }}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold bg-teal-700 text-white rounded-lg hover:bg-teal-800 cursor-pointer whitespace-nowrap shrink-0"
            >
              <Truck className="w-4 h-4" />
              إذن تسليم جديد
            </button>
          )}

          {tab === 'invoices' && can('create') && canDomain('sales.invoice') && (
            <button
              type="button"
              onClick={async () => {
                const num = await generateNextSequenceNumber('commercial_sales', 'CINV', activeOrgId || ORG_ID).catch(
                  () => `CINV-${Date.now().toString().slice(-4)}`
                );
                const wh = commercialWarehouses[0] || warehouses[0];
                const cust = creditBuyers[0];
                setInvIsNew(true);
                setInvForm({
                  id: generateId('cinv'),
                  orgId: activeOrgId || ORG_ID,
                  branchId: activeBranchId || undefined,
                  invoiceNo: num,
                  date: new Date().toISOString().slice(0, 10),
                  customerId: cust?.id || '',
                  customerName: cust?.name || '',
                  warehouseId: wh?.id || '',
                  warehouseName: wh?.name || '',
                  salespersonName: userProfile?.displayName || '',
                  paymentType: 'نقد',
                  cashboxId: cashboxes[0]?.id || '',
                  currencyCode: defaultCurrency,
                  exchangeRate: 1,
                  subtotal: 0,
                  lineDiscountTotal: 0,
                  headerDiscount: 0,
                  taxTotal: 0,
                  additionalFees: 0,
                  netTotal: 0,
                  paidAmount: 0,
                  remainingAmount: 0,
                  totalCogs: 0,
                  grossProfit: 0,
                  profitMarginPercent: 0,
                  idempotencyKey: `cinv_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
                  status: 'draft',
                  isPosted: false,
                  notes: '',
                  lines: [makeDefaultSalesLine()],
                  createdBy: userProfile?.uid || '',
                });
                setInvModal(true);
              }}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold bg-teal-700 text-white rounded-lg hover:bg-teal-800 cursor-pointer whitespace-nowrap shrink-0"
            >
              <FileText className="w-4 h-4" />
              فاتورة مبيعات تجارية
            </button>
          )}

          {tab === 'returns' && can('create') && canDomain('sales.return') && (
            <button
              type="button"
              onClick={async () => {
                const num = await generateNextSequenceNumber('sales_return', 'SR', activeOrgId || ORG_ID).catch(
                  () => `SR-${Date.now().toString().slice(-4)}`
                );
                const wh = commercialWarehouses[0] || warehouses[0];
                const cust = creditBuyers[0];
                setRetIsNew(true);
                setRetForm({
                  id: generateId('sret'),
                  orgId: activeOrgId || ORG_ID,
                  branchId: activeBranchId || undefined,
                  returnNo: num,
                  date: new Date().toISOString().slice(0, 10),
                  customerId: cust?.id || '',
                  customerName: cust?.name || '',
                  warehouseId: wh?.id || '',
                  warehouseName: wh?.name || '',
                  refundMode: 'reduce_ar',
                  cashboxId: cashboxes[0]?.id || '',
                  currencyCode: defaultCurrency,
                  exchangeRate: 1,
                  subtotal: 0,
                  taxTotal: 0,
                  netTotal: 0,
                  totalCogsRestored: 0,
                  status: 'draft',
                  isPosted: false,
                  notes: '',
                  lines: [makeDefaultSalesLine()],
                  createdBy: userProfile?.uid || '',
                });
                setRetModal(true);
              }}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold bg-teal-700 text-white rounded-lg hover:bg-teal-800 cursor-pointer whitespace-nowrap shrink-0"
            >
              <RotateCcw className="w-4 h-4" />
              مرتجع مبيعات
            </button>
          )}
        </div>
      </div>

      {pendingDelete && (
        <div className="p-3.5 rounded-xl border border-rose-300 dark:border-rose-700 bg-rose-50 dark:bg-rose-950/40 flex flex-wrap items-center justify-between gap-3 text-xs">
          <span className="font-semibold text-rose-900 dark:text-rose-200">
            تأكيد الحذف الآمن للمسودة ({pendingDelete.label}) ونقلها إلى سلة المحذوفات؟
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={deleteBusy}
              onClick={() => setPendingDelete(null)}
              className="px-3 py-1.5 border border-slate-300 dark:border-[#324942] rounded-lg cursor-pointer"
            >
              إلغاء
            </button>
            <button
              type="button"
              disabled={deleteBusy}
              onClick={async () => {
                setDeleteBusy(true);
                try {
                  await softDeleteCommercialDraft(pendingDelete);
                  notify('success', `تم حذف المسودة "${pendingDelete.label}" بأمان.`);
                  setPendingDelete(null);
                } catch (err) {
                  notify('error', err instanceof Error ? err.message : 'تعذر حذف المسودة.');
                } finally {
                  setDeleteBusy(false);
                }
              }}
              className="px-3.5 py-1.5 bg-rose-700 text-white font-semibold rounded-lg hover:bg-rose-800 disabled:opacity-50 cursor-pointer"
            >
              تأكيد الحذف الآمن
            </button>
          </div>
        </div>
      )}

      {/* Quotations Table */}
      {tab === 'quotations' && (
        <div className="bg-paper border border-slate-200 dark:border-[#263934] rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-right tabular-nums">
              <thead className="bg-slate-50 dark:bg-[#192723] border-b border-slate-200 dark:border-[#263934]">
                <tr>
                  <th className="px-3 py-3">رقم العرض</th>
                  <th className="px-3 py-3">التاريخ</th>
                  <th className="px-3 py-3">العميل</th>
                  <th className="px-3 py-3">المستودع</th>
                  <th className="px-3 py-3 text-left">الصافي</th>
                  <th className="px-3 py-3">الحالة</th>
                  <th className="px-3 py-3">إجراءات</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-[#22342f]">
                {qPag.paginatedItems.map((q) => (
                  <tr key={q.id}>
                    <td className="px-3 py-2.5 font-mono font-semibold">{q.quotationNo}</td>
                    <td className="px-3 py-2.5">{formatDateSlash(q.date)}</td>
                    <td className="px-3 py-2.5">{q.customerName}</td>
                    <td className="px-3 py-2.5">{q.warehouseName}</td>
                    <td className="px-3 py-2.5 text-left font-bold">{formatNum(q.netTotal)}</td>
                    <td className="px-3 py-2.5 font-semibold">{q.status}</td>
                    <td className="px-3 py-2.5 flex items-center gap-2.5">
                      {q.status === 'draft' && can('update') && canDomain('sales.quote') && (
                        <button
                          type="button"
                          onClick={() => {
                            setQIsNew(false);
                            setQForm({ ...q, lines: q.lines.map((l) => ({ ...l })) });
                            setQModal(true);
                          }}
                          className="inline-flex items-center gap-1 text-slate-700 dark:text-[#c7d5cf] hover:underline cursor-pointer"
                          title="تعديل"
                        >
                          <Pencil className="w-3.5 h-3.5" />
                          تعديل
                        </button>
                      )}
                      {q.status === 'draft' && can('delete') && canDomain('sales.quote') && (
                        <button
                          type="button"
                          onClick={() =>
                            setPendingDelete({
                              collectionName: 'sales_quotations',
                              docId: q.id,
                              label: q.quotationNo,
                            })
                          }
                          className="inline-flex items-center gap-1 text-rose-700 dark:text-rose-400 hover:underline cursor-pointer"
                          title="حذف آمن"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          حذف
                        </button>
                      )}
                      {q.status !== 'closed' && canDomain('sales.order') && (
                        <button
                          type="button"
                          onClick={async () => {
                            try {
                              await convertQuotationToOrder(q.id);
                              notify('success', 'تم تحويل عرض السعر إلى أمر بيع.');
                              setTab('orders');
                            } catch (err) {
                              notify('error', err instanceof Error ? err.message : 'تعذر التحويل.');
                            }
                          }}
                          className="inline-flex items-center gap-1 text-teal-700 dark:text-emerald-400 hover:underline cursor-pointer"
                        >
                          <ArrowRightLeft className="w-3.5 h-3.5" />
                          تحويل لأمر بيع
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <PaginationControls
            page={qPag.page}
            pageSize={qPag.pageSize}
            totalItems={qPag.totalItems}
            totalPages={qPag.totalPages}
            onPageChange={qPag.setPage}
            onPageSizeChange={qPag.setPageSize}
          />
        </div>
      )}

      {/* Sales Orders Table */}
      {tab === 'orders' && (
        <div className="bg-paper border border-slate-200 dark:border-[#263934] rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-right tabular-nums">
              <thead className="bg-slate-50 dark:bg-[#192723] border-b border-slate-200 dark:border-[#263934]">
                <tr>
                  <th className="px-3 py-3">رقم الأمر</th>
                  <th className="px-3 py-3">التاريخ</th>
                  <th className="px-3 py-3">العميل</th>
                  <th className="px-3 py-3">المستودع</th>
                  <th className="px-3 py-3 text-left">الصافي</th>
                  <th className="px-3 py-3">الحالة</th>
                  <th className="px-3 py-3">إجراءات</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-[#22342f]">
                {soPag.paginatedItems.map((so) => (
                  <tr key={so.id}>
                    <td className="px-3 py-2.5 font-mono font-semibold">{so.orderNo}</td>
                    <td className="px-3 py-2.5">{formatDateSlash(so.date)}</td>
                    <td className="px-3 py-2.5">{so.customerName}</td>
                    <td className="px-3 py-2.5">{so.warehouseName}</td>
                    <td className="px-3 py-2.5 text-left font-bold">{formatNum(so.netTotal)}</td>
                    <td className="px-3 py-2.5 font-semibold">{so.status}</td>
                    <td className="px-3 py-2.5 flex items-center gap-2.5">
                      {so.status === 'draft' && can('update') && canDomain('sales.order') && (
                        <button
                          type="button"
                          onClick={() => {
                            setSoIsNew(false);
                            setSoForm({ ...so, lines: so.lines.map((l) => ({ ...l })) });
                            setSoModal(true);
                          }}
                          className="inline-flex items-center gap-1 text-slate-700 dark:text-[#c7d5cf] hover:underline cursor-pointer"
                          title="تعديل"
                        >
                          <Pencil className="w-3.5 h-3.5" />
                          تعديل
                        </button>
                      )}
                      {so.status === 'draft' && can('delete') && canDomain('sales.order') && (
                        <button
                          type="button"
                          onClick={() =>
                            setPendingDelete({
                              collectionName: 'sales_orders',
                              docId: so.id,
                              label: so.orderNo,
                            })
                          }
                          className="inline-flex items-center gap-1 text-rose-700 dark:text-rose-400 hover:underline cursor-pointer"
                          title="حذف آمن"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          حذف
                        </button>
                      )}
                      {so.status === 'draft' && canDomain('sales.order_approve') && (
                        <button
                          type="button"
                          onClick={async () => {
                            try {
                              await approveSalesOrder(so.id);
                              notify('success', 'تم اعتماد أمر البيع وحجز الكميات المطلوبة في المستودع.');
                            } catch (err) {
                              notify('error', err instanceof Error ? err.message : 'تعذر اعتماد أمر البيع.');
                            }
                          }}
                          className="text-teal-700 dark:text-emerald-400 hover:underline cursor-pointer"
                        >
                          اعتماد وحجز المخزون
                        </button>
                      )}
                      {(so.status === 'approved' || so.status === 'partially_delivered') &&
                        canDomain('sales.delivery') && (
                          <button
                            type="button"
                            onClick={async () => {
                              const num = await generateNextSequenceNumber('sales_delivery', 'SD', activeOrgId || ORG_ID).catch(
                                () => `SD-${Date.now().toString().slice(-4)}`
                              );
                              setDelIsNew(true);
                              setDelForm({
                                id: generateId('sd'),
                                orgId: activeOrgId || ORG_ID,
                                branchId: activeBranchId || undefined,
                                deliveryNo: num,
                                date: new Date().toISOString().slice(0, 10),
                                customerId: so.customerId,
                                customerName: so.customerName,
                                warehouseId: so.warehouseId,
                                warehouseName: so.warehouseName,
                                salesOrderId: so.id,
                                salesOrderNo: so.orderNo,
                                currencyCode: so.currencyCode,
                                exchangeRate: so.exchangeRate,
                                totalCogs: 0,
                                status: 'draft',
                                isPosted: false,
                                notes: `تسليم أمر بيع ${so.orderNo}`,
                                lines: so.lines.map((l) => ({ ...l, id: generateId('sdl') })),
                                createdBy: userProfile?.uid || '',
                              });
                              setTab('deliveries');
                              setDelModal(true);
                            }}
                            className="text-amber-700 dark:text-amber-400 hover:underline cursor-pointer"
                          >
                            تحويل لإذن تسليم
                          </button>
                        )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <PaginationControls
            page={soPag.page}
            pageSize={soPag.pageSize}
            totalItems={soPag.totalItems}
            totalPages={soPag.totalPages}
            onPageChange={soPag.setPage}
            onPageSizeChange={soPag.setPageSize}
          />
        </div>
      )}

      {/* Deliveries Table */}
      {tab === 'deliveries' && (
        <div className="bg-paper border border-slate-200 dark:border-[#263934] rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-right tabular-nums">
              <thead className="bg-slate-50 dark:bg-[#192723] border-b border-slate-200 dark:border-[#263934]">
                <tr>
                  <th className="px-3 py-3">رقم التسليم</th>
                  <th className="px-3 py-3">التاريخ</th>
                  <th className="px-3 py-3">العميل</th>
                  <th className="px-3 py-3">المستودع</th>
                  <th className="px-3 py-3">أمر البيع</th>
                  {showCosts && <th className="px-3 py-3 text-left">تكلفة البضاعة COGS</th>}
                  <th className="px-3 py-3">الحالة</th>
                  <th className="px-3 py-3">إجراءات</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-[#22342f]">
                {delPag.paginatedItems.map((d) => (
                  <tr key={d.id}>
                    <td className="px-3 py-2.5 font-mono font-semibold">{d.deliveryNo}</td>
                    <td className="px-3 py-2.5">{formatDateSlash(d.date)}</td>
                    <td className="px-3 py-2.5">{d.customerName}</td>
                    <td className="px-3 py-2.5">{d.warehouseName}</td>
                    <td className="px-3 py-2.5 font-mono">{d.salesOrderNo || '—'}</td>
                    {showCosts && <td className="px-3 py-2.5 text-left font-bold">{formatNum(d.totalCogs)}</td>}
                    <td className="px-3 py-2.5 font-semibold">{d.isPosted ? 'مرحّل' : 'مسودة'}</td>
                    <td className="px-3 py-2.5 flex items-center gap-2.5">
                      {!d.isPosted && d.status === 'draft' && can('update') && canDomain('sales.delivery') && (
                        <button
                          type="button"
                          onClick={() => {
                            setDelIsNew(false);
                            setDelForm({ ...d, lines: d.lines.map((l) => ({ ...l })) });
                            setDelModal(true);
                          }}
                          className="inline-flex items-center gap-1 text-slate-700 dark:text-[#c7d5cf] hover:underline cursor-pointer"
                          title="تعديل"
                        >
                          <Pencil className="w-3.5 h-3.5" />
                          تعديل
                        </button>
                      )}
                      {!d.isPosted && d.status === 'draft' && can('delete') && canDomain('sales.delivery') && (
                        <button
                          type="button"
                          onClick={() =>
                            setPendingDelete({
                              collectionName: 'sales_deliveries',
                              docId: d.id,
                              label: d.deliveryNo,
                            })
                          }
                          className="inline-flex items-center gap-1 text-rose-700 dark:text-rose-400 hover:underline cursor-pointer"
                          title="حذف آمن"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          حذف
                        </button>
                      )}
                      {!d.isPosted && canDomain('sales.delivery') && (
                        <button
                          type="button"
                          onClick={async () => {
                            try {
                              await postSalesDelivery(d.id);
                              notify('success', 'تم ترحيل إذن التسليم وصرف المخزون وتكلفة COGS.');
                            } catch (err) {
                              notify('error', err instanceof Error ? err.message : 'تعذر ترحيل إذن التسليم.');
                            }
                          }}
                          className="text-teal-700 dark:text-emerald-400 hover:underline cursor-pointer"
                        >
                          ترحيل وصرف المخزون
                        </button>
                      )}
                      {d.isPosted && canDomain('sales.invoice') && (
                        <button
                          type="button"
                          onClick={async () => {
                            const num = await generateNextSequenceNumber('commercial_sales', 'CINV', activeOrgId || ORG_ID).catch(
                              () => `CINV-${Date.now().toString().slice(-4)}`
                            );
                            setInvIsNew(true);
                            setInvForm({
                              id: generateId('cinv'),
                              orgId: activeOrgId || ORG_ID,
                              branchId: activeBranchId || undefined,
                              invoiceNo: num,
                              date: new Date().toISOString().slice(0, 10),
                              customerId: d.customerId,
                              customerName: d.customerName,
                              warehouseId: d.warehouseId,
                              warehouseName: d.warehouseName,
                              salesOrderId: d.salesOrderId,
                              salesDeliveryId: d.id,
                              salesDeliveryNo: d.deliveryNo,
                              salespersonName: userProfile?.displayName || '',
                              paymentType: 'آجل',
                              cashboxId: cashboxes[0]?.id || '',
                              currencyCode: d.currencyCode,
                              exchangeRate: d.exchangeRate,
                              subtotal: 0,
                              lineDiscountTotal: 0,
                              headerDiscount: 0,
                              taxTotal: 0,
                              additionalFees: 0,
                              netTotal: 0,
                              paidAmount: 0,
                              remainingAmount: 0,
                              totalCogs: d.totalCogs,
                              grossProfit: 0,
                              profitMarginPercent: 0,
                              idempotencyKey: `cinv_${Date.now()}`,
                              status: 'draft',
                              isPosted: false,
                              notes: `فوترة إذن التسليم ${d.deliveryNo}`,
                              lines: d.lines.map((l) => ({ ...l, id: generateId('cinvl') })),
                              createdBy: userProfile?.uid || '',
                            });
                            setTab('invoices');
                            setInvModal(true);
                          }}
                          className="text-amber-700 dark:text-amber-400 hover:underline cursor-pointer"
                        >
                          إصدار فاتورة بيع
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <PaginationControls
            page={delPag.page}
            pageSize={delPag.pageSize}
            totalItems={delPag.totalItems}
            totalPages={delPag.totalPages}
            onPageChange={delPag.setPage}
            onPageSizeChange={delPag.setPageSize}
          />
        </div>
      )}

      {/* Commercial Sales Invoices Table */}
      {tab === 'invoices' && (
        <div className="bg-paper border border-slate-200 dark:border-[#263934] rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-right tabular-nums">
              <thead className="bg-slate-50 dark:bg-[#192723] border-b border-slate-200 dark:border-[#263934]">
                <tr>
                  <th className="px-3 py-3">رقم الفاتورة</th>
                  <th className="px-3 py-3">التاريخ</th>
                  <th className="px-3 py-3">العميل</th>
                  <th className="px-3 py-3">المستودع</th>
                  <th className="px-3 py-3">الدفع</th>
                  <th className="px-3 py-3 text-left">الصافي</th>
                  <th className="px-3 py-3 text-left">المتبقي</th>
                  {showCosts && <th className="px-3 py-3 text-left">التكلفة</th>}
                  {showProfits && <th className="px-3 py-3 text-left">الربح / الهامش</th>}
                  <th className="px-3 py-3">الحالة</th>
                  <th className="px-3 py-3">إجراءات</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-[#22342f]">
                {invPag.paginatedItems.map((inv) => (
                  <tr key={inv.id} className="hover:bg-slate-50/70 dark:hover:bg-[#192723]">
                    <td className="px-3 py-2.5 font-mono font-semibold">{inv.invoiceNo}</td>
                    <td className="px-3 py-2.5">{formatDateSlash(inv.date)}</td>
                    <td className="px-3 py-2.5 font-medium">{inv.customerName}</td>
                    <td className="px-3 py-2.5">{inv.warehouseName}</td>
                    <td className="px-3 py-2.5">{inv.paymentType}</td>
                    <td className="px-3 py-2.5 text-left font-bold">
                      {formatNum(inv.netTotal)} {inv.currencyCode}
                    </td>
                    <td className="px-3 py-2.5 text-left text-amber-700 dark:text-amber-400">
                      {formatNum(inv.remainingAmount)}
                    </td>
                    {showCosts && <td className="px-3 py-2.5 text-left">{formatNum(inv.totalCogs)}</td>}
                    {showProfits && (
                      <td className={`px-3 py-2.5 text-left font-semibold ${inv.grossProfit >= 0 ? 'text-emerald-700 dark:text-emerald-400' : 'text-rose-700'}`}>
                        {formatNum(inv.grossProfit)} ({inv.profitMarginPercent.toFixed(1)}%)
                      </td>
                    )}
                    <td className="px-3 py-2.5 font-semibold">
                      {inv.status === 'reversed' ? 'معكوسة' : inv.isPosted ? 'مرحّلة' : 'مسودة'}
                    </td>
                    <td className="px-3 py-2.5 flex items-center gap-2.5">
                      {can('print') && (
                        <button
                          type="button"
                          onClick={() => setPrintInv(inv)}
                          className="text-slate-600 dark:text-[#a8bcb4] hover:text-slate-900 cursor-pointer"
                          title="طباعة"
                        >
                          <Printer className="w-3.5 h-3.5" />
                        </button>
                      )}
                      {!inv.isPosted && inv.status === 'draft' && can('update') && canDomain('sales.invoice') && (
                        <button
                          type="button"
                          onClick={() => {
                            setInvIsNew(false);
                            setInvForm({ ...inv, lines: inv.lines.map((l) => ({ ...l })) });
                            setInvModal(true);
                          }}
                          className="inline-flex items-center gap-1 text-slate-700 dark:text-[#c7d5cf] hover:underline cursor-pointer"
                          title="تعديل مسودة الفاتورة"
                        >
                          <Pencil className="w-3.5 h-3.5" />
                          تعديل
                        </button>
                      )}
                      {!inv.isPosted && inv.status === 'draft' && can('delete') && canDomain('sales.invoice') && (
                        <button
                          type="button"
                          onClick={() =>
                            setPendingDelete({
                              collectionName: 'commercial_sales_invoices',
                              docId: inv.id,
                              label: inv.invoiceNo,
                            })
                          }
                          className="inline-flex items-center gap-1 text-rose-700 dark:text-rose-400 hover:underline cursor-pointer"
                          title="حذف آمن"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          حذف
                        </button>
                      )}
                      {!inv.isPosted && inv.status !== 'reversed' && canDomain('sales.post') && (
                        <button
                          type="button"
                          onClick={async () => {
                            try {
                              await postCommercialSalesInvoice(inv.id);
                              notify('success', 'تم ترحيل فاتورة المبيعات التجارية وخصم المخزون وحساب التكلفة.');
                            } catch (err) {
                              notify('error', err instanceof Error ? err.message : 'تعذر ترحيل الفاتورة.');
                            }
                          }}
                          className="inline-flex items-center gap-1 text-teal-700 dark:text-emerald-400 hover:underline cursor-pointer"
                        >
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          ترحيل
                        </button>
                      )}
                      {inv.isPosted && inv.status === 'posted' && canDomain('sales.reverse') && (
                        <button
                          type="button"
                          onClick={async () => {
                            try {
                              await reverseCommercialSalesInvoice(inv.id, 'عكس فاتورة مبيعات تجارية');
                              notify('success', 'تم عكس الفاتورة واسترجاع الكميات والحسابات.');
                            } catch (err) {
                              notify('error', err instanceof Error ? err.message : 'تعذر عكس الفاتورة.');
                            }
                          }}
                          className="text-rose-700 dark:text-rose-400 hover:underline cursor-pointer"
                        >
                          عكس
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
                {invPag.paginatedItems.length === 0 && (
                  <tr>
                    <td colSpan={9 + (showCosts ? 1 : 0) + (showProfits ? 1 : 0)} className="px-4 py-8 text-center text-slate-500">
                      لا توجد فواتير مبيعات تجارية مسجلة.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
          <PaginationControls
            page={invPag.page}
            pageSize={invPag.pageSize}
            totalItems={invPag.totalItems}
            totalPages={invPag.totalPages}
            onPageChange={invPag.setPage}
            onPageSizeChange={invPag.setPageSize}
          />
        </div>
      )}

      {/* Returns Table */}
      {tab === 'returns' && (
        <div className="bg-paper border border-slate-200 dark:border-[#263934] rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-right tabular-nums">
              <thead className="bg-slate-50 dark:bg-[#192723] border-b border-slate-200 dark:border-[#263934]">
                <tr>
                  <th className="px-3 py-3">رقم المرتجع</th>
                  <th className="px-3 py-3">التاريخ</th>
                  <th className="px-3 py-3">العميل</th>
                  <th className="px-3 py-3">المستودع</th>
                  <th className="px-3 py-3">التسوية</th>
                  <th className="px-3 py-3 text-left">الصافي</th>
                  <th className="px-3 py-3">الحالة</th>
                  <th className="px-3 py-3">إجراءات</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-[#22342f]">
                {retPag.paginatedItems.map((r) => (
                  <tr key={r.id}>
                    <td className="px-3 py-2.5 font-mono font-semibold">{r.returnNo}</td>
                    <td className="px-3 py-2.5">{formatDateSlash(r.date)}</td>
                    <td className="px-3 py-2.5">{r.customerName}</td>
                    <td className="px-3 py-2.5">{r.warehouseName}</td>
                    <td className="px-3 py-2.5">
                      {r.refundMode === 'cash_refund' ? 'رد نقدي للعميل' : 'تخفيض حساب العميل'}
                    </td>
                    <td className="px-3 py-2.5 text-left font-bold">{formatNum(r.netTotal)}</td>
                    <td className="px-3 py-2.5 font-semibold">{r.isPosted ? 'مرحّل' : 'مسودة'}</td>
                    <td className="px-3 py-2.5 flex items-center gap-2.5">
                      {!r.isPosted && r.status === 'draft' && can('update') && canDomain('sales.return') && (
                        <button
                          type="button"
                          onClick={() => {
                            setRetIsNew(false);
                            setRetForm({ ...r, lines: r.lines.map((l) => ({ ...l })) });
                            setRetModal(true);
                          }}
                          className="inline-flex items-center gap-1 text-slate-700 dark:text-[#c7d5cf] hover:underline cursor-pointer"
                          title="تعديل"
                        >
                          <Pencil className="w-3.5 h-3.5" />
                          تعديل
                        </button>
                      )}
                      {!r.isPosted && r.status === 'draft' && can('delete') && canDomain('sales.return') && (
                        <button
                          type="button"
                          onClick={() =>
                            setPendingDelete({
                              collectionName: 'sales_returns',
                              docId: r.id,
                              label: r.returnNo,
                            })
                          }
                          className="inline-flex items-center gap-1 text-rose-700 dark:text-rose-400 hover:underline cursor-pointer"
                          title="حذف آمن"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          حذف
                        </button>
                      )}
                      {!r.isPosted && canDomain('sales.return') && (
                        <button
                          type="button"
                          onClick={async () => {
                            try {
                              await postSalesReturn(r.id);
                              notify('success', 'تم ترحيل مرتجع المبيعات.');
                            } catch (err) {
                              notify('error', err instanceof Error ? err.message : 'تعذر ترحيل المرتجع.');
                            }
                          }}
                          className="text-teal-700 dark:text-emerald-400 hover:underline cursor-pointer"
                        >
                          ترحيل المرتجع
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <PaginationControls
            page={retPag.page}
            pageSize={retPag.pageSize}
            totalItems={retPag.totalItems}
            totalPages={retPag.totalPages}
            onPageChange={retPag.setPage}
            onPageSizeChange={retPag.setPageSize}
          />
        </div>
      )}

      {/* Quotation Modal */}
      {qModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/45 flex items-center justify-center p-4">
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              try {
                await saveSalesQuotation(qForm, qIsNew);
                notify('success', 'تم حفظ عرض السعر.');
                setQModal(false);
              } catch (err) {
                notify('error', err instanceof Error ? err.message : 'تعذر حفظ عرض السعر.');
              }
            }}
            className="bg-paper border border-slate-200 dark:border-[#263934] rounded-xl max-w-4xl w-full p-6 space-y-4 text-xs max-h-[92vh] overflow-y-auto"
          >
            <div className="flex items-center justify-between border-b pb-3 border-slate-200 dark:border-[#263934]">
              <h3 className="text-sm font-bold">عرض سعر تجاري للعميل</h3>
              <button type="button" onClick={() => setQModal(false)} className="cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
              <div>
                <label className="block mb-1">رقم العرض</label>
                <input
                  type="text"
                  required
                  value={qForm.quotationNo}
                  onChange={(e) => setQForm({ ...qForm, quotationNo: e.target.value })}
                  className="w-full px-3 py-2 bg-paper border border-slate-200 dark:border-[#263934] rounded-lg font-mono"
                />
              </div>
              <div>
                <label className="block mb-1">التاريخ</label>
                <input
                  type="date"
                  required
                  value={qForm.date}
                  onChange={(e) => setQForm({ ...qForm, date: e.target.value })}
                  className="w-full px-3 py-2 bg-paper border border-slate-200 dark:border-[#263934] rounded-lg"
                />
              </div>
              <div>
                <label className="block mb-1">العميل *</label>
                <SearchableSelect
                  value={qForm.customerId}
                  onChange={(val) => {
                    const c = creditBuyers.find((x) => x.id === val);
                    setQForm({ ...qForm, customerId: val, customerName: c?.name || '' });
                  }}
                  options={creditBuyers.map((c) => ({ value: c.id, label: c.name }))}
                />
              </div>
              <div>
                <label className="block mb-1">المستودع *</label>
                <SearchableSelect
                  value={qForm.warehouseId}
                  onChange={(val) => {
                    const wh = warehouses.find((x) => x.id === val);
                    setQForm({ ...qForm, warehouseId: val, warehouseName: wh?.name || '' });
                  }}
                  options={commercialWarehouses.map((w) => ({ value: w.id, label: w.name }))}
                />
              </div>
            </div>
            {renderLinesEditor(qForm.warehouseId, qForm.lines, (lines) => setQForm({ ...qForm, lines }))}
            <div className="flex justify-end gap-2 pt-3 border-t border-slate-200 dark:border-[#263934]">
              <button type="button" onClick={() => setQModal(false)} className="px-4 py-2 border rounded-lg cursor-pointer">
                إلغاء
              </button>
              <button type="submit" className="px-4 py-2 bg-teal-700 text-white font-semibold rounded-lg cursor-pointer">
                حفظ عرض السعر
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Sales Order Modal */}
      {soModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/45 flex items-center justify-center p-4">
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              try {
                await saveSalesOrder(soForm, soIsNew);
                notify('success', 'تم حفظ أمر البيع.');
                setSoModal(false);
              } catch (err) {
                notify('error', err instanceof Error ? err.message : 'تعذر حفظ أمر البيع.');
              }
            }}
            className="bg-paper border border-slate-200 dark:border-[#263934] rounded-xl max-w-4xl w-full p-6 space-y-4 text-xs max-h-[92vh] overflow-y-auto"
          >
            <div className="flex items-center justify-between border-b pb-3 border-slate-200 dark:border-[#263934]">
              <h3 className="text-sm font-bold">أمر بيع وحجز مخزني (SO)</h3>
              <button type="button" onClick={() => setSoModal(false)} className="cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
              <div>
                <label className="block mb-1">رقم الأمر</label>
                <input
                  type="text"
                  required
                  value={soForm.orderNo}
                  onChange={(e) => setSoForm({ ...soForm, orderNo: e.target.value })}
                  className="w-full px-3 py-2 bg-paper border border-slate-200 dark:border-[#263934] rounded-lg font-mono"
                />
              </div>
              <div>
                <label className="block mb-1">العميل *</label>
                <SearchableSelect
                  value={soForm.customerId}
                  onChange={(val) => {
                    const c = creditBuyers.find((x) => x.id === val);
                    setSoForm({ ...soForm, customerId: val, customerName: c?.name || '' });
                  }}
                  options={creditBuyers.map((c) => ({ value: c.id, label: c.name }))}
                />
              </div>
              <div>
                <label className="block mb-1">المستودع *</label>
                <SearchableSelect
                  value={soForm.warehouseId}
                  onChange={(val) => {
                    const wh = warehouses.find((x) => x.id === val);
                    setSoForm({ ...soForm, warehouseId: val, warehouseName: wh?.name || '' });
                  }}
                  options={commercialWarehouses.map((w) => ({ value: w.id, label: w.name }))}
                />
              </div>
              <label className="flex items-center gap-2 pt-5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={soForm.autoReserveStock}
                  onChange={(e) => setSoForm({ ...soForm, autoReserveStock: e.target.checked })}
                />
                <span>حجز المخزون تلقائياً عند الاعتماد</span>
              </label>
            </div>
            {renderLinesEditor(soForm.warehouseId, soForm.lines, (lines) => setSoForm({ ...soForm, lines }))}
            <div className="flex justify-end gap-2 pt-3 border-t border-slate-200 dark:border-[#263934]">
              <button type="button" onClick={() => setSoModal(false)} className="px-4 py-2 border rounded-lg cursor-pointer">
                إلغاء
              </button>
              <button type="submit" className="px-4 py-2 bg-teal-700 text-white font-semibold rounded-lg cursor-pointer">
                حفظ أمر البيع
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Sales Delivery Modal */}
      {delModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/45 flex items-center justify-center p-4">
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              try {
                await saveSalesDelivery(delForm, delIsNew);
                notify('success', 'تم حفظ إذن تسليم المبيعات.');
                setDelModal(false);
              } catch (err) {
                notify('error', err instanceof Error ? err.message : 'تعذر حفظ إذن التسليم.');
              }
            }}
            className="bg-paper border border-slate-200 dark:border-[#263934] rounded-xl max-w-4xl w-full p-6 space-y-4 text-xs max-h-[92vh] overflow-y-auto"
          >
            <div className="flex items-center justify-between border-b pb-3 border-slate-200 dark:border-[#263934]">
              <h3 className="text-sm font-bold">إذن تسليم بضاعة تجارية للعميل</h3>
              <button type="button" onClick={() => setDelModal(false)} className="cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="block mb-1">رقم التسليم</label>
                <input
                  type="text"
                  required
                  value={delForm.deliveryNo}
                  onChange={(e) => setDelForm({ ...delForm, deliveryNo: e.target.value })}
                  className="w-full px-3 py-2 bg-paper border border-slate-200 dark:border-[#263934] rounded-lg font-mono"
                />
              </div>
              <div>
                <label className="block mb-1">العميل *</label>
                <SearchableSelect
                  value={delForm.customerId}
                  onChange={(val) => {
                    const c = creditBuyers.find((x) => x.id === val);
                    setDelForm({ ...delForm, customerId: val, customerName: c?.name || '' });
                  }}
                  options={creditBuyers.map((c) => ({ value: c.id, label: c.name }))}
                />
              </div>
              <div>
                <label className="block mb-1">المستودع *</label>
                <SearchableSelect
                  value={delForm.warehouseId}
                  onChange={(val) => {
                    const wh = warehouses.find((x) => x.id === val);
                    setDelForm({ ...delForm, warehouseId: val, warehouseName: wh?.name || '' });
                  }}
                  options={commercialWarehouses.map((w) => ({ value: w.id, label: w.name }))}
                />
              </div>
            </div>
            {renderLinesEditor(delForm.warehouseId, delForm.lines, (lines) => setDelForm({ ...delForm, lines }))}
            <div className="flex justify-end gap-2 pt-3 border-t border-slate-200 dark:border-[#263934]">
              <button type="button" onClick={() => setDelModal(false)} className="px-4 py-2 border rounded-lg cursor-pointer">
                إلغاء
              </button>
              <button type="submit" className="px-4 py-2 bg-teal-700 text-white font-semibold rounded-lg cursor-pointer">
                حفظ إذن التسليم
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Commercial Sales Invoice Modal */}
      {invModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/45 flex items-center justify-center p-4">
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              try {
                if (effectiveDiscountPct > maxDiscountPct + 0.01) {
                  notify(
                    'error',
                    `نسبة الخصم الإجمالية (${effectiveDiscountPct.toFixed(1)}%) تتجاوز الحد المسموح لدورك (${maxDiscountPct}%).`
                  );
                  return;
                }
                const payload: CommercialSalesInvoice = {
                  ...invForm,
                  lines: invLiveTotals.lines,
                  subtotal: invLiveTotals.subtotal,
                  lineDiscountTotal: invLiveTotals.lineDiscountTotal,
                  headerDiscount: invLiveTotals.headerDiscount,
                  taxTotal: invLiveTotals.taxTotal,
                  additionalFees: invLiveTotals.additionalFees,
                  netTotal: invLiveTotals.netTotal,
                  paidAmount:
                    invForm.paymentType === 'نقد'
                      ? invLiveTotals.netTotal
                      : invForm.paymentType === 'آجل'
                        ? 0
                        : invLiveTotals.paidAmount,
                  remainingAmount:
                    invForm.paymentType === 'نقد'
                      ? 0
                      : invForm.paymentType === 'آجل'
                        ? invLiveTotals.netTotal
                        : invLiveTotals.remainingAmount,
                  totalCogs: invLiveTotals.totalCogs,
                  grossProfit: invLiveTotals.grossProfit,
                  profitMarginPercent: invLiveTotals.profitMarginPercent,
                };
                const { savedOffline } = await saveWithOfflineFallback({
                  onlineAction: () => saveCommercialSalesInvoice(payload, invIsNew),
                  offlineDraft: {
                    idempotencyKey: payload.idempotencyKey || `cinv_${payload.id}`,
                    orgId: activeOrgId || ORG_ID,
                    entityType: 'commercial_sales_invoice',
                    title: `فاتورة مبيعات تجارية ${payload.invoiceNo} - ${payload.customerName}`,
                    payload,
                    isNew: invIsNew,
                    createdAt: new Date().toISOString(),
                    syncStatus: 'pending',
                  },
                });
                notify(
                  savedOffline ? 'info' : 'success',
                  savedOffline
                    ? 'تم حفظ الفاتورة محلياً للمزامنة عند عودة الاتصال.'
                    : 'تم حفظ فاتورة المبيعات التجارية بنجاح.'
                );
                setInvModal(false);
              } catch (err) {
                notify('error', err instanceof Error ? err.message : 'تعذر حفظ فاتورة المبيعات.');
              }
            }}
            className="bg-paper border border-slate-200 dark:border-[#263934] rounded-xl max-w-5xl w-full p-6 space-y-4 text-xs max-h-[94vh] overflow-y-auto"
          >
            <div className="flex items-center justify-between border-b pb-3 border-slate-200 dark:border-[#263934]">
              <h3 className="text-sm font-bold">فاتورة المبيعات التجارية (POS / مبيعات جملة وتجزئة)</h3>
              <button type="button" onClick={() => setInvModal(false)} className="cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
              <div>
                <label className="block mb-1">رقم الفاتورة *</label>
                <input
                  type="text"
                  required
                  value={invForm.invoiceNo}
                  onChange={(e) => setInvForm({ ...invForm, invoiceNo: e.target.value })}
                  className="w-full px-3 py-2 bg-paper border border-slate-200 dark:border-[#263934] rounded-lg font-mono"
                />
              </div>
              <div>
                <label className="block mb-1">التاريخ</label>
                <input
                  type="date"
                  required
                  value={invForm.date}
                  onChange={(e) => setInvForm({ ...invForm, date: e.target.value })}
                  className="w-full px-3 py-2 bg-paper border border-slate-200 dark:border-[#263934] rounded-lg"
                />
              </div>
              <div>
                <label className="block mb-1">العميل *</label>
                <SearchableSelect
                  value={invForm.customerId}
                  onChange={(val) => {
                    const c = creditBuyers.find((x) => x.id === val);
                    setInvForm({ ...invForm, customerId: val, customerName: c?.name || '' });
                  }}
                  options={creditBuyers.map((c) => ({
                    value: c.id,
                    label: c.name,
                    subLabel: (c.creditLimit || 0) > 0 ? `سقف ائتماني: ${formatNum(c.creditLimit || 0)}` : undefined,
                  }))}
                />
              </div>
              <div>
                <label className="block mb-1">المستودع *</label>
                <SearchableSelect
                  value={invForm.warehouseId}
                  onChange={(val) => {
                    const wh = warehouses.find((x) => x.id === val);
                    setInvForm({ ...invForm, warehouseId: val, warehouseName: wh?.name || '' });
                  }}
                  options={commercialWarehouses.map((w) => ({ value: w.id, label: w.name }))}
                />
              </div>
              <div>
                <label className="block mb-1">ربط بإذن تسليم</label>
                <SearchableSelect
                  value={invForm.salesDeliveryId || ''}
                  onChange={(val) => {
                    const d = salesDeliveries.find((x) => x.id === val);
                    if (!d) {
                      setInvForm({ ...invForm, salesDeliveryId: undefined, salesDeliveryNo: undefined });
                      return;
                    }
                    setInvForm({
                      ...invForm,
                      salesDeliveryId: d.id,
                      salesDeliveryNo: d.deliveryNo,
                      customerId: d.customerId,
                      customerName: d.customerName,
                      warehouseId: d.warehouseId,
                      warehouseName: d.warehouseName,
                      lines: d.lines.map((l) => ({ ...l, id: generateId('cinvl') })),
                    });
                  }}
                  options={[
                    { value: '', label: 'بيع مباشر (خصم مخزني فوري)' },
                    ...salesDeliveries
                      .filter((d) => d.isPosted)
                      .map((d) => ({ value: d.id, label: `${d.deliveryNo} — ${d.customerName}` })),
                  ]}
                />
              </div>
              <div>
                <label className="block mb-1">طريقة الدفع</label>
                <SearchableSelect
                  value={invForm.paymentType}
                  onChange={(val) => setInvForm({ ...invForm, paymentType: val as SaleType })}
                  options={[
                    { value: 'نقد', label: 'نقدي (POS)' },
                    { value: 'آجل', label: 'آجل (على العميل)' },
                    { value: 'مختلط', label: 'مختلط' },
                  ]}
                />
              </div>
              {invForm.paymentType !== 'آجل' && (
                <div>
                  <label className="block mb-1">الصندوق</label>
                  <SearchableSelect
                    value={invForm.cashboxId || ''}
                    onChange={(val) => setInvForm({ ...invForm, cashboxId: val })}
                    options={cashboxes.map((c) => ({ value: c.id, label: c.name }))}
                  />
                </div>
              )}
              <div>
                <label className="block mb-1">خصم إضافي على الفاتورة</label>
                <input
                  type="number"
                  min={0}
                  step="any"
                  disabled={!canGrantDiscount}
                  value={invForm.headerDiscount}
                  onChange={(e) => setInvForm({ ...invForm, headerDiscount: Number(e.target.value) })}
                  className="w-full px-3 py-2 bg-paper border border-slate-200 dark:border-[#263934] rounded-lg tabular-nums disabled:opacity-50"
                />
              </div>
            </div>

            {selectedCustomer && (selectedCustomer.creditLimit || 0) > 0 && invForm.paymentType !== 'نقد' && (
              <div className="bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800/50 rounded-lg px-3 py-2 text-amber-900 dark:text-amber-200">
                سقف الائتمان المحدد للعميل ({selectedCustomer.name}): {formatNum(selectedCustomer.creditLimit || 0)}
              </div>
            )}
            {effectiveDiscountPct > maxDiscountPct + 0.01 && (
              <div className="bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-800/50 rounded-lg px-3 py-2 text-rose-800 dark:text-rose-200 font-medium">
                تنبيه الصلاحيات: نسبة الخصم الحالية ({effectiveDiscountPct.toFixed(1)}%) تتجاوز الحد الأقصى المسموح لدورك ({maxDiscountPct}%).
              </div>
            )}

            {renderLinesEditor(invForm.warehouseId, invForm.lines, (lines) => setInvForm({ ...invForm, lines }))}

            <div className="bg-slate-50 dark:bg-[#192723] border border-slate-200 dark:border-[#263934] rounded-lg p-3 flex flex-wrap items-center justify-between gap-4">
              <div className="flex flex-wrap items-center gap-5 tabular-nums">
                <span>الإجمالي قبل الخصم: {formatNum(invLiveTotals.subtotal)}</span>
                <span>الخصم: {formatNum(invLiveTotals.lineDiscountTotal + invLiveTotals.headerDiscount)}</span>
                <span className="font-bold text-sm text-teal-700 dark:text-emerald-400">
                  الصافي المطلوب: {formatNum(invLiveTotals.netTotal)} {invForm.currencyCode}
                </span>
                {showProfits && (
                  <span className="text-emerald-700 dark:text-emerald-400 font-semibold">
                    الربح التقديري: {formatNum(invLiveTotals.grossProfit)} ({invLiveTotals.profitMarginPercent.toFixed(1)}%)
                  </span>
                )}
              </div>
              {invForm.paymentType === 'مختلط' && (
                <div className="flex items-center gap-2">
                  <span>المدفوع نقداً:</span>
                  <input
                    type="number"
                    min={0}
                    max={invLiveTotals.netTotal}
                    value={invForm.paidAmount}
                    onChange={(e) => setInvForm({ ...invForm, paidAmount: Number(e.target.value) })}
                    className="w-28 px-2 py-1 bg-paper border border-slate-200 dark:border-[#263934] rounded tabular-nums"
                  />
                </div>
              )}
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setInvModal(false)} className="px-4 py-2 border rounded-lg cursor-pointer">
                إلغاء
              </button>
              <button type="submit" className="px-4 py-2 bg-teal-700 text-white font-semibold rounded-lg cursor-pointer">
                حفظ الفاتورة
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Sales Return Modal */}
      {retModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/45 flex items-center justify-center p-4">
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              try {
                await saveSalesReturn(retForm, retIsNew);
                notify('success', 'تم حفظ مرتجع المبيعات.');
                setRetModal(false);
              } catch (err) {
                notify('error', err instanceof Error ? err.message : 'تعذر حفظ مرتجع المبيعات.');
              }
            }}
            className="bg-paper border border-slate-200 dark:border-[#263934] rounded-xl max-w-4xl w-full p-6 space-y-4 text-xs max-h-[92vh] overflow-y-auto"
          >
            <div className="flex items-center justify-between border-b pb-3 border-slate-200 dark:border-[#263934]">
              <h3 className="text-sm font-bold">مرتجع مبيعات تجارية من عميل</h3>
              <button type="button" onClick={() => setRetModal(false)} className="cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
              <div>
                <label className="block mb-1">رقم المرتجع</label>
                <input
                  type="text"
                  required
                  value={retForm.returnNo}
                  onChange={(e) => setRetForm({ ...retForm, returnNo: e.target.value })}
                  className="w-full px-3 py-2 bg-paper border border-slate-200 dark:border-[#263934] rounded-lg font-mono"
                />
              </div>
              <div>
                <label className="block mb-1">فاتورة المبيعات الأصلية (اختياري)</label>
                <SearchableSelect
                  value={retForm.originalInvoiceId || ''}
                  onChange={(val) => {
                    const orig = commercialSalesInvoices.find((x) => x.id === val);
                    if (!orig) {
                      setRetForm({ ...retForm, originalInvoiceId: undefined, originalInvoiceNo: undefined });
                      return;
                    }
                    setRetForm({
                      ...retForm,
                      originalInvoiceId: orig.id,
                      originalInvoiceNo: orig.invoiceNo,
                      customerId: orig.customerId,
                      customerName: orig.customerName,
                      warehouseId: orig.warehouseId,
                      warehouseName: orig.warehouseName,
                      lines: orig.lines.map((l) => ({
                        ...l,
                        id: generateId('srl'),
                        deliveryCondition: 'saleable',
                      })),
                    });
                  }}
                  options={[
                    { value: '', label: 'مرتجع غير مرتبط بفاتورة' },
                    ...commercialSalesInvoices
                      .filter((i) => i.isPosted)
                      .map((i) => ({ value: i.id, label: `${i.invoiceNo} — ${i.customerName}` })),
                  ]}
                />
              </div>
              <div>
                <label className="block mb-1">العميل *</label>
                <SearchableSelect
                  value={retForm.customerId}
                  onChange={(val) => {
                    const c = creditBuyers.find((x) => x.id === val);
                    setRetForm({ ...retForm, customerId: val, customerName: c?.name || '' });
                  }}
                  options={creditBuyers.map((c) => ({ value: c.id, label: c.name }))}
                />
              </div>
              <div>
                <label className="block mb-1">طريقة التسوية</label>
                <SearchableSelect
                  value={retForm.refundMode}
                  onChange={(val) =>
                    setRetForm({ ...retForm, refundMode: val as 'reduce_ar' | 'cash_refund' })
                  }
                  options={[
                    { value: 'reduce_ar', label: 'تخفيض حساب العميل' },
                    { value: 'cash_refund', label: 'رد نقدي من الصندوق' },
                  ]}
                />
              </div>
            </div>
            {renderLinesEditor(
              retForm.warehouseId,
              retForm.lines,
              (lines) => setRetForm({ ...retForm, lines }),
              { showCondition: true }
            )}
            <div className="flex justify-end gap-2 pt-3 border-t border-slate-200 dark:border-[#263934]">
              <button type="button" onClick={() => setRetModal(false)} className="px-4 py-2 border rounded-lg cursor-pointer">
                إلغاء
              </button>
              <button type="submit" className="px-4 py-2 bg-teal-700 text-white font-semibold rounded-lg cursor-pointer">
                حفظ المرتجع
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Printable Commercial Sales Invoice */}
      {printInv && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="bg-white text-slate-900 rounded-xl max-w-3xl w-full p-6 space-y-4 text-xs max-h-[92vh] overflow-y-auto">
            <div className="no-print flex items-center justify-between border-b pb-3">
              <span className="font-bold text-sm">معاينة طباعة فاتورة المبيعات التجارية</span>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="px-3 py-1.5 bg-teal-700 text-white rounded-lg cursor-pointer"
                >
                  طباعة
                </button>
                <button
                  type="button"
                  onClick={() => setPrintInv(null)}
                  className="px-3 py-1.5 border rounded-lg cursor-pointer"
                >
                  إغلاق
                </button>
              </div>
            </div>
            <div className="border-b pb-3 flex justify-between">
              <div>
                <div className="text-base font-bold">{activeCompany?.name || 'FarmerTrust ERP'}</div>
                <div>فاتورة مبيعات تجارية: {printInv.invoiceNo}</div>
                <div>الدفع: {printInv.paymentType}</div>
              </div>
              <div className="text-left">
                <div>العميل: {printInv.customerName}</div>
                <div>التاريخ: {formatDateSlash(printInv.date)}</div>
                <div>المستودع: {printInv.warehouseName}</div>
              </div>
            </div>
            <table className="w-full border-collapse border border-slate-300 text-xs tabular-nums">
              <thead className="bg-slate-100">
                <tr>
                  <th className="border border-slate-300 px-2 py-1.5 text-right">الصنف</th>
                  <th className="border border-slate-300 px-2 py-1.5">الوحدة</th>
                  <th className="border border-slate-300 px-2 py-1.5">الكمية</th>
                  <th className="border border-slate-300 px-2 py-1.5">السعر</th>
                  <th className="border border-slate-300 px-2 py-1.5">الخصم</th>
                  <th className="border border-slate-300 px-2 py-1.5">الإجمالي</th>
                </tr>
              </thead>
              <tbody>
                {printInv.lines.map((l) => (
                  <tr key={l.id}>
                    <td className="border border-slate-300 px-2 py-1.5">{l.itemName}</td>
                    <td className="border border-slate-300 px-2 py-1.5 text-center">{l.unit}</td>
                    <td className="border border-slate-300 px-2 py-1.5 text-left">{formatNum(l.qty)}</td>
                    <td className="border border-slate-300 px-2 py-1.5 text-left">{formatNum(l.unitPrice)}</td>
                    <td className="border border-slate-300 px-2 py-1.5 text-left">{formatNum(l.discountAmount)}</td>
                    <td className="border border-slate-300 px-2 py-1.5 text-left">{formatNum(l.lineTotal)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <div className="flex justify-end">
              <div className="w-64 space-y-1 tabular-nums">
                <div className="flex justify-between"><span>الإجمالي:</span><span>{formatNum(printInv.subtotal)}</span></div>
                <div className="flex justify-between"><span>إجمالي الخصم:</span><span>{formatNum(printInv.lineDiscountTotal + printInv.headerDiscount)}</span></div>
                <div className="flex justify-between"><span>الضريبة:</span><span>{formatNum(printInv.taxTotal)}</span></div>
                <div className="flex justify-between font-bold text-sm border-t pt-1">
                  <span>الصافي المستحق:</span>
                  <span>{formatNum(printInv.netTotal)} {printInv.currencyCode}</span>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

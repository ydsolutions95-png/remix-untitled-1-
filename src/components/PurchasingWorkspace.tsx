import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  ClipboardPlus,
  FileText,
  PackageCheck,
  Pencil,
  Plus,
  Printer,
  RotateCcw,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import { useErp } from '../context/ErpContext';
import { ORG_ID } from '../data/seedData';
import type { CommercialDraftCollection } from '../services/erp/commercialDraftService';
import {
  approvePurchaseOrder,
  generateNextSequenceNumber,
  postGoodsReceipt,
  postPurchaseInvoice,
  postPurchaseReturn,
  postSupplierNote,
  reversePurchaseInvoice,
  saveGoodsReceipt,
  savePurchaseInvoice,
  savePurchaseOrder,
  savePurchaseRequest,
  savePurchaseReturn,
  saveSupplierNote,
  softDeleteCommercialDraft,
  transitionPurchaseRequest,
} from '../services/erpService';
import {
  ExpenseAllocationMethod,
  GoodsReceipt,
  PurchaseAdditionalExpense,
  PurchaseInvoice,
  PurchaseLineBase,
  PurchaseOrder,
  PurchaseRequest,
  PurchaseReturn,
  SaleType,
  SupplierNote,
} from '../types/accounting';
import {
  calculatePurchaseInvoiceTotals,
  calculatePurchaseLineTotals,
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
} from '../utils/rbac';
import { ShortcutAction, useShortcutAction } from '../utils/shortcuts';
import { PaginationControls, usePagination } from './PaginationControls';
import { SearchableSelect } from './SearchableSelect';

type PurTab = 'requests' | 'orders' | 'receipts' | 'invoices' | 'returns' | 'notes';

export const PurchasingWorkspace: React.FC = () => {
  const {
    purchaseRequests,
    purchaseOrders,
    goodsReceipts,
    purchaseInvoices,
    purchaseReturns,
    supplierNotes,
    farmers,
    warehouses,
    produceItems,
    measureUnits,
    productUnitConversions,
    cashboxes,
    currencies,
    chartAccounts,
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

  const [tab, setTab] = useState<PurTab>('invoices');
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
  const showLineDiscount = systemSettings.enableCommercialLineDiscount !== false;
  const showLineTax = systemSettings.enableCommercialLineTax !== false;

  // Generic line builder helper
  const makeDefaultLine = useCallback((): PurchaseLineBase => {
    const first = produceItems[0];
    return calculatePurchaseLineTotals({
      id: generateId('pl'),
      productId: first?.id || '',
      itemName: first?.name || '',
      unit: first?.defaultUnit || '',
      baseUnit: first?.defaultUnit || '',
      conversionFactor: 1,
      qty: 1,
      unitPrice: first?.defaultPurchasePrice || first?.defaultPrice || 0,
      discountPercent: 0,
      taxRate: 0,
      batchNo: `P-${new Date().toISOString().slice(0, 10).replace(/-/g, '')}`,
      qualityStatus: 'available',
    });
  }, [produceItems]);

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

  // Modals State
  const [reqModal, setReqModal] = useState(false);
  const [reqForm, setReqForm] = useState<PurchaseRequest>({
    id: '',
    orgId: activeOrgId || ORG_ID,
    requestNo: '',
    date: new Date().toISOString().slice(0, 10),
    requesterName: userProfile?.displayName || '',
    warehouseId: '',
    warehouseName: '',
    status: 'draft',
    notes: '',
    lines: [],
    createdBy: userProfile?.uid || '',
  });

  const [poModal, setPoModal] = useState(false);
  const [poForm, setPoForm] = useState<PurchaseOrder>({
    id: '',
    orgId: activeOrgId || ORG_ID,
    orderNo: '',
    date: new Date().toISOString().slice(0, 10),
    supplierId: '',
    supplierName: '',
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

  const [grnModal, setGrnModal] = useState(false);
  const [grnForm, setGrnForm] = useState<GoodsReceipt>({
    id: '',
    orgId: activeOrgId || ORG_ID,
    receiptNo: '',
    date: new Date().toISOString().slice(0, 10),
    supplierId: '',
    supplierName: '',
    warehouseId: '',
    warehouseName: '',
    currencyCode: defaultCurrency,
    exchangeRate: 1,
    totalAmount: 0,
    status: 'draft',
    isPosted: false,
    notes: '',
    lines: [],
    createdBy: userProfile?.uid || '',
  });

  const [invModal, setInvModal] = useState(false);
  const [invIsNew, setInvIsNew] = useState(true);
  const [invForm, setInvForm] = useState<PurchaseInvoice>({
    id: '',
    orgId: activeOrgId || ORG_ID,
    invoiceNo: '',
    supplierInvoiceNo: '',
    date: new Date().toISOString().slice(0, 10),
    supplierId: '',
    supplierName: '',
    warehouseId: '',
    warehouseName: '',
    paymentType: 'آجل',
    cashboxId: '',
    currencyCode: defaultCurrency,
    exchangeRate: 1,
    subtotal: 0,
    discountTotal: 0,
    taxTotal: 0,
    additionalExpensesTotal: 0,
    expenseAllocationMethod: 'value',
    netTotal: 0,
    paidAmount: 0,
    remainingAmount: 0,
    status: 'draft',
    isPosted: false,
    notes: '',
    lines: [],
    additionalExpenses: [],
    createdBy: userProfile?.uid || '',
  });

  const [retModal, setRetModal] = useState(false);
  const [retForm, setRetForm] = useState<PurchaseReturn>({
    id: '',
    orgId: activeOrgId || ORG_ID,
    returnNo: '',
    date: new Date().toISOString().slice(0, 10),
    supplierId: '',
    supplierName: '',
    warehouseId: '',
    warehouseName: '',
    settlementMode: 'reduce_ap',
    cashboxId: '',
    currencyCode: defaultCurrency,
    exchangeRate: 1,
    subtotal: 0,
    taxTotal: 0,
    netTotal: 0,
    status: 'draft',
    isPosted: false,
    notes: '',
    lines: [],
    createdBy: userProfile?.uid || '',
  });

  const [noteModal, setNoteModal] = useState(false);
  const [noteForm, setNoteForm] = useState<SupplierNote>({
    id: '',
    orgId: activeOrgId || ORG_ID,
    noteNo: '',
    date: new Date().toISOString().slice(0, 10),
    noteType: 'debit',
    supplierId: '',
    supplierName: '',
    currencyCode: defaultCurrency,
    exchangeRate: 1,
    amount: 0,
    reason: '',
    accountId: '',
    status: 'draft',
    isPosted: false,
    createdBy: userProfile?.uid || '',
  });

  const [reqIsNew, setReqIsNew] = useState(true);
  const [poIsNew, setPoIsNew] = useState(true);
  const [grnIsNew, setGrnIsNew] = useState(true);
  const [retIsNew, setRetIsNew] = useState(true);
  const [noteIsNew, setNoteIsNew] = useState(true);
  const [activeLineIdx, setActiveLineIdx] = useState<number>(0);
  const [pendingDelete, setPendingDelete] = useState<{
    collectionName: CommercialDraftCollection;
    docId: string;
    label: string;
  } | null>(null);
  const [deleteBusy, setDeleteBusy] = useState(false);

  const [printInv, setPrintInv] = useState<PurchaseInvoice | null>(null);

  const handlePurchaseGridShortcut = useCallback(
    (action: ShortcutAction) => {
      if (action !== 'grid:add-row' && action !== 'grid:delete-row') return;
      const updateLines = (
        lines: PurchaseLineBase[],
        setter: (next: PurchaseLineBase[]) => void
      ) => {
        if (action === 'grid:add-row') {
          setter([...lines, makeDefaultLine()]);
        } else if (action === 'grid:delete-row' && lines.length > 1) {
          const removeAt = Math.min(Math.max(0, activeLineIdx), lines.length - 1);
          setter(lines.filter((_, i) => i !== removeAt));
        }
      };
      if (reqModal) {
        updateLines(reqForm.lines, (lines) => setReqForm((prev) => ({ ...prev, lines })));
      } else if (poModal) {
        updateLines(poForm.lines, (lines) => setPoForm((prev) => ({ ...prev, lines })));
      } else if (grnModal) {
        updateLines(grnForm.lines, (lines) => setGrnForm((prev) => ({ ...prev, lines })));
      } else if (invModal) {
        updateLines(invForm.lines, (lines) => setInvForm((prev) => ({ ...prev, lines })));
      } else if (retModal) {
        updateLines(retForm.lines, (lines) => setRetForm((prev) => ({ ...prev, lines })));
      }
    },
    [
      reqModal,
      poModal,
      grnModal,
      invModal,
      retModal,
      reqForm.lines,
      poForm.lines,
      grnForm.lines,
      invForm.lines,
      retForm.lines,
      activeLineIdx,
      makeDefaultLine,
    ]
  );
  useShortcutAction(handlePurchaseGridShortcut);

  const invLiveTotals = useMemo(
    () =>
      calculatePurchaseInvoiceTotals({
        lines: invForm.lines,
        additionalExpenses: invForm.additionalExpenses,
        defaultAllocationMethod: invForm.expenseAllocationMethod,
        paidAmount: invForm.paymentType === 'نقد' ? invForm.netTotal : invForm.paidAmount,
      }),
    [invForm.lines, invForm.additionalExpenses, invForm.expenseAllocationMethod, invForm.paymentType, invForm.paidAmount, invForm.netTotal]
  );

  const poLiveTotals = useMemo(
    () => calculatePurchaseInvoiceTotals({ lines: poForm.lines }),
    [poForm.lines]
  );

  // Filters
  const q = search.trim().toLowerCase();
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

  const filteredRequests = useMemo(
    () =>
      purchaseRequests.filter(
        (r) =>
          matchDateAndBranch(r.date, r.branchId, r.warehouseId) &&
          (!q || r.requestNo.toLowerCase().includes(q) || r.warehouseName.toLowerCase().includes(q))
      ),
    [purchaseRequests, q, matchDateAndBranch]
  );
  const filteredOrders = useMemo(
    () =>
      purchaseOrders.filter(
        (o) =>
          matchDateAndBranch(o.date, o.branchId, o.warehouseId) &&
          (!q || o.orderNo.toLowerCase().includes(q) || o.supplierName.toLowerCase().includes(q))
      ),
    [purchaseOrders, q, matchDateAndBranch]
  );
  const filteredReceipts = useMemo(
    () =>
      goodsReceipts.filter(
        (g) =>
          matchDateAndBranch(g.date, g.branchId, g.warehouseId) &&
          (!q || g.receiptNo.toLowerCase().includes(q) || g.supplierName.toLowerCase().includes(q))
      ),
    [goodsReceipts, q, matchDateAndBranch]
  );
  const filteredInvoices = useMemo(
    () =>
      purchaseInvoices.filter(
        (i) =>
          matchDateAndBranch(i.date, i.branchId, i.warehouseId) &&
          (!q ||
            i.invoiceNo.toLowerCase().includes(q) ||
            i.supplierInvoiceNo.toLowerCase().includes(q) ||
            i.supplierName.toLowerCase().includes(q))
      ),
    [purchaseInvoices, q, matchDateAndBranch]
  );
  const filteredReturns = useMemo(
    () =>
      purchaseReturns.filter(
        (r) =>
          matchDateAndBranch(r.date, r.branchId, r.warehouseId) &&
          (!q || r.returnNo.toLowerCase().includes(q) || r.supplierName.toLowerCase().includes(q))
      ),
    [purchaseReturns, q, matchDateAndBranch]
  );
  const filteredNotes = useMemo(
    () =>
      supplierNotes.filter(
        (n) =>
          matchDateAndBranch(n.date, n.branchId) &&
          (!q || n.noteNo.toLowerCase().includes(q) || n.supplierName.toLowerCase().includes(q))
      ),
    [supplierNotes, q, matchDateAndBranch]
  );

  const reqPag = usePagination(filteredRequests, 20);
  const poPag = usePagination(filteredOrders, 20);
  const grnPag = usePagination(filteredReceipts, 20);
  const invPag = usePagination(filteredInvoices, 20);
  const retPag = usePagination(filteredReturns, 20);
  const notePag = usePagination(filteredNotes, 20);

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

  // KPI metrics
  const postedPurchaseTotal = purchaseInvoices
    .filter((i) => i.isPosted && i.status === 'posted')
    .reduce((s, i) => s + i.netTotal * (i.exchangeRate || 1), 0);
  const openPayablesTotal = purchaseInvoices
    .filter((i) => i.isPosted && i.status === 'posted')
    .reduce((s, i) => s + i.remainingAmount * (i.exchangeRate || 1), 0);

  // Open creators
  const openNewReq = async () => {
    const num = await generateNextSequenceNumber('purchase_request', 'PRQ', activeOrgId || ORG_ID).catch(
      () => `PRQ-${Date.now().toString().slice(-4)}`
    );
    const wh = commercialWarehouses[0] || warehouses[0];
    setReqIsNew(true);
    setReqForm({
      id: generateId('prq'),
      orgId: activeOrgId || ORG_ID,
      branchId: activeBranchId || undefined,
      requestNo: num,
      date: new Date().toISOString().slice(0, 10),
      requesterName: userProfile?.displayName || '',
      warehouseId: wh?.id || '',
      warehouseName: wh?.name || '',
      status: 'draft',
      notes: '',
      lines: [makeDefaultLine()],
      createdBy: userProfile?.uid || '',
    });
    setReqModal(true);
  };

  const openNewPo = async () => {
    const num = await generateNextSequenceNumber('purchase_order', 'PO', activeOrgId || ORG_ID).catch(
      () => `PO-${Date.now().toString().slice(-4)}`
    );
    const wh = commercialWarehouses[0] || warehouses[0];
    const sup = farmers[0];
    setPoIsNew(true);
    setPoForm({
      id: generateId('po'),
      orgId: activeOrgId || ORG_ID,
      branchId: activeBranchId || undefined,
      orderNo: num,
      date: new Date().toISOString().slice(0, 10),
      supplierId: sup?.id || '',
      supplierName: sup?.name || '',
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
      lines: [makeDefaultLine()],
      createdBy: userProfile?.uid || '',
    });
    setPoModal(true);
  };

  const openNewGrn = async () => {
    const num = await generateNextSequenceNumber('goods_receipt', 'GRN', activeOrgId || ORG_ID).catch(
      () => `GRN-${Date.now().toString().slice(-4)}`
    );
    const wh = commercialWarehouses[0] || warehouses[0];
    const sup = farmers[0];
    setGrnIsNew(true);
    setGrnForm({
      id: generateId('grn'),
      orgId: activeOrgId || ORG_ID,
      branchId: activeBranchId || undefined,
      receiptNo: num,
      date: new Date().toISOString().slice(0, 10),
      supplierId: sup?.id || '',
      supplierName: sup?.name || '',
      warehouseId: wh?.id || '',
      warehouseName: wh?.name || '',
      currencyCode: defaultCurrency,
      exchangeRate: 1,
      totalAmount: 0,
      status: 'draft',
      isPosted: false,
      notes: '',
      lines: [makeDefaultLine()],
      createdBy: userProfile?.uid || '',
    });
    setGrnModal(true);
  };

  const openNewPurInvoice = async () => {
    const num = await generateNextSequenceNumber('purchase_invoice', 'PINV', activeOrgId || ORG_ID).catch(
      () => `PINV-${Date.now().toString().slice(-4)}`
    );
    const wh = commercialWarehouses[0] || warehouses[0];
    const sup = farmers[0];
    setInvIsNew(true);
    setInvForm({
      id: generateId('pinv'),
      orgId: activeOrgId || ORG_ID,
      branchId: activeBranchId || undefined,
      invoiceNo: num,
      supplierInvoiceNo: `SUP-${Date.now().toString().slice(-5)}`,
      date: new Date().toISOString().slice(0, 10),
      supplierId: sup?.id || '',
      supplierName: sup?.name || '',
      warehouseId: wh?.id || '',
      warehouseName: wh?.name || '',
      paymentType: 'آجل',
      cashboxId: cashboxes[0]?.id || '',
      currencyCode: defaultCurrency,
      exchangeRate: 1,
      subtotal: 0,
      discountTotal: 0,
      taxTotal: 0,
      additionalExpensesTotal: 0,
      expenseAllocationMethod: 'value',
      netTotal: 0,
      paidAmount: 0,
      remainingAmount: 0,
      idempotencyKey: `pinv_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      status: 'draft',
      isPosted: false,
      notes: '',
      lines: [makeDefaultLine()],
      additionalExpenses: [],
      createdBy: userProfile?.uid || '',
    });
    setInvModal(true);
  };

  const openNewReturn = async () => {
    const num = await generateNextSequenceNumber('purchase_return', 'PR', activeOrgId || ORG_ID).catch(
      () => `PR-${Date.now().toString().slice(-4)}`
    );
    const wh = commercialWarehouses[0] || warehouses[0];
    const sup = farmers[0];
    setRetIsNew(true);
    setRetForm({
      id: generateId('pret'),
      orgId: activeOrgId || ORG_ID,
      branchId: activeBranchId || undefined,
      returnNo: num,
      date: new Date().toISOString().slice(0, 10),
      supplierId: sup?.id || '',
      supplierName: sup?.name || '',
      warehouseId: wh?.id || '',
      warehouseName: wh?.name || '',
      settlementMode: 'reduce_ap',
      cashboxId: cashboxes[0]?.id || '',
      currencyCode: defaultCurrency,
      exchangeRate: 1,
      subtotal: 0,
      taxTotal: 0,
      netTotal: 0,
      status: 'draft',
      isPosted: false,
      notes: '',
      lines: [makeDefaultLine()],
      createdBy: userProfile?.uid || '',
    });
    setRetModal(true);
  };

  const openNewNote = async () => {
    const num = await generateNextSequenceNumber('supplier_note', 'SN', activeOrgId || ORG_ID).catch(
      () => `SN-${Date.now().toString().slice(-4)}`
    );
    const sup = farmers[0];
    setNoteIsNew(true);
    setNoteForm({
      id: generateId('snote'),
      orgId: activeOrgId || ORG_ID,
      branchId: activeBranchId || undefined,
      noteNo: num,
      date: new Date().toISOString().slice(0, 10),
      noteType: 'debit',
      supplierId: sup?.id || '',
      supplierName: sup?.name || '',
      currencyCode: defaultCurrency,
      exchangeRate: 1,
      amount: 0,
      reason: '',
      accountId: '',
      status: 'draft',
      isPosted: false,
      createdBy: userProfile?.uid || '',
    });
    setNoteModal(true);
  };

  const handleLineUpdate = (
    lines: PurchaseLineBase[],
    idx: number,
    patch: Partial<PurchaseLineBase>
  ): PurchaseLineBase[] => {
    const next = lines.slice();
    const cur = { ...next[idx], ...patch };
    const prod = produceItems.find((p) => p.id === cur.productId);
    if (patch.productId && prod) {
      cur.itemName = prod.name;
      cur.unit = prod.defaultUnit;
      cur.baseUnit = prod.defaultUnit;
      cur.conversionFactor = 1;
      if (patch.unitPrice === undefined) {
        cur.unitPrice = prod.defaultPurchasePrice || prod.defaultPrice || 0;
      }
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
    next[idx] = calculatePurchaseLineTotals(cur);
    return next;
  };

  const renderLinesEditor = (
    lines: PurchaseLineBase[],
    onChange: (next: PurchaseLineBase[]) => void,
    options?: { showBatch?: boolean; showAllocated?: boolean }
  ) => (
    <div className="space-y-2">
      <div className="flex items-center justify-between">
        <span className="font-semibold text-slate-800 dark:text-[#e6ede9]">أصناف المستند</span>
        <button
          type="button"
          onClick={() => onChange([...lines, makeDefaultLine()])}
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
              <th className="px-2 py-2">الوحدة</th>
              <th className="px-2 py-2">الكمية</th>
              <th className="px-2 py-2">السعر</th>
              {showLineDiscount && <th className="px-2 py-2">خصم %</th>}
              {showLineTax && <th className="px-2 py-2">ضريبة %</th>}
              {options?.showBatch && <th className="px-2 py-2">الدفعة</th>}
              <th className="px-2 py-2 text-left">الإجمالي</th>
              {options?.showAllocated && <th className="px-2 py-2 text-left">مصاريف موزعة</th>}
              <th className="px-2 py-2">حذف</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 dark:divide-[#22342f]">
            {lines.map((l, idx) => (
              <tr key={l.id} onFocus={() => setActiveLineIdx(idx)}>
                <td className="p-2 min-w-[155px]">
                  <SearchableSelect
                    variant="compact"
                    value={l.productId}
                    onChange={(val) => onChange(handleLineUpdate(lines, idx, { productId: val }))}
                    options={produceItems.map((p) => ({
                      value: p.id,
                      label: p.name,
                      subLabel: p.sku || p.code,
                    }))}
                  />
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
                      max={100}
                      step="any"
                      value={l.discountPercent}
                      onChange={(e) =>
                        onChange(handleLineUpdate(lines, idx, { discountPercent: Number(e.target.value) }))
                      }
                      className="w-full px-2 py-1 border border-slate-200 dark:border-[#263934] bg-paper rounded"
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
                {options?.showBatch && (
                  <td className="p-2 w-28">
                    <input
                      type="text"
                      value={l.batchNo || ''}
                      onChange={(e) =>
                        onChange(handleLineUpdate(lines, idx, { batchNo: e.target.value }))
                      }
                      className="w-full px-2 py-1 border border-slate-200 dark:border-[#263934] bg-paper rounded font-mono"
                    />
                  </td>
                )}
                <td className="p-2 text-left font-bold">{formatNum(l.lineTotal)}</td>
                {options?.showAllocated && (
                  <td className="p-2 text-left text-teal-700 dark:text-emerald-400 font-semibold">
                    {formatNum(
                      invLiveTotals.lines[idx]?.allocatedExtraCost ?? l.allocatedExtraCost ?? 0
                    )}
                  </td>
                )}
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
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );

  return (
    <div className="space-y-5">
      {/* KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="bg-paper border border-slate-200 dark:border-[#263934] rounded-xl p-4">
          <div className="text-xs text-slate-500 dark:text-[#8fa59d]">طلبات وأوامر الشراء</div>
          <div className="text-xl font-bold text-slate-900 dark:text-[#e6ede9] mt-1 tabular-nums">
            {purchaseRequests.length} / {purchaseOrders.length}
          </div>
        </div>
        <div className="bg-paper border border-slate-200 dark:border-[#263934] rounded-xl p-4">
          <div className="text-xs text-slate-500 dark:text-[#8fa59d]">استلامات المخزن (GRN)</div>
          <div className="text-xl font-bold text-slate-900 dark:text-[#e6ede9] mt-1 tabular-nums">
            {goodsReceipts.filter((g) => g.isPosted).length} مرحّل
          </div>
        </div>
        <div className="bg-paper border border-slate-200 dark:border-[#263934] rounded-xl p-4">
          <div className="text-xs text-slate-500 dark:text-[#8fa59d]">إجمالي المشتريات التجارية</div>
          <div className="text-xl font-bold text-teal-700 dark:text-emerald-400 mt-1 tabular-nums">
            {showCosts ? formatNum(postedPurchaseTotal) : `${purchaseInvoices.length} فاتورة`}
          </div>
        </div>
        <div className="bg-paper border border-slate-200 dark:border-[#263934] rounded-xl p-4">
          <div className="text-xs text-slate-500 dark:text-[#8fa59d]">المتبقي للموردين التجاريين</div>
          <div className="text-xl font-bold text-amber-700 dark:text-amber-400 mt-1 tabular-nums">
            {formatNum(openPayablesTotal)}
          </div>
        </div>
      </div>

      {/* Tabs & Toolbar */}
      <div className="bg-paper border border-slate-200 dark:border-[#263934] rounded-xl p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 dark:bg-[#192723] rounded-lg">
          {[
            { id: 'requests' as const, label: `طلبات الشراء (${purchaseRequests.length})` },
            { id: 'orders' as const, label: `أوامر الشراء (${purchaseOrders.length})` },
            { id: 'receipts' as const, label: `استلامات المخزن (${goodsReceipts.length})` },
            { id: 'invoices' as const, label: `فواتير المشتريات (${purchaseInvoices.length})` },
            { id: 'returns' as const, label: `مرتجعات الشراء (${purchaseReturns.length})` },
            { id: 'notes' as const, label: `إشعارات الموردين (${supplierNotes.length})` },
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
              placeholder="بحث بالرقم أو المورد..."
              className="pr-9 pl-3 py-1.5 text-xs bg-paper border border-slate-200 dark:border-[#263934] rounded-lg w-44"
            />
          </div>

          {tab === 'requests' && can('create') && canDomain('purchases.request') && (
            <button
              type="button"
              onClick={openNewReq}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold bg-teal-700 text-white rounded-lg hover:bg-teal-800 cursor-pointer whitespace-nowrap shrink-0"
            >
              <ClipboardPlus className="w-4 h-4" />
              طلب شراء جديد
            </button>
          )}
          {tab === 'orders' && can('create') && canDomain('purchases.order') && (
            <button
              type="button"
              onClick={openNewPo}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold bg-teal-700 text-white rounded-lg hover:bg-teal-800 cursor-pointer whitespace-nowrap shrink-0"
            >
              <Plus className="w-4 h-4" />
              أمر شراء جديد
            </button>
          )}
          {tab === 'receipts' && can('create') && canDomain('purchases.receipt') && (
            <button
              type="button"
              onClick={openNewGrn}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold bg-teal-700 text-white rounded-lg hover:bg-teal-800 cursor-pointer whitespace-nowrap shrink-0"
            >
              <PackageCheck className="w-4 h-4" />
              إذن استلام مخزني (GRN)
            </button>
          )}
          {tab === 'invoices' && can('create') && canDomain('purchases.invoice') && (
            <button
              type="button"
              onClick={openNewPurInvoice}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold bg-teal-700 text-white rounded-lg hover:bg-teal-800 cursor-pointer whitespace-nowrap shrink-0"
            >
              <FileText className="w-4 h-4" />
              فاتورة مشتريات جديدة
            </button>
          )}
          {tab === 'returns' && can('create') && canDomain('purchases.return') && (
            <button
              type="button"
              onClick={openNewReturn}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold bg-teal-700 text-white rounded-lg hover:bg-teal-800 cursor-pointer whitespace-nowrap shrink-0"
            >
              <RotateCcw className="w-4 h-4" />
              مرتجع مشتريات
            </button>
          )}
          {tab === 'notes' && can('create') && canDomain('purchases.return') && (
            <button
              type="button"
              onClick={openNewNote}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold bg-teal-700 text-white rounded-lg hover:bg-teal-800 cursor-pointer whitespace-nowrap shrink-0"
            >
              <Plus className="w-4 h-4" />
              إشعار مورد دائن/مدين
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

      {/* Purchase Requests Table */}
      {tab === 'requests' && (
        <div className="bg-paper border border-slate-200 dark:border-[#263934] rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-right tabular-nums">
              <thead className="bg-slate-50 dark:bg-[#192723] border-b border-slate-200 dark:border-[#263934]">
                <tr>
                  <th className="px-3 py-3">رقم الطلب</th>
                  <th className="px-3 py-3">التاريخ</th>
                  <th className="px-3 py-3">مقدم الطلب</th>
                  <th className="px-3 py-3">المستودع</th>
                  <th className="px-3 py-3 text-left">الأصناف</th>
                  <th className="px-3 py-3">الحالة</th>
                  <th className="px-3 py-3">إجراءات</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-[#22342f]">
                {reqPag.paginatedItems.map((r) => (
                  <tr key={r.id}>
                    <td className="px-3 py-2.5 font-mono font-semibold">{r.requestNo}</td>
                    <td className="px-3 py-2.5">{formatDateSlash(r.date)}</td>
                    <td className="px-3 py-2.5">{r.requesterName}</td>
                    <td className="px-3 py-2.5">{r.warehouseName}</td>
                    <td className="px-3 py-2.5 text-left">{r.lines.length}</td>
                    <td className="px-3 py-2.5 font-semibold">{r.status}</td>
                    <td className="px-3 py-2.5 flex items-center gap-2.5">
                      {r.status === 'draft' && can('update') && canDomain('purchases.request') && (
                        <button
                          type="button"
                          onClick={() => {
                            setReqIsNew(false);
                            setReqForm({ ...r, lines: r.lines.map((l) => ({ ...l })) });
                            setReqModal(true);
                          }}
                          className="inline-flex items-center gap-1 text-slate-700 dark:text-[#c7d5cf] hover:underline cursor-pointer"
                        >
                          <Pencil className="w-3.5 h-3.5" />
                          تعديل
                        </button>
                      )}
                      {r.status === 'draft' && can('delete') && canDomain('purchases.request') && (
                        <button
                          type="button"
                          onClick={() =>
                            setPendingDelete({
                              collectionName: 'purchase_requests',
                              docId: r.id,
                              label: r.requestNo,
                            })
                          }
                          className="inline-flex items-center gap-1 text-rose-700 dark:text-rose-400 hover:underline cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          حذف
                        </button>
                      )}
                      {r.status === 'draft' && canDomain('purchases.order_approve') && (
                        <button
                          type="button"
                          onClick={async () => {
                            await transitionPurchaseRequest(r.id, 'approved');
                            notify('success', 'تم اعتماد طلب الشراء.');
                          }}
                          className="text-teal-700 dark:text-emerald-400 hover:underline cursor-pointer"
                        >
                          اعتماد الطلب
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <PaginationControls
            page={reqPag.page}
            pageSize={reqPag.pageSize}
            totalItems={reqPag.totalItems}
            totalPages={reqPag.totalPages}
            onPageChange={reqPag.setPage}
            onPageSizeChange={reqPag.setPageSize}
          />
        </div>
      )}

      {/* Purchase Orders Table */}
      {tab === 'orders' && (
        <div className="bg-paper border border-slate-200 dark:border-[#263934] rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-right tabular-nums">
              <thead className="bg-slate-50 dark:bg-[#192723] border-b border-slate-200 dark:border-[#263934]">
                <tr>
                  <th className="px-3 py-3">رقم الأمر</th>
                  <th className="px-3 py-3">التاريخ</th>
                  <th className="px-3 py-3">المورد</th>
                  <th className="px-3 py-3">المستودع</th>
                  <th className="px-3 py-3 text-left">الصافي</th>
                  <th className="px-3 py-3">الحالة</th>
                  <th className="px-3 py-3">إجراءات</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-[#22342f]">
                {poPag.paginatedItems.map((o) => (
                  <tr key={o.id}>
                    <td className="px-3 py-2.5 font-mono font-semibold">{o.orderNo}</td>
                    <td className="px-3 py-2.5">{formatDateSlash(o.date)}</td>
                    <td className="px-3 py-2.5 font-medium">{o.supplierName}</td>
                    <td className="px-3 py-2.5">{o.warehouseName}</td>
                    <td className="px-3 py-2.5 text-left font-bold">
                      {formatNum(o.netTotal)} {o.currencyCode}
                    </td>
                    <td className="px-3 py-2.5 font-semibold">{o.status}</td>
                    <td className="px-3 py-2.5 flex items-center gap-2.5">
                      {o.status === 'draft' && can('update') && canDomain('purchases.order') && (
                        <button
                          type="button"
                          onClick={() => {
                            setPoIsNew(false);
                            setPoForm({ ...o, lines: o.lines.map((l) => ({ ...l })) });
                            setPoModal(true);
                          }}
                          className="inline-flex items-center gap-1 text-slate-700 dark:text-[#c7d5cf] hover:underline cursor-pointer"
                        >
                          <Pencil className="w-3.5 h-3.5" />
                          تعديل
                        </button>
                      )}
                      {o.status === 'draft' && can('delete') && canDomain('purchases.order') && (
                        <button
                          type="button"
                          onClick={() =>
                            setPendingDelete({
                              collectionName: 'purchase_orders',
                              docId: o.id,
                              label: o.orderNo,
                            })
                          }
                          className="inline-flex items-center gap-1 text-rose-700 dark:text-rose-400 hover:underline cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          حذف
                        </button>
                      )}
                      {o.status === 'draft' && canDomain('purchases.order_approve') && (
                        <button
                          type="button"
                          onClick={async () => {
                            await approvePurchaseOrder(o.id);
                            notify('success', 'تم اعتماد أمر الشراء.');
                          }}
                          className="text-teal-700 dark:text-emerald-400 hover:underline cursor-pointer"
                        >
                          اعتماد
                        </button>
                      )}
                      {(o.status === 'approved' || o.status === 'partially_received') &&
                        canDomain('purchases.receipt') && (
                          <button
                            type="button"
                            onClick={async () => {
                              const num = await generateNextSequenceNumber('goods_receipt', 'GRN', activeOrgId || ORG_ID).catch(
                                () => `GRN-${Date.now().toString().slice(-4)}`
                              );
                              setGrnIsNew(true);
                              setGrnForm({
                                id: generateId('grn'),
                                orgId: activeOrgId || ORG_ID,
                                branchId: activeBranchId || undefined,
                                receiptNo: num,
                                date: new Date().toISOString().slice(0, 10),
                                supplierId: o.supplierId,
                                supplierName: o.supplierName,
                                warehouseId: o.warehouseId,
                                warehouseName: o.warehouseName,
                                purchaseOrderId: o.id,
                                purchaseOrderNo: o.orderNo,
                                currencyCode: o.currencyCode,
                                exchangeRate: o.exchangeRate,
                                totalAmount: o.netTotal,
                                status: 'draft',
                                isPosted: false,
                                notes: `استلام مرتبط بأمر الشراء ${o.orderNo}`,
                                lines: o.lines.map((l) => ({ ...l, id: generateId('grnl') })),
                                createdBy: userProfile?.uid || '',
                              });
                              setGrnModal(true);
                            }}
                            className="text-amber-700 dark:text-amber-400 hover:underline cursor-pointer"
                          >
                            تحويل لاستلام GRN
                          </button>
                        )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <PaginationControls
            page={poPag.page}
            pageSize={poPag.pageSize}
            totalItems={poPag.totalItems}
            totalPages={poPag.totalPages}
            onPageChange={poPag.setPage}
            onPageSizeChange={poPag.setPageSize}
          />
        </div>
      )}

      {/* Goods Receipts Table */}
      {tab === 'receipts' && (
        <div className="bg-paper border border-slate-200 dark:border-[#263934] rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-right tabular-nums">
              <thead className="bg-slate-50 dark:bg-[#192723] border-b border-slate-200 dark:border-[#263934]">
                <tr>
                  <th className="px-3 py-3">رقم الاستلام</th>
                  <th className="px-3 py-3">التاريخ</th>
                  <th className="px-3 py-3">المورد</th>
                  <th className="px-3 py-3">المستودع</th>
                  <th className="px-3 py-3">أمر الشراء</th>
                  <th className="px-3 py-3 text-left">القيمة</th>
                  <th className="px-3 py-3">الحالة</th>
                  <th className="px-3 py-3">إجراءات</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-[#22342f]">
                {grnPag.paginatedItems.map((g) => (
                  <tr key={g.id}>
                    <td className="px-3 py-2.5 font-mono font-semibold">{g.receiptNo}</td>
                    <td className="px-3 py-2.5">{formatDateSlash(g.date)}</td>
                    <td className="px-3 py-2.5 font-medium">{g.supplierName}</td>
                    <td className="px-3 py-2.5">{g.warehouseName}</td>
                    <td className="px-3 py-2.5 font-mono">{g.purchaseOrderNo || '—'}</td>
                    <td className="px-3 py-2.5 text-left font-bold">
                      {showCosts ? `${formatNum(g.totalAmount)} ${g.currencyCode}` : '—'}
                    </td>
                    <td className="px-3 py-2.5 font-semibold">{g.isPosted ? 'مرحّل' : 'مسودة'}</td>
                    <td className="px-3 py-2.5 flex items-center gap-2.5">
                      {!g.isPosted && g.status === 'draft' && can('update') && canDomain('purchases.receipt') && (
                        <button
                          type="button"
                          onClick={() => {
                            setGrnIsNew(false);
                            setGrnForm({ ...g, lines: g.lines.map((l) => ({ ...l })) });
                            setGrnModal(true);
                          }}
                          className="inline-flex items-center gap-1 text-slate-700 dark:text-[#c7d5cf] hover:underline cursor-pointer"
                        >
                          <Pencil className="w-3.5 h-3.5" />
                          تعديل
                        </button>
                      )}
                      {!g.isPosted && g.status === 'draft' && can('delete') && canDomain('purchases.receipt') && (
                        <button
                          type="button"
                          onClick={() =>
                            setPendingDelete({
                              collectionName: 'goods_receipts',
                              docId: g.id,
                              label: g.receiptNo,
                            })
                          }
                          className="inline-flex items-center gap-1 text-rose-700 dark:text-rose-400 hover:underline cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          حذف
                        </button>
                      )}
                      {!g.isPosted && canDomain('purchases.receipt') && (
                        <button
                          type="button"
                          onClick={async () => {
                            try {
                              await postGoodsReceipt(g.id);
                              notify('success', 'تم ترحيل إذن الاستلام المخزني وإثبات قيد GRNI.');
                            } catch (err) {
                              notify('error', err instanceof Error ? err.message : 'تعذر ترحيل الاستلام.');
                            }
                          }}
                          className="text-teal-700 dark:text-emerald-400 hover:underline cursor-pointer"
                        >
                          ترحيل للمخزون
                        </button>
                      )}
                      {g.isPosted && canDomain('purchases.invoice') && (
                        <button
                          type="button"
                          onClick={async () => {
                            const num = await generateNextSequenceNumber('purchase_invoice', 'PINV', activeOrgId || ORG_ID).catch(
                              () => `PINV-${Date.now().toString().slice(-4)}`
                            );
                            setInvIsNew(true);
                            setInvForm({
                              id: generateId('pinv'),
                              orgId: activeOrgId || ORG_ID,
                              branchId: activeBranchId || undefined,
                              invoiceNo: num,
                              supplierInvoiceNo: g.deliveryNoteNo || `SUP-${Date.now().toString().slice(-4)}`,
                              date: new Date().toISOString().slice(0, 10),
                              supplierId: g.supplierId,
                              supplierName: g.supplierName,
                              warehouseId: g.warehouseId,
                              warehouseName: g.warehouseName,
                              purchaseOrderId: g.purchaseOrderId,
                              goodsReceiptId: g.id,
                              goodsReceiptNo: g.receiptNo,
                              paymentType: 'آجل',
                              cashboxId: cashboxes[0]?.id || '',
                              currencyCode: g.currencyCode,
                              exchangeRate: g.exchangeRate,
                              subtotal: g.totalAmount,
                              discountTotal: 0,
                              taxTotal: 0,
                              additionalExpensesTotal: 0,
                              expenseAllocationMethod: 'value',
                              netTotal: g.totalAmount,
                              paidAmount: 0,
                              remainingAmount: g.totalAmount,
                              idempotencyKey: `pinv_${Date.now()}`,
                              status: 'draft',
                              isPosted: false,
                              notes: `فوترة إذن الاستلام ${g.receiptNo}`,
                              lines: g.lines.map((l) => ({ ...l, id: generateId('pil') })),
                              additionalExpenses: [],
                              createdBy: userProfile?.uid || '',
                            });
                            setTab('invoices');
                            setInvModal(true);
                          }}
                          className="text-amber-700 dark:text-amber-400 hover:underline cursor-pointer"
                        >
                          إصدار فاتورة شراء
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <PaginationControls
            page={grnPag.page}
            pageSize={grnPag.pageSize}
            totalItems={grnPag.totalItems}
            totalPages={grnPag.totalPages}
            onPageChange={grnPag.setPage}
            onPageSizeChange={grnPag.setPageSize}
          />
        </div>
      )}

      {/* Purchase Invoices Table */}
      {tab === 'invoices' && (
        <div className="bg-paper border border-slate-200 dark:border-[#263934] rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-right tabular-nums">
              <thead className="bg-slate-50 dark:bg-[#192723] border-b border-slate-200 dark:border-[#263934]">
                <tr>
                  <th className="px-3 py-3">رقم الفاتورة</th>
                  <th className="px-3 py-3">مرجع المورد</th>
                  <th className="px-3 py-3">التاريخ</th>
                  <th className="px-3 py-3">المورد</th>
                  <th className="px-3 py-3">المستودع</th>
                  <th className="px-3 py-3">الدفع</th>
                  <th className="px-3 py-3 text-left">مصاريف مضافة</th>
                  <th className="px-3 py-3 text-left">الصافي</th>
                  <th className="px-3 py-3 text-left">المتبقي</th>
                  <th className="px-3 py-3">الحالة</th>
                  <th className="px-3 py-3">إجراءات</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-[#22342f]">
                {invPag.paginatedItems.map((inv) => (
                  <tr key={inv.id} className="hover:bg-slate-50/70 dark:hover:bg-[#192723]">
                    <td className="px-3 py-2.5 font-mono font-semibold">{inv.invoiceNo}</td>
                    <td className="px-3 py-2.5 font-mono text-slate-600 dark:text-[#a8bcb4]">
                      {inv.supplierInvoiceNo || '—'}
                    </td>
                    <td className="px-3 py-2.5">{formatDateSlash(inv.date)}</td>
                    <td className="px-3 py-2.5 font-medium">{inv.supplierName}</td>
                    <td className="px-3 py-2.5">{inv.warehouseName}</td>
                    <td className="px-3 py-2.5">{inv.paymentType}</td>
                    <td className="px-3 py-2.5 text-left">{formatNum(inv.additionalExpensesTotal)}</td>
                    <td className="px-3 py-2.5 text-left font-bold">
                      {formatNum(inv.netTotal)} {inv.currencyCode}
                    </td>
                    <td className="px-3 py-2.5 text-left text-amber-700 dark:text-amber-400 font-semibold">
                      {formatNum(inv.remainingAmount)}
                    </td>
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
                      {!inv.isPosted && inv.status === 'draft' && can('update') && canDomain('purchases.invoice') && (
                        <button
                          type="button"
                          onClick={() => {
                            setInvIsNew(false);
                            setInvForm({
                              ...inv,
                              lines: inv.lines.map((l) => ({ ...l })),
                              additionalExpenses: (inv.additionalExpenses || []).map((ex) => ({ ...ex })),
                            });
                            setInvModal(true);
                          }}
                          className="inline-flex items-center gap-1 text-slate-700 dark:text-[#c7d5cf] hover:underline cursor-pointer"
                          title="تعديل مسودة الفاتورة"
                        >
                          <Pencil className="w-3.5 h-3.5" />
                          تعديل
                        </button>
                      )}
                      {!inv.isPosted && inv.status === 'draft' && can('delete') && canDomain('purchases.invoice') && (
                        <button
                          type="button"
                          onClick={() =>
                            setPendingDelete({
                              collectionName: 'purchase_invoices',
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
                      {!inv.isPosted && inv.status !== 'reversed' && canDomain('purchases.post') && (
                        <button
                          type="button"
                          onClick={async () => {
                            try {
                              await postPurchaseInvoice(inv.id);
                              notify('success', 'تم ترحيل فاتورة المشتريات وإثبات المخزون والقيد المحاسبي.');
                            } catch (err) {
                              notify('error', err instanceof Error ? err.message : 'تعذر ترحيل فاتورة الشراء.');
                            }
                          }}
                          className="inline-flex items-center gap-1 text-teal-700 dark:text-emerald-400 hover:underline cursor-pointer"
                        >
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          ترحيل
                        </button>
                      )}
                      {inv.isPosted && inv.status === 'posted' && canDomain('purchases.reverse') && (
                        <button
                          type="button"
                          onClick={async () => {
                            try {
                              await reversePurchaseInvoice(inv.id, 'عكس من شاشة فواتير المشتريات');
                              notify('success', 'تم عكس فاتورة المشتريات وإلغاء أثرها المخزني والمالي.');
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
                    <td colSpan={11} className="px-4 py-8 text-center text-slate-500">
                      لا توجد فواتير مشتريات تجارية مسجلة.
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

      {/* Returns & Notes Tables */}
      {tab === 'returns' && (
        <div className="bg-paper border border-slate-200 dark:border-[#263934] rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-right tabular-nums">
              <thead className="bg-slate-50 dark:bg-[#192723] border-b border-slate-200 dark:border-[#263934]">
                <tr>
                  <th className="px-3 py-3">رقم المرتجع</th>
                  <th className="px-3 py-3">التاريخ</th>
                  <th className="px-3 py-3">المورد</th>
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
                    <td className="px-3 py-2.5">{r.supplierName}</td>
                    <td className="px-3 py-2.5">{r.warehouseName}</td>
                    <td className="px-3 py-2.5">
                      {r.settlementMode === 'cash_refund' ? 'استرداد نقدي' : 'تخفيض حساب المورد'}
                    </td>
                    <td className="px-3 py-2.5 text-left font-bold">{formatNum(r.netTotal)}</td>
                    <td className="px-3 py-2.5 font-semibold">{r.isPosted ? 'مرحّل' : 'مسودة'}</td>
                    <td className="px-3 py-2.5 flex items-center gap-2.5">
                      {!r.isPosted && r.status === 'draft' && can('update') && canDomain('purchases.return') && (
                        <button
                          type="button"
                          onClick={() => {
                            setRetIsNew(false);
                            setRetForm({ ...r, lines: r.lines.map((l) => ({ ...l })) });
                            setRetModal(true);
                          }}
                          className="inline-flex items-center gap-1 text-slate-700 dark:text-[#c7d5cf] hover:underline cursor-pointer"
                        >
                          <Pencil className="w-3.5 h-3.5" />
                          تعديل
                        </button>
                      )}
                      {!r.isPosted && r.status === 'draft' && can('delete') && canDomain('purchases.return') && (
                        <button
                          type="button"
                          onClick={() =>
                            setPendingDelete({
                              collectionName: 'purchase_returns',
                              docId: r.id,
                              label: r.returnNo,
                            })
                          }
                          className="inline-flex items-center gap-1 text-rose-700 dark:text-rose-400 hover:underline cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          حذف
                        </button>
                      )}
                      {!r.isPosted && canDomain('purchases.return') && (
                        <button
                          type="button"
                          onClick={async () => {
                            try {
                              await postPurchaseReturn(r.id);
                              notify('success', 'تم ترحيل مرتجع المشتريات.');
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

      {tab === 'notes' && (
        <div className="bg-paper border border-slate-200 dark:border-[#263934] rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-right tabular-nums">
              <thead className="bg-slate-50 dark:bg-[#192723] border-b border-slate-200 dark:border-[#263934]">
                <tr>
                  <th className="px-3 py-3">رقم الإشعار</th>
                  <th className="px-3 py-3">التاريخ</th>
                  <th className="px-3 py-3">النوع</th>
                  <th className="px-3 py-3">المورد</th>
                  <th className="px-3 py-3">السبب</th>
                  <th className="px-3 py-3 text-left">المبلغ</th>
                  <th className="px-3 py-3">الحالة</th>
                  <th className="px-3 py-3">إجراءات</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-[#22342f]">
                {notePag.paginatedItems.map((n) => (
                  <tr key={n.id}>
                    <td className="px-3 py-2.5 font-mono font-semibold">{n.noteNo}</td>
                    <td className="px-3 py-2.5">{formatDateSlash(n.date)}</td>
                    <td className="px-3 py-2.5 font-semibold">
                      {n.noteType === 'debit' ? 'إشعار مدين (خصم للمورد)' : 'إشعار دائن (إضافة للمورد)'}
                    </td>
                    <td className="px-3 py-2.5">{n.supplierName}</td>
                    <td className="px-3 py-2.5">{n.reason}</td>
                    <td className="px-3 py-2.5 text-left font-bold">
                      {formatNum(n.amount)} {n.currencyCode}
                    </td>
                    <td className="px-3 py-2.5 font-semibold">{n.isPosted ? 'مرحّل' : 'مسودة'}</td>
                    <td className="px-3 py-2.5 flex items-center gap-2.5">
                      {!n.isPosted && n.status === 'draft' && can('update') && canDomain('purchases.return') && (
                        <button
                          type="button"
                          onClick={() => {
                            setNoteIsNew(false);
                            setNoteForm({ ...n });
                            setNoteModal(true);
                          }}
                          className="inline-flex items-center gap-1 text-slate-700 dark:text-[#c7d5cf] hover:underline cursor-pointer"
                        >
                          <Pencil className="w-3.5 h-3.5" />
                          تعديل
                        </button>
                      )}
                      {!n.isPosted && n.status === 'draft' && can('delete') && canDomain('purchases.return') && (
                        <button
                          type="button"
                          onClick={() =>
                            setPendingDelete({
                              collectionName: 'supplier_notes',
                              docId: n.id,
                              label: n.noteNo,
                            })
                          }
                          className="inline-flex items-center gap-1 text-rose-700 dark:text-rose-400 hover:underline cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          حذف
                        </button>
                      )}
                      {!n.isPosted && canDomain('purchases.return') && (
                        <button
                          type="button"
                          onClick={async () => {
                            try {
                              await postSupplierNote(n.id);
                              notify('success', 'تم ترحيل إشعار المورد.');
                            } catch (err) {
                              notify('error', err instanceof Error ? err.message : 'تعذر ترحيل الإشعار.');
                            }
                          }}
                          className="text-teal-700 dark:text-emerald-400 hover:underline cursor-pointer"
                        >
                          ترحيل الإشعار
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <PaginationControls
            page={notePag.page}
            pageSize={notePag.pageSize}
            totalItems={notePag.totalItems}
            totalPages={notePag.totalPages}
            onPageChange={notePag.setPage}
            onPageSizeChange={notePag.setPageSize}
          />
        </div>
      )}

      {/* Purchase Request Modal */}
      {reqModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/45 flex items-center justify-center p-4">
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              try {
                await savePurchaseRequest(reqForm, reqIsNew);
                notify('success', 'تم حفظ طلب الشراء.');
                setReqModal(false);
              } catch (err) {
                notify('error', err instanceof Error ? err.message : 'تعذر حفظ طلب الشراء.');
              }
            }}
            className="bg-paper border border-slate-200 dark:border-[#263934] rounded-xl max-w-4xl w-full p-6 space-y-4 text-xs max-h-[92vh] overflow-y-auto"
          >
            <div className="flex items-center justify-between border-b pb-3 border-slate-200 dark:border-[#263934]">
              <h3 className="text-sm font-bold">طلب شراء داخلي جديد</h3>
              <button type="button" onClick={() => setReqModal(false)} className="cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="block mb-1">رقم الطلب</label>
                <input
                  type="text"
                  required
                  value={reqForm.requestNo}
                  onChange={(e) => setReqForm({ ...reqForm, requestNo: e.target.value })}
                  className="w-full px-3 py-2 bg-paper border border-slate-200 dark:border-[#263934] rounded-lg font-mono"
                />
              </div>
              <div>
                <label className="block mb-1">التاريخ</label>
                <input
                  type="date"
                  required
                  value={reqForm.date}
                  onChange={(e) => setReqForm({ ...reqForm, date: e.target.value })}
                  className="w-full px-3 py-2 bg-paper border border-slate-200 dark:border-[#263934] rounded-lg"
                />
              </div>
              <div>
                <label className="block mb-1">المستودع الطالب</label>
                <SearchableSelect
                  value={reqForm.warehouseId}
                  onChange={(val) => {
                    const wh = warehouses.find((w) => w.id === val);
                    setReqForm({ ...reqForm, warehouseId: val, warehouseName: wh?.name || '' });
                  }}
                  options={warehouses.map((w) => ({ value: w.id, label: w.name }))}
                />
              </div>
            </div>
            {renderLinesEditor(reqForm.lines, (lines) => setReqForm({ ...reqForm, lines }))}
            <div className="flex justify-end gap-2 pt-3 border-t border-slate-200 dark:border-[#263934]">
              <button type="button" onClick={() => setReqModal(false)} className="px-4 py-2 border rounded-lg cursor-pointer">
                إلغاء
              </button>
              <button type="submit" className="px-4 py-2 bg-teal-700 text-white font-semibold rounded-lg cursor-pointer">
                حفظ الطلب
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Purchase Order Modal */}
      {poModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/45 flex items-center justify-center p-4">
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              try {
                await savePurchaseOrder(poForm, poIsNew);
                notify('success', 'تم حفظ أمر الشراء.');
                setPoModal(false);
              } catch (err) {
                notify('error', err instanceof Error ? err.message : 'تعذر حفظ أمر الشراء.');
              }
            }}
            className="bg-paper border border-slate-200 dark:border-[#263934] rounded-xl max-w-4xl w-full p-6 space-y-4 text-xs max-h-[92vh] overflow-y-auto"
          >
            <div className="flex items-center justify-between border-b pb-3 border-slate-200 dark:border-[#263934]">
              <h3 className="text-sm font-bold">أمر شراء تجاري (PO)</h3>
              <button type="button" onClick={() => setPoModal(false)} className="cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
              <div>
                <label className="block mb-1">رقم الأمر</label>
                <input
                  type="text"
                  required
                  value={poForm.orderNo}
                  onChange={(e) => setPoForm({ ...poForm, orderNo: e.target.value })}
                  className="w-full px-3 py-2 bg-paper border border-slate-200 dark:border-[#263934] rounded-lg font-mono"
                />
              </div>
              <div>
                <label className="block mb-1">التاريخ</label>
                <input
                  type="date"
                  required
                  value={poForm.date}
                  onChange={(e) => setPoForm({ ...poForm, date: e.target.value })}
                  className="w-full px-3 py-2 bg-paper border border-slate-200 dark:border-[#263934] rounded-lg"
                />
              </div>
              <div>
                <label className="block mb-1">المورد *</label>
                <SearchableSelect
                  value={poForm.supplierId}
                  onChange={(val) => {
                    const f = farmers.find((x) => x.id === val);
                    setPoForm({ ...poForm, supplierId: val, supplierName: f?.name || '' });
                  }}
                  options={farmers.map((f) => ({ value: f.id, label: f.name }))}
                />
              </div>
              <div>
                <label className="block mb-1">المستودع المستلم *</label>
                <SearchableSelect
                  value={poForm.warehouseId}
                  onChange={(val) => {
                    const wh = warehouses.find((x) => x.id === val);
                    setPoForm({ ...poForm, warehouseId: val, warehouseName: wh?.name || '' });
                  }}
                  options={commercialWarehouses.map((w) => ({ value: w.id, label: w.name }))}
                />
              </div>
            </div>
            {renderLinesEditor(poForm.lines, (lines) => setPoForm({ ...poForm, lines }))}
            <div className="flex items-center justify-between pt-3 border-t border-slate-200 dark:border-[#263934]">
              <div className="font-bold text-sm tabular-nums">
                الإجمالي الصافي: {formatNum(poLiveTotals.netTotal)} {poForm.currencyCode}
              </div>
              <div className="flex gap-2">
                <button type="button" onClick={() => setPoModal(false)} className="px-4 py-2 border rounded-lg cursor-pointer">
                  إلغاء
                </button>
                <button type="submit" className="px-4 py-2 bg-teal-700 text-white font-semibold rounded-lg cursor-pointer">
                  حفظ أمر الشراء
                </button>
              </div>
            </div>
          </form>
        </div>
      )}

      {/* GRN Modal */}
      {grnModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/45 flex items-center justify-center p-4">
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              try {
                await saveGoodsReceipt(grnForm, grnIsNew);
                notify('success', 'تم حفظ إذن الاستلام المخزني (GRN).');
                setGrnModal(false);
              } catch (err) {
                notify('error', err instanceof Error ? err.message : 'تعذر حفظ إذن الاستلام.');
              }
            }}
            className="bg-paper border border-slate-200 dark:border-[#263934] rounded-xl max-w-4xl w-full p-6 space-y-4 text-xs max-h-[92vh] overflow-y-auto"
          >
            <div className="flex items-center justify-between border-b pb-3 border-slate-200 dark:border-[#263934]">
              <h3 className="text-sm font-bold">إذن استلام مخزني للبضائع المشتراة (GRN)</h3>
              <button type="button" onClick={() => setGrnModal(false)} className="cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
              <div>
                <label className="block mb-1">رقم الاستلام</label>
                <input
                  type="text"
                  required
                  value={grnForm.receiptNo}
                  onChange={(e) => setGrnForm({ ...grnForm, receiptNo: e.target.value })}
                  className="w-full px-3 py-2 bg-paper border border-slate-200 dark:border-[#263934] rounded-lg font-mono"
                />
              </div>
              <div>
                <label className="block mb-1">التاريخ</label>
                <input
                  type="date"
                  required
                  value={grnForm.date}
                  onChange={(e) => setGrnForm({ ...grnForm, date: e.target.value })}
                  className="w-full px-3 py-2 bg-paper border border-slate-200 dark:border-[#263934] rounded-lg"
                />
              </div>
              <div>
                <label className="block mb-1">المورد *</label>
                <SearchableSelect
                  value={grnForm.supplierId}
                  onChange={(val) => {
                    const f = farmers.find((x) => x.id === val);
                    setGrnForm({ ...grnForm, supplierId: val, supplierName: f?.name || '' });
                  }}
                  options={farmers.map((f) => ({ value: f.id, label: f.name }))}
                />
              </div>
              <div>
                <label className="block mb-1">المستودع *</label>
                <SearchableSelect
                  value={grnForm.warehouseId}
                  onChange={(val) => {
                    const wh = warehouses.find((x) => x.id === val);
                    setGrnForm({ ...grnForm, warehouseId: val, warehouseName: wh?.name || '' });
                  }}
                  options={commercialWarehouses.map((w) => ({ value: w.id, label: w.name }))}
                />
              </div>
            </div>
            {renderLinesEditor(grnForm.lines, (lines) => setGrnForm({ ...grnForm, lines }), { showBatch: true })}
            <div className="flex justify-end gap-2 pt-3 border-t border-slate-200 dark:border-[#263934]">
              <button type="button" onClick={() => setGrnModal(false)} className="px-4 py-2 border rounded-lg cursor-pointer">
                إلغاء
              </button>
              <button type="submit" className="px-4 py-2 bg-teal-700 text-white font-semibold rounded-lg cursor-pointer">
                حفظ الاستلام كمسودة
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Purchase Invoice Modal with Landed Expense Allocation */}
      {invModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/45 flex items-center justify-center p-4">
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              try {
                const payload: PurchaseInvoice = {
                  ...invForm,
                  lines: invLiveTotals.lines,
                  subtotal: invLiveTotals.subtotal,
                  discountTotal: invLiveTotals.discountTotal,
                  taxTotal: invLiveTotals.taxTotal,
                  additionalExpensesTotal: invLiveTotals.additionalExpensesTotal,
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
                };
                const { savedOffline } = await saveWithOfflineFallback({
                  onlineAction: () => savePurchaseInvoice(payload, invIsNew),
                  offlineDraft: {
                    idempotencyKey: payload.idempotencyKey || `pinv_${payload.id}`,
                    orgId: activeOrgId || ORG_ID,
                    entityType: 'purchase_invoice',
                    title: `فاتورة مشتريات ${payload.invoiceNo} - ${payload.supplierName}`,
                    payload,
                    isNew: invIsNew,
                    createdAt: new Date().toISOString(),
                    syncStatus: 'pending',
                  },
                });
                notify(
                  savedOffline ? 'info' : 'success',
                  savedOffline
                    ? 'تم حفظ فاتورة المشتريات في مسودات المزامنة المحلية.'
                    : 'تم حفظ فاتورة المشتريات بنجاح.'
                );
                setInvModal(false);
              } catch (err) {
                notify('error', err instanceof Error ? err.message : 'تعذر حفظ فاتورة المشتريات.');
              }
            }}
            className="bg-paper border border-slate-200 dark:border-[#263934] rounded-xl max-w-5xl w-full p-6 space-y-4 text-xs max-h-[94vh] overflow-y-auto"
          >
            <div className="flex items-center justify-between border-b pb-3 border-slate-200 dark:border-[#263934]">
              <h3 className="text-sm font-bold">فاتورة المشتريات التجارية وتحميل المصروفات</h3>
              <button type="button" onClick={() => setInvModal(false)} className="cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
              <div>
                <label className="block mb-1">رقم الفاتورة الداخلي *</label>
                <input
                  type="text"
                  required
                  value={invForm.invoiceNo}
                  onChange={(e) => setInvForm({ ...invForm, invoiceNo: e.target.value })}
                  className="w-full px-3 py-2 bg-paper border border-slate-200 dark:border-[#263934] rounded-lg font-mono"
                />
              </div>
              <div>
                <label className="block mb-1">رقم فاتورة المورد *</label>
                <input
                  type="text"
                  required
                  value={invForm.supplierInvoiceNo}
                  onChange={(e) => setInvForm({ ...invForm, supplierInvoiceNo: e.target.value })}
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
                <label className="block mb-1">ربط بإذن استلام (GRN)</label>
                <SearchableSelect
                  value={invForm.goodsReceiptId || ''}
                  onChange={(val) => {
                    const g = goodsReceipts.find((x) => x.id === val);
                    if (!g) {
                      setInvForm({ ...invForm, goodsReceiptId: undefined, goodsReceiptNo: undefined });
                      return;
                    }
                    setInvForm({
                      ...invForm,
                      goodsReceiptId: g.id,
                      goodsReceiptNo: g.receiptNo,
                      supplierId: g.supplierId,
                      supplierName: g.supplierName,
                      warehouseId: g.warehouseId,
                      warehouseName: g.warehouseName,
                      lines: g.lines.map((l) => ({ ...l, id: generateId('pil') })),
                    });
                  }}
                  options={[
                    { value: '', label: 'شراء مباشر بدون GRN مسبق' },
                    ...goodsReceipts
                      .filter((g) => g.isPosted)
                      .map((g) => ({ value: g.id, label: `${g.receiptNo} — ${g.supplierName}` })),
                  ]}
                />
              </div>
              <div>
                <label className="block mb-1">المورد *</label>
                <SearchableSelect
                  value={invForm.supplierId}
                  onChange={(val) => {
                    const f = farmers.find((x) => x.id === val);
                    setInvForm({ ...invForm, supplierId: val, supplierName: f?.name || '' });
                  }}
                  options={farmers.map((f) => ({ value: f.id, label: f.name }))}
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
                <label className="block mb-1">طريقة الدفع</label>
                <SearchableSelect
                  value={invForm.paymentType}
                  onChange={(val) => setInvForm({ ...invForm, paymentType: val as SaleType })}
                  options={[
                    { value: 'آجل', label: 'آجل (على الحساب)' },
                    { value: 'نقد', label: 'نقداً بالكامل' },
                    { value: 'مختلط', label: 'مختلط (دفعة نقد + آجل)' },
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
            </div>

            {renderLinesEditor(invForm.lines, (lines) => setInvForm({ ...invForm, lines }), {
              showBatch: true,
              showAllocated: true,
            })}

            {/* Additional Landed Expenses */}
            <div className="border border-slate-200 dark:border-[#263934] rounded-lg p-3 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-3">
                  <span className="font-semibold">مصاريف الشراء المرسملة (نقل / جمارك / تحميل)</span>
                  <div className="w-44">
                    <SearchableSelect
                      variant="compact"
                      value={invForm.expenseAllocationMethod}
                      onChange={(val) =>
                        setInvForm({ ...invForm, expenseAllocationMethod: val as ExpenseAllocationMethod })
                      }
                      options={[
                        { value: 'value', label: 'توزيع نسبي بالقيمة' },
                        { value: 'qty', label: 'توزيع نسبي بالكمية' },
                        { value: 'manual', label: 'توزيع يدوي' },
                      ]}
                    />
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    const nextExp: PurchaseAdditionalExpense = {
                      id: generateId('exp'),
                      label: 'نقل وشحن',
                      category: 'freight',
                      amount: 0,
                      allocationMethod: invForm.expenseAllocationMethod,
                    };
                    setInvForm({
                      ...invForm,
                      additionalExpenses: [...invForm.additionalExpenses, nextExp],
                    });
                  }}
                  className="inline-flex items-center gap-1 text-teal-700 dark:text-emerald-400 font-semibold cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  إضافة مصروف
                </button>
              </div>
              {invForm.additionalExpenses.map((ex, idx) => (
                <div key={ex.id} className="grid grid-cols-1 sm:grid-cols-4 gap-2 items-center">
                  <input
                    type="text"
                    value={ex.label}
                    onChange={(e) => {
                      const next = invForm.additionalExpenses.slice();
                      next[idx] = { ...ex, label: e.target.value };
                      setInvForm({ ...invForm, additionalExpenses: next });
                    }}
                    placeholder="وصف المصروف"
                    className="px-2 py-1.5 bg-paper border border-slate-200 dark:border-[#263934] rounded"
                  />
                  <SearchableSelect
                    variant="compact"
                    value={ex.category}
                    onChange={(val) => {
                      const next = invForm.additionalExpenses.slice();
                      next[idx] = { ...ex, category: val as PurchaseAdditionalExpense['category'] };
                      setInvForm({ ...invForm, additionalExpenses: next });
                    }}
                    options={[
                      { value: 'freight', label: 'نقل وشحن' },
                      { value: 'customs', label: 'جمارك وتخليص' },
                      { value: 'loading', label: 'تحميل وتفريغ' },
                      { value: 'insurance', label: 'تأمين' },
                      { value: 'other', label: 'أخرى' },
                    ]}
                  />
                  <input
                    type="number"
                    min={0}
                    step="any"
                    value={ex.amount}
                    onChange={(e) => {
                      const next = invForm.additionalExpenses.slice();
                      next[idx] = { ...ex, amount: Number(e.target.value) };
                      setInvForm({ ...invForm, additionalExpenses: next });
                    }}
                    className="px-2 py-1.5 bg-paper border border-slate-200 dark:border-[#263934] rounded tabular-nums"
                  />
                  <button
                    type="button"
                    onClick={() =>
                      setInvForm({
                        ...invForm,
                        additionalExpenses: invForm.additionalExpenses.filter((_, i) => i !== idx),
                      })
                    }
                    className="text-rose-600 text-right cursor-pointer"
                  >
                    حذف المصروف
                  </button>
                </div>
              ))}
            </div>

            <div className="bg-slate-50 dark:bg-[#192723] border border-slate-200 dark:border-[#263934] rounded-lg p-3 flex flex-wrap items-center justify-between gap-4">
              <div className="flex flex-wrap items-center gap-5 tabular-nums">
                <span>البضاعة: {formatNum(invLiveTotals.goodsNetTotal)}</span>
                <span>مصاريف مرسملة: {formatNum(invLiveTotals.additionalExpensesTotal)}</span>
                <span className="font-bold text-sm text-teal-700 dark:text-emerald-400">
                  الإجمالي النهائي: {formatNum(invLiveTotals.netTotal)} {invForm.currencyCode}
                </span>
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
                حفظ فاتورة الشراء
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Return Modal */}
      {retModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/45 flex items-center justify-center p-4">
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              try {
                await savePurchaseReturn(retForm, retIsNew);
                notify('success', 'تم حفظ مرتجع المشتريات.');
                setRetModal(false);
              } catch (err) {
                notify('error', err instanceof Error ? err.message : 'تعذر حفظ المرتجع.');
              }
            }}
            className="bg-paper border border-slate-200 dark:border-[#263934] rounded-xl max-w-4xl w-full p-6 space-y-4 text-xs max-h-[92vh] overflow-y-auto"
          >
            <div className="flex items-center justify-between border-b pb-3 border-slate-200 dark:border-[#263934]">
              <h3 className="text-sm font-bold">مرتجع مشتريات لمورد</h3>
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
                <label className="block mb-1">المورد *</label>
                <SearchableSelect
                  value={retForm.supplierId}
                  onChange={(val) => {
                    const f = farmers.find((x) => x.id === val);
                    setRetForm({ ...retForm, supplierId: val, supplierName: f?.name || '' });
                  }}
                  options={farmers.map((f) => ({ value: f.id, label: f.name }))}
                />
              </div>
              <div>
                <label className="block mb-1">المستودع *</label>
                <SearchableSelect
                  value={retForm.warehouseId}
                  onChange={(val) => {
                    const wh = warehouses.find((x) => x.id === val);
                    setRetForm({ ...retForm, warehouseId: val, warehouseName: wh?.name || '' });
                  }}
                  options={commercialWarehouses.map((w) => ({ value: w.id, label: w.name }))}
                />
              </div>
              <div>
                <label className="block mb-1">طريقة التسوية</label>
                <SearchableSelect
                  value={retForm.settlementMode}
                  onChange={(val) =>
                    setRetForm({ ...retForm, settlementMode: val as 'reduce_ap' | 'cash_refund' })
                  }
                  options={[
                    { value: 'reduce_ap', label: 'تخفيض حساب المورد' },
                    { value: 'cash_refund', label: 'استرداد نقدي للصندوق' },
                  ]}
                />
              </div>
            </div>
            {renderLinesEditor(retForm.lines, (lines) => setRetForm({ ...retForm, lines }))}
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

      {/* Supplier Note Modal */}
      {noteModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/45 flex items-center justify-center p-4">
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              try {
                await saveSupplierNote(noteForm, noteIsNew);
                notify('success', 'تم حفظ إشعار المورد.');
                setNoteModal(false);
              } catch (err) {
                notify('error', err instanceof Error ? err.message : 'تعذر حفظ الإشعار.');
              }
            }}
            className="bg-paper border border-slate-200 dark:border-[#263934] rounded-xl max-w-lg w-full p-6 space-y-4 text-xs"
          >
            <div className="flex items-center justify-between border-b pb-3 border-slate-200 dark:border-[#263934]">
              <h3 className="text-sm font-bold">إشعار دائن / مدين للمورد</h3>
              <button type="button" onClick={() => setNoteModal(false)} className="cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block mb-1">رقم الإشعار</label>
                <input
                  type="text"
                  required
                  value={noteForm.noteNo}
                  onChange={(e) => setNoteForm({ ...noteForm, noteNo: e.target.value })}
                  className="w-full px-3 py-2 bg-paper border border-slate-200 dark:border-[#263934] rounded-lg font-mono"
                />
              </div>
              <div>
                <label className="block mb-1">النوع</label>
                <SearchableSelect
                  value={noteForm.noteType}
                  onChange={(val) => setNoteForm({ ...noteForm, noteType: val as 'debit' | 'credit' })}
                  options={[
                    { value: 'debit', label: 'إشعار مدين (تخفيض استحقاق المورد)' },
                    { value: 'credit', label: 'إشعار دائن (زيادة استحقاق المورد)' },
                  ]}
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block mb-1">المورد *</label>
                <SearchableSelect
                  value={noteForm.supplierId}
                  onChange={(val) => {
                    const f = farmers.find((x) => x.id === val);
                    setNoteForm({ ...noteForm, supplierId: val, supplierName: f?.name || '' });
                  }}
                  options={farmers.map((f) => ({ value: f.id, label: f.name }))}
                />
              </div>
              <div>
                <label className="block mb-1">المبلغ *</label>
                <input
                  type="number"
                  min={0.01}
                  step="any"
                  value={noteForm.amount}
                  onChange={(e) => setNoteForm({ ...noteForm, amount: Number(e.target.value) })}
                  className="w-full px-3 py-2 bg-paper border border-slate-200 dark:border-[#263934] rounded-lg tabular-nums"
                />
              </div>
              <div>
                <label className="block mb-1">الحساب المقابل</label>
                <SearchableSelect
                  value={noteForm.accountId || ''}
                  onChange={(val) => setNoteForm({ ...noteForm, accountId: val })}
                  options={[
                    { value: '', label: 'حساب فروقات المخزون والتسويات الافتراضي' },
                    ...chartAccounts
                      .filter((a) => !a.isGroup)
                      .map((a) => ({ value: a.id, label: `${a.code} — ${a.name}` })),
                  ]}
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block mb-1">السبب *</label>
                <input
                  type="text"
                  required
                  value={noteForm.reason}
                  onChange={(e) => setNoteForm({ ...noteForm, reason: e.target.value })}
                  className="w-full px-3 py-2 bg-paper border border-slate-200 dark:border-[#263934] rounded-lg"
                />
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-3 border-t border-slate-200 dark:border-[#263934]">
              <button type="button" onClick={() => setNoteModal(false)} className="px-4 py-2 border rounded-lg cursor-pointer">
                إلغاء
              </button>
              <button type="submit" className="px-4 py-2 bg-teal-700 text-white font-semibold rounded-lg cursor-pointer">
                حفظ الإشعار
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Printable Purchase Invoice Modal */}
      {printInv && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="bg-white text-slate-900 rounded-xl max-w-3xl w-full p-6 space-y-4 text-xs max-h-[92vh] overflow-y-auto">
            <div className="no-print flex items-center justify-between border-b pb-3">
              <span className="font-bold text-sm">معاينة طباعة فاتورة المشتريات التجارية</span>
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
                <div>فاتورة مشتريات رقم: {printInv.invoiceNo}</div>
                <div>مرجع المورد: {printInv.supplierInvoiceNo || '—'}</div>
              </div>
              <div className="text-left">
                <div>المورد: {printInv.supplierName}</div>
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
                    <td className="border border-slate-300 px-2 py-1.5 text-left">{formatNum(l.lineTotal)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <div className="flex justify-end">
              <div className="w-64 space-y-1 tabular-nums">
                <div className="flex justify-between"><span>مجموع البضاعة:</span><span>{formatNum(printInv.subtotal)}</span></div>
                <div className="flex justify-between"><span>الخصومات:</span><span>{formatNum(printInv.discountTotal)}</span></div>
                <div className="flex justify-between"><span>المصاريف المضافة:</span><span>{formatNum(printInv.additionalExpensesTotal)}</span></div>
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

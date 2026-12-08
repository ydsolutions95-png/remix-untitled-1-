import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArrowLeftRight,
  CheckCircle2,
  ClipboardCheck,
  History,
  Pencil,
  Plus,
  RefreshCw,
  Scale,
  Send,
  Trash2,
  X,
} from 'lucide-react';
import { useErp } from '../context/ErpContext';
import { ORG_ID } from '../data/seedData';
import type { CommercialDraftCollection } from '../services/erp/commercialDraftService';
import {
  dispatchStockTransfer,
  generateNextSequenceNumber,
  postInventoryAdjustment,
  postOwnershipConversion,
  postStockCount,
  receiveStockTransfer,
  saveInventoryAdjustment,
  saveOwnershipConversion,
  saveStockCount,
  saveStockTransfer,
  softDeleteCommercialDraft,
} from '../services/erpService';
import {
  InventoryAdjustment,
  InventoryAdjustmentLine,
  OwnershipConversion,
  StockCount,
  StockCountLine,
  StockOwnership,
  StockTransfer,
  StockTransferLine,
} from '../types/accounting';
import { resolveConversionFactor } from '../utils/commercialInventory';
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

type OpsTab = 'transfers' | 'counts' | 'adjustments' | 'conversions' | 'card';

const ADJ_KIND_LABELS: Record<InventoryAdjustment['adjustmentKind'], string> = {
  opening_balance: 'رصيد افتتاحي تجاري',
  surplus: 'فائض مخزني (زيادة)',
  shortage: 'عجز مخزني (نقص)',
  damage: 'تلف مخزني',
  expiry: 'منتهي الصلاحية',
};

export const InventoryOperationsWorkspace: React.FC = () => {
  const {
    warehouses,
    produceItems,
    measureUnits,
    productUnitConversions,
    farmers,
    consignments,
    cashboxes,
    currencies,
    stockTransfers,
    stockCounts,
    inventoryAdjustments,
    ownershipConversions,
    inventoryMovements,
    warehouseStockPositions,
    activeOrgId,
    activeBranchId,
    activeCompany,
    systemSettings,
    userProfile,
    can,
    canDomain,
    notify,
  } = useErp();

  const [tab, setTab] = useState<OpsTab>('transfers');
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
  const permittedWarehouses = useMemo(
    () =>
      warehouses.filter(
        (w) =>
          canAccessWarehouse(userProfile ?? undefined, w.id) &&
          canAccessBranch(userProfile ?? undefined, w.branchId)
      ),
    [warehouses, userProfile]
  );
  const commercialWarehouses = useMemo(
    () => permittedWarehouses.filter((w) => w.allowCommercial),
    [permittedWarehouses]
  );

  // Stock Transfer Modal
  const [trfModal, setTrfModal] = useState(false);
  const [trfForm, setTrfForm] = useState<StockTransfer>({
    id: '',
    orgId: activeOrgId || ORG_ID,
    transferNo: '',
    date: new Date().toISOString().slice(0, 10),
    ownership: 'agency_owned',
    fromWarehouseId: '',
    fromWarehouseName: '',
    toWarehouseId: '',
    toWarehouseName: '',
    driverName: '',
    status: 'draft',
    isPosted: false,
    notes: '',
    lines: [],
    createdBy: userProfile?.uid || '',
  });

  // Stock Count Modal
  const [cntModal, setCntModal] = useState(false);
  const [cntForm, setCntForm] = useState<StockCount>({
    id: '',
    orgId: activeOrgId || ORG_ID,
    countNo: '',
    date: new Date().toISOString().slice(0, 10),
    warehouseId: '',
    warehouseName: '',
    ownership: 'agency_owned',
    scopeNote: '',
    status: 'draft',
    isPosted: false,
    notes: '',
    lines: [],
    createdBy: userProfile?.uid || '',
  });

  // Inventory Adjustment Modal
  const [adjModal, setAdjModal] = useState(false);
  const [adjForm, setAdjForm] = useState<InventoryAdjustment>({
    id: '',
    orgId: activeOrgId || ORG_ID,
    adjustmentNo: '',
    date: new Date().toISOString().slice(0, 10),
    warehouseId: '',
    warehouseName: '',
    adjustmentKind: 'opening_balance',
    ownership: 'agency_owned',
    status: 'draft',
    isPosted: false,
    notes: '',
    lines: [],
    createdBy: userProfile?.uid || '',
  });

  // Ownership Conversion Modal
  const [convModal, setConvModal] = useState(false);
  const [convForm, setConvForm] = useState<OwnershipConversion>({
    id: '',
    orgId: activeOrgId || ORG_ID,
    conversionNo: '',
    date: new Date().toISOString().slice(0, 10),
    warehouseId: '',
    warehouseName: '',
    consignmentId: '',
    consignmentRef: '',
    farmerId: '',
    farmerName: '',
    productId: '',
    itemName: '',
    batchNo: '',
    unit: '',
    baseUnit: '',
    conversionFactor: 1,
    qty: 1,
    baseQty: 1,
    agreedUnitPrice: 0,
    totalAmount: 0,
    currencyCode: defaultCurrency,
    exchangeRate: 1,
    paymentMode: 'credit_ap',
    cashboxId: '',
    status: 'draft',
    isPosted: false,
    notes: '',
    createdBy: userProfile?.uid || '',
  });

  const [trfIsNew, setTrfIsNew] = useState(true);
  const [cntIsNew, setCntIsNew] = useState(true);
  const [adjIsNew, setAdjIsNew] = useState(true);
  const [convIsNew, setConvIsNew] = useState(true);
  const [activeLineIdx, setActiveLineIdx] = useState<number>(0);
  const [pendingDelete, setPendingDelete] = useState<{
    collectionName: CommercialDraftCollection;
    docId: string;
    label: string;
  } | null>(null);
  const [deleteBusy, setDeleteBusy] = useState(false);

  // Item Card Filter
  const [cardItemFilter, setCardItemFilter] = useState('');
  const [cardWhFilter, setCardWhFilter] = useState('');
  const [cardOwnershipFilter, setCardOwnershipFilter] = useState<'all' | StockOwnership>('all');

  const matchOpsFilter = useCallback(
    (date: string, branchId?: string, warehouseId?: string) => {
      if (fromDate && date < fromDate) return false;
      if (toDate && date > toDate) return false;
      if (!canAccessBranch(userProfile ?? undefined, branchId)) return false;
      if (warehouseId && !canAccessWarehouse(userProfile ?? undefined, warehouseId)) return false;
      return true;
    },
    [fromDate, toDate, userProfile]
  );

  const filteredTransfers = useMemo(
    () =>
      stockTransfers.filter(
        (t) =>
          matchOpsFilter(t.date, t.branchId) &&
          (canAccessWarehouse(userProfile ?? undefined, t.fromWarehouseId) ||
            canAccessWarehouse(userProfile ?? undefined, t.toWarehouseId))
      ),
    [stockTransfers, matchOpsFilter, userProfile]
  );
  const filteredCounts = useMemo(
    () => stockCounts.filter((c) => matchOpsFilter(c.date, c.branchId, c.warehouseId)),
    [stockCounts, matchOpsFilter]
  );
  const filteredAdjustments = useMemo(
    () => inventoryAdjustments.filter((a) => matchOpsFilter(a.date, a.branchId, a.warehouseId)),
    [inventoryAdjustments, matchOpsFilter]
  );
  const filteredConversions = useMemo(
    () => ownershipConversions.filter((c) => matchOpsFilter(c.date, c.branchId, c.warehouseId)),
    [ownershipConversions, matchOpsFilter]
  );

  const cardMovements = useMemo(() => {
    return inventoryMovements
      .filter((m) => {
        if (!matchOpsFilter(m.date, m.branchId, m.warehouseId)) return false;
        if (cardItemFilter && m.productId !== cardItemFilter && m.item !== cardItemFilter) return false;
        if (cardWhFilter && m.warehouseId !== cardWhFilter && m.warehouse !== cardWhFilter) return false;
        if (cardOwnershipFilter !== 'all' && m.ownership !== cardOwnershipFilter) return false;
        return true;
      })
      .slice()
      .sort((a, b) => b.date.localeCompare(a.date) || b.id.localeCompare(a.id));
  }, [inventoryMovements, cardItemFilter, cardWhFilter, cardOwnershipFilter, matchOpsFilter]);

  const trfPag = usePagination(filteredTransfers, 20);
  const cntPag = usePagination(filteredCounts, 20);
  const adjPag = usePagination(filteredAdjustments, 20);
  const convPag = usePagination(filteredConversions, 20);
  const cardPag = usePagination(cardMovements, 25);

  const buildUnitOptionsForProduct = (productId: string) => {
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

  const handleOpsGridShortcut = useCallback(
    (action: ShortcutAction) => {
      if (action !== 'grid:add-row' && action !== 'grid:delete-row') return;
      const first = produceItems[0];
      if (trfModal) {
        if (action === 'grid:add-row' && first) {
          const newLine: StockTransferLine = {
            id: generateId('tl'),
            productId: first.id,
            itemName: first.name,
            unit: first.defaultUnit,
            baseUnit: first.defaultUnit,
            conversionFactor: 1,
            qty: 1,
            baseQty: 1,
            unitCost: first.defaultPurchasePrice || 0,
            totalCost: first.defaultPurchasePrice || 0,
            batchNo: '',
          };
          setTrfForm((prev) => ({ ...prev, lines: [...prev.lines, newLine] }));
        } else if (action === 'grid:delete-row' && trfForm.lines.length > 1) {
          const idx = Math.min(Math.max(0, activeLineIdx), trfForm.lines.length - 1);
          setTrfForm((prev) => ({ ...prev, lines: prev.lines.filter((_, i) => i !== idx) }));
        }
      } else if (cntModal) {
        if (action === 'grid:add-row' && first) {
          const newLine: StockCountLine = {
            id: generateId('cl'),
            productId: first.id,
            itemName: first.name,
            batchNo: '',
            unit: first.defaultUnit,
            baseUnit: first.defaultUnit,
            conversionFactor: 1,
            bookQty: 0,
            countedQty: 0,
            varianceQty: 0,
            unitCost: first.defaultPurchasePrice || 0,
            varianceValue: 0,
          };
          setCntForm((prev) => ({ ...prev, lines: [...prev.lines, newLine] }));
        } else if (action === 'grid:delete-row' && cntForm.lines.length > 1) {
          const idx = Math.min(Math.max(0, activeLineIdx), cntForm.lines.length - 1);
          setCntForm((prev) => ({ ...prev, lines: prev.lines.filter((_, i) => i !== idx) }));
        }
      } else if (adjModal) {
        if (action === 'grid:add-row' && first) {
          const newLine: InventoryAdjustmentLine = {
            id: generateId('al'),
            productId: first.id,
            itemName: first.name,
            batchNo: '',
            unit: first.defaultUnit,
            baseUnit: first.defaultUnit,
            conversionFactor: 1,
            qty: 1,
            baseQty: 1,
            unitCost: first.defaultPurchasePrice || 0,
            totalCost: first.defaultPurchasePrice || 0,
            reason: '',
          };
          setAdjForm((prev) => ({ ...prev, lines: [...prev.lines, newLine] }));
        } else if (action === 'grid:delete-row' && adjForm.lines.length > 1) {
          const idx = Math.min(Math.max(0, activeLineIdx), adjForm.lines.length - 1);
          setAdjForm((prev) => ({ ...prev, lines: prev.lines.filter((_, i) => i !== idx) }));
        }
      }
    },
    [
      trfModal,
      cntModal,
      adjModal,
      trfForm.lines.length,
      cntForm.lines.length,
      adjForm.lines.length,
      activeLineIdx,
      produceItems,
    ]
  );
  useShortcutAction(handleOpsGridShortcut);

  // --- Transfers ---
  const openNewTransfer = async () => {
    const num = await generateNextSequenceNumber('stock_transfer', 'TRF', activeOrgId || ORG_ID).catch(
      () => `TRF-${Date.now().toString().slice(-4)}`
    );
    const fromWh = permittedWarehouses[0] || warehouses[0];
    const toWh = permittedWarehouses[1] || warehouses[1] || warehouses[0];
    const firstItem = produceItems[0];
    setTrfIsNew(true);
    setTrfForm({
      id: generateId('trf'),
      orgId: activeOrgId || ORG_ID,
      branchId: activeBranchId || undefined,
      transferNo: num,
      date: new Date().toISOString().slice(0, 10),
      ownership: 'agency_owned',
      fromWarehouseId: fromWh?.id || '',
      fromWarehouseName: fromWh?.name || '',
      toWarehouseId: toWh?.id || '',
      toWarehouseName: toWh?.name || '',
      driverName: '',
      status: 'draft',
      isPosted: false,
      notes: '',
      lines: firstItem
        ? [
            {
              id: generateId('tl'),
              productId: firstItem.id,
              itemName: firstItem.name,
              unit: firstItem.defaultUnit,
              baseUnit: firstItem.defaultUnit,
              conversionFactor: 1,
              qty: 1,
              baseQty: 1,
              unitCost: firstItem.defaultPurchasePrice || 0,
              totalCost: firstItem.defaultPurchasePrice || 0,
              batchNo: '',
            },
          ]
        : [],
      createdBy: userProfile?.uid || '',
    });
    setTrfModal(true);
  };

  const handleSaveTransfer = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await saveStockTransfer(trfForm, trfIsNew);
      notify('success', 'تم حفظ مسودة التحويل المخزني.');
      setTrfModal(false);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'تعذر حفظ سند التحويل.');
    }
  };

  // --- Stock Count ---
  const prefillCountLines = (whId: string, ownership: StockOwnership): StockCountLine[] => {
    return warehouseStockPositions
      .filter((p) => p.warehouseId === whId && p.ownership === ownership && p.physicalAvailableQty !== 0)
      .map((p) => ({
        id: generateId('cl'),
        productId: p.productId,
        itemName: p.itemName,
        locationId: p.locationId || undefined,
        batchNo: p.batchNo,
        unit: p.baseUnit,
        baseUnit: p.baseUnit,
        conversionFactor: 1,
        bookQty: p.physicalAvailableQty,
        countedQty: p.physicalAvailableQty,
        varianceQty: 0,
        unitCost: p.avgUnitCost,
        varianceValue: 0,
      }));
  };

  const openNewCount = async () => {
    const num = await generateNextSequenceNumber('stock_count', 'CNT', activeOrgId || ORG_ID).catch(
      () => `CNT-${Date.now().toString().slice(-4)}`
    );
    const wh = permittedWarehouses[0] || warehouses[0];
    setCntIsNew(true);
    setCntForm({
      id: generateId('cnt'),
      orgId: activeOrgId || ORG_ID,
      branchId: activeBranchId || undefined,
      countNo: num,
      date: new Date().toISOString().slice(0, 10),
      warehouseId: wh?.id || '',
      warehouseName: wh?.name || '',
      ownership: 'agency_owned',
      scopeNote: 'جرد دوري للمستودع',
      status: 'draft',
      isPosted: false,
      notes: '',
      lines: wh ? prefillCountLines(wh.id, 'agency_owned') : [],
      createdBy: userProfile?.uid || '',
    });
    setCntModal(true);
  };

  const handleSaveCount = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await saveStockCount(cntForm, cntIsNew);
      notify('success', 'تم حفظ محضر الجرد الفعلي.');
      setCntModal(false);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'تعذر حفظ محضر الجرد.');
    }
  };

  // --- Adjustments ---
  const openNewAdjustment = async () => {
    const num = await generateNextSequenceNumber('inventory_adjustment', 'ADJ', activeOrgId || ORG_ID).catch(
      () => `ADJ-${Date.now().toString().slice(-4)}`
    );
    const wh = permittedWarehouses[0] || warehouses[0];
    const firstItem = produceItems[0];
    setAdjIsNew(true);
    setAdjForm({
      id: generateId('adj'),
      orgId: activeOrgId || ORG_ID,
      branchId: activeBranchId || undefined,
      adjustmentNo: num,
      date: new Date().toISOString().slice(0, 10),
      warehouseId: wh?.id || '',
      warehouseName: wh?.name || '',
      adjustmentKind: 'opening_balance',
      ownership: 'agency_owned',
      status: 'draft',
      isPosted: false,
      notes: '',
      lines: firstItem
        ? [
            {
              id: generateId('al'),
              productId: firstItem.id,
              itemName: firstItem.name,
              batchNo: `OP-${new Date().toISOString().slice(0, 10).replace(/-/g, '')}`,
              unit: firstItem.defaultUnit,
              baseUnit: firstItem.defaultUnit,
              conversionFactor: 1,
              qty: 10,
              baseQty: 10,
              unitCost: firstItem.defaultPurchasePrice || firstItem.defaultPrice || 0,
              totalCost: 10 * (firstItem.defaultPurchasePrice || firstItem.defaultPrice || 0),
              reason: '',
            },
          ]
        : [],
      createdBy: userProfile?.uid || '',
    });
    setAdjModal(true);
  };

  const handleSaveAdjustment = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await saveInventoryAdjustment(adjForm, adjIsNew);
      notify('success', 'تم حفظ مسودة التسوية المخزنية.');
      setAdjModal(false);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'تعذر حفظ التسوية.');
    }
  };

  // --- Ownership Conversion ---
  const openNewConversion = async () => {
    const num = await generateNextSequenceNumber('ownership_conversion', 'CNV', activeOrgId || ORG_ID).catch(
      () => `CNV-${Date.now().toString().slice(-4)}`
    );
    const wh = commercialWarehouses[0] || warehouses.find((w) => w.allowCommercial) || warehouses[0];
    const cons = consignments.find((c) => c.isPosted && (c.remainingCount ?? c.packageCount) > 0);
    const prod = produceItems.find((p) => p.name === cons?.item) || produceItems[0];
    setConvIsNew(true);
    setConvForm({
      id: generateId('conv'),
      orgId: activeOrgId || ORG_ID,
      branchId: activeBranchId || undefined,
      conversionNo: num,
      date: new Date().toISOString().slice(0, 10),
      warehouseId: wh?.id || '',
      warehouseName: wh?.name || '',
      consignmentId: cons?.id || '',
      consignmentRef: cons?.receiptNo || '',
      farmerId: cons?.farmerId || farmers[0]?.id || '',
      farmerName: cons?.farmerName || farmers[0]?.name || '',
      productId: prod?.id || '',
      itemName: prod?.name || '',
      batchNo: cons?.batchNo || '',
      unit: cons?.unit || prod?.defaultUnit || '',
      baseUnit: prod?.defaultUnit || '',
      conversionFactor: 1,
      qty: cons ? Math.min(cons.remainingCount ?? cons.packageCount, 5) : 1,
      baseQty: 1,
      agreedUnitPrice: prod?.defaultPurchasePrice || prod?.defaultPrice || 0,
      totalAmount: 0,
      currencyCode: defaultCurrency,
      exchangeRate: 1,
      paymentMode: 'credit_ap',
      cashboxId: cashboxes[0]?.id || '',
      status: 'draft',
      isPosted: false,
      notes: '',
      createdBy: userProfile?.uid || '',
    });
    setConvModal(true);
  };

  const handleSaveConversion = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await saveOwnershipConversion(convForm, convIsNew);
      notify('success', 'تم حفظ مستند شراء/تحويل ملكية الأمانة إلى مخزون الوكالة.');
      setConvModal(false);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'تعذر حفظ تحويل الملكية.');
    }
  };

  return (
    <div className="space-y-5">
      <div className="bg-paper border border-slate-200 dark:border-[#263934] rounded-xl p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 dark:bg-[#192723] rounded-lg">
          {[
            { id: 'transfers' as const, label: `التحويلات المخزنية (${stockTransfers.length})` },
            { id: 'counts' as const, label: `الجرد الفعلي (${stockCounts.length})` },
            { id: 'adjustments' as const, label: `التسويات والتلف (${inventoryAdjustments.length})` },
            { id: 'conversions' as const, label: `شراء أمانة لمملوك (${ownershipConversions.length})` },
            { id: 'card' as const, label: 'كارت حركة الصنف' },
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
          {tab === 'transfers' && can('create') && canDomain('inventory.transfer') && (
            <button
              type="button"
              onClick={openNewTransfer}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold bg-teal-700 text-white rounded-lg hover:bg-teal-800 cursor-pointer whitespace-nowrap shrink-0"
            >
              <ArrowLeftRight className="w-4 h-4" />
              تحويل مخزني جديد
            </button>
          )}
          {tab === 'counts' && can('create') && canDomain('inventory.count') && (
            <button
              type="button"
              onClick={openNewCount}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold bg-teal-700 text-white rounded-lg hover:bg-teal-800 cursor-pointer whitespace-nowrap shrink-0"
            >
              <ClipboardCheck className="w-4 h-4" />
              محضر جرد جديد
            </button>
          )}
          {tab === 'adjustments' && can('create') && canDomain('inventory.adjust') && (
            <button
              type="button"
              onClick={openNewAdjustment}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold bg-teal-700 text-white rounded-lg hover:bg-teal-800 cursor-pointer whitespace-nowrap shrink-0"
            >
              <Scale className="w-4 h-4" />
              تسوية / رصيد افتتاحي
            </button>
          )}
          {tab === 'conversions' && can('create') && canDomain('inventory.convert_ownership') && (
            <button
              type="button"
              onClick={openNewConversion}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold bg-teal-700 text-white rounded-lg hover:bg-teal-800 cursor-pointer whitespace-nowrap shrink-0"
            >
              <RefreshCw className="w-4 h-4" />
              تحويل أمانة إلى مملوك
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

      {/* Transfers Table */}
      {tab === 'transfers' && (
        <div className="bg-paper border border-slate-200 dark:border-[#263934] rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-right tabular-nums">
              <thead className="bg-slate-50 dark:bg-[#192723] border-b border-slate-200 dark:border-[#263934] text-slate-600 dark:text-[#a8bcb4]">
                <tr>
                  <th className="px-3 py-3 font-semibold">رقم السند</th>
                  <th className="px-3 py-3 font-semibold">التاريخ</th>
                  <th className="px-3 py-3 font-semibold">الملكية</th>
                  <th className="px-3 py-3 font-semibold">من مستودع</th>
                  <th className="px-3 py-3 font-semibold">إلى مستودع</th>
                  <th className="px-3 py-3 font-semibold text-left">الأصناف</th>
                  <th className="px-3 py-3 font-semibold">الحالة</th>
                  <th className="px-3 py-3 font-semibold">إجراءات</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-[#22342f]">
                {trfPag.paginatedItems.map((t) => (
                  <tr key={t.id} className="hover:bg-slate-50/70 dark:hover:bg-[#192723]">
                    <td className="px-3 py-2.5 font-mono font-semibold">{t.transferNo}</td>
                    <td className="px-3 py-2.5">{formatDateSlash(t.date)}</td>
                    <td className="px-3 py-2.5">
                      {t.ownership === 'consignment' ? 'أمانات مزارعين' : 'مملوك للوكالة'}
                    </td>
                    <td className="px-3 py-2.5">{t.fromWarehouseName}</td>
                    <td className="px-3 py-2.5">{t.toWarehouseName}</td>
                    <td className="px-3 py-2.5 text-left">{t.lines?.length || 0}</td>
                    <td className="px-3 py-2.5 font-semibold">
                      {t.status === 'received'
                        ? 'مستلم ومكتمل'
                        : t.status === 'in_transit'
                          ? 'في الطريق'
                          : 'مسودة'}
                    </td>
                    <td className="px-3 py-2.5 flex items-center gap-2.5">
                      {!t.isPosted && t.status === 'draft' && can('update') && canDomain('inventory.transfer') && (
                        <button
                          type="button"
                          onClick={() => {
                            setTrfIsNew(false);
                            setTrfForm({ ...t, lines: t.lines.map((l) => ({ ...l })) });
                            setTrfModal(true);
                          }}
                          className="inline-flex items-center gap-1 text-slate-700 dark:text-[#c7d5cf] hover:underline cursor-pointer"
                        >
                          <Pencil className="w-3.5 h-3.5" />
                          تعديل
                        </button>
                      )}
                      {!t.isPosted && t.status === 'draft' && can('delete') && canDomain('inventory.transfer') && (
                        <button
                          type="button"
                          onClick={() =>
                            setPendingDelete({
                              collectionName: 'stock_transfers',
                              docId: t.id,
                              label: t.transferNo,
                            })
                          }
                          className="inline-flex items-center gap-1 text-rose-700 dark:text-rose-400 hover:underline cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          حذف
                        </button>
                      )}
                      {t.status === 'draft' && canDomain('inventory.transfer') && (
                        <button
                          type="button"
                          onClick={async () => {
                            try {
                              await dispatchStockTransfer(t.id);
                              notify('success', 'تم صرف التحويل ووضعه في حالة في الطريق.');
                            } catch (err) {
                              notify('error', err instanceof Error ? err.message : 'تعذر إرسال التحويل.');
                            }
                          }}
                          className="inline-flex items-center gap-1 text-amber-700 dark:text-amber-400 hover:underline cursor-pointer"
                        >
                          <Send className="w-3.5 h-3.5" />
                          إرسال
                        </button>
                      )}
                      {(t.status === 'draft' || t.status === 'in_transit') && canDomain('inventory.transfer') && (
                        <button
                          type="button"
                          onClick={async () => {
                            try {
                              await receiveStockTransfer(t.id);
                              notify('success', 'تم اعتماد استلام التحويل في المستودع الهدف.');
                            } catch (err) {
                              notify('error', err instanceof Error ? err.message : 'تعذر استلام التحويل.');
                            }
                          }}
                          className="inline-flex items-center gap-1 text-teal-700 dark:text-emerald-400 hover:underline cursor-pointer"
                        >
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          اعتماد الاستلام
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
                {trfPag.paginatedItems.length === 0 && (
                  <tr>
                    <td colSpan={8} className="px-4 py-8 text-center text-slate-500">
                      لا توجد سندات تحويل مخزني مسجلة.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
          <PaginationControls
            page={trfPag.page}
            pageSize={trfPag.pageSize}
            totalItems={trfPag.totalItems}
            totalPages={trfPag.totalPages}
            onPageChange={trfPag.setPage}
            onPageSizeChange={trfPag.setPageSize}
          />
        </div>
      )}

      {/* Stock Counts Table */}
      {tab === 'counts' && (
        <div className="bg-paper border border-slate-200 dark:border-[#263934] rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-right tabular-nums">
              <thead className="bg-slate-50 dark:bg-[#192723] border-b border-slate-200 dark:border-[#263934] text-slate-600 dark:text-[#a8bcb4]">
                <tr>
                  <th className="px-3 py-3 font-semibold">رقم المحضر</th>
                  <th className="px-3 py-3 font-semibold">التاريخ</th>
                  <th className="px-3 py-3 font-semibold">المستودع</th>
                  <th className="px-3 py-3 font-semibold">الملكية</th>
                  <th className="px-3 py-3 font-semibold text-left">الأصناف</th>
                  {showCosts && <th className="px-3 py-3 font-semibold text-left">صافي أثر الفروقات</th>}
                  <th className="px-3 py-3 font-semibold">الحالة</th>
                  <th className="px-3 py-3 font-semibold">إجراءات</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-[#22342f]">
                {cntPag.paginatedItems.map((c) => {
                  const netVar = (c.lines || []).reduce((s, l) => s + (l.varianceValue || 0), 0);
                  return (
                    <tr key={c.id} className="hover:bg-slate-50/70 dark:hover:bg-[#192723]">
                      <td className="px-3 py-2.5 font-mono font-semibold">{c.countNo}</td>
                      <td className="px-3 py-2.5">{formatDateSlash(c.date)}</td>
                      <td className="px-3 py-2.5">{c.warehouseName}</td>
                      <td className="px-3 py-2.5">
                        {c.ownership === 'consignment' ? 'أمانات مزارعين' : 'مملوك للوكالة'}
                      </td>
                      <td className="px-3 py-2.5 text-left">{c.lines?.length || 0}</td>
                      {showCosts && (
                        <td className={`px-3 py-2.5 text-left font-bold ${netVar >= 0 ? 'text-emerald-700 dark:text-emerald-400' : 'text-rose-700 dark:text-rose-400'}`}>
                          {formatNum(netVar)}
                        </td>
                      )}
                      <td className="px-3 py-2.5 font-semibold">{c.isPosted ? 'مرحّل' : 'مسودة'}</td>
                      <td className="px-3 py-2.5 flex items-center gap-2.5">
                        {!c.isPosted && c.status === 'draft' && can('update') && canDomain('inventory.count') && (
                          <button
                            type="button"
                            onClick={() => {
                              setCntIsNew(false);
                              setCntForm({ ...c, lines: c.lines.map((l) => ({ ...l })) });
                              setCntModal(true);
                            }}
                            className="inline-flex items-center gap-1 text-slate-700 dark:text-[#c7d5cf] hover:underline cursor-pointer"
                          >
                            <Pencil className="w-3.5 h-3.5" />
                            تعديل
                          </button>
                        )}
                        {!c.isPosted && c.status === 'draft' && can('delete') && canDomain('inventory.count') && (
                          <button
                            type="button"
                            onClick={() =>
                              setPendingDelete({
                                collectionName: 'stock_counts',
                                docId: c.id,
                                label: c.countNo,
                              })
                            }
                            className="inline-flex items-center gap-1 text-rose-700 dark:text-rose-400 hover:underline cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                            حذف
                          </button>
                        )}
                        {!c.isPosted && canDomain('inventory.count_approve') && (
                          <button
                            type="button"
                            onClick={async () => {
                              try {
                                await postStockCount(c.id);
                                notify('success', 'تم اعتماد وترحيل فروقات الجرد.');
                              } catch (err) {
                                notify('error', err instanceof Error ? err.message : 'تعذر ترحيل محضر الجرد.');
                              }
                            }}
                            className="inline-flex items-center gap-1 text-teal-700 dark:text-emerald-400 hover:underline cursor-pointer"
                          >
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            اعتماد وترحيل الفروقات
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })}
                {cntPag.paginatedItems.length === 0 && (
                  <tr>
                    <td colSpan={showCosts ? 8 : 7} className="px-4 py-8 text-center text-slate-500">
                      لا توجد محاضر جرد فعلي.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
          <PaginationControls
            page={cntPag.page}
            pageSize={cntPag.pageSize}
            totalItems={cntPag.totalItems}
            totalPages={cntPag.totalPages}
            onPageChange={cntPag.setPage}
            onPageSizeChange={cntPag.setPageSize}
          />
        </div>
      )}

      {/* Adjustments Table */}
      {tab === 'adjustments' && (
        <div className="bg-paper border border-slate-200 dark:border-[#263934] rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-right tabular-nums">
              <thead className="bg-slate-50 dark:bg-[#192723] border-b border-slate-200 dark:border-[#263934] text-slate-600 dark:text-[#a8bcb4]">
                <tr>
                  <th className="px-3 py-3 font-semibold">رقم السند</th>
                  <th className="px-3 py-3 font-semibold">التاريخ</th>
                  <th className="px-3 py-3 font-semibold">النوع</th>
                  <th className="px-3 py-3 font-semibold">المستودع</th>
                  <th className="px-3 py-3 font-semibold">الملكية</th>
                  {showCosts && <th className="px-3 py-3 font-semibold text-left">إجمالي التكلفة</th>}
                  <th className="px-3 py-3 font-semibold">الحالة</th>
                  <th className="px-3 py-3 font-semibold">إجراءات</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-[#22342f]">
                {adjPag.paginatedItems.map((a) => {
                  const totalCost = (a.lines || []).reduce((s, l) => s + (l.totalCost || 0), 0);
                  return (
                    <tr key={a.id} className="hover:bg-slate-50/70 dark:hover:bg-[#192723]">
                      <td className="px-3 py-2.5 font-mono font-semibold">{a.adjustmentNo}</td>
                      <td className="px-3 py-2.5">{formatDateSlash(a.date)}</td>
                      <td className="px-3 py-2.5">{ADJ_KIND_LABELS[a.adjustmentKind]}</td>
                      <td className="px-3 py-2.5">{a.warehouseName}</td>
                      <td className="px-3 py-2.5">
                        {a.ownership === 'consignment' ? 'أمانات مزارعين' : 'مملوك للوكالة'}
                      </td>
                      {showCosts && <td className="px-3 py-2.5 text-left font-bold">{formatNum(totalCost)}</td>}
                      <td className="px-3 py-2.5 font-semibold">{a.isPosted ? 'مرحّل' : 'مسودة'}</td>
                      <td className="px-3 py-2.5 flex items-center gap-2.5">
                        {!a.isPosted && a.status === 'draft' && can('update') && canDomain('inventory.adjust') && (
                          <button
                            type="button"
                            onClick={() => {
                              setAdjIsNew(false);
                              setAdjForm({ ...a, lines: a.lines.map((l) => ({ ...l })) });
                              setAdjModal(true);
                            }}
                            className="inline-flex items-center gap-1 text-slate-700 dark:text-[#c7d5cf] hover:underline cursor-pointer"
                          >
                            <Pencil className="w-3.5 h-3.5" />
                            تعديل
                          </button>
                        )}
                        {!a.isPosted && a.status === 'draft' && can('delete') && canDomain('inventory.adjust') && (
                          <button
                            type="button"
                            onClick={() =>
                              setPendingDelete({
                                collectionName: 'inventory_adjustments',
                                docId: a.id,
                                label: a.adjustmentNo,
                              })
                            }
                            className="inline-flex items-center gap-1 text-rose-700 dark:text-rose-400 hover:underline cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                            حذف
                          </button>
                        )}
                        {!a.isPosted && canDomain('inventory.adjust') && (
                          <button
                            type="button"
                            onClick={async () => {
                              try {
                                await postInventoryAdjustment(a.id);
                                notify('success', 'تم ترحيل التسوية المخزنية وتحديث الأستاذ العام.');
                              } catch (err) {
                                notify('error', err instanceof Error ? err.message : 'تعذر ترحيل التسوية.');
                              }
                            }}
                            className="inline-flex items-center gap-1 text-teal-700 dark:text-emerald-400 hover:underline cursor-pointer"
                          >
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            ترحيل
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })}
                {adjPag.paginatedItems.length === 0 && (
                  <tr>
                    <td colSpan={showCosts ? 8 : 7} className="px-4 py-8 text-center text-slate-500">
                      لا توجد تسويات مخزنية مسجلة.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
          <PaginationControls
            page={adjPag.page}
            pageSize={adjPag.pageSize}
            totalItems={adjPag.totalItems}
            totalPages={adjPag.totalPages}
            onPageChange={adjPag.setPage}
            onPageSizeChange={adjPag.setPageSize}
          />
        </div>
      )}

      {/* Ownership Conversions Table */}
      {tab === 'conversions' && (
        <div className="bg-paper border border-slate-200 dark:border-[#263934] rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-right tabular-nums">
              <thead className="bg-slate-50 dark:bg-[#192723] border-b border-slate-200 dark:border-[#263934] text-slate-600 dark:text-[#a8bcb4]">
                <tr>
                  <th className="px-3 py-3 font-semibold">رقم السند</th>
                  <th className="px-3 py-3 font-semibold">التاريخ</th>
                  <th className="px-3 py-3 font-semibold">المزارع</th>
                  <th className="px-3 py-3 font-semibold">المستودع</th>
                  <th className="px-3 py-3 font-semibold">الصنف والكمية</th>
                  <th className="px-3 py-3 font-semibold text-left">الإجمالي</th>
                  <th className="px-3 py-3 font-semibold">طريقة السداد</th>
                  <th className="px-3 py-3 font-semibold">الحالة</th>
                  <th className="px-3 py-3 font-semibold">إجراءات</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-[#22342f]">
                {convPag.paginatedItems.map((c) => (
                  <tr key={c.id} className="hover:bg-slate-50/70 dark:hover:bg-[#192723]">
                    <td className="px-3 py-2.5 font-mono font-semibold">{c.conversionNo}</td>
                    <td className="px-3 py-2.5">{formatDateSlash(c.date)}</td>
                    <td className="px-3 py-2.5 font-medium">{c.farmerName}</td>
                    <td className="px-3 py-2.5">{c.warehouseName}</td>
                    <td className="px-3 py-2.5">
                      {c.itemName} ({formatNum(c.qty)} {c.unit})
                    </td>
                    <td className="px-3 py-2.5 text-left font-bold">{formatNum(c.totalAmount)}</td>
                    <td className="px-3 py-2.5">{c.paymentMode === 'cash' ? 'نقدي من الصندوق' : 'استحقاق للمزارع'}</td>
                    <td className="px-3 py-2.5 font-semibold">{c.isPosted ? 'مرحّل' : 'مسودة'}</td>
                    <td className="px-3 py-2.5 flex items-center gap-2.5">
                      {!c.isPosted && c.status === 'draft' && can('update') && canDomain('inventory.convert_ownership') && (
                        <button
                          type="button"
                          onClick={() => {
                            setConvIsNew(false);
                            setConvForm({ ...c });
                            setConvModal(true);
                          }}
                          className="inline-flex items-center gap-1 text-slate-700 dark:text-[#c7d5cf] hover:underline cursor-pointer"
                        >
                          <Pencil className="w-3.5 h-3.5" />
                          تعديل
                        </button>
                      )}
                      {!c.isPosted && c.status === 'draft' && can('delete') && canDomain('inventory.convert_ownership') && (
                        <button
                          type="button"
                          onClick={() =>
                            setPendingDelete({
                              collectionName: 'ownership_conversions',
                              docId: c.id,
                              label: c.conversionNo,
                            })
                          }
                          className="inline-flex items-center gap-1 text-rose-700 dark:text-rose-400 hover:underline cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          حذف
                        </button>
                      )}
                      {!c.isPosted && canDomain('inventory.convert_ownership') && (
                        <button
                          type="button"
                          onClick={async () => {
                            try {
                              await postOwnershipConversion(c.id);
                              notify('success', 'تم ترحيل تحويل ملكية الأمانة إلى مخزون الوكالة.');
                            } catch (err) {
                              notify('error', err instanceof Error ? err.message : 'تعذر ترحيل التحويل.');
                            }
                          }}
                          className="inline-flex items-center gap-1 text-teal-700 dark:text-emerald-400 hover:underline cursor-pointer"
                        >
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          ترحيل وتملّك
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
                {convPag.paginatedItems.length === 0 && (
                  <tr>
                    <td colSpan={9} className="px-4 py-8 text-center text-slate-500">
                      لا توجد عمليات شراء أمانة وتحويلها إلى مخزون الوكالة.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
          <PaginationControls
            page={convPag.page}
            pageSize={convPag.pageSize}
            totalItems={convPag.totalItems}
            totalPages={convPag.totalPages}
            onPageChange={convPag.setPage}
            onPageSizeChange={convPag.setPageSize}
          />
        </div>
      )}

      {/* Item Movement Card */}
      {tab === 'card' && (
        <div className="space-y-3">
          <div className="bg-paper border border-slate-200 dark:border-[#263934] rounded-xl p-4 grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
            <div>
              <label className="block text-slate-600 dark:text-[#a8bcb4] mb-1">الصنف</label>
              <SearchableSelect
                value={cardItemFilter}
                onChange={setCardItemFilter}
                options={[
                  { value: '', label: 'كل الأصناف' },
                  ...produceItems.map((p) => ({ value: p.id, label: p.name, subLabel: p.defaultUnit })),
                ]}
              />
            </div>
            <div>
              <label className="block text-slate-600 dark:text-[#a8bcb4] mb-1">المستودع</label>
              <SearchableSelect
                value={cardWhFilter}
                onChange={setCardWhFilter}
                options={[
                  { value: '', label: 'كل المستودعات' },
                  ...permittedWarehouses.map((w) => ({ value: w.id, label: w.name })),
                ]}
              />
            </div>
            <div>
              <label className="block text-slate-600 dark:text-[#a8bcb4] mb-1">الملكية</label>
              <SearchableSelect
                value={cardOwnershipFilter}
                onChange={(val) => setCardOwnershipFilter(val as 'all' | StockOwnership)}
                options={[
                  { value: 'all', label: 'الكل' },
                  { value: 'agency_owned', label: 'مخزون مملوك للوكالة' },
                  { value: 'consignment', label: 'أمانات المزارعين' },
                ]}
              />
            </div>
          </div>

          <div className="bg-paper border border-slate-200 dark:border-[#263934] rounded-xl overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-xs text-right tabular-nums">
                <thead className="bg-slate-50 dark:bg-[#192723] border-b border-slate-200 dark:border-[#263934] text-slate-600 dark:text-[#a8bcb4]">
                  <tr>
                    <th className="px-3 py-3 font-semibold">رقم الحركة</th>
                    <th className="px-3 py-3 font-semibold">التاريخ</th>
                    <th className="px-3 py-3 font-semibold">المستودع</th>
                    <th className="px-3 py-3 font-semibold">الملكية</th>
                    <th className="px-3 py-3 font-semibold">الصنف</th>
                    <th className="px-3 py-3 font-semibold text-left">وارد</th>
                    <th className="px-3 py-3 font-semibold text-left">منصرف</th>
                    <th className="px-3 py-3 font-semibold text-left">بالوحدة الأساسية</th>
                    {showCosts && <th className="px-3 py-3 font-semibold text-left">تكلفة الوحدة</th>}
                    <th className="px-3 py-3 font-semibold">المرجع / البيان</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-[#22342f]">
                  {cardPag.paginatedItems.map((m) => (
                    <tr key={m.id} className="hover:bg-slate-50/70 dark:hover:bg-[#192723]">
                      <td className="px-3 py-2.5 font-mono">{m.movementNo}</td>
                      <td className="px-3 py-2.5">{formatDateSlash(m.date)}</td>
                      <td className="px-3 py-2.5">{m.warehouse}</td>
                      <td className="px-3 py-2.5">
                        {m.ownership === 'consignment' ? 'أمانة مزارع' : 'مملوك للوكالة'}
                      </td>
                      <td className="px-3 py-2.5 font-semibold">
                        {m.item} <span className="text-slate-400 font-normal">({m.unit})</span>
                      </td>
                      <td className="px-3 py-2.5 text-left text-emerald-700 dark:text-emerald-400 font-semibold">
                        {m.qtyIn > 0 ? formatNum(m.qtyIn) : '-'}
                      </td>
                      <td className="px-3 py-2.5 text-left text-rose-700 dark:text-rose-400 font-semibold">
                        {m.qtyOut > 0 ? formatNum(m.qtyOut) : '-'}
                      </td>
                      <td className="px-3 py-2.5 text-left">
                        {formatNum(m.baseQtyIn || m.baseQtyOut || m.qtyIn || m.qtyOut)} {m.baseUnit || m.unit}
                      </td>
                      {showCosts && (
                        <td className="px-3 py-2.5 text-left">
                          {m.ownership === 'agency_owned' ? formatNum(m.unitCost) : '0 (أمانة)'}
                        </td>
                      )}
                      <td className="px-3 py-2.5 text-slate-600 dark:text-[#a8bcb4]">
                        {m.sourceRef ? `[${m.sourceRef}] ` : ''}
                        {m.notes}
                      </td>
                    </tr>
                  ))}
                  {cardPag.paginatedItems.length === 0 && (
                    <tr>
                      <td colSpan={showCosts ? 10 : 9} className="px-4 py-8 text-center text-slate-500">
                        <History className="w-5 h-5 mx-auto mb-1 opacity-50" />
                        لا توجد حركات مخزنية مطابقة.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
            <PaginationControls
              page={cardPag.page}
              pageSize={cardPag.pageSize}
              totalItems={cardPag.totalItems}
              totalPages={cardPag.totalPages}
              onPageChange={cardPag.setPage}
              onPageSizeChange={cardPag.setPageSize}
            />
          </div>
        </div>
      )}

      {/* Stock Transfer Modal */}
      {trfModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/45 flex items-center justify-center p-4">
          <form
            onSubmit={handleSaveTransfer}
            className="bg-paper border border-slate-200 dark:border-[#263934] rounded-xl max-w-3xl w-full p-6 space-y-4 text-xs max-h-[92vh] overflow-y-auto"
          >
            <div className="flex items-center justify-between border-b border-slate-200 dark:border-[#263934] pb-3">
              <h3 className="text-sm font-bold text-slate-900 dark:text-[#e6ede9]">سند تحويل مخزني بين المستودعات</h3>
              <button type="button" onClick={() => setTrfModal(false)} className="text-slate-400 cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="block text-slate-600 dark:text-[#a8bcb4] mb-1">رقم السند</label>
                <input
                  type="text"
                  required
                  value={trfForm.transferNo}
                  onChange={(e) => setTrfForm({ ...trfForm, transferNo: e.target.value })}
                  className="w-full px-3 py-2 bg-paper border border-slate-200 dark:border-[#263934] rounded-lg font-mono"
                />
              </div>
              <div>
                <label className="block text-slate-600 dark:text-[#a8bcb4] mb-1">التاريخ</label>
                <input
                  type="date"
                  required
                  value={trfForm.date}
                  onChange={(e) => setTrfForm({ ...trfForm, date: e.target.value })}
                  className="w-full px-3 py-2 bg-paper border border-slate-200 dark:border-[#263934] rounded-lg"
                />
              </div>
              <div>
                <label className="block text-slate-600 dark:text-[#a8bcb4] mb-1">تصنيف الملكية</label>
                <SearchableSelect
                  value={trfForm.ownership}
                  onChange={(val) => setTrfForm({ ...trfForm, ownership: val as StockOwnership })}
                  options={[
                    { value: 'agency_owned', label: 'مملوك للوكالة' },
                    { value: 'consignment', label: 'أمانات المزارعين' },
                  ]}
                />
              </div>
              <div>
                <label className="block text-slate-600 dark:text-[#a8bcb4] mb-1">من المستودع *</label>
                <SearchableSelect
                  value={trfForm.fromWarehouseId}
                  onChange={(val) => {
                    const w = warehouses.find((x) => x.id === val);
                    setTrfForm({ ...trfForm, fromWarehouseId: val, fromWarehouseName: w?.name || '' });
                  }}
                  options={warehouses.map((w) => ({ value: w.id, label: w.name }))}
                />
              </div>
              <div>
                <label className="block text-slate-600 dark:text-[#a8bcb4] mb-1">إلى المستودع *</label>
                <SearchableSelect
                  value={trfForm.toWarehouseId}
                  onChange={(val) => {
                    const w = warehouses.find((x) => x.id === val);
                    setTrfForm({ ...trfForm, toWarehouseId: val, toWarehouseName: w?.name || '' });
                  }}
                  options={warehouses.map((w) => ({ value: w.id, label: w.name }))}
                />
              </div>
              <div>
                <label className="block text-slate-600 dark:text-[#a8bcb4] mb-1">اسم السائق</label>
                <input
                  type="text"
                  value={trfForm.driverName || ''}
                  onChange={(e) => setTrfForm({ ...trfForm, driverName: e.target.value })}
                  className="w-full px-3 py-2 bg-paper border border-slate-200 dark:border-[#263934] rounded-lg"
                />
              </div>
            </div>

            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <span className="font-semibold">أصناف التحويل</span>
                <button
                  type="button"
                  onClick={() => {
                    const first = produceItems[0];
                    if (!first) return;
                    const newLine: StockTransferLine = {
                      id: generateId('tl'),
                      productId: first.id,
                      itemName: first.name,
                      unit: first.defaultUnit,
                      baseUnit: first.defaultUnit,
                      conversionFactor: 1,
                      qty: 1,
                      baseQty: 1,
                      unitCost: first.defaultPurchasePrice || 0,
                      totalCost: first.defaultPurchasePrice || 0,
                      batchNo: '',
                    };
                    setTrfForm({ ...trfForm, lines: [...trfForm.lines, newLine] });
                  }}
                  className="inline-flex items-center gap-1 text-teal-700 dark:text-emerald-400 font-semibold cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  إضافة سطر
                </button>
              </div>
              <div className="overflow-x-auto border border-slate-200 dark:border-[#263934] rounded-lg">
                <table className="w-full text-xs text-right tabular-nums">
                  <thead className="bg-slate-50 dark:bg-[#192723]">
                    <tr>
                      <th className="px-2 py-2">الصنف</th>
                      <th className="px-2 py-2">الوحدة</th>
                      <th className="px-2 py-2">الكمية</th>
                      <th className="px-2 py-2">الدفعة</th>
                      <th className="px-2 py-2">حذف</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-[#22342f]">
                    {trfForm.lines.map((l, idx) => (
                      <tr key={l.id} onFocus={() => setActiveLineIdx(idx)}>
                        <td className="p-2 min-w-[160px]">
                          <SearchableSelect
                            variant="compact"
                            value={l.productId}
                            onChange={(val) => {
                              const p = produceItems.find((x) => x.id === val);
                              const next = trfForm.lines.slice();
                              next[idx] = {
                                ...l,
                                productId: val,
                                itemName: p?.name || '',
                                unit: p?.defaultUnit || '',
                                baseUnit: p?.defaultUnit || '',
                                conversionFactor: 1,
                                unitCost: p?.defaultPurchasePrice || 0,
                              };
                              setTrfForm({ ...trfForm, lines: next });
                            }}
                            options={produceItems.map((p) => ({ value: p.id, label: p.name }))}
                          />
                        </td>
                        <td className="p-2 w-28">
                          <SearchableSelect
                            variant="compact"
                            value={l.unit}
                            onChange={(val) => {
                              const p = produceItems.find((x) => x.id === l.productId);
                              const { factor, baseUnit } = resolveConversionFactor({
                                productId: l.productId,
                                itemName: l.itemName,
                                unitName: val,
                                defaultUnit: p?.defaultUnit,
                                conversions: productUnitConversions,
                                measureUnits,
                              });
                              const next = trfForm.lines.slice();
                              next[idx] = { ...l, unit: val, baseUnit, conversionFactor: factor };
                              setTrfForm({ ...trfForm, lines: next });
                            }}
                            options={buildUnitOptionsForProduct(l.productId).map((u) => ({ value: u, label: u }))}
                          />
                        </td>
                        <td className="p-2 w-24">
                          <input
                            type="number"
                            min={0.01}
                            step="any"
                            value={l.qty}
                            onChange={(e) => {
                              const next = trfForm.lines.slice();
                              next[idx] = { ...l, qty: Number(e.target.value) };
                              setTrfForm({ ...trfForm, lines: next });
                            }}
                            className="w-full px-2 py-1 border border-slate-200 dark:border-[#263934] bg-paper rounded"
                          />
                        </td>
                        <td className="p-2 w-28">
                          <input
                            type="text"
                            value={l.batchNo}
                            onChange={(e) => {
                              const next = trfForm.lines.slice();
                              next[idx] = { ...l, batchNo: e.target.value };
                              setTrfForm({ ...trfForm, lines: next });
                            }}
                            className="w-full px-2 py-1 border border-slate-200 dark:border-[#263934] bg-paper rounded font-mono"
                          />
                        </td>
                        <td className="p-2">
                          <button
                            type="button"
                            onClick={() =>
                              setTrfForm({ ...trfForm, lines: trfForm.lines.filter((_, i) => i !== idx) })
                            }
                            className="text-rose-600 cursor-pointer"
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
            <div className="flex justify-end gap-2 pt-3 border-t border-slate-200 dark:border-[#263934]">
              <button
                type="button"
                onClick={() => setTrfModal(false)}
                className="px-4 py-2 border border-slate-200 dark:border-[#263934] rounded-lg cursor-pointer"
              >
                إلغاء
              </button>
              <button
                type="submit"
                className="px-4 py-2 bg-teal-700 text-white font-semibold rounded-lg hover:bg-teal-800 cursor-pointer"
              >
                حفظ السند كمسودة
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Stock Count Modal */}
      {cntModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/45 flex items-center justify-center p-4">
          <form
            onSubmit={handleSaveCount}
            className="bg-paper border border-slate-200 dark:border-[#263934] rounded-xl max-w-4xl w-full p-6 space-y-4 text-xs max-h-[92vh] overflow-y-auto"
          >
            <div className="flex items-center justify-between border-b border-slate-200 dark:border-[#263934] pb-3">
              <h3 className="text-sm font-bold text-slate-900 dark:text-[#e6ede9]">محضر الجرد الفعلي ومطابقة الأرصدة</h3>
              <button type="button" onClick={() => setCntModal(false)} className="text-slate-400 cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
              <div>
                <label className="block text-slate-600 dark:text-[#a8bcb4] mb-1">رقم المحضر</label>
                <input
                  type="text"
                  required
                  value={cntForm.countNo}
                  onChange={(e) => setCntForm({ ...cntForm, countNo: e.target.value })}
                  className="w-full px-3 py-2 bg-paper border border-slate-200 dark:border-[#263934] rounded-lg font-mono"
                />
              </div>
              <div>
                <label className="block text-slate-600 dark:text-[#a8bcb4] mb-1">التاريخ</label>
                <input
                  type="date"
                  required
                  value={cntForm.date}
                  onChange={(e) => setCntForm({ ...cntForm, date: e.target.value })}
                  className="w-full px-3 py-2 bg-paper border border-slate-200 dark:border-[#263934] rounded-lg"
                />
              </div>
              <div>
                <label className="block text-slate-600 dark:text-[#a8bcb4] mb-1">المستودع</label>
                <SearchableSelect
                  value={cntForm.warehouseId}
                  onChange={(val) => {
                    const wh = warehouses.find((w) => w.id === val);
                    setCntForm({
                      ...cntForm,
                      warehouseId: val,
                      warehouseName: wh?.name || '',
                      lines: prefillCountLines(val, cntForm.ownership),
                    });
                  }}
                  options={warehouses.map((w) => ({ value: w.id, label: w.name }))}
                />
              </div>
              <div>
                <label className="block text-slate-600 dark:text-[#a8bcb4] mb-1">الملكية</label>
                <SearchableSelect
                  value={cntForm.ownership}
                  onChange={(val) => {
                    const own = val as StockOwnership;
                    setCntForm({
                      ...cntForm,
                      ownership: own,
                      lines: prefillCountLines(cntForm.warehouseId, own),
                    });
                  }}
                  options={[
                    { value: 'agency_owned', label: 'مملوك للوكالة' },
                    { value: 'consignment', label: 'أمانات المزارعين' },
                  ]}
                />
              </div>
            </div>

            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <span className="font-semibold">أصناف الجرد ({cntForm.lines.length})</span>
                <button
                  type="button"
                  onClick={() => {
                    const first = produceItems[0];
                    if (!first) return;
                    const newLine: StockCountLine = {
                      id: generateId('cl'),
                      productId: first.id,
                      itemName: first.name,
                      batchNo: '',
                      unit: first.defaultUnit,
                      baseUnit: first.defaultUnit,
                      conversionFactor: 1,
                      bookQty: 0,
                      countedQty: 0,
                      varianceQty: 0,
                      unitCost: first.defaultPurchasePrice || 0,
                      varianceValue: 0,
                    };
                    setCntForm({ ...cntForm, lines: [...cntForm.lines, newLine] });
                  }}
                  className="inline-flex items-center gap-1 text-teal-700 dark:text-emerald-400 font-semibold cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  إضافة صنف للجرد
                </button>
              </div>
              <div className="overflow-x-auto border border-slate-200 dark:border-[#263934] rounded-lg">
                <table className="w-full text-xs text-right tabular-nums">
                  <thead className="bg-slate-50 dark:bg-[#192723]">
                    <tr>
                      <th className="px-2 py-2">الصنف</th>
                      <th className="px-2 py-2">الوحدة</th>
                      <th className="px-2 py-2 text-left">الرصيد الدفتري</th>
                      <th className="px-2 py-2 text-left">العدّ الفعلي</th>
                      <th className="px-2 py-2 text-left">الفرق</th>
                      <th className="px-2 py-2">حذف</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-[#22342f]">
                    {cntForm.lines.map((l, idx) => (
                      <tr key={l.id} onFocus={() => setActiveLineIdx(idx)}>
                        <td className="p-2 min-w-[160px]">
                          <SearchableSelect
                            variant="compact"
                            value={l.productId}
                            onChange={(val) => {
                              const p = produceItems.find((x) => x.id === val);
                              const next = cntForm.lines.slice();
                              next[idx] = {
                                ...l,
                                productId: val,
                                itemName: p?.name || '',
                                unit: p?.defaultUnit || '',
                                baseUnit: p?.defaultUnit || '',
                                unitCost: p?.defaultPurchasePrice || 0,
                              };
                              setCntForm({ ...cntForm, lines: next });
                            }}
                            options={produceItems.map((p) => ({ value: p.id, label: p.name }))}
                          />
                        </td>
                        <td className="p-2">{l.unit}</td>
                        <td className="p-2 text-left font-medium">{formatNum(l.bookQty)}</td>
                        <td className="p-2 w-28">
                          <input
                            type="number"
                            min={0}
                            step="any"
                            value={l.countedQty}
                            onChange={(e) => {
                              const counted = Number(e.target.value);
                              const next = cntForm.lines.slice();
                              next[idx] = {
                                ...l,
                                countedQty: counted,
                                varianceQty: counted - l.bookQty,
                              };
                              setCntForm({ ...cntForm, lines: next });
                            }}
                            className="w-full px-2 py-1 border border-slate-200 dark:border-[#263934] bg-paper rounded text-left"
                          />
                        </td>
                        <td className={`p-2 text-left font-bold ${l.countedQty - l.bookQty >= 0 ? 'text-emerald-700' : 'text-rose-700'}`}>
                          {formatNum(l.countedQty - l.bookQty)}
                        </td>
                        <td className="p-2">
                          <button
                            type="button"
                            onClick={() =>
                              setCntForm({ ...cntForm, lines: cntForm.lines.filter((_, i) => i !== idx) })
                            }
                            className="text-rose-600 cursor-pointer"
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
            <div className="flex justify-end gap-2 pt-3 border-t border-slate-200 dark:border-[#263934]">
              <button
                type="button"
                onClick={() => setCntModal(false)}
                className="px-4 py-2 border border-slate-200 dark:border-[#263934] rounded-lg cursor-pointer"
              >
                إلغاء
              </button>
              <button
                type="submit"
                className="px-4 py-2 bg-teal-700 text-white font-semibold rounded-lg hover:bg-teal-800 cursor-pointer"
              >
                حفظ محضر الجرد
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Inventory Adjustment Modal */}
      {adjModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/45 flex items-center justify-center p-4">
          <form
            onSubmit={handleSaveAdjustment}
            className="bg-paper border border-slate-200 dark:border-[#263934] rounded-xl max-w-3xl w-full p-6 space-y-4 text-xs max-h-[92vh] overflow-y-auto"
          >
            <div className="flex items-center justify-between border-b border-slate-200 dark:border-[#263934] pb-3">
              <h3 className="text-sm font-bold text-slate-900 dark:text-[#e6ede9]">تسوية مخزنية / رصيد افتتاحي</h3>
              <button type="button" onClick={() => setAdjModal(false)} className="text-slate-400 cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
              <div>
                <label className="block text-slate-600 dark:text-[#a8bcb4] mb-1">رقم السند</label>
                <input
                  type="text"
                  required
                  value={adjForm.adjustmentNo}
                  onChange={(e) => setAdjForm({ ...adjForm, adjustmentNo: e.target.value })}
                  className="w-full px-3 py-2 bg-paper border border-slate-200 dark:border-[#263934] rounded-lg font-mono"
                />
              </div>
              <div>
                <label className="block text-slate-600 dark:text-[#a8bcb4] mb-1">التاريخ</label>
                <input
                  type="date"
                  required
                  value={adjForm.date}
                  onChange={(e) => setAdjForm({ ...adjForm, date: e.target.value })}
                  className="w-full px-3 py-2 bg-paper border border-slate-200 dark:border-[#263934] rounded-lg"
                />
              </div>
              <div>
                <label className="block text-slate-600 dark:text-[#a8bcb4] mb-1">المستودع</label>
                <SearchableSelect
                  value={adjForm.warehouseId}
                  onChange={(val) => {
                    const wh = warehouses.find((w) => w.id === val);
                    setAdjForm({ ...adjForm, warehouseId: val, warehouseName: wh?.name || '' });
                  }}
                  options={warehouses.map((w) => ({ value: w.id, label: w.name }))}
                />
              </div>
              <div>
                <label className="block text-slate-600 dark:text-[#a8bcb4] mb-1">نوع التسوية</label>
                <SearchableSelect
                  value={adjForm.adjustmentKind}
                  onChange={(val) =>
                    setAdjForm({ ...adjForm, adjustmentKind: val as InventoryAdjustment['adjustmentKind'] })
                  }
                  options={Object.entries(ADJ_KIND_LABELS).map(([k, v]) => ({ value: k, label: v }))}
                />
              </div>
            </div>
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <span className="font-semibold">أصناف التسوية</span>
                <button
                  type="button"
                  onClick={() => {
                    const first = produceItems[0];
                    if (!first) return;
                    const newLine: InventoryAdjustmentLine = {
                      id: generateId('al'),
                      productId: first.id,
                      itemName: first.name,
                      batchNo: '',
                      unit: first.defaultUnit,
                      baseUnit: first.defaultUnit,
                      conversionFactor: 1,
                      qty: 1,
                      baseQty: 1,
                      unitCost: first.defaultPurchasePrice || 0,
                      totalCost: first.defaultPurchasePrice || 0,
                      reason: '',
                    };
                    setAdjForm({ ...adjForm, lines: [...adjForm.lines, newLine] });
                  }}
                  className="inline-flex items-center gap-1 text-teal-700 dark:text-emerald-400 font-semibold cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  إضافة سطر
                </button>
              </div>
              <div className="overflow-x-auto border border-slate-200 dark:border-[#263934] rounded-lg">
                <table className="w-full text-xs text-right tabular-nums">
                  <thead className="bg-slate-50 dark:bg-[#192723]">
                    <tr>
                      <th className="px-2 py-2">الصنف</th>
                      <th className="px-2 py-2">الوحدة</th>
                      <th className="px-2 py-2">الكمية</th>
                      {showCosts && <th className="px-2 py-2">التكلفة/وحدة</th>}
                      <th className="px-2 py-2">الدفعة</th>
                      <th className="px-2 py-2">حذف</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-[#22342f]">
                    {adjForm.lines.map((l, idx) => (
                      <tr key={l.id} onFocus={() => setActiveLineIdx(idx)}>
                        <td className="p-2 min-w-[160px]">
                          <SearchableSelect
                            variant="compact"
                            value={l.productId}
                            onChange={(val) => {
                              const p = produceItems.find((x) => x.id === val);
                              const next = adjForm.lines.slice();
                              next[idx] = {
                                ...l,
                                productId: val,
                                itemName: p?.name || '',
                                unit: p?.defaultUnit || '',
                                baseUnit: p?.defaultUnit || '',
                                unitCost: p?.defaultPurchasePrice || p?.defaultPrice || 0,
                              };
                              setAdjForm({ ...adjForm, lines: next });
                            }}
                            options={produceItems.map((p) => ({ value: p.id, label: p.name }))}
                          />
                        </td>
                        <td className="p-2 w-28">
                          <SearchableSelect
                            variant="compact"
                            value={l.unit}
                            onChange={(val) => {
                              const p = produceItems.find((x) => x.id === l.productId);
                              const { factor, baseUnit } = resolveConversionFactor({
                                productId: l.productId,
                                itemName: l.itemName,
                                unitName: val,
                                defaultUnit: p?.defaultUnit,
                                conversions: productUnitConversions,
                                measureUnits,
                              });
                              const next = adjForm.lines.slice();
                              next[idx] = { ...l, unit: val, baseUnit, conversionFactor: factor };
                              setAdjForm({ ...adjForm, lines: next });
                            }}
                            options={buildUnitOptionsForProduct(l.productId).map((u) => ({ value: u, label: u }))}
                          />
                        </td>
                        <td className="p-2 w-24">
                          <input
                            type="number"
                            min={0.01}
                            step="any"
                            value={l.qty}
                            onChange={(e) => {
                              const next = adjForm.lines.slice();
                              next[idx] = { ...l, qty: Number(e.target.value) };
                              setAdjForm({ ...adjForm, lines: next });
                            }}
                            className="w-full px-2 py-1 border border-slate-200 dark:border-[#263934] bg-paper rounded"
                          />
                        </td>
                        {showCosts && (
                          <td className="p-2 w-28">
                            <input
                              type="number"
                              min={0}
                              step="any"
                              value={l.unitCost}
                              onChange={(e) => {
                                const next = adjForm.lines.slice();
                                next[idx] = { ...l, unitCost: Number(e.target.value) };
                                setAdjForm({ ...adjForm, lines: next });
                              }}
                              className="w-full px-2 py-1 border border-slate-200 dark:border-[#263934] bg-paper rounded"
                            />
                          </td>
                        )}
                        <td className="p-2 w-28">
                          <input
                            type="text"
                            value={l.batchNo}
                            onChange={(e) => {
                              const next = adjForm.lines.slice();
                              next[idx] = { ...l, batchNo: e.target.value };
                              setAdjForm({ ...adjForm, lines: next });
                            }}
                            className="w-full px-2 py-1 border border-slate-200 dark:border-[#263934] bg-paper rounded font-mono"
                          />
                        </td>
                        <td className="p-2">
                          <button
                            type="button"
                            onClick={() =>
                              setAdjForm({ ...adjForm, lines: adjForm.lines.filter((_, i) => i !== idx) })
                            }
                            className="text-rose-600 cursor-pointer"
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
            <div className="flex justify-end gap-2 pt-3 border-t border-slate-200 dark:border-[#263934]">
              <button
                type="button"
                onClick={() => setAdjModal(false)}
                className="px-4 py-2 border border-slate-200 dark:border-[#263934] rounded-lg cursor-pointer"
              >
                إلغاء
              </button>
              <button
                type="submit"
                className="px-4 py-2 bg-teal-700 text-white font-semibold rounded-lg hover:bg-teal-800 cursor-pointer"
              >
                حفظ التسوية كمسودة
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Ownership Conversion Modal */}
      {convModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/45 flex items-center justify-center p-4">
          <form
            onSubmit={handleSaveConversion}
            className="bg-paper border border-slate-200 dark:border-[#263934] rounded-xl max-w-2xl w-full p-6 space-y-4 text-xs"
          >
            <div className="flex items-center justify-between border-b border-slate-200 dark:border-[#263934] pb-3">
              <h3 className="text-sm font-bold text-slate-900 dark:text-[#e6ede9]">
                شراء بضاعة من أمانات المزارعين وتحويلها إلى مخزون الوكالة
              </h3>
              <button type="button" onClick={() => setConvModal(false)} className="text-slate-400 cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="block text-slate-600 dark:text-[#a8bcb4] mb-1">رقم السند</label>
                <input
                  type="text"
                  required
                  value={convForm.conversionNo}
                  onChange={(e) => setConvForm({ ...convForm, conversionNo: e.target.value })}
                  className="w-full px-3 py-2 bg-paper border border-slate-200 dark:border-[#263934] rounded-lg font-mono"
                />
              </div>
              <div>
                <label className="block text-slate-600 dark:text-[#a8bcb4] mb-1">التاريخ</label>
                <input
                  type="date"
                  required
                  value={convForm.date}
                  onChange={(e) => setConvForm({ ...convForm, date: e.target.value })}
                  className="w-full px-3 py-2 bg-paper border border-slate-200 dark:border-[#263934] rounded-lg"
                />
              </div>
              <div>
                <label className="block text-slate-600 dark:text-[#a8bcb4] mb-1">سند الأمانة (اختياري)</label>
                <SearchableSelect
                  value={convForm.consignmentId || ''}
                  onChange={(val) => {
                    const c = consignments.find((x) => x.id === val);
                    const p = produceItems.find((x) => x.name === c?.item);
                    setConvForm({
                      ...convForm,
                      consignmentId: val,
                      consignmentRef: c?.receiptNo || '',
                      farmerId: c?.farmerId || convForm.farmerId,
                      farmerName: c?.farmerName || convForm.farmerName,
                      productId: p?.id || convForm.productId,
                      itemName: p?.name || c?.item || convForm.itemName,
                      unit: c?.unit || convForm.unit,
                      batchNo: c?.batchNo || convForm.batchNo,
                    });
                  }}
                  options={[
                    { value: '', label: 'بدون ربط بسند أمانة محدد' },
                    ...consignments
                      .filter((c) => c.isPosted && (c.remainingCount ?? c.packageCount) > 0)
                      .map((c) => ({
                        value: c.id,
                        label: `${c.receiptNo} — ${c.farmerName}`,
                        subLabel: `${c.item} (${c.remainingCount ?? c.packageCount} ${c.unit})`,
                      })),
                  ]}
                />
              </div>
              <div>
                <label className="block text-slate-600 dark:text-[#a8bcb4] mb-1">المزارع *</label>
                <SearchableSelect
                  value={convForm.farmerId}
                  onChange={(val) => {
                    const f = farmers.find((x) => x.id === val);
                    setConvForm({ ...convForm, farmerId: val, farmerName: f?.name || '' });
                  }}
                  options={farmers.map((f) => ({ value: f.id, label: f.name }))}
                />
              </div>
              <div>
                <label className="block text-slate-600 dark:text-[#a8bcb4] mb-1">المستودع التجاري المستلم *</label>
                <SearchableSelect
                  value={convForm.warehouseId}
                  onChange={(val) => {
                    const w = warehouses.find((x) => x.id === val);
                    setConvForm({ ...convForm, warehouseId: val, warehouseName: w?.name || '' });
                  }}
                  options={warehouses.filter((w) => w.allowCommercial).map((w) => ({ value: w.id, label: w.name }))}
                />
              </div>
              <div>
                <label className="block text-slate-600 dark:text-[#a8bcb4] mb-1">الصنف *</label>
                <SearchableSelect
                  value={convForm.productId}
                  onChange={(val) => {
                    const p = produceItems.find((x) => x.id === val);
                    setConvForm({
                      ...convForm,
                      productId: val,
                      itemName: p?.name || '',
                      unit: p?.defaultUnit || '',
                      baseUnit: p?.defaultUnit || '',
                      agreedUnitPrice: p?.defaultPurchasePrice || 0,
                    });
                  }}
                  options={produceItems.map((p) => ({ value: p.id, label: p.name }))}
                />
              </div>
              <div>
                <label className="block text-slate-600 dark:text-[#a8bcb4] mb-1">الكمية المحولة *</label>
                <input
                  type="number"
                  min={0.01}
                  step="any"
                  value={convForm.qty}
                  onChange={(e) => {
                    const q = Number(e.target.value);
                    setConvForm({ ...convForm, qty: q, totalAmount: q * convForm.agreedUnitPrice });
                  }}
                  className="w-full px-3 py-2 bg-paper border border-slate-200 dark:border-[#263934] rounded-lg tabular-nums"
                />
              </div>
              <div>
                <label className="block text-slate-600 dark:text-[#a8bcb4] mb-1">السعر المتفق عليه *</label>
                <input
                  type="number"
                  min={0.01}
                  step="any"
                  value={convForm.agreedUnitPrice}
                  onChange={(e) => {
                    const pr = Number(e.target.value);
                    setConvForm({ ...convForm, agreedUnitPrice: pr, totalAmount: convForm.qty * pr });
                  }}
                  className="w-full px-3 py-2 bg-paper border border-slate-200 dark:border-[#263934] rounded-lg tabular-nums"
                />
              </div>
              <div>
                <label className="block text-slate-600 dark:text-[#a8bcb4] mb-1">طريقة التسوية</label>
                <SearchableSelect
                  value={convForm.paymentMode}
                  onChange={(val) =>
                    setConvForm({ ...convForm, paymentMode: val as 'credit_ap' | 'cash' })
                  }
                  options={[
                    { value: 'credit_ap', label: 'استحقاق في حساب المزارع (2101)' },
                    { value: 'cash', label: 'سداد نقدي مباشر من الصندوق' },
                  ]}
                />
              </div>
              {convForm.paymentMode === 'cash' && (
                <div className="sm:col-span-3">
                  <label className="block text-slate-600 dark:text-[#a8bcb4] mb-1">الصندوق</label>
                  <SearchableSelect
                    value={convForm.cashboxId || ''}
                    onChange={(val) => setConvForm({ ...convForm, cashboxId: val })}
                    options={cashboxes.map((c) => ({ value: c.id, label: c.name }))}
                  />
                </div>
              )}
            </div>
            <div className="bg-slate-50 dark:bg-[#192723] border border-slate-200 dark:border-[#263934] rounded-lg px-4 py-2.5 flex items-center justify-between">
              <span className="text-slate-600 dark:text-[#a8bcb4]">قيمة الشراء المحولة إلى مخزون الوكالة:</span>
              <span className="text-sm font-bold text-teal-700 dark:text-emerald-400 tabular-nums">
                {formatNum(convForm.qty * convForm.agreedUnitPrice)} {convForm.currencyCode}
              </span>
            </div>
            <div className="flex justify-end gap-2 pt-3 border-t border-slate-200 dark:border-[#263934]">
              <button
                type="button"
                onClick={() => setConvModal(false)}
                className="px-4 py-2 border border-slate-200 dark:border-[#263934] rounded-lg cursor-pointer"
              >
                إلغاء
              </button>
              <button
                type="submit"
                className="px-4 py-2 bg-teal-700 text-white font-semibold rounded-lg hover:bg-teal-800 cursor-pointer"
              >
                حفظ كمسودة
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};

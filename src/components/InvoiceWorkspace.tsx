import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Ban,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  ChevronsLeft,
  ChevronsRight,
  Edit3,
  FolderOpen,
  Plus,
  Printer,
  RotateCcw,
  Save,
  Search,
  Trash2,
  Undo2,
  UserPlus,
  X,
} from 'lucide-react';
import { useErp } from '../context/ErpContext';
import { MARKETING_CENTERS, ORG_ID } from '../data/seedData';
import {
  postOrToggleInvoice,
  recordInvoiceSalesReturn,
  saveInvoiceDraft,
  softDeleteRecord,
  updateInvoiceWorkflowStatus,
} from '../services/erpService';
import { CashSaleLine, ConsignmentInvoice, CreditSaleLine, SaleType } from '../types/accounting';
import {
  buildCashboxOrCollectorOptions,
  calculateInvoiceTotalDeductions,
  calculateInvoiceTotals,
  computeCashSaleNormalizedPaidAmount,
  computeInvoiceExpensesFromRules,
  extractCollectorBrokerId,
  formatDateSlash,
  formatNum,
  generateId,
  getDefaultDocumentDateRange,
  getInvoiceExpenseLabel,
  groupSalesByItemAndPrice,
  isCollectorCashboxId,
  resolveInvoiceLineFee,
  roundMoney,
} from '../utils/format';
import { focusControlElement, getFocusableControls } from '../utils/focusNav';
import { useShortcutAction } from '../utils/shortcuts';
import { tafqeet } from '../utils/tafqeet';
import {
  BrowseInvoicesModal,
  DeleteConfirmModal,
  PrintModal,
  QuickAddPartyModal,
} from './InvoiceModals';
import { SearchableSelect } from './SearchableSelect';

function createBlankInvoice(params: {
  refNo: string;
  entryNo?: string;
  farmerId: string;
  farmerName: string;
  accountNo: string;
  extraNo: string;
  brokerName: string;
  defaultItem: string;
  unit: string;
  cashboxId: string;
  currencyCode: string;
  exchangeRate: number;
  commissionRate: number;
  orgId: string;
  uid: string;
}): ConsignmentInvoice {
  const today = new Date().toISOString().slice(0, 10);
  return {
    id: generateId('inv'),
    refNo: params.refNo,
    entryNo: params.entryNo || `JV-${params.refNo}`,
    date: today,
    center: MARKETING_CENTERS[0],
    saleType: 'مختلط',
    accountNo: params.accountNo,
    extraNo: params.extraNo,
    farmerId: params.farmerId,
    farmerName: params.farmerName,
    brokerName: params.brokerName,
    driverName: '',
    defaultItem: params.defaultItem,
    unit: params.unit,
    cashboxId: params.cashboxId,
    currencyCode: params.currencyCode,
    exchangeRate: params.exchangeRate,
    commissionRate: params.commissionRate,
    commissionEnabled: true,
    manualCommission: null,
    isSuspended: false,
    isPosted: false,
    status: 'draft',
    pinItem: true,
    expenses: { bags: 0, worker: 0, gate: 0, cash: 0, guard: 0 },
    discounts: 0,
    paidAmount: 0,
    notes: '',
    cashLines: [],
    creditLines: [],
    orgId: params.orgId || ORG_ID,
    createdBy: params.uid,
  };
}

type UnifiedSaleRow =
  | { kind: 'cash'; indexInKind: number; line: CashSaleLine }
  | { kind: 'credit'; indexInKind: number; line: CreditSaleLine };

export const InvoiceWorkspace: React.FC = () => {
  const {
    invoices,
    farmers,
    creditBuyers,
    brokers,
    produceItems,
    measureUnits,
    currencies,
    cashboxes,
    supplierGroups,
    customerGroups,
    consignments,
    vouchers,
    systemSettings,
    currentInvoiceId,
    setCurrentInvoiceId,
    isEditingInvoice,
    setIsEditingInvoice,
    isOnline,
    isOfflineSession,
    activeOrgId,
    saveWithOfflineFallback,
    userProfile,
    can,
    notify,
  } = useErp();

  const [draft, setDraft] = useState<ConsignmentInvoice | null>(null);
  const [browseOpen, setBrowseOpen] = useState(false);
  const [printOpen, setPrintOpen] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<ConsignmentInvoice | null>(null);
  const [quickPartyMode, setQuickPartyMode] = useState<'supplier' | 'customer' | null>(null);
  const [quickTargetLineId, setQuickTargetLineId] = useState<string | null>(null);
  const [jumpRef, setJumpRef] = useState('');
  const [saving, setSaving] = useState(false);
  const [lineFilter, setLineFilter] = useState<'all' | 'cash' | 'credit'>('all');

  // Sales Return modal state
  const [returnModalOpen, setReturnModalOpen] = useState(false);
  const [returnItem, setReturnItem] = useState('');
  const [returnQty, setReturnQty] = useState(1);
  const [returnPrice, setReturnPrice] = useState(0);
  const [returnRefundTarget, setReturnRefundTarget] = useState<'cash' | 'customer'>('cash');
  const [returnCustomerId, setReturnCustomerId] = useState('');
  const [returnDate, setReturnDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [returnNotes, setReturnNotes] = useState('');
  const [returnSubmitting, setReturnSubmitting] = useState(false);

  // Advanced inline filter for recent invoices strip
  const defaultRange = useMemo(() => getDefaultDocumentDateRange(systemSettings), [systemSettings]);
  const [stripSearch, setStripSearch] = useState('');
  const [stripFarmerId, setStripFarmerId] = useState('');
  const [stripDate, setStripDate] = useState('');
  const [stripFromDate, setStripFromDate] = useState(defaultRange.fromDate);
  const [stripToDate, setStripToDate] = useState(defaultRange.toDate);
  const [focusedRowId, setFocusedRowId] = useState<string | null>(null);

  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const farmerSelectRef = useRef<HTMLButtonElement | null>(null);
  const defaultItemSelectRef = useRef<HTMLButtonElement | null>(null);
  const salesGridBodyRef = useRef<HTMLTableSectionElement | null>(null);
  const paidAmountInputRef = useRef<HTMLInputElement | null>(null);
  const notesInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    setStripFromDate(defaultRange.fromDate);
    setStripToDate(defaultRange.toDate);
  }, [defaultRange.fromDate, defaultRange.toDate]);

  const activeIndex = useMemo(
    () => invoices.findIndex((i) => i.id === currentInvoiceId),
    [invoices, currentInvoiceId]
  );

  const selectedInvoice = useMemo(
    () => invoices.find((i) => i.id === currentInvoiceId) || invoices[invoices.length - 1] || null,
    [invoices, currentInvoiceId]
  );

  useEffect(() => {
    if (!isEditingInvoice && selectedInvoice) {
      setDraft(JSON.parse(JSON.stringify(selectedInvoice)) as ConsignmentInvoice);
    }
  }, [selectedInvoice, isEditingInvoice]);

  const currentDoc = draft || selectedInvoice;

  const totals = useMemo(
    () =>
      currentDoc
        ? calculateInvoiceTotals(currentDoc)
        : calculateInvoiceTotals({
            id: '',
            refNo: '',
            entryNo: '',
            date: '',
            center: '',
            saleType: 'نقد',
            accountNo: '',
            extraNo: '',
            farmerId: '',
            farmerName: '',
            brokerName: '',
            driverName: '',
            defaultItem: '',
            unit: '',
            cashboxId: '',
            currencyCode: 'YER',
            exchangeRate: 1,
            commissionRate: 5,
            commissionEnabled: true,
            manualCommission: null,
            isSuspended: false,
            isPosted: false,
            status: 'draft',
            pinItem: true,
            expenses: { bags: 0, worker: 0, gate: 0, cash: 0, guard: 0 },
            discounts: 0,
            paidAmount: 0,
            notes: '',
            cashLines: [],
            creditLines: [],
            orgId: ORG_ID,
            createdBy: '',
          }),
    [currentDoc]
  );

  const priceBreakdown = useMemo(
    () => (currentDoc ? groupSalesByItemAndPrice(currentDoc) : []),
    [currentDoc]
  );

  const activeCurrency = useMemo(
    () => currencies.find((c) => c.code === currentDoc?.currencyCode),
    [currencies, currentDoc?.currencyCode]
  );

  const currencyLabel = activeCurrency?.name || 'ريال';
  const currencyFraction = activeCurrency?.fractionName || 'فلس';
  const currencyShort = activeCurrency?.symbol || currentDoc?.currencyCode || 'ر.ي';

  const cashboxSelectOptions = useMemo(() => {
    const baseOpts = buildCashboxOrCollectorOptions({
      cashboxes,
      brokers,
      showCollectorsInCashboxes: systemSettings.showCollectorsInCashboxes,
      defaultCurrencyCode: currentDoc?.currencyCode || 'YER',
    });
    const list = baseOpts.map((o) => ({
      value: o.id,
      label: o.label,
      subLabel: o.currencyCode,
      keywords: o.kind === 'collector' ? 'متحصل دلال' : o.kind === 'bank' ? 'بنك' : 'صندوق نقدي',
    }));
    if (currentDoc?.cashboxId && !list.some((x) => x.value === currentDoc.cashboxId)) {
      if (isCollectorCashboxId(currentDoc.cashboxId)) {
        const bId = extractCollectorBrokerId(currentDoc.cashboxId);
        const br = brokers.find((b) => b.id === bId);
        list.push({
          value: currentDoc.cashboxId,
          label: `متحصل: ${br?.name || bId}`,
          subLabel: currentDoc.currencyCode,
          keywords: 'متحصل',
        });
      }
    }
    return list;
  }, [cashboxes, brokers, systemSettings.showCollectorsInCashboxes, currentDoc?.currencyCode, currentDoc?.cashboxId]);

  const applyCashSaleSync = useCallback((doc: ConsignmentInvoice): ConsignmentInvoice => {
    if (doc.saleType !== 'نقد') return doc;
    const t = calculateInvoiceTotals(doc);
    return {
      ...doc,
      paidAmount: computeCashSaleNormalizedPaidAmount('نقد', t.netPayable, doc.paidAmount),
    };
  }, []);

  const isBlankInvoiceRow = (l: CashSaleLine | CreditSaleLine) =>
    (Number(l.qty) || 0) === 0 && (Number(l.price) || 0) === 0;

  const ensureTrailingEmptyRow = useCallback(
    (doc: ConsignmentInvoice): ConsignmentInvoice => {
      if (doc.isPosted || doc.status === 'cancelled') return doc;
      const allLines: (CashSaleLine | CreditSaleLine)[] = [...doc.cashLines, ...doc.creditLines];
      const lastRow = allLines[allLines.length - 1];
      if (lastRow && isBlankInvoiceRow(lastRow)) {
        return doc;
      }
      const appendCredit = doc.creditLines.length > 0 || doc.saleType === 'آجل';
      const itemName = doc.pinItem ? doc.defaultItem : produceItems[0]?.name || doc.defaultItem;
      if (appendCredit) {
        const itemDef = produceItems.find((p) => p.name === itemName);
        const firstBuyer = creditBuyers[0];
        const resolvedFee = resolveInvoiceLineFee({
          settings: systemSettings,
          buyer: firstBuyer,
          item: itemDef,
        });
        const blankCredit: CreditSaleLine = {
          id: generateId('crl'),
          item: itemName,
          customerId: firstBuyer?.id || '',
          customerName: firstBuyer?.name || '',
          qty: 0,
          price: 0,
          fees: resolvedFee.amount,
          currencyCode: doc.currencyCode,
          exchangeRate: doc.exchangeRate,
          date: doc.date,
          sortOrder: doc.creditLines.length + 1,
        };
        return { ...doc, creditLines: [...doc.creditLines, blankCredit] };
      }
      const blankCash: CashSaleLine = {
        id: generateId('cl'),
        item: itemName,
        brokerName: doc.brokerName || brokers[0]?.name || '',
        qty: 0,
        price: 0,
        currencyCode: doc.currencyCode,
        exchangeRate: doc.exchangeRate,
        date: doc.date,
        sortOrder: doc.cashLines.length + 1,
      };
      return { ...doc, cashLines: [...doc.cashLines, blankCash] };
    },
    [produceItems, creditBuyers, brokers, systemSettings]
  );

  const focusDeductionsArea = useCallback(() => {
    if (paidAmountInputRef.current && !paidAmountInputRef.current.disabled) {
      focusControlElement(paidAmountInputRef.current);
    } else if (notesInputRef.current && !notesInputRef.current.disabled) {
      focusControlElement(notesInputRef.current);
    }
  }, []);

  const enterEditMode = useCallback(() => {
    if (!can('update')) {
      notify('error', 'ليس لديك صلاحية تعديل الفواتير.');
      return;
    }
    setDraft((prev) => {
      const base = prev
        ? prev
        : selectedInvoice
          ? (JSON.parse(JSON.stringify(selectedInvoice)) as ConsignmentInvoice)
          : null;
      return base ? ensureTrailingEmptyRow(base) : base;
    });
    setIsEditingInvoice(true);
  }, [can, notify, selectedInvoice, ensureTrailingEmptyRow, setIsEditingInvoice]);

  useEffect(() => {
    if (isEditingInvoice) {
      setDraft((prev) => (prev ? ensureTrailingEmptyRow(prev) : prev));
    }
  }, [isEditingInvoice, ensureTrailingEmptyRow]);

  const updateDraftSynced = useCallback(
    (updater: (prev: ConsignmentInvoice) => ConsignmentInvoice) => {
      setDraft((prev) => {
        if (!prev) return prev;
        return applyCashSaleSync(updater(prev));
      });
    },
    [applyCashSaleSync]
  );

  const updateDraftWithAutoExpenses = useCallback(
    (updater: (prev: ConsignmentInvoice) => ConsignmentInvoice, ensureBlank = false) => {
      setDraft((prev) => {
        if (!prev) return prev;
        const updated = updater(prev);
        const next = ensureBlank ? ensureTrailingEmptyRow(updated) : updated;
        const nextTotals = calculateInvoiceTotals(next);
        const nextExpenses = computeInvoiceExpensesFromRules(
          systemSettings.invoiceExpenseRules,
          next.expenses,
          nextTotals.totalSales,
          nextTotals.totalQty
        );
        return applyCashSaleSync({ ...next, expenses: nextExpenses });
      });
    },
    [systemSettings.invoiceExpenseRules, applyCashSaleSync, ensureTrailingEmptyRow]
  );

  const unifiedLines = useMemo<UnifiedSaleRow[]>(() => {
    if (!currentDoc) return [];
    const cashRows: UnifiedSaleRow[] = currentDoc.cashLines.map((line, indexInKind) => ({
      kind: 'cash',
      indexInKind,
      line,
    }));
    const creditRows: UnifiedSaleRow[] = currentDoc.creditLines.map((line, indexInKind) => ({
      kind: 'credit',
      indexInKind,
      line,
    }));
    if (lineFilter === 'cash') return cashRows;
    if (lineFilter === 'credit') return creditRows;
    return [...cashRows, ...creditRows];
  }, [currentDoc, lineFilter]);

  const selectedConsignment = useMemo(
    () => (currentDoc?.consignmentId ? consignments.find((c) => c.id === currentDoc.consignmentId) || null : null),
    [consignments, currentDoc?.consignmentId]
  );

  const consignmentOverQty = Boolean(
    currentDoc &&
      !currentDoc.isPosted &&
      selectedConsignment &&
      totals.totalQty > (Number(selectedConsignment.remainingCount) || 0)
  );

  // Live customer balance vs credit limit warnings for credit lines in currentDoc
  const creditLimitWarnings = useMemo(() => {
    if (!currentDoc || currentDoc.creditLines.length === 0) return [];
    const uniqueCustomerIds = Array.from(new Set(currentDoc.creditLines.map((l) => l.customerId).filter(Boolean)));
    const warnings: { customerId: string; customerName: string; balance: number; limit: number; excess: number }[] = [];

    for (const cid of uniqueCustomerIds) {
      const cust = creditBuyers.find((c) => c.id === cid);
      if (!cust || cust.sourceType !== 'customer') continue;
      const grp = customerGroups.find((g) => g.id === cust.groupId);
      const limit = Number(cust.creditLimit) || Number(grp?.defaultCreditLimit) || 0;
      if (limit <= 0) continue;

      let bal = Number(cust.openingBalance) || 0;
      const mergedInvoices = invoices.some((i) => i.id === currentDoc.id)
        ? invoices.map((i) => (i.id === currentDoc.id ? currentDoc : i))
        : [...invoices, currentDoc];

      for (const inv of mergedInvoices) {
        if (inv.deletedAt || inv.status === 'cancelled' || inv.status === 'reversed') continue;
        for (const cl of inv.creditLines) {
          if (cl.customerId === cid) {
            bal += (Number(cl.qty) * Number(cl.price) + (Number(cl.fees) || 0)) * (cl.exchangeRate || inv.exchangeRate || 1);
          }
        }
      }
      for (const v of vouchers) {
        if (v.deletedAt || v.status === 'cancelled' || v.status === 'reversed') continue;
        if (v.partyType === 'customer' && v.partyId === cid) {
          const amt = (Number(v.amount) || 0) * (Number(v.exchangeRate) || 1);
          bal += v.type === 'payment' ? amt : -amt;
        }
      }
      const roundedBal = roundMoney(bal);
      if (roundedBal > limit) {
        warnings.push({
          customerId: cid,
          customerName: cust.name,
          balance: roundedBal,
          limit,
          excess: roundMoney(roundedBal - limit),
        });
      }
    }
    return warnings;
  }, [currentDoc, creditBuyers, customerGroups, invoices, vouchers]);

  const handleWorkflowTransition = async (nextStatus: 'draft' | 'pending_review' | 'approved' | 'cancelled') => {
    if (!currentDoc) return;
    if (!isOnline || isOfflineSession) {
      notify('warning', 'تحديث حالة اعتماد الفاتورة يتطلب اتصالاً بالإنترنت وتسجيل الدخول السحابي.');
      return;
    }
    try {
      await updateInvoiceWorkflowStatus(currentDoc, nextStatus);
      const msgMap = {
        draft: `تم إرجاع الفاتورة #${currentDoc.refNo} إلى مسودة`,
        pending_review: `تم تعليق الفاتورة #${currentDoc.refNo} للمراجعة`,
        approved: `تم اعتماد الفاتورة #${currentDoc.refNo} وهي جاهزة للترحيل`,
        cancelled: `تم إلغاء الفاتورة #${currentDoc.refNo}`,
      };
      notify('success', msgMap[nextStatus]);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'تعذر تحديث حالة الفاتورة');
    }
  };

  const openSalesReturnModal = () => {
    if (!currentDoc) return;
    const firstItem = currentDoc.cashLines[0]?.item || currentDoc.creditLines[0]?.item || currentDoc.defaultItem;
    const firstPrice = currentDoc.cashLines[0]?.price || currentDoc.creditLines[0]?.price || 0;
    const firstCust = currentDoc.creditLines[0]?.customerId || creditBuyers[0]?.id || '';
    setReturnItem(firstItem);
    setReturnQty(1);
    setReturnPrice(firstPrice);
    setReturnRefundTarget(currentDoc.creditLines.length > 0 && currentDoc.cashLines.length === 0 ? 'customer' : 'cash');
    setReturnCustomerId(firstCust);
    setReturnDate(new Date().toISOString().slice(0, 10));
    setReturnNotes('');
    setReturnModalOpen(true);
  };

  const handleSubmitSalesReturn = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentDoc) return;
    if (!isOnline || isOfflineSession) {
      notify('warning', 'تسجيل مرتجع المبيعات يتطلب اتصالاً بالإنترنت وتسجيل الدخول السحابي.');
      return;
    }
    setReturnSubmitting(true);
    try {
      const cust = creditBuyers.find((c) => c.id === returnCustomerId);
      await recordInvoiceSalesReturn({
        invoice: currentDoc,
        item: returnItem,
        qty: returnQty,
        price: returnPrice,
        refundTarget: returnRefundTarget,
        customerId: returnRefundTarget === 'customer' ? cust?.id : undefined,
        customerName: returnRefundTarget === 'customer' ? cust?.name : undefined,
        date: returnDate,
        notes: returnNotes,
      });
      notify('success', `تم تسجيل مرتجع مبيعات للفاتورة #${currentDoc.refNo} وتوليد القيد وحركة المخزون آلياً`);
      setReturnModalOpen(false);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'تعذر تسجيل المرتجع');
    } finally {
      setReturnSubmitting(false);
    }
  };

  const startNewInvoice = useCallback(() => {
    if (!can('create')) {
      notify('error', 'ليس لديك صلاحية إنشاء فواتير جديدة.');
      return;
    }
    const maxRef = invoices.reduce((m, i) => Math.max(m, parseInt(i.refNo, 10) || 22781), 22781);
    const nextRef = String(maxRef + 1);
    let nextEntry = `JV-${nextRef}`;
    if (invoices.some((i) => i.entryNo === nextEntry)) {
      nextEntry = `JV-${nextRef}-${generateId().slice(0, 4).toUpperCase()}`;
    }
    const firstFarmer = farmers[0];
    const group = supplierGroups.find((g) => g.id === firstFarmer?.groupId);
    const defCur = currencies.find((c) => c.isDefault) || currencies[0];
    const firstItem = produceItems[0];
    const resolvedCommission =
      typeof firstFarmer?.commissionRate === 'number' && Number.isFinite(firstFarmer.commissionRate)
        ? firstFarmer.commissionRate
        : group?.defaultCommissionRate ?? 5;

    const blank = createBlankInvoice({
      refNo: nextRef,
      entryNo: nextEntry,
      farmerId: firstFarmer?.id || '',
      farmerName: firstFarmer?.name || '',
      accountNo: firstFarmer?.code || '',
      extraNo: firstFarmer?.externalRef || '',
      brokerName: brokers[0]?.name || '',
      defaultItem: firstItem?.name || 'بطاط',
      unit: firstItem?.defaultUnit || measureUnits[0]?.name || 'سلة',
      cashboxId: cashboxes[0]?.id || 'cb_main',
      currencyCode: defCur?.code || 'YER',
      exchangeRate: defCur?.exchangeRate || 1,
      commissionRate: resolvedCommission,
      orgId: activeOrgId,
      uid: userProfile?.uid || '',
    });
    const blankWithRow = ensureTrailingEmptyRow(blank);
    setDraft(blankWithRow);
    setIsEditingInvoice(true);
    setFocusedRowId(blankWithRow.cashLines[0]?.id || blankWithRow.creditLines[0]?.id || null);
    window.setTimeout(() => {
      focusControlElement(farmerSelectRef.current);
    }, 40);
  }, [can, notify, invoices, farmers, supplierGroups, currencies, produceItems, measureUnits, brokers, cashboxes, activeOrgId, userProfile, setIsEditingInvoice, ensureTrailingEmptyRow]);

  const handleSave = useCallback(async () => {
    if (!draft) return;
    if (!can('create') && !can('update')) {
      notify('error', 'ليس لديك صلاحية حفظ الفاتورة.');
      return;
    }
    if (draft.isPosted) {
      notify('error', 'الفاتورة مرحلة. قم بإلغاء الترحيل أو عمل عكس محاسبي قبل التعديل.');
      return;
    }
    if (!draft.farmerId) {
      notify('error', 'يرجى اختيار المزارع / المورد.');
      return;
    }

    const strippedDraft: ConsignmentInvoice = {
      ...draft,
      cashLines: draft.cashLines.filter((l) => !isBlankInvoiceRow(l)),
      creditLines: draft.creditLines.filter((l) => !isBlankInvoiceRow(l)),
    };

    setSaving(true);
    try {
      const isNew = !invoices.some((i) => i.id === strippedDraft.id);
      const normalizedPaidDoc = applyCashSaleSync({ ...strippedDraft, orgId: activeOrgId });
      const { savedOffline } = await saveWithOfflineFallback({
        onlineAction: () => saveInvoiceDraft(normalizedPaidDoc, isNew),
        offlineDraft: {
          idempotencyKey: `inv_${normalizedPaidDoc.id}`,
          orgId: activeOrgId,
          entityType: 'invoice',
          title: `فاتورة #${normalizedPaidDoc.refNo} - ${normalizedPaidDoc.farmerName}`,
          payload: normalizedPaidDoc,
          isNew,
          createdAt: new Date().toISOString(),
          syncStatus: 'pending',
        },
      });
      setCurrentInvoiceId(normalizedPaidDoc.id);
      setIsEditingInvoice(false);
      if (savedOffline) {
        notify('info', 'تم حفظ مسودة الفاتورة محلياً وسيتم مزامنتها تلقائياً عند توفر الاتصال.');
      } else if (
        systemSettings.autoPostEntries &&
        isOnline &&
        !isOfflineSession &&
        can('post') &&
        !normalizedPaidDoc.isSuspended &&
        normalizedPaidDoc.status !== 'cancelled'
      ) {
        try {
          await postOrToggleInvoice(normalizedPaidDoc, 'post');
          notify('success', `تم حفظ وترحيل الفاتورة #${normalizedPaidDoc.refNo} وتوليد القيد وحركة المخزون تلقائياً`);
        } catch (postErr) {
          notify(
            'warning',
            postErr instanceof Error
              ? `تم حفظ المسودة #${normalizedPaidDoc.refNo} ولكن تعذر الترحيل التلقائي: ${postErr.message}`
              : `تم حفظ المسودة #${normalizedPaidDoc.refNo} وتعذر الترحيل التلقائي`
          );
        }
      } else {
        notify('success', `تم حفظ الفاتورة #${normalizedPaidDoc.refNo} بنجاح`);
      }
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'تعذر حفظ الفاتورة');
    } finally {
      setSaving(false);
    }
  }, [
    draft,
    can,
    notify,
    activeOrgId,
    applyCashSaleSync,
    saveWithOfflineFallback,
    invoices,
    setCurrentInvoiceId,
    setIsEditingInvoice,
    systemSettings.autoPostEntries,
    isOnline,
    isOfflineSession,
  ]);

  const handleTogglePost = useCallback(async () => {
    if (!currentDoc) return;
    if (!can('post')) {
      notify('error', 'ليس لديك صلاحية ترحيل أو إلغاء ترحيل الفواتير.');
      return;
    }
    if (!isOnline || isOfflineSession) {
      notify('warning', 'ترحيل الفواتير أو عكسها يتطلب اتصالاً بالإنترنت وتسجيل الدخول السحابي.');
      return;
    }
    if (isEditingInvoice) {
      notify('info', 'يرجى حفظ التعديلات أولاً قبل الترحيل.');
      return;
    }
    try {
      const action = currentDoc.isPosted ? 'reverse' : 'post';
      await postOrToggleInvoice(currentDoc, action);
      notify(
        'success',
        action === 'post'
          ? `تم ترحيل الفاتورة #${currentDoc.refNo} وإنشاء القيد وحركة المخزون آلياً`
          : `تم عكس ترحيل الفاتورة #${currentDoc.refNo} بقيد عكسي`
      );
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'تعذر تنفيذ الترحيل');
    }
  }, [currentDoc, can, isOnline, isOfflineSession, isEditingInvoice, notify]);

  const handleDiscard = useCallback(() => {
    if (selectedInvoice) {
      setDraft(JSON.parse(JSON.stringify(selectedInvoice)) as ConsignmentInvoice);
    }
    setIsEditingInvoice(false);
    notify('info', 'تم التراجع عن التعديلات غير المحفوظة');
  }, [selectedInvoice, setIsEditingInvoice, notify]);

  const handleJump = () => {
    if (!jumpRef.trim()) return;
    const found = invoices.find((i) => i.refNo === jumpRef.trim());
    if (found) {
      setCurrentInvoiceId(found.id);
      setIsEditingInvoice(false);
    } else {
      notify('error', `لم يتم العثور على فاتورة برقم المرجع ${jumpRef}`);
    }
  };

  const addCashLine = useCallback(() => {
    if (!draft) return;
    const line: CashSaleLine = {
      id: generateId('cl'),
      item: draft.pinItem ? draft.defaultItem : produceItems[0]?.name || draft.defaultItem,
      brokerName: draft.brokerName || brokers[0]?.name || '',
      qty: 0,
      price: 0,
      currencyCode: draft.currencyCode,
      exchangeRate: draft.exchangeRate,
      date: draft.date,
      sortOrder: draft.cashLines.length + 1,
    };
    updateDraftWithAutoExpenses((prev) => ({ ...prev, cashLines: [...prev.cashLines, line] }));
    setFocusedRowId(line.id);
    if (lineFilter === 'credit') setLineFilter('all');
  }, [draft, produceItems, brokers, updateDraftWithAutoExpenses, lineFilter]);

  const addCreditLine = useCallback(() => {
    if (!draft) return;
    const itemName = draft.pinItem ? draft.defaultItem : produceItems[0]?.name || draft.defaultItem;
    const itemDef = produceItems.find((p) => p.name === itemName);
    const firstBuyer = creditBuyers[0];
    const resolvedFee = resolveInvoiceLineFee({
      settings: systemSettings,
      buyer: firstBuyer,
      item: itemDef,
    });
    const line: CreditSaleLine = {
      id: generateId('crl'),
      item: itemName,
      customerId: firstBuyer?.id || '',
      customerName: firstBuyer?.name || '',
      qty: 0,
      price: 0,
      fees: resolvedFee.amount,
      currencyCode: draft.currencyCode,
      exchangeRate: draft.exchangeRate,
      date: draft.date,
      sortOrder: draft.creditLines.length + 1,
    };
    updateDraftWithAutoExpenses((prev) => ({ ...prev, creditLines: [...prev.creditLines, line] }));
    setFocusedRowId(line.id);
    if (lineFilter === 'cash') setLineFilter('all');
  }, [draft, produceItems, creditBuyers, systemSettings, updateDraftWithAutoExpenses, lineFilter]);

  const removeActiveOrLastGridRow = useCallback(() => {
    if (!draft || draft.isPosted) return;
    const allRows = unifiedLines;
    if (allRows.length === 0) return;
    const target =
      (focusedRowId ? allRows.find((r) => r.line.id === focusedRowId) : undefined) ||
      allRows[allRows.length - 1];
    if (!target) return;
    updateDraftWithAutoExpenses((prev) =>
      target.kind === 'cash'
        ? { ...prev, cashLines: prev.cashLines.filter((c) => c.id !== target.line.id) }
        : { ...prev, creditLines: prev.creditLines.filter((c) => c.id !== target.line.id) }
    );
  }, [draft, unifiedLines, focusedRowId, updateDraftWithAutoExpenses]);

  useShortcutAction((action) => {
    if (action === 'nav:new-invoice' || action === 'action:new') startNewInvoice();
    else if (action === 'action:browse') setBrowseOpen(true);
    else if (action === 'action:search') searchInputRef.current?.focus();
    else if (action === 'action:edit' && currentDoc && !currentDoc.isPosted && can('update')) enterEditMode();
    else if (action === 'action:save' && isEditingInvoice) handleSave();
    else if (action === 'action:toggle-post') handleTogglePost();
    else if (action === 'action:print' && currentDoc && can('print')) setPrintOpen(true);
    else if (action === 'action:undo' && isEditingInvoice) handleDiscard();
    else if (action === 'action:delete' && currentDoc && !currentDoc.isPosted && can('delete')) setDeleteTarget(currentDoc);
    else if (action === 'quick:supplier' && isEditingInvoice) setQuickPartyMode('supplier');
    else if (action === 'quick:customer' && isEditingInvoice) setQuickPartyMode('customer');
    else if (action === 'grid:add-row' && isEditingInvoice && currentDoc && !currentDoc.isPosted) {
      if (lineFilter === 'credit' || currentDoc.saleType === 'آجل') addCreditLine();
      else addCashLine();
    } else if (action === 'grid:delete-row' && isEditingInvoice && currentDoc && !currentDoc.isPosted) {
      removeActiveOrLastGridRow();
    } else if (action === 'record:first' && invoices.length > 0) {
      setCurrentInvoiceId(invoices[0].id);
      setIsEditingInvoice(false);
    } else if (action === 'record:last' && invoices.length > 0) {
      setCurrentInvoiceId(invoices[invoices.length - 1].id);
      setIsEditingInvoice(false);
    } else if (action === 'record:prev' && activeIndex > 0) {
      setCurrentInvoiceId(invoices[activeIndex - 1].id);
      setIsEditingInvoice(false);
    } else if (action === 'record:next' && activeIndex >= 0 && activeIndex < invoices.length - 1) {
      setCurrentInvoiceId(invoices[activeIndex + 1].id);
      setIsEditingInvoice(false);
    }
  });

  const recentStripInvoices = useMemo(() => {
    return invoices.filter((inv) => {
      if (stripSearch.trim()) {
        const q = stripSearch.trim().toLowerCase();
        if (!inv.refNo.toLowerCase().includes(q) && !inv.farmerName.toLowerCase().includes(q)) return false;
      }
      if (stripFarmerId && inv.farmerId !== stripFarmerId) return false;
      if (stripDate && inv.date !== stripDate) return false;
      if (stripFromDate && inv.date < stripFromDate) return false;
      if (stripToDate && inv.date > stripToDate) return false;
      return true;
    });
  }, [invoices, stripSearch, stripFarmerId, stripDate, stripFromDate, stripToDate]);

  if (!currentDoc) {
    return (
      <div className="bg-paper border border-slate-200 dark:border-[#263934] rounded-xl p-10 text-center space-y-4">
        <p className="text-sm text-slate-600 dark:text-[#a8bcb4]">لا توجد فواتير مبيعات موردين مسجلة بعد.</p>
        {can('create') && (
          <button
            type="button"
            onClick={startNewInvoice}
            className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold bg-teal-700 text-white rounded-lg hover:bg-teal-800 cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            إنشاء أول فاتورة مبيعات مورد
          </button>
        )}
      </div>
    );
  }

  const readOnly = !isEditingInvoice || currentDoc.isPosted;

  const statusText =
    currentDoc.status === 'posted' || currentDoc.isPosted
      ? 'مرحلة محاسبياً'
      : currentDoc.status === 'reversed'
        ? 'معكوسة'
        : currentDoc.status === 'cancelled'
          ? 'ملغاة'
          : currentDoc.status === 'approved'
            ? 'معتمدة للترحيل'
            : currentDoc.status === 'pending_review' || currentDoc.isSuspended
              ? 'معلقة للمراجعة'
              : 'مسودة';

  const statusTone =
    currentDoc.status === 'posted' || currentDoc.isPosted
      ? 'text-emerald-700 dark:text-emerald-400'
      : currentDoc.status === 'approved'
        ? 'text-teal-700 dark:text-teal-300'
        : currentDoc.status === 'cancelled' || currentDoc.status === 'reversed'
          ? 'text-rose-700 dark:text-rose-400'
          : currentDoc.status === 'pending_review' || currentDoc.isSuspended
            ? 'text-amber-700 dark:text-amber-400'
            : 'text-slate-600 dark:text-[#a8bcb4]';

  const compactInputClass =
    'w-full px-2 py-1 text-xs border border-slate-200 dark:border-[#324942] bg-paper text-slate-900 dark:text-[#e6ede9] rounded-md disabled:bg-slate-50 dark:disabled:bg-[#192723]/70';

  return (
    <>
    <div className={`space-y-3 ${printOpen ? 'no-print' : ''}`}>
      {/* Top Action & Navigation Toolbar */}
      <div className="bg-paper border border-slate-200 dark:border-[#263934] rounded-xl px-3 py-2.5 flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex flex-wrap items-center gap-1.5">
          {can('create') && (
            <button
              type="button"
              onClick={startNewInvoice}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold bg-teal-700 text-white rounded-lg hover:bg-teal-800 cursor-pointer whitespace-nowrap shrink-0"
            >
              <Plus className="w-3.5 h-3.5" />
              جديد (F2)
            </button>
          )}
          {!isEditingInvoice && !currentDoc.isPosted && currentDoc.status !== 'cancelled' && can('update') && (
            <button
              type="button"
              onClick={enterEditMode}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium border border-slate-200 dark:border-[#263934] text-slate-700 dark:text-[#c7d5cf] rounded-lg hover:bg-slate-50 dark:hover:bg-[#192723] cursor-pointer whitespace-nowrap shrink-0"
            >
              <Edit3 className="w-3.5 h-3.5" />
              تحرير (F6)
            </button>
          )}
          {isEditingInvoice && (
            <>
              <button
                type="button"
                disabled={saving}
                onClick={handleSave}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold bg-emerald-700 text-white rounded-lg hover:bg-emerald-800 cursor-pointer whitespace-nowrap shrink-0"
              >
                <Save className="w-3.5 h-3.5" />
                {saving ? 'جارٍ الحفظ...' : 'حفظ (F9)'}
              </button>
              <button
                type="button"
                onClick={handleDiscard}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium border border-slate-200 dark:border-[#263934] text-slate-700 dark:text-[#c7d5cf] rounded-lg hover:bg-slate-50 dark:hover:bg-[#192723] cursor-pointer whitespace-nowrap shrink-0"
              >
                <Undo2 className="w-3.5 h-3.5" />
                تراجع (Alt+Z)
              </button>
            </>
          )}
          {!isEditingInvoice &&
            !currentDoc.isPosted &&
            currentDoc.status !== 'cancelled' &&
            currentDoc.status !== 'approved' &&
            can('approve') && (
              <button
                type="button"
                onClick={() => handleWorkflowTransition('approved')}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold border border-emerald-300 dark:border-emerald-700/60 text-emerald-800 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/40 rounded-lg hover:bg-emerald-100 dark:hover:bg-emerald-900/50 cursor-pointer whitespace-nowrap shrink-0"
              >
                <Check className="w-3.5 h-3.5" />
                اعتماد
              </button>
            )}
          {!isEditingInvoice && !currentDoc.isPosted && currentDoc.status !== 'draft' && can('reject') && (
            <button
              type="button"
              onClick={() => handleWorkflowTransition('draft')}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium border border-slate-200 dark:border-[#263934] text-slate-700 dark:text-[#c7d5cf] rounded-lg hover:bg-slate-50 dark:hover:bg-[#192723] cursor-pointer whitespace-nowrap shrink-0"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              إرجاع لمسودة
            </button>
          )}
          {!isEditingInvoice && currentDoc.status !== 'cancelled' && can('post') && (
            <button
              type="button"
              onClick={handleTogglePost}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg cursor-pointer whitespace-nowrap shrink-0 ${
                currentDoc.isPosted
                  ? 'border border-amber-300 dark:border-amber-700/60 text-amber-800 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/40 hover:bg-amber-100 dark:hover:bg-amber-900/50'
                  : 'bg-teal-700 text-white hover:bg-teal-800'
              }`}
            >
              {currentDoc.isPosted ? <RotateCcw className="w-3.5 h-3.5" /> : <CheckCircle2 className="w-3.5 h-3.5" />}
              {currentDoc.isPosted ? 'عكس الترحيل (F4)' : 'ترحيل (F4)'}
            </button>
          )}
          {!isEditingInvoice && currentDoc.isPosted && currentDoc.status === 'posted' && can('post') && (
            <button
              type="button"
              onClick={openSalesReturnModal}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium border border-teal-200 dark:border-teal-800/60 text-teal-800 dark:text-teal-300 bg-teal-50 dark:bg-teal-950/40 rounded-lg hover:bg-teal-100 dark:hover:bg-teal-900/50 cursor-pointer whitespace-nowrap shrink-0"
            >
              <Undo2 className="w-3.5 h-3.5" />
              مرتجع
            </button>
          )}
          {can('print') && (
            <button
              type="button"
              onClick={() => setPrintOpen(true)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium border border-slate-200 dark:border-[#263934] text-slate-700 dark:text-[#c7d5cf] rounded-lg hover:bg-slate-50 dark:hover:bg-[#192723] cursor-pointer whitespace-nowrap shrink-0"
            >
              <Printer className="w-3.5 h-3.5" />
              طباعة (F8)
            </button>
          )}
          {!isEditingInvoice && !currentDoc.isPosted && currentDoc.status !== 'cancelled' && can('cancel') && (
            <button
              type="button"
              onClick={() => handleWorkflowTransition('cancelled')}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium border border-rose-200 dark:border-rose-800/60 text-rose-700 dark:text-rose-400 rounded-lg hover:bg-rose-50 dark:hover:bg-rose-950/40 cursor-pointer whitespace-nowrap shrink-0"
            >
              <Ban className="w-3.5 h-3.5" />
              إلغاء
            </button>
          )}
          {!currentDoc.isPosted && can('delete') && (
            <button
              type="button"
              onClick={() => setDeleteTarget(currentDoc)}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-rose-700 dark:text-rose-400 border border-rose-200 dark:border-rose-800/60 rounded-lg hover:bg-rose-50 dark:hover:bg-rose-950/40 cursor-pointer whitespace-nowrap shrink-0"
            >
              <Trash2 className="w-3.5 h-3.5" />
              حذف
            </button>
          )}
        </div>

        {/* Navigation & Browse + Read-Only Title Bar RefNo / EntryNo (#9) */}
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex flex-wrap items-center gap-2 text-xs pl-2.5 border-l border-slate-200 dark:border-[#263934]">
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-slate-100 dark:bg-[#192723] text-slate-800 dark:text-[#e6ede9] font-semibold">
              <span className="text-[11px] text-slate-500 dark:text-[#8fa59d]">رقم المرجع:</span>
              <span className="font-mono font-bold select-all">{currentDoc.refNo}</span>
            </span>
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-slate-100 dark:bg-[#192723] text-slate-800 dark:text-[#e6ede9] font-semibold">
              <span className="text-[11px] text-slate-500 dark:text-[#8fa59d]">رقم القيد:</span>
              <span className="font-mono font-bold select-all">{currentDoc.entryNo || '—'}</span>
            </span>
            <span className={`font-semibold ${statusTone}`}>{statusText}</span>
          </div>

          <button
            type="button"
            onClick={() => setBrowseOpen(true)}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium border border-slate-200 dark:border-[#263934] text-slate-700 dark:text-[#c7d5cf] rounded-lg hover:bg-slate-50 dark:hover:bg-[#192723] cursor-pointer whitespace-nowrap shrink-0"
          >
            <FolderOpen className="w-3.5 h-3.5 text-teal-700 dark:text-emerald-400" />
            استعراض (F7)
          </button>

          <div className="flex items-center gap-1">
            <input
              type="text"
              value={jumpRef}
              onChange={(e) => setJumpRef(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && handleJump()}
              placeholder="مرجع..."
              className="w-18 px-2 py-1 text-xs border border-slate-200 dark:border-[#324942] bg-paper text-slate-900 dark:text-[#e6ede9] rounded-lg font-mono"
            />
            <button
              type="button"
              onClick={handleJump}
              className="px-2 py-1 text-xs border border-slate-200 dark:border-[#263934] text-slate-700 dark:text-[#c7d5cf] rounded-lg hover:bg-slate-50 dark:hover:bg-[#192723] cursor-pointer whitespace-nowrap shrink-0"
            >
              انتقال
            </button>
          </div>

          <div className="flex items-center gap-1">
            <button
              type="button"
              disabled={activeIndex <= 0}
              onClick={() => invoices[0] && (setCurrentInvoiceId(invoices[0].id), setIsEditingInvoice(false))}
              className="p-1.5 border border-slate-200 dark:border-[#263934] text-slate-700 dark:text-[#c7d5cf] rounded-lg hover:bg-slate-50 dark:hover:bg-[#192723] disabled:opacity-40 cursor-pointer"
              title="الأول (Alt+Home)"
            >
              <ChevronsRight className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              disabled={activeIndex <= 0}
              onClick={() =>
                activeIndex > 0 && (setCurrentInvoiceId(invoices[activeIndex - 1].id), setIsEditingInvoice(false))
              }
              className="p-1.5 border border-slate-200 dark:border-[#263934] text-slate-700 dark:text-[#c7d5cf] rounded-lg hover:bg-slate-50 dark:hover:bg-[#192723] disabled:opacity-40 cursor-pointer"
              title="السابق (Alt+Right)"
            >
              <ChevronRight className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              disabled={activeIndex < 0 || activeIndex >= invoices.length - 1}
              onClick={() =>
                activeIndex < invoices.length - 1 &&
                (setCurrentInvoiceId(invoices[activeIndex + 1].id), setIsEditingInvoice(false))
              }
              className="p-1.5 border border-slate-200 dark:border-[#263934] text-slate-700 dark:text-[#c7d5cf] rounded-lg hover:bg-slate-50 dark:hover:bg-[#192723] disabled:opacity-40 cursor-pointer"
              title="التالي (Alt+Left)"
            >
              <ChevronLeft className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              disabled={activeIndex < 0 || activeIndex >= invoices.length - 1}
              onClick={() =>
                invoices.length > 0 &&
                (setCurrentInvoiceId(invoices[invoices.length - 1].id), setIsEditingInvoice(false))
              }
              className="p-1.5 border border-slate-200 dark:border-[#263934] text-slate-700 dark:text-[#c7d5cf] rounded-lg hover:bg-slate-50 dark:hover:bg-[#192723] disabled:opacity-40 cursor-pointer"
              title="الأخير (Alt+End)"
            >
              <ChevronsLeft className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      </div>

      {/* Main 2-Column Split (RTL: First child = Right Side Panel, Second child = Left Sales Grid & Totals) */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-3 items-start">
        {/* RIGHT PANEL (xl:col-span-4): Invoice Header, Financial Strips, Expenses, Deductions, and Item/Price Breakdown */}
        <div className="xl:col-span-4 space-y-3">
          {/* Panel A: Invoice Metadata Form */}
          <div className="bg-paper border border-slate-200 dark:border-[#263934] rounded-xl p-3.5 space-y-2.5 text-xs">
            {/* Status & Pin Toggles */}
            <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-slate-200 dark:border-[#263934]">
              <div className="flex items-center gap-2">
                <span className="font-bold text-slate-900 dark:text-[#e6ede9]">بيانات الفاتورة</span>
                <span aria-hidden="true" className="text-slate-300 dark:text-[#324942]">·</span>
                <span className={`font-semibold ${statusTone}`}>{statusText}</span>
              </div>
              <div className="flex items-center gap-3 text-slate-700 dark:text-[#c7d5cf]">
                <label className="inline-flex items-center gap-1 cursor-pointer">
                  <input
                    type="checkbox"
                    disabled={readOnly}
                    checked={currentDoc.isSuspended}
                    onChange={(e) => draft && setDraft({ ...draft, isSuspended: e.target.checked })}
                  />
                  <span>تعليق</span>
                </label>
                <label className="inline-flex items-center gap-1 cursor-pointer">
                  <input
                    type="checkbox"
                    disabled={readOnly}
                    checked={currentDoc.pinItem}
                    onChange={(e) => draft && setDraft({ ...draft, pinItem: e.target.checked })}
                  />
                  <span>تثبيت الصنف</span>
                </label>
              </div>
            </div>

            {/* Compact Label-Field Rows */}
            <div className="space-y-2">
              <div className="grid grid-cols-3 gap-2">
                <div>
                  <label className="block text-[11px] text-slate-500 dark:text-[#8fa59d] mb-0.5">نوع البيع (للمورد)</label>
                  <SearchableSelect
                    variant="compact"
                    disabled={readOnly}
                    value={currentDoc.saleType}
                    onChange={(val) =>
                      updateDraftSynced((prev) => ({ ...prev, saleType: val as SaleType }))
                    }
                    options={[
                      { value: 'آجل', label: 'آجل' },
                      { value: 'نقد', label: 'نقد' },
                      { value: 'مختلط', label: 'مختلط' },
                    ]}
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-slate-500 dark:text-[#8fa59d] mb-0.5">التاريخ</label>
                  <input
                    type="date"
                    disabled={readOnly}
                    value={currentDoc.date}
                    onChange={(e) => draft && setDraft({ ...draft, date: e.target.value })}
                    className={`${compactInputClass} tabular-nums`}
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-slate-500 dark:text-[#8fa59d] mb-0.5">مركز التسويق</label>
                  <SearchableSelect
                    variant="compact"
                    disabled={readOnly}
                    value={currentDoc.center}
                    onChange={(val) => draft && setDraft({ ...draft, center: val })}
                    options={MARKETING_CENTERS.map((c) => ({ value: c, label: c }))}
                  />
                </div>
              </div>

              <div>
                <label className="block text-[11px] text-slate-500 dark:text-[#8fa59d] mb-0.5">المزارع / المورد</label>
                <div className="flex gap-1">
                  <div className="flex-1 min-w-0">
                    <SearchableSelect
                      triggerRef={farmerSelectRef}
                      variant="compact"
                      disabled={readOnly}
                      value={currentDoc.farmerId}
                      onChange={(val) => {
                        const f = farmers.find((x) => x.id === val);
                        const grp = supplierGroups.find((g) => g.id === f?.groupId);
                        if (draft && f) {
                          const nextCommission =
                            typeof f.commissionRate === 'number' && Number.isFinite(f.commissionRate)
                              ? f.commissionRate
                              : grp?.defaultCommissionRate ?? draft.commissionRate;
                          updateDraftSynced((prev) => ({
                            ...prev,
                            farmerId: f.id,
                            farmerName: f.name,
                            accountNo: f.code,
                            extraNo: f.externalRef,
                            commissionRate: nextCommission,
                          }));
                        }
                      }}
                      options={farmers.map((f) => ({
                        value: f.id,
                        label: `${f.name} (${f.code})`,
                        subLabel: typeof f.commissionRate === 'number' ? `عمولة ${f.commissionRate}%` : undefined,
                        keywords: `${f.name} ${f.code} ${f.region}`,
                      }))}
                    />
                  </div>
                  {!readOnly && (
                    <button
                      type="button"
                      onClick={() => setQuickPartyMode('supplier')}
                      title="إضافة مورد سريع (Alt+M)"
                      className="px-2 border border-slate-200 dark:border-[#324942] rounded-md hover:bg-teal-50 dark:hover:bg-emerald-950/50 text-teal-700 dark:text-emerald-400 cursor-pointer shrink-0"
                    >
                      <UserPlus className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-[11px] text-slate-500 dark:text-[#8fa59d] mb-0.5">رقم الحساب</label>
                  <input
                    type="text"
                    disabled={readOnly}
                    value={currentDoc.accountNo}
                    onChange={(e) => draft && setDraft({ ...draft, accountNo: e.target.value })}
                    className={`${compactInputClass} font-mono`}
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-slate-500 dark:text-[#8fa59d] mb-0.5">الرقم الإضافي</label>
                  <input
                    type="text"
                    disabled={readOnly}
                    value={currentDoc.extraNo}
                    onChange={(e) => draft && setDraft({ ...draft, extraNo: e.target.value })}
                    className={`${compactInputClass} font-mono`}
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-[11px] text-slate-500 dark:text-[#8fa59d] mb-0.5">المندوب / الدلال</label>
                  <SearchableSelect
                    variant="compact"
                    disabled={readOnly}
                    value={currentDoc.brokerName}
                    onChange={(val) => draft && setDraft({ ...draft, brokerName: val })}
                    options={brokers.map((b) => ({ value: b.name, label: b.name, subLabel: b.role }))}
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-slate-500 dark:text-[#8fa59d] mb-0.5">السائق</label>
                  <input
                    type="text"
                    disabled={readOnly}
                    value={currentDoc.driverName}
                    onChange={(e) => draft && setDraft({ ...draft, driverName: e.target.value })}
                    className={compactInputClass}
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-[11px] text-slate-500 dark:text-[#8fa59d] mb-0.5">الصنف الافتراضي</label>
                  <SearchableSelect
                    triggerRef={defaultItemSelectRef}
                    variant="compact"
                    disabled={readOnly}
                    value={currentDoc.defaultItem}
                    onTriggerKeyDown={(e) => {
                      if (e.key === 'Tab' && !e.shiftKey && salesGridBodyRef.current) {
                        const gridControls = getFocusableControls(salesGridBodyRef.current);
                        if (gridControls.length > 0) {
                          e.preventDefault();
                          focusControlElement(gridControls[0]);
                        }
                      }
                    }}
                    onChange={(val) => {
                      const it = produceItems.find((p) => p.name === val);
                      draft && setDraft({ ...draft, defaultItem: val, unit: it?.defaultUnit || draft.unit });
                    }}
                    options={produceItems.map((p) => ({ value: p.name, label: p.name, subLabel: p.category }))}
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-slate-500 dark:text-[#8fa59d] mb-0.5">الوحدة</label>
                  <SearchableSelect
                    variant="compact"
                    disabled={readOnly}
                    value={currentDoc.unit}
                    onChange={(val) => draft && setDraft({ ...draft, unit: val })}
                    options={measureUnits.map((u) => ({ value: u.name, label: u.name }))}
                  />
                </div>
              </div>

              <div className="grid grid-cols-3 gap-2">
                <div>
                  <label className="block text-[11px] text-slate-500 dark:text-[#8fa59d] mb-0.5">العملة</label>
                  <SearchableSelect
                    variant="compact"
                    disabled={readOnly}
                    value={currentDoc.currencyCode}
                    onChange={(val) => {
                      const cur = currencies.find((c) => c.code === val);
                      const nextRate = cur?.exchangeRate || 1;
                      updateDraftWithAutoExpenses((prev) => ({
                        ...prev,
                        currencyCode: val,
                        exchangeRate: nextRate,
                        cashLines: prev.cashLines.map((l) => ({
                          ...l,
                          currencyCode: val,
                          exchangeRate: nextRate,
                        })),
                        creditLines: prev.creditLines.map((l) => ({
                          ...l,
                          currencyCode: val,
                          exchangeRate: nextRate,
                        })),
                      }));
                    }}
                    options={currencies.map((c) => ({ value: c.code, label: c.code, subLabel: c.name }))}
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-slate-500 dark:text-[#8fa59d] mb-0.5">سعر الصرف</label>
                  <input
                    type="number"
                    step="0.01"
                    disabled={readOnly}
                    value={currentDoc.exchangeRate}
                    onChange={(e) => {
                      const nextRate = Number(e.target.value) || 1;
                      updateDraftWithAutoExpenses((prev) => ({
                        ...prev,
                        exchangeRate: nextRate,
                        cashLines: prev.cashLines.map((l) => ({
                          ...l,
                          currencyCode: prev.currencyCode,
                          exchangeRate: nextRate,
                        })),
                        creditLines: prev.creditLines.map((l) => ({
                          ...l,
                          currencyCode: prev.currencyCode,
                          exchangeRate: nextRate,
                        })),
                      }));
                    }}
                    className={`${compactInputClass} tabular-nums`}
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-slate-500 dark:text-[#8fa59d] mb-0.5">العمولة %</label>
                  <div className="flex items-center gap-1">
                    <input
                      type="checkbox"
                      disabled={readOnly}
                      checked={currentDoc.commissionEnabled}
                      onChange={(e) =>
                        updateDraftSynced((prev) => ({ ...prev, commissionEnabled: e.target.checked }))
                      }
                      title="تفعيل احتساب العمولة"
                    />
                    <input
                      type="number"
                      step="0.5"
                      disabled={readOnly || !currentDoc.commissionEnabled}
                      value={currentDoc.commissionRate}
                      onChange={(e) =>
                        updateDraftSynced((prev) => ({ ...prev, commissionRate: Number(e.target.value) }))
                      }
                      className={`${compactInputClass} tabular-nums`}
                    />
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-[11px] text-slate-500 dark:text-[#8fa59d] mb-0.5">الصندوق</label>
                  <SearchableSelect
                    variant="compact"
                    disabled={readOnly}
                    value={currentDoc.cashboxId}
                    onChange={(val) => draft && setDraft({ ...draft, cashboxId: val })}
                    options={cashboxSelectOptions}
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-slate-500 dark:text-[#8fa59d] mb-0.5">ربط بسند أمانة</label>
                  <SearchableSelect
                    variant="compact"
                    disabled={readOnly}
                    value={currentDoc.consignmentId || ''}
                    onChange={(val) => draft && setDraft({ ...draft, consignmentId: val || undefined })}
                    options={[
                      { value: '', label: 'بدون ربط' },
                      ...consignments.map((c) => ({
                        value: c.id,
                        label: `${c.receiptNo} - ${c.item} (${formatNum(c.remainingCount)})`,
                        keywords: `${c.receiptNo} ${c.farmerName} ${c.item}`,
                      })),
                    ]}
                  />
                </div>
              </div>

              {consignmentOverQty && selectedConsignment && (
                <p className="text-[11px] text-amber-800 dark:text-amber-200 bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/60 rounded-lg px-2.5 py-1.5 font-medium">
                  تنبيه: الكمية المباعة ({formatNum(totals.totalQty)}) تتجاوز المتبقي بالسند ({formatNum(selectedConsignment.remainingCount)} {selectedConsignment.unit})
                </p>
              )}
            </div>
          </div>

          {/* Panel B: Dark-Header Calculation & Expense Strips (Matching Screenshot Right-Middle Matrix) */}
          <div className="bg-paper border border-slate-200 dark:border-[#263934] rounded-xl p-3 space-y-2.5 text-xs tabular-nums">
            {/* Strip 1: Total / Commission / Net */}
            <div className="rounded-lg overflow-hidden border border-slate-200 dark:border-[#263934]">
              <div className="grid grid-cols-3 bg-[var(--erp-sidebar-bg)] text-white text-[11px] font-semibold text-center">
                <div className="py-1.5 border-l border-white/15">الإجمالي</div>
                <div className="py-1.5 border-l border-white/15">العمولة</div>
                <div className="py-1.5">الصافي</div>
              </div>
              <div className="grid grid-cols-3 bg-paper text-center items-center">
                <div className="py-2 px-1.5 font-bold text-slate-900 dark:text-[#e6ede9] border-l border-slate-200 dark:border-[#263934]">
                  {formatNum(totals.totalSales)}
                </div>
                <div className="p-1 border-l border-slate-200 dark:border-[#263934]">
                  {readOnly ? (
                    <span className="font-semibold text-slate-800 dark:text-[#dce5e0]">
                      {formatNum(totals.appliedCommission)}
                    </span>
                  ) : (
                    <input
                      type="number"
                      disabled={!currentDoc.commissionEnabled}
                      value={currentDoc.manualCommission ?? ''}
                      placeholder={String(totals.suggestedCommission)}
                      title="العمولة اليدوية (اتركه فارغاً للاحتساب الآلي)"
                      onChange={(e) =>
                        updateDraftSynced((prev) => ({
                          ...prev,
                          manualCommission: e.target.value === '' ? null : Number(e.target.value),
                        }))
                      }
                      className="w-full px-1.5 py-1 text-center text-xs border border-slate-200 dark:border-[#324942] bg-slate-50 dark:bg-[#192723] text-slate-900 dark:text-[#e6ede9] rounded"
                    />
                  )}
                </div>
                <div className="py-2 px-1.5 font-bold text-teal-700 dark:text-emerald-400">
                  {formatNum(totals.netPayable)}
                </div>
              </div>
            </div>

            {/* Strip 2: 5-Column Expenses (Bags / Worker / Gate / Cash / Guard) with Configurable Names & Auto Modes */}
            <div className="rounded-lg overflow-hidden border border-slate-200 dark:border-[#263934]">
              <div className="grid grid-cols-5 bg-[var(--erp-sidebar-bg)] text-white text-[11px] font-semibold text-center">
                {(['bags', 'worker', 'gate', 'cash', 'guard'] as const).map((k, idx) => (
                  <div key={k} className={`py-1.5 truncate px-1 ${idx < 4 ? 'border-l border-white/15' : ''}`}>
                    {getInvoiceExpenseLabel(systemSettings.invoiceExpenseRules, k)}
                  </div>
                ))}
              </div>
              <div className="grid grid-cols-5 bg-paper">
                {(
                  [
                    { key: 'bags', val: currentDoc.expenses.bags },
                    { key: 'worker', val: currentDoc.expenses.worker },
                    { key: 'gate', val: currentDoc.expenses.gate },
                    { key: 'cash', val: currentDoc.expenses.cash },
                    { key: 'guard', val: currentDoc.expenses.guard },
                  ] as const
                ).map((expItem, i) => {
                  const rule = systemSettings.invoiceExpenseRules.find((r) => r.key === expItem.key);
                  const isAutoCalculated = Boolean(rule && rule.mode !== 'manual');
                  return (
                    <div
                      key={expItem.key}
                      className={`p-1 ${i < 4 ? 'border-l border-slate-200 dark:border-[#263934]' : ''}`}
                    >
                      <input
                        type="number"
                        min={0}
                        readOnly={isAutoCalculated}
                        disabled={readOnly || isAutoCalculated}
                        value={expItem.val}
                        title={
                          isAutoCalculated
                            ? 'يحتسب هذا المصروف تلقائياً وفق قاعدة مصروفات الفاتورة'
                            : getInvoiceExpenseLabel(systemSettings.invoiceExpenseRules, expItem.key)
                        }
                        onChange={(e) =>
                          !isAutoCalculated &&
                          updateDraftSynced((prev) => ({
                            ...prev,
                            expenses: { ...prev.expenses, [expItem.key]: Number(e.target.value) },
                          }))
                        }
                        className={`w-full px-1 py-1 text-center text-xs border rounded ${
                          isAutoCalculated
                            ? 'border-transparent bg-slate-50 dark:bg-[#192723]/70 text-teal-800 dark:text-emerald-300 font-semibold cursor-not-allowed'
                            : 'border-slate-200 dark:border-[#324942] bg-paper text-slate-900 dark:text-[#e6ede9] disabled:border-transparent disabled:bg-transparent'
                        }`}
                      />
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Strip 3: Discounts / Paid / Remaining Balance */}
            <div className="rounded-lg overflow-hidden border border-slate-200 dark:border-[#263934]">
              <div className="grid grid-cols-3 bg-[var(--erp-sidebar-bg)] text-white text-[11px] font-semibold text-center">
                <div className="py-1.5 border-l border-white/15">الخصميات</div>
                <div className="py-1.5 border-l border-white/15">المسلم</div>
                <div className="py-1.5">الباقي</div>
              </div>
              <div className="grid grid-cols-3 bg-paper text-center items-center">
                <div className="p-1 border-l border-slate-200 dark:border-[#263934]">
                  <input
                    type="number"
                    readOnly
                    disabled
                    value={calculateInvoiceTotalDeductions(currentDoc)}
                    title="إجمالي الخصميات (العمولة + أكياس + عامل + بوابة + نقد + حراسة)"
                    className="w-full px-1.5 py-1 text-center text-xs font-semibold border border-transparent bg-slate-50 dark:bg-[#192723]/70 text-slate-800 dark:text-[#dce5e0] rounded cursor-not-allowed"
                  />
                </div>
                <div className="p-1 border-l border-slate-200 dark:border-[#263934]">
                  <input
                    ref={paidAmountInputRef}
                    type="number"
                    min={0}
                    disabled={readOnly || currentDoc.saleType === 'نقد'}
                    title={
                      currentDoc.saleType === 'نقد'
                        ? 'فاتورة نقدية: يُسلم كامل الصافي تلقائياً والمتبقي صفر'
                        : 'المبلغ المسلم للمورد'
                    }
                    value={currentDoc.paidAmount}
                    onChange={(e) => draft && setDraft({ ...draft, paidAmount: Number(e.target.value) })}
                    className="w-full px-1.5 py-1 text-center text-xs border border-slate-200 dark:border-[#324942] bg-paper text-slate-900 dark:text-[#e6ede9] rounded disabled:border-transparent disabled:bg-transparent"
                  />
                </div>
                <div className="py-2 px-1.5 font-bold text-slate-900 dark:text-[#e6ede9]">
                  {formatNum(totals.remainingBalance)}
                </div>
              </div>
            </div>
            {currentDoc.saleType === 'نقد' && (
              <p className="text-[11px] text-teal-700 dark:text-emerald-400">
                فاتورة نقدية للمورد: يُسلم كامل صافي الفاتورة ({formatNum(totals.netPayable)}) والمتبقي صفر.
              </p>
            )}

            {/* Notes */}
            <div>
              <label className="block text-[11px] text-slate-500 dark:text-[#8fa59d] mb-0.5">ملاحظات الفاتورة</label>
              <input
                ref={notesInputRef}
                type="text"
                disabled={readOnly}
                value={currentDoc.notes}
                placeholder="ملاحظات البيع أو التسليم..."
                onChange={(e) => draft && setDraft({ ...draft, notes: e.target.value })}
                className={compactInputClass}
              />
            </div>
          </div>

          {/* Panel C: Item & Price Breakdown Table (Bottom Right, Matching Screenshot) */}
          <div className="bg-paper border border-slate-200 dark:border-[#263934] rounded-xl overflow-hidden text-xs">
            <div className="bg-[var(--erp-sidebar-bg)] text-white px-3 py-2 flex items-center justify-between">
              <span className="font-bold">تجميع المبيعات حسب الصنف والسعر</span>
              <span className="font-mono font-bold tabular-nums text-emerald-300">
                {formatNum(totals.totalQty)} {currentDoc.unit}
              </span>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full tabular-nums text-right">
                <thead className="bg-slate-50 dark:bg-[#192723] text-slate-600 dark:text-[#a8bcb4] border-b border-slate-200 dark:border-[#263934]">
                  <tr>
                    <th className="px-2.5 py-1.5 w-8 text-center">م</th>
                    <th className="px-2.5 py-1.5">الصنف</th>
                    <th className="px-2.5 py-1.5 text-center">الكمية</th>
                    <th className="px-2.5 py-1.5 text-left">السعر</th>
                    <th className="px-2.5 py-1.5 text-left">المبلغ</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-[#22342f] text-slate-800 dark:text-[#dce5e0]">
                  {priceBreakdown.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="px-3 py-4 text-center text-slate-400 dark:text-[#738a82]">
                        لا توجد مبيعات مسجلة
                      </td>
                    </tr>
                  ) : (
                    priceBreakdown.map((r, i) => (
                      <tr key={`${r.item}_${r.price}`} className="hover:bg-slate-50/70 dark:hover:bg-[#192723]/60">
                        <td className="px-2.5 py-1.5 text-center text-slate-500 dark:text-[#8fa59d]">{i + 1}</td>
                        <td className="px-2.5 py-1.5 font-medium">{r.item}</td>
                        <td className="px-2.5 py-1.5 text-center font-semibold">{formatNum(r.qty)}</td>
                        <td className="px-2.5 py-1.5 text-left text-rose-700 dark:text-rose-400 font-medium">
                          {formatNum(r.price)}
                        </td>
                        <td className="px-2.5 py-1.5 text-left font-bold text-slate-900 dark:text-[#e6ede9]">
                          {formatNum(r.total)}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>

        {/* LEFT PANEL (xl:col-span-8): Unified Daily Sales Grid + Cash/Credit Tafqeet Totals + Bottom Metrics */}
        <div className="xl:col-span-8 space-y-3">
          {/* Unified Sales Table */}
          <div className="bg-paper border border-slate-200 dark:border-[#263934] rounded-xl overflow-hidden">
            {/* Grid Header & Line Controls */}
            <div className="px-3.5 py-2.5 border-b border-slate-200 dark:border-[#263934] flex flex-wrap items-center justify-between gap-2.5">
              <div className="flex flex-wrap items-center gap-3">
                <h3 className="text-sm font-bold text-slate-900 dark:text-[#e6ede9]">
                  حركة المبيعات اليومية ({unifiedLines.length})
                </h3>

                <div className="flex items-center gap-1 p-0.5 bg-slate-100 dark:bg-[#192723] rounded-lg text-xs">
                  <button
                    type="button"
                    onClick={() => setLineFilter('all')}
                    className={`px-2.5 py-1 rounded-md font-medium transition-colors cursor-pointer whitespace-nowrap ${
                      lineFilter === 'all'
                        ? 'bg-paper text-slate-900 dark:text-[#e6ede9] shadow-xs'
                        : 'text-slate-600 dark:text-[#8fa59d] hover:text-slate-900 dark:hover:text-[#e6ede9]'
                    }`}
                  >
                    الكل ({currentDoc.cashLines.length + currentDoc.creditLines.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setLineFilter('cash')}
                    className={`px-2.5 py-1 rounded-md font-medium transition-colors cursor-pointer whitespace-nowrap ${
                      lineFilter === 'cash'
                        ? 'bg-paper text-teal-800 dark:text-emerald-300 shadow-xs'
                        : 'text-slate-600 dark:text-[#8fa59d] hover:text-slate-900 dark:hover:text-[#e6ede9]'
                    }`}
                  >
                    نقد ({currentDoc.cashLines.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setLineFilter('credit')}
                    className={`px-2.5 py-1 rounded-md font-medium transition-colors cursor-pointer whitespace-nowrap ${
                      lineFilter === 'credit'
                        ? 'bg-paper text-amber-800 dark:text-amber-300 shadow-xs'
                        : 'text-slate-600 dark:text-[#8fa59d] hover:text-slate-900 dark:hover:text-[#e6ede9]'
                    }`}
                  >
                    آجل ({currentDoc.creditLines.length})
                  </button>
                </div>
              </div>

              {!readOnly && (
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={addCashLine}
                    className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold bg-teal-50 dark:bg-emerald-950/50 text-teal-800 dark:text-emerald-300 border border-teal-200 dark:border-emerald-800/60 rounded-lg hover:bg-teal-100 dark:hover:bg-emerald-900/50 cursor-pointer whitespace-nowrap shrink-0"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    سطر نقدي
                  </button>
                  <button
                    type="button"
                    onClick={addCreditLine}
                    className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-300 border border-amber-200 dark:border-amber-800/60 rounded-lg hover:bg-amber-100 dark:hover:bg-amber-900/50 cursor-pointer whitespace-nowrap shrink-0"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    سطر آجل
                  </button>
                </div>
              )}
            </div>

            {creditLimitWarnings.length > 0 && (
              <div className="mx-3.5 mt-3 p-2.5 rounded-lg bg-amber-50 dark:bg-amber-950/40 border border-amber-300 dark:border-amber-800/70 text-amber-900 dark:text-amber-200 text-xs flex items-start gap-2">
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-amber-600 dark:text-amber-400" />
                <div className="space-y-0.5">
                  <div className="font-bold">تنبيه تجاوز سقف الائتمان للعملاء:</div>
                  {creditLimitWarnings.map((w) => (
                    <div key={w.customerId} className="tabular-nums">
                      • {w.customerName}: الرصيد المتوقع {formatNum(w.balance)} يتجاوز السقف المعتمد ({formatNum(w.limit)}) بمقدار {formatNum(w.excess)}
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Main Unified High-Density Table */}
            <div className="overflow-auto max-h-[470px]">
              <table className="w-full text-xs text-right tabular-nums">
                <thead className="bg-[var(--erp-sidebar-bg)] text-white sticky top-0 z-10">
                  <tr>
                    <th className="px-2.5 py-2.5 w-9 text-center font-semibold">م</th>
                    <th className="px-2.5 py-2.5 min-w-[100px] font-semibold">الصنف</th>
                    <th className="px-2.5 py-2.5 w-20 text-center font-semibold">العدد</th>
                    <th className="px-2.5 py-2.5 w-24 text-left font-semibold">السعر</th>
                    <th className="px-2.5 py-2.5 w-24 text-left font-semibold">المبلغ</th>
                    <th className="px-2.5 py-2.5 w-16 text-center font-semibold">النوع</th>
                    <th className="px-2.5 py-2.5 min-w-[175px] font-semibold">المستفيد (الدلال / العميل)</th>
                    {systemSettings.enableInvoiceFees && (
                      <th className="px-2.5 py-2.5 w-20 text-left font-semibold">الرسوم</th>
                    )}
                    {systemSettings.showInvoiceLineDate && (
                      <th className="px-2.5 py-2.5 w-28 text-center font-semibold">التاريخ</th>
                    )}
                    {!readOnly && <th className="px-2 py-2.5 w-9"></th>}
                  </tr>
                </thead>
                <tbody ref={salesGridBodyRef} className="divide-y divide-slate-100 dark:divide-[#22342f]">
                  {unifiedLines.length === 0 ? (
                    <tr>
                      <td
                        colSpan={
                          7 +
                          (systemSettings.enableInvoiceFees ? 1 : 0) +
                          (systemSettings.showInvoiceLineDate ? 1 : 0) +
                          (!readOnly ? 1 : 0)
                        }
                        className="px-4 py-10 text-center text-slate-400 dark:text-[#738a82]"
                      >
                        لا توجد حركات مبيعات مسجلة في هذه الفاتورة.
                      </td>
                    </tr>
                  ) : (
                    unifiedLines.map((row, globalIdx) => {
                      const isCash = row.kind === 'cash';
                      const line = row.line;
                      const isLastGridRow = globalIdx === unifiedLines.length - 1;
                      const lineTotal = roundMoney((Number(line.qty) || 0) * (Number(line.price) || 0));

                      return (
                        <tr
                          key={line.id}
                          onFocusCapture={() => setFocusedRowId(line.id)}
                          className={`hover:bg-slate-50/90 dark:hover:bg-[#192723]/70 ${
                            focusedRowId === line.id
                              ? 'bg-teal-50/40 dark:bg-emerald-950/25'
                              : globalIdx % 2 === 1
                                ? 'bg-slate-50/40 dark:bg-[#192723]/25'
                                : ''
                          }`}
                        >
                          <td className="px-2.5 py-1.5 text-center text-slate-500 dark:text-[#8fa59d] font-mono">
                            {globalIdx + 1}
                          </td>

                          {/* Item */}
                          <td className="p-1.5">
                            <SearchableSelect
                              variant="compact"
                              disabled={readOnly}
                              value={line.item}
                              onChange={(val) => {
                                updateDraftWithAutoExpenses((prev) => {
                                  if (isCash) {
                                    const next = [...prev.cashLines];
                                    next[row.indexInKind] = { ...row.line, item: val };
                                    return { ...prev, cashLines: next };
                                  }
                                  const next = [...prev.creditLines];
                                  const buyer = creditBuyers.find((b) => b.id === row.line.customerId);
                                  const itemDef = produceItems.find((p) => p.name === val);
                                  const resolvedFee = resolveInvoiceLineFee({
                                    settings: systemSettings,
                                    buyer,
                                    item: itemDef,
                                  });
                                  next[row.indexInKind] = {
                                    ...row.line,
                                    item: val,
                                    fees: resolvedFee.amount,
                                  };
                                  return { ...prev, creditLines: next };
                                });
                              }}
                              options={produceItems.map((p) => ({ value: p.name, label: p.name, subLabel: p.category }))}
                            />
                          </td>

                          {/* Qty */}
                          <td className="p-1.5">
                            <input
                              type="number"
                              min={0}
                              disabled={readOnly}
                              value={line.qty ? line.qty : ''}
                              placeholder="0"
                              onChange={(e) => {
                                const qty = e.target.value === '' ? 0 : Math.max(0, Number(e.target.value) || 0);
                                updateDraftWithAutoExpenses(
                                  (prev) => {
                                    if (isCash) {
                                      const next = [...prev.cashLines];
                                      next[row.indexInKind] = { ...row.line, qty };
                                      return { ...prev, cashLines: next };
                                    }
                                    const next = [...prev.creditLines];
                                    next[row.indexInKind] = { ...row.line, qty };
                                    return { ...prev, creditLines: next };
                                  },
                                  true
                                );
                              }}
                              className="w-full px-2 py-1 text-center border border-slate-200 dark:border-[#324942] bg-paper text-slate-900 dark:text-[#e6ede9] rounded disabled:border-transparent disabled:bg-transparent font-semibold"
                            />
                          </td>

                          {/* Price */}
                          <td className="p-1.5">
                            <input
                              type="number"
                              min={0}
                              disabled={readOnly}
                              value={line.price ? line.price : ''}
                              placeholder="0"
                              onKeyDown={(e) => {
                                if (e.key === 'Enter' && !readOnly) {
                                  if (isLastGridRow && isBlankInvoiceRow(line)) {
                                    e.preventDefault();
                                    focusDeductionsArea();
                                    return;
                                  }
                                  if (!systemSettings.enterKeyNavigation) {
                                    if (isCash && row.indexInKind === currentDoc.cashLines.length - 1) {
                                      e.preventDefault();
                                      addCashLine();
                                    } else if (!isCash && row.indexInKind === currentDoc.creditLines.length - 1) {
                                      e.preventDefault();
                                      addCreditLine();
                                    }
                                  }
                                }
                              }}
                              onChange={(e) => {
                                const price = e.target.value === '' ? 0 : Math.max(0, Number(e.target.value) || 0);
                                updateDraftWithAutoExpenses(
                                  (prev) => {
                                    if (isCash) {
                                      const next = [...prev.cashLines];
                                      next[row.indexInKind] = { ...row.line, price };
                                      return { ...prev, cashLines: next };
                                    }
                                    const next = [...prev.creditLines];
                                    next[row.indexInKind] = { ...row.line, price };
                                    return { ...prev, creditLines: next };
                                  },
                                  true
                                );
                              }}
                              className="w-full px-2 py-1 text-left border border-slate-200 dark:border-[#324942] bg-paper text-rose-700 dark:text-rose-400 font-semibold rounded disabled:border-transparent disabled:bg-transparent"
                            />
                          </td>

                          {/* Amount */}
                          <td className="px-2.5 py-1.5 text-left font-bold text-slate-900 dark:text-[#e6ede9]">
                            {formatNum(lineTotal)}
                          </td>

                          {/* Sale Kind */}
                          <td className="px-2 py-1.5 text-center font-semibold">
                            <span className={isCash ? 'text-teal-700 dark:text-emerald-400' : 'text-amber-700 dark:text-amber-400'}>
                              {isCash ? 'نقد' : 'آجل'}
                            </span>
                          </td>

                          {/* Party (Broker for Cash, Customer for Credit) */}
                          <td className="p-1.5">
                            {isCash ? (
                              <SearchableSelect
                                variant="compact"
                                disabled={readOnly}
                                value={row.line.brokerName}
                                onTriggerKeyDown={(e) => {
                                  if (
                                    e.key === 'Tab' &&
                                    !e.shiftKey &&
                                    isLastGridRow &&
                                    !systemSettings.showInvoiceLineDate
                                  ) {
                                    e.preventDefault();
                                    focusDeductionsArea();
                                  }
                                }}
                                onChange={(val) => {
                                  if (!draft) return;
                                  const next = [...draft.cashLines];
                                  next[row.indexInKind] = { ...row.line, brokerName: val };
                                  setDraft({ ...draft, cashLines: next });
                                }}
                                options={brokers.map((b) => ({ value: b.name, label: b.name, subLabel: b.role }))}
                              />
                            ) : (
                              <div className="flex gap-1">
                                <div className="flex-1 min-w-0">
                                  <SearchableSelect
                                    variant="compact"
                                    disabled={readOnly}
                                    value={row.line.customerId}
                                    onTriggerKeyDown={(e) => {
                                      if (
                                        e.key === 'Tab' &&
                                        !e.shiftKey &&
                                        isLastGridRow &&
                                        !systemSettings.showInvoiceLineDate &&
                                        !systemSettings.enableInvoiceFees
                                      ) {
                                        e.preventDefault();
                                        focusDeductionsArea();
                                      }
                                    }}
                                    onChange={(val) => {
                                      if (!draft) return;
                                      const c = creditBuyers.find((x) => x.id === val);
                                      const itemDef = produceItems.find((p) => p.name === row.line.item);
                                      const resolvedFee = resolveInvoiceLineFee({
                                        settings: systemSettings,
                                        buyer: c,
                                        item: itemDef,
                                      });
                                      const next = [...draft.creditLines];
                                      next[row.indexInKind] = {
                                        ...row.line,
                                        customerId: val,
                                        customerName: c?.name || '',
                                        fees: resolvedFee.amount,
                                      };
                                      setDraft({ ...draft, creditLines: next });
                                    }}
                                    options={creditBuyers.map((c) => ({
                                      value: c.id,
                                      label: `${c.name}${c.sourceType === 'supplier' ? ' (مورد عميل)' : ''}`,
                                      subLabel: c.code,
                                      keywords: `${c.name} ${c.code}`,
                                    }))}
                                  />
                                </div>
                                {!readOnly && (
                                  <button
                                    type="button"
                                    tabIndex={-1}
                                    onClick={() => {
                                      setQuickTargetLineId(row.line.id);
                                      setQuickPartyMode('customer');
                                    }}
                                    title="عميل سريع (Alt+C)"
                                    className="px-1.5 border border-slate-200 dark:border-[#324942] rounded hover:bg-teal-50 dark:hover:bg-emerald-950/50 text-teal-700 dark:text-emerald-400 cursor-pointer shrink-0"
                                  >
                                    +
                                  </button>
                                )}
                              </div>
                            )}
                          </td>

                          {/* Fees */}
                          {systemSettings.enableInvoiceFees && (
                            <td className="p-1.5">
                              {isCash ? (
                                <div className="text-center text-slate-400 dark:text-[#738a82]">—</div>
                              ) : (
                                (() => {
                                  const buyer = creditBuyers.find((b) => b.id === row.line.customerId);
                                  const itemDef = produceItems.find((p) => p.name === row.line.item);
                                  const feeState = resolveInvoiceLineFee({
                                    settings: systemSettings,
                                    buyer,
                                    item: itemDef,
                                  });
                                  const canEditFee = Boolean(
                                    !readOnly && feeState.enabled && systemSettings.allowEditInvoiceFees
                                  );
                                  return (
                                    <input
                                      type="number"
                                      min={0}
                                      disabled={!canEditFee}
                                      value={row.line.fees}
                                      onKeyDown={(e) => {
                                        if (
                                          e.key === 'Tab' &&
                                          !e.shiftKey &&
                                          isLastGridRow &&
                                          !systemSettings.showInvoiceLineDate
                                        ) {
                                          e.preventDefault();
                                          focusDeductionsArea();
                                        }
                                      }}
                                      title={
                                        !feeState.enabled
                                          ? 'الرسوم غير مفعلة لهذا العميل أو الصنف'
                                          : !systemSettings.allowEditInvoiceFees
                                            ? 'تعديل الرسوم في الفاتورة معطل من إعدادات النظام'
                                            : 'مبلغ الرسوم'
                                      }
                                      onChange={(e) => {
                                        if (!draft || !canEditFee) return;
                                        const next = [...draft.creditLines];
                                        next[row.indexInKind] = { ...row.line, fees: Number(e.target.value) };
                                        setDraft({ ...draft, creditLines: next });
                                      }}
                                      className="w-full px-2 py-1 text-left border border-slate-200 dark:border-[#324942] bg-paper text-slate-900 dark:text-[#e6ede9] rounded disabled:border-transparent disabled:bg-transparent disabled:text-slate-400 dark:disabled:text-[#738a82]"
                                    />
                                  );
                                })()
                              )}
                            </td>
                          )}

                          {/* Line Date */}
                          {systemSettings.showInvoiceLineDate && (
                            <td className="p-1.5">
                              {readOnly ? (
                                <div className="text-center text-slate-600 dark:text-[#a8bcb4]">
                                  {formatDateSlash(line.date || currentDoc.date)}
                                </div>
                              ) : (
                                <input
                                  type="date"
                                  value={line.date || currentDoc.date}
                                  onKeyDown={(e) => {
                                    if (e.key === 'Tab' && !e.shiftKey && isLastGridRow) {
                                      e.preventDefault();
                                      focusDeductionsArea();
                                    }
                                  }}
                                  onChange={(e) => {
                                    if (!draft) return;
                                    if (isCash) {
                                      const next = [...draft.cashLines];
                                      next[row.indexInKind] = { ...row.line, date: e.target.value };
                                      setDraft({ ...draft, cashLines: next });
                                    } else {
                                      const next = [...draft.creditLines];
                                      next[row.indexInKind] = { ...row.line, date: e.target.value };
                                      setDraft({ ...draft, creditLines: next });
                                    }
                                  }}
                                  className="w-full px-1.5 py-1 border border-slate-200 dark:border-[#324942] bg-paper text-slate-900 dark:text-[#e6ede9] rounded"
                                />
                              )}
                            </td>
                          )}

                          {/* Delete row */}
                          {!readOnly && (
                            <td className="p-1.5 text-center">
                              <button
                                type="button"
                                tabIndex={-1}
                                onClick={() => {
                                  updateDraftWithAutoExpenses((prev) =>
                                    isCash
                                      ? { ...prev, cashLines: prev.cashLines.filter((c) => c.id !== line.id) }
                                      : { ...prev, creditLines: prev.creditLines.filter((c) => c.id !== line.id) }
                                  );
                                }}
                                className="text-rose-600 dark:text-rose-400 hover:text-rose-800 dark:hover:text-rose-300 cursor-pointer"
                                title="حذف السطر"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </td>
                          )}
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>

          {/* Totals & Arabic Tafqeet Rows (Directly Below Sales Grid, Matching Screenshot) */}
          <div className="bg-paper border border-slate-200 dark:border-[#263934] rounded-xl p-3 space-y-2.5 text-xs tabular-nums">
            <div className="space-y-2">
              {/* Cash Total + Tafqeet */}
              <div className="grid grid-cols-1 md:grid-cols-12 gap-2 items-center">
                <div className="md:col-span-5 flex items-center justify-between gap-2 bg-slate-50 dark:bg-[#192723] border border-slate-200 dark:border-[#263934] rounded-lg px-3 py-1.5">
                  <span className="font-semibold text-slate-700 dark:text-[#c7d5cf]">إجمالي النقد</span>
                  <div className="flex items-center gap-2">
                    <span className="px-2 py-0.5 rounded border border-slate-200 dark:border-[#324942] bg-paper text-rose-700 dark:text-rose-400 font-bold">
                      {formatNum(totals.cashQty)}
                    </span>
                    <span className="text-slate-500 dark:text-[#8fa59d]">{currencyShort}</span>
                    <span className="font-bold text-slate-900 dark:text-[#e6ede9] min-w-[78px] text-left">
                      {formatNum(totals.cashTotal)}
                    </span>
                  </div>
                </div>
                <div className="md:col-span-7 bg-[var(--erp-sidebar-bg)] text-white rounded-lg px-3 py-1.5 font-medium text-center truncate">
                  {tafqeet(totals.cashTotal, currencyLabel, currencyFraction)}
                </div>
              </div>

              {/* Credit Total + Tafqeet */}
              <div className="grid grid-cols-1 md:grid-cols-12 gap-2 items-center">
                <div className="md:col-span-5 flex items-center justify-between gap-2 bg-slate-50 dark:bg-[#192723] border border-slate-200 dark:border-[#263934] rounded-lg px-3 py-1.5">
                  <span className="font-semibold text-slate-700 dark:text-[#c7d5cf]">إجمالي الآجل</span>
                  <div className="flex items-center gap-2">
                    <span className="px-2 py-0.5 rounded border border-slate-200 dark:border-[#324942] bg-paper text-rose-700 dark:text-rose-400 font-bold">
                      {formatNum(totals.creditQty)}
                    </span>
                    <span className="text-slate-500 dark:text-[#8fa59d]" title="إجمالي رسوم الآجل">
                      رسوم {formatNum(totals.creditFees)}
                    </span>
                    <span className="font-bold text-slate-900 dark:text-[#e6ede9] min-w-[78px] text-left">
                      {formatNum(totals.creditTotal)}
                    </span>
                  </div>
                </div>
                <div className="md:col-span-7 bg-[var(--erp-sidebar-bg)] text-white rounded-lg px-3 py-1.5 font-medium text-center truncate">
                  {tafqeet(totals.creditTotal, currencyLabel, currencyFraction)}
                </div>
              </div>

              {/* Grand Total + Tafqeet */}
              <div className="grid grid-cols-1 md:grid-cols-12 gap-2 items-center">
                <div className="md:col-span-5 flex items-center justify-between gap-2 bg-teal-50/70 dark:bg-emerald-950/35 border border-teal-200 dark:border-emerald-800/50 rounded-lg px-3 py-1.5">
                  <span className="font-bold text-slate-900 dark:text-[#e6ede9]">الإجمالي الكلي</span>
                  <div className="flex items-center gap-2">
                    <span className="px-2 py-0.5 rounded border border-teal-200 dark:border-emerald-800/60 bg-paper text-rose-700 dark:text-rose-400 font-bold">
                      {formatNum(totals.totalQty)}
                    </span>
                    <span className="text-slate-600 dark:text-[#a8bcb4]">{currencyShort}</span>
                    <span className="font-bold text-teal-800 dark:text-emerald-300 min-w-[78px] text-left">
                      {formatNum(totals.totalSales)}
                    </span>
                  </div>
                </div>
                <div className="md:col-span-7 bg-teal-800 dark:bg-emerald-900 text-white rounded-lg px-3 py-1.5 font-semibold text-center truncate">
                  {tafqeet(totals.totalSales, currencyLabel, currencyFraction)}
                </div>
              </div>
            </div>

            {/* Bottom 5-Metric Summary Strip */}
            <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 pt-2 border-t border-slate-200 dark:border-[#263934]">
              <div className="px-2.5 py-2 rounded-lg bg-slate-50 dark:bg-[#192723] border border-slate-200 dark:border-[#263934]">
                <div className="text-[11px] text-slate-500 dark:text-[#8fa59d]">إجمالي المبيعات</div>
                <div className="font-bold text-slate-900 dark:text-[#e6ede9] mt-0.5">
                  {formatNum(totals.totalSales)} {currentDoc.currencyCode}
                </div>
              </div>
              <div className="px-2.5 py-2 rounded-lg bg-slate-50 dark:bg-[#192723] border border-slate-200 dark:border-[#263934]">
                <div className="text-[11px] text-slate-500 dark:text-[#8fa59d]">
                  العمولة ({currentDoc.commissionEnabled ? `${currentDoc.commissionRate}%` : 'معطلة'})
                </div>
                <div className="font-bold text-slate-900 dark:text-[#e6ede9] mt-0.5">
                  {formatNum(totals.appliedCommission)}
                </div>
              </div>
              <div className="px-2.5 py-2 rounded-lg bg-slate-50 dark:bg-[#192723] border border-slate-200 dark:border-[#263934]">
                <div className="text-[11px] text-slate-500 dark:text-[#8fa59d]">إجمالي الخصميات</div>
                <div className="font-bold text-slate-900 dark:text-[#e6ede9] mt-0.5">
                  {formatNum(calculateInvoiceTotalDeductions(currentDoc))}
                </div>
              </div>
              <div className="px-2.5 py-2 rounded-lg bg-teal-50/60 dark:bg-emerald-950/35 border border-teal-200 dark:border-emerald-800/50">
                <div className="text-[11px] text-teal-800 dark:text-emerald-300">صافي المستحق للمزارع</div>
                <div className="font-bold text-teal-900 dark:text-emerald-200 mt-0.5">
                  {formatNum(totals.netPayable)} {currentDoc.currencyCode}
                </div>
              </div>
              <div className="px-2.5 py-2 rounded-lg bg-slate-50 dark:bg-[#192723] border border-slate-200 dark:border-[#263934]">
                <div className="text-[11px] text-slate-500 dark:text-[#8fa59d]">
                  المتبقي (مسلم {formatNum(currentDoc.paidAmount)})
                </div>
                <div className="font-bold text-slate-900 dark:text-[#e6ede9] mt-0.5">
                  {formatNum(totals.remainingBalance)} {currentDoc.currencyCode}
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Invoices Browse Strip */}
      <div className="bg-paper border border-slate-200 dark:border-[#263934] rounded-xl p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h3 className="text-sm font-bold text-slate-900 dark:text-[#e6ede9]">جدول استعراض فواتير الموردين</h3>
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 dark:text-[#738a82] absolute right-2.5 top-1/2 -translate-y-1/2" />
              <input
                ref={searchInputRef}
                type="text"
                value={stripSearch}
                onChange={(e) => setStripSearch(e.target.value)}
                placeholder="بحث برقم الفاتورة أو المورد (F3)..."
                className="pr-8 pl-3 py-1.5 border border-slate-200 dark:border-[#324942] bg-paper text-slate-900 dark:text-[#e6ede9] rounded-lg w-56"
              />
            </div>
            <div className="w-48">
              <SearchableSelect
                variant="compact"
                value={stripFarmerId}
                onChange={setStripFarmerId}
                placeholder="كل الموردين"
                options={[
                  { value: '', label: 'كل الموردين' },
                  ...farmers.map((f) => ({ value: f.id, label: f.name, subLabel: f.code })),
                ]}
              />
            </div>
            <input
              type="date"
              value={stripFromDate}
              onChange={(e) => setStripFromDate(e.target.value)}
              title="من تاريخ"
              className="px-2.5 py-1.5 border border-slate-200 dark:border-[#324942] bg-paper text-slate-900 dark:text-[#e6ede9] rounded-lg tabular-nums"
            />
            <span className="text-slate-400 dark:text-[#738a82]">إلى</span>
            <input
              type="date"
              value={stripToDate}
              onChange={(e) => setStripToDate(e.target.value)}
              title="إلى تاريخ"
              className="px-2.5 py-1.5 border border-slate-200 dark:border-[#324942] bg-paper text-slate-900 dark:text-[#e6ede9] rounded-lg tabular-nums"
            />
            <input
              type="date"
              value={stripDate}
              onChange={(e) => setStripDate(e.target.value)}
              title="تاريخ محدد"
              className="px-2.5 py-1.5 border border-slate-200 dark:border-[#324942] bg-paper text-slate-900 dark:text-[#e6ede9] rounded-lg tabular-nums"
            />
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-xs text-right tabular-nums">
            <thead className="bg-slate-50 dark:bg-[#192723] border-b border-slate-200 dark:border-[#263934] text-slate-600 dark:text-[#a8bcb4]">
              <tr>
                <th className="px-3 py-2">رقم الفاتورة</th>
                <th className="px-3 py-2">التاريخ</th>
                <th className="px-3 py-2">المورد</th>
                <th className="px-3 py-2">الصنف</th>
                <th className="px-3 py-2 text-left">العدد</th>
                <th className="px-3 py-2 text-left">الإجمالي</th>
                <th className="px-3 py-2 text-left">الصافي</th>
                <th className="px-3 py-2">الحالة</th>
                <th className="px-3 py-2 text-left">إجراء</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-[#22342f]">
              {recentStripInvoices.map((inv) => {
                const t = calculateInvoiceTotals(inv);
                const active = inv.id === currentDoc.id;
                return (
                  <tr
                    key={inv.id}
                    className={
                      active ? 'bg-teal-50/50 dark:bg-emerald-950/35' : 'hover:bg-slate-50 dark:hover:bg-[#192723]/70'
                    }
                  >
                    <td className="px-3 py-2 font-mono font-semibold text-slate-900 dark:text-[#e6ede9]">{inv.refNo}</td>
                    <td className="px-3 py-2 text-slate-600 dark:text-[#a8bcb4]">{formatDateSlash(inv.date)}</td>
                    <td className="px-3 py-2 font-medium text-slate-900 dark:text-[#e6ede9]">{inv.farmerName}</td>
                    <td className="px-3 py-2 text-slate-700 dark:text-[#c7d5cf]">{inv.defaultItem}</td>
                    <td className="px-3 py-2 text-left text-slate-700 dark:text-[#c7d5cf]">{formatNum(t.totalQty)}</td>
                    <td className="px-3 py-2 text-left text-slate-700 dark:text-[#c7d5cf]">{formatNum(t.totalSales)}</td>
                    <td className="px-3 py-2 text-left font-semibold text-teal-800 dark:text-emerald-300">
                      {formatNum(t.netPayable)}
                    </td>
                    <td className="px-3 py-2">
                      <span
                        className={
                          inv.isPosted
                            ? 'text-emerald-700 dark:text-emerald-400 font-medium'
                            : inv.isSuspended
                              ? 'text-amber-700 dark:text-amber-400 font-medium'
                              : 'text-slate-600 dark:text-[#a8bcb4]'
                        }
                      >
                        {inv.isPosted ? 'مرحلة' : inv.isSuspended ? 'معلقة' : 'مسودة'}
                      </span>
                    </td>
                    <td className="px-3 py-2 text-left">
                      <button
                        type="button"
                        onClick={() => {
                          setCurrentInvoiceId(inv.id);
                          setIsEditingInvoice(false);
                        }}
                        className="px-2.5 py-1 border border-slate-200 dark:border-[#324942] text-slate-700 dark:text-[#c7d5cf] rounded hover:bg-paper dark:hover:bg-[#192723] cursor-pointer"
                      >
                        فتح
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* Modals */}
      <BrowseInvoicesModal
        open={browseOpen}
        onClose={() => setBrowseOpen(false)}
        onSelect={(id) => {
          setCurrentInvoiceId(id);
          setIsEditingInvoice(false);
        }}
      />

      <QuickAddPartyModal
        mode={quickPartyMode}
        onClose={() => {
          setQuickPartyMode(null);
          setQuickTargetLineId(null);
        }}
        onCreatedSupplier={(s) => {
          if (draft) {
            const grp = supplierGroups.find((g) => g.id === s.groupId);
            const resolvedCommission =
              typeof s.commissionRate === 'number' && Number.isFinite(s.commissionRate)
                ? s.commissionRate
                : grp?.defaultCommissionRate ?? draft.commissionRate;
            setDraft({
              ...draft,
              farmerId: s.id,
              farmerName: s.name,
              accountNo: s.code,
              extraNo: s.externalRef,
              commissionRate: resolvedCommission,
            });
          }
        }}
        onCreatedCustomer={(c) => {
          if (draft) {
            if (quickTargetLineId) {
              setDraft({
                ...draft,
                creditLines: draft.creditLines.map((l) => {
                  if (l.id !== quickTargetLineId) return l;
                  const itemDef = produceItems.find((p) => p.name === l.item);
                  const resolvedFee = resolveInvoiceLineFee({
                    settings: systemSettings,
                    buyer: c,
                    item: itemDef,
                  });
                  return { ...l, customerId: c.id, customerName: c.name, fees: resolvedFee.amount };
                }),
              });
            } else {
              const itemDef = produceItems.find((p) => p.name === draft.defaultItem);
              const resolvedFee = resolveInvoiceLineFee({
                settings: systemSettings,
                buyer: c,
                item: itemDef,
              });
              const newLine: CreditSaleLine = {
                id: generateId('crl'),
                item: draft.defaultItem,
                customerId: c.id,
                customerName: c.name,
                qty: 0,
                price: 0,
                fees: resolvedFee.amount,
                currencyCode: draft.currencyCode,
                exchangeRate: draft.exchangeRate,
                date: draft.date,
                sortOrder: draft.creditLines.length + 1,
              };
              updateDraftWithAutoExpenses((prev) => ({ ...prev, creditLines: [...prev.creditLines, newLine] }));
            }
          }
        }}
      />
    </div>

    <PrintModal open={printOpen} onClose={() => setPrintOpen(false)} invoice={currentDoc} />

      <DeleteConfirmModal
        invoice={deleteTarget}
        onClose={() => setDeleteTarget(null)}
        onConfirm={async (reason) => {
          if (!deleteTarget) return;
          if (!isOnline || isOfflineSession) {
            notify('warning', 'حذف الفواتير يتطلب اتصالاً بالإنترنت وتسجيل الدخول السحابي.');
            return;
          }
          try {
            await softDeleteRecord('invoices', deleteTarget.id, reason, `فاتورة #${deleteTarget.refNo}`);
            notify('success', `تم نقل الفاتورة #${deleteTarget.refNo} إلى سلة المحذوفات`);
            const remaining = invoices.filter((i) => i.id !== deleteTarget.id);
            setCurrentInvoiceId(remaining[0]?.id || null);
            setIsEditingInvoice(false);
          } catch (err) {
            notify('error', err instanceof Error ? err.message : 'تعذر حذف الفاتورة');
          }
        }}
      />

      {returnModalOpen && currentDoc && (
        <div className="fixed inset-0 z-50 bg-slate-900/55 backdrop-blur-[2px] flex items-center justify-center p-4">
          <form
            onSubmit={handleSubmitSalesReturn}
            className="bg-paper border border-slate-200 dark:border-[#263934] rounded-xl shadow-xl w-full max-w-md p-5 space-y-4"
          >
            <div className="flex items-center justify-between border-b border-slate-200 dark:border-[#263934] pb-3">
              <h3 className="font-bold text-slate-900 dark:text-[#e6ede9]">
                تسجيل مرتجع مبيعات — فاتورة #{currentDoc.refNo}
              </h3>
              <button
                type="button"
                onClick={() => setReturnModalOpen(false)}
                className="text-slate-400 dark:text-[#8fa59d] hover:text-slate-700 dark:hover:text-[#e6ede9] cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="grid grid-cols-2 gap-3 text-xs">
              <div className="col-span-2">
                <label className="block text-slate-600 dark:text-[#a8bcb4] mb-1">الصنف المرتجع</label>
                <SearchableSelect
                  value={returnItem}
                  onChange={setReturnItem}
                  options={produceItems.map((p) => ({ value: p.name, label: p.name, subLabel: p.category }))}
                />
              </div>
              <div>
                <label className="block text-slate-600 dark:text-[#a8bcb4] mb-1">الكمية المرتجعة</label>
                <input
                  type="number"
                  min={0.5}
                  step="0.5"
                  required
                  value={returnQty}
                  onChange={(e) => setReturnQty(Number(e.target.value))}
                  className="w-full border border-slate-300 dark:border-[#324942] rounded-lg px-3 py-2 bg-paper text-slate-900 dark:text-[#e6ede9] tabular-nums"
                />
              </div>
              <div>
                <label className="block text-slate-600 dark:text-[#a8bcb4] mb-1">سعر الوحدة</label>
                <input
                  type="number"
                  min={1}
                  required
                  value={returnPrice}
                  onChange={(e) => setReturnPrice(Number(e.target.value))}
                  className="w-full border border-slate-300 dark:border-[#324942] rounded-lg px-3 py-2 bg-paper text-slate-900 dark:text-[#e6ede9] tabular-nums"
                />
              </div>
              <div>
                <label className="block text-slate-600 dark:text-[#a8bcb4] mb-1">تاريخ المرتجع</label>
                <input
                  type="date"
                  required
                  value={returnDate}
                  onChange={(e) => setReturnDate(e.target.value)}
                  className="w-full border border-slate-300 dark:border-[#324942] rounded-lg px-3 py-2 bg-paper text-slate-900 dark:text-[#e6ede9] tabular-nums"
                />
              </div>
              <div>
                <label className="block text-slate-600 dark:text-[#a8bcb4] mb-1">معالجة المرتجع</label>
                <SearchableSelect
                  value={returnRefundTarget}
                  onChange={(val) => setReturnRefundTarget(val as 'cash' | 'customer')}
                  options={[
                    { value: 'cash', label: 'رد نقدي من الصندوق' },
                    { value: 'customer', label: 'تخفيض ذمة عميل آجل' },
                  ]}
                />
              </div>
              {returnRefundTarget === 'customer' && (
                <div className="col-span-2">
                  <label className="block text-slate-600 dark:text-[#a8bcb4] mb-1">العميل الآجل</label>
                  <SearchableSelect
                    value={returnCustomerId}
                    onChange={setReturnCustomerId}
                    options={creditBuyers.map((c) => ({
                      value: c.id,
                      label: `${c.name}${c.sourceType === 'supplier' ? ' (مورد عميل)' : ''}`,
                      subLabel: c.code,
                    }))}
                  />
                </div>
              )}
              <div className="col-span-2">
                <label className="block text-slate-600 dark:text-[#a8bcb4] mb-1">ملاحظات / سبب المرتجع</label>
                <input
                  value={returnNotes}
                  onChange={(e) => setReturnNotes(e.target.value)}
                  placeholder="سبب الرد..."
                  className="w-full border border-slate-300 dark:border-[#324942] rounded-lg px-3 py-2 bg-paper text-slate-900 dark:text-[#e6ede9]"
                />
              </div>
            </div>
            <div className="p-3 bg-slate-50 dark:bg-[#192723] rounded-lg flex justify-between items-center text-xs tabular-nums">
              <span className="text-slate-600 dark:text-[#a8bcb4]">قيمة المرتجع المحتسبة:</span>
              <strong className="text-sm text-teal-800 dark:text-emerald-300">
                {formatNum(roundMoney(returnQty * returnPrice))} {currentDoc.currencyCode}
              </strong>
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setReturnModalOpen(false)}
                className="px-4 py-2 text-xs border border-slate-300 dark:border-[#324942] rounded-lg text-slate-700 dark:text-[#c7d5cf] cursor-pointer"
              >
                إلغاء
              </button>
              <button
                type="submit"
                disabled={returnSubmitting || returnQty <= 0 || returnPrice <= 0}
                className="px-5 py-2 text-xs bg-teal-700 text-white rounded-lg hover:bg-teal-800 disabled:opacity-50 cursor-pointer"
              >
                {returnSubmitting ? 'جارٍ التسجيل...' : 'تأكيد المرتجع وترحيل القيد'}
              </button>
            </div>
          </form>
        </div>
      )}
    </>
  );
};

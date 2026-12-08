import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeftRight,
  CheckCircle2,
  Download,
  Edit3,
  FileSpreadsheet,
  Landmark,
  Lock,
  Pause,
  Play,
  Plus,
  Printer,
  Repeat,
  RotateCcw,
  Trash2,
  Wallet,
  X,
} from 'lucide-react';
import { useErp } from '../context/ErpContext';
import { ORG_ID } from '../data/seedData';
import {
  deleteRecurringTemplate,
  executeRecurringTemplate,
  reverseVoucherBatch,
  saveCashboxClosure,
  saveMasterRecord,
  saveRecurringTemplate,
  saveVoucherBatch,
  softDeleteRecord,
  transferBetweenCashboxes,
} from '../services/erpService';
import {
  Cashbox,
  CashboxClosure,
  RecurringFrequency,
  RecurringTemplate,
  SortState,
  Voucher,
} from '../types/accounting';
import {
  buildCashboxOrCollectorOptions,
  computeCashboxStatement,
  exportToCsv,
  extractCollectorBrokerId,
  formatDateSlash,
  formatNum,
  generateId,
  generateUniqueDocCode,
  getDefaultDocumentDateRange,
  isCollectorCashboxId,
  nextSortState,
  roundMoney,
  sortTableRows,
} from '../utils/format';
import { useShortcutAction } from '../utils/shortcuts';
import { DescriptionAutocompleteInput } from './DescriptionAutocompleteInput';
import { PrintableCashVoucher } from './PrintableCashVoucher';
import { ReportLetterhead } from './PrintableVoucher';
import { PaginationControls, usePagination } from './PaginationControls';
import { SearchableSelect } from './SearchableSelect';
import { SortableTh } from './SortableTh';

type SubView = 'vouchers' | 'recurring' | 'cashboxes' | 'statement' | 'closures';

const VOUCHER_FREQ_LABELS: Record<RecurringFrequency, string> = {
  weekly: 'أسبوعي',
  monthly: 'شهري',
  quarterly: 'ربع سنوي',
  custom_days: 'كل فترة أيام',
};

export const VouchersAndCashbox: React.FC = () => {
  const {
    vouchers,
    recurringTemplates,
    invoices,
    loans,
    settlements,
    cashboxes,
    cashboxClosures,
    currencies,
    farmers,
    creditBuyers,
    brokers,
    chartAccounts,
    systemSettings,
    preselectedVoucherDraft,
    setPreselectedVoucherDraft,
    userProfile,
    activeOrgId,
    isOnline,
    isOfflineSession,
    saveWithOfflineFallback,
    can,
    notify,
  } = useErp();

  const defaultRange = useMemo(() => getDefaultDocumentDateRange(systemSettings), [systemSettings]);
  const [view, setView] = useState<SubView>('vouchers');
  const [filterType, setFilterType] = useState<'all' | 'receipt' | 'payment'>('all');
  const [voucherFromDate, setVoucherFromDate] = useState(defaultRange.fromDate);
  const [voucherToDate, setVoucherToDate] = useState(defaultRange.toDate);

  // Voucher batch builder state
  const [editingLines, setEditingLines] = useState<Voucher[] | null>(null);
  const [removedLineIds, setRemovedLineIds] = useState<string[]>([]);
  const [activeBatchLineIdx, setActiveBatchLineIdx] = useState<number | null>(null);
  const [printBatch, setPrintBatch] = useState<Voucher[] | null>(null);

  // Recurring voucher modal state
  const [recurringModalOpen, setRecurringModalOpen] = useState(false);
  const [recurringSaving, setRecurringSaving] = useState(false);
  const [recurringForm, setRecurringForm] = useState<{
    id?: string;
    title: string;
    frequency: RecurringFrequency;
    intervalDays: number;
    nextRunDate: string;
    endDate: string;
    autoPost: boolean;
  }>({
    title: '',
    frequency: 'monthly',
    intervalDays: 30,
    nextRunDate: new Date().toISOString().slice(0, 10),
    endDate: '',
    autoPost: false,
  });

  // Cashbox modal & transfer state
  const [editingCashbox, setEditingCashbox] = useState<Cashbox | null>(null);
  const [transferModalOpen, setTransferModalOpen] = useState(false);
  const [transferForm, setTransferForm] = useState({
    fromId: cashboxes[0]?.id || '',
    toId: cashboxes[1]?.id || '',
    date: new Date().toISOString().slice(0, 10),
    amount: 0,
    receivedAmount: 0,
    reference: '',
    notes: '',
  });

  // Statement filter state
  const [statementCashboxId, setStatementCashboxId] = useState<string>(cashboxes[0]?.id || '');
  const [stmtFromDate, setStmtFromDate] = useState(() => defaultRange.fromDate || '2026-01-01');
  const [stmtToDate, setStmtToDate] = useState(() => defaultRange.toDate || '2026-12-31');

  useEffect(() => {
    setVoucherFromDate(defaultRange.fromDate);
    setVoucherToDate(defaultRange.toDate);
    if (defaultRange.fromDate) setStmtFromDate(defaultRange.fromDate);
    if (defaultRange.toDate) setStmtToDate(defaultRange.toDate);
  }, [defaultRange.fromDate, defaultRange.toDate]);

  const voucherRecurringTemplates = useMemo(
    () => recurringTemplates.filter((t) => t.targetType === 'voucher' && !t.deletedAt),
    [recurringTemplates]
  );

  // Closure modal state
  const [closureForm, setClosureForm] = useState<CashboxClosure | null>(null);
  const [printClosure, setPrintClosure] = useState<CashboxClosure | null>(null);

  // Column sort state (Req #8)
  const [vouchersSort, setVouchersSort] = useState<SortState<string> | null>(null);
  const [statementSort, setStatementSort] = useState<SortState<string> | null>(null);
  const [closuresSort, setClosuresSort] = useState<SortState<string> | null>(null);

  // Autocomplete suggestions for voucher description / notes (Req #1)
  const voucherNoteSuggestions = useMemo(() => {
    const activeType = editingLines?.[0]?.type;
    const seen = new Set<string>();
    const list: string[] = [];
    const pushUnique = (val?: string) => {
      const clean = String(val || '').trim();
      if (!clean || seen.has(clean)) return;
      seen.add(clean);
      list.push(clean);
    };
    if (activeType) {
      for (const v of vouchers) {
        if (v.type === activeType) pushUnique(v.notes);
      }
    }
    for (const v of vouchers) {
      pushUnique(v.notes);
    }
    const standardPhrases =
      activeType === 'payment'
        ? [
            'دفعة تحت الحساب للمزارع',
            'سداد مستحقات ومصاريف الفاتورة',
            'سداد دفعة نقدية لمورد',
            'عهدة مصاريف تشغيلية / دلال',
            'تسوية حساب نقدية',
          ]
        : [
            'تحصيل مبيعات آجلة من العميل',
            'سداد دفعة من حساب الفاتورة',
            'تحصيل عهدة مبيعات من الدلال',
            'توريد نقدي إلى الصندوق الرئيسي',
            'تسوية حساب نقدية',
          ];
    for (const phrase of standardPhrases) pushUnique(phrase);
    return list;
  }, [vouchers, editingLines]);

  const resolveCashboxLabel = (cashboxId: string) => {
    const cb = cashboxes.find((c) => c.id === cashboxId);
    if (cb) return cb.name;
    if (isCollectorCashboxId(cashboxId)) {
      const br = brokers.find((b) => b.id === extractCollectorBrokerId(cashboxId));
      return `متحصل: ${br?.name || extractCollectorBrokerId(cashboxId)}`;
    }
    return cashboxId;
  };

  // Group vouchers by batchId
  const voucherBatches = useMemo(() => {
    const groups = new Map<string, Voucher[]>();
    for (const v of vouchers) {
      if (filterType !== 'all' && v.type !== filterType) continue;
      if (voucherFromDate && v.date < voucherFromDate) continue;
      if (voucherToDate && v.date > voucherToDate) continue;
      const key = v.batchId || v.id;
      const arr = groups.get(key) || [];
      arr.push(v);
      groups.set(key, arr);
    }
    return Array.from(groups.entries()).map(([batchId, lines]) => ({
      batchId,
      first: lines[0],
      lines,
      totalAmount: roundMoney(lines.reduce((s, l) => s + (Number(l.amount) || 0) * (Number(l.exchangeRate) || 1), 0)),
    }));
  }, [vouchers, filterType, voucherFromDate, voucherToDate]);

  const sortedVoucherBatches = useMemo(
    () =>
      sortTableRows(voucherBatches, vouchersSort, {
        voucherNo: (r) => r.first.voucherNo,
        type: (r) => (r.first.invoiceRef === 'TRANSFER' ? 'تحويل' : r.first.type === 'receipt' ? 'قبض' : 'صرف'),
        date: (r) => r.first.date,
        partyName: (r) => r.first.partyName,
        cashbox: (r) => resolveCashboxLabel(r.first.cashboxId),
        linesCount: (r) => r.lines.length,
        totalAmount: (r) => r.totalAmount,
        status: (r) => (r.first.status === 'reversed' ? 2 : r.first.isPosted ? 1 : 0),
      }),
    [voucherBatches, vouchersSort, cashboxes, brokers]
  );

  const sortedClosures = useMemo(
    () =>
      sortTableRows(cashboxClosures, closuresSort, {
        closureNo: (r) => r.closureNo,
        cashboxName: (r) => r.cashboxName,
        date: (r) => r.date,
        expectedClosing: (r) => r.expectedClosing,
        actualCounted: (r) => r.actualCounted,
        variance: (r) => r.variance,
        bankStatementRef: (r) => r.bankStatementRef || '',
      }),
    [cashboxClosures, closuresSort]
  );

  const vouchersPagination = usePagination(sortedVoucherBatches, 25);
  const closuresPagination = usePagination(sortedClosures, 25);

  const leafChartAccounts = useMemo(
    () => chartAccounts.filter((a) => !a.isGroup && !a.deletedAt),
    [chartAccounts]
  );

  const voucherCashboxOptions = useMemo(() => {
    const opts = buildCashboxOrCollectorOptions({
      cashboxes,
      brokers,
      showCollectorsInCashboxes: systemSettings.showCollectorsInCashboxes,
      defaultCurrencyCode: currencies[0]?.code || 'YER',
    });
    const list = opts.map((o) => ({
      value: o.id,
      label: o.label,
      subLabel: o.currencyCode,
      keywords: o.kind === 'collector' ? 'متحصل دلال' : o.kind === 'bank' ? 'بنك' : 'صندوق نقدي',
    }));
    if (editingLines?.[0]?.cashboxId && !list.some((x) => x.value === editingLines[0].cashboxId)) {
      const cid = editingLines[0].cashboxId;
      if (isCollectorCashboxId(cid)) {
        const bId = extractCollectorBrokerId(cid);
        const br = brokers.find((b) => b.id === bId);
        list.push({
          value: cid,
          label: `متحصل: ${br?.name || bId}`,
          subLabel: editingLines[0].currencyCode,
          keywords: 'متحصل',
        });
      }
    }
    return list;
  }, [cashboxes, brokers, systemSettings.showCollectorsInCashboxes, currencies, editingLines]);

  const resolveCashboxDisplayName = (cashboxId: string) => {
    const cb = cashboxes.find((c) => c.id === cashboxId);
    if (cb) return cb.name;
    if (isCollectorCashboxId(cashboxId)) {
      const br = brokers.find((b) => b.id === extractCollectorBrokerId(cashboxId));
      return `متحصل: ${br?.name || extractCollectorBrokerId(cashboxId)}`;
    }
    return cashboxId;
  };

  // Pre-fill voucher builder if navigated from ledger/invoice
  useEffect(() => {
    if (preselectedVoucherDraft) {
      const today = new Date().toISOString().slice(0, 10);
      const batchId = generateId('batch');
      const vNo = generateUniqueDocCode(preselectedVoucherDraft.type === 'receipt' ? 'RV' : 'PV');
      setEditingLines([
        {
          id: generateId('v'),
          voucherNo: vNo,
          batchId,
          type: preselectedVoucherDraft.type,
          partyType: preselectedVoucherDraft.partyType,
          date: today,
          partyId: preselectedVoucherDraft.partyId,
          partyName: preselectedVoucherDraft.partyName,
          amount: 0,
          currencyCode: currencies[0]?.code || 'YER',
          exchangeRate: currencies[0]?.exchangeRate || 1,
          cashboxId: cashboxes[0]?.id || 'cb_1',
          notes: '',
          invoiceRef: preselectedVoucherDraft.invoiceRef || '',
          status: 'draft',
          isPosted: false,
          orgId: activeOrgId || ORG_ID,
          createdBy: userProfile?.uid || '',
        },
      ]);
      setView('vouchers');
      setPreselectedVoucherDraft(null);
    }
  }, [preselectedVoucherDraft, setPreselectedVoucherDraft, currencies, cashboxes, userProfile]);

  const startNewVoucher = (type: 'receipt' | 'payment') => {
    const today = new Date().toISOString().slice(0, 10);
    const batchId = generateId('batch');
    const vNo = `${type === 'receipt' ? 'RV' : 'PV'}-${Math.floor(3000 + vouchers.length + 1)}`;
    const defaultParty = type === 'receipt' ? creditBuyers[0] : farmers[0];
    setRemovedLineIds([]);
    setEditingLines([
      {
        id: generateId('v'),
        voucherNo: vNo,
        batchId,
        type,
        partyType: type === 'receipt' ? 'customer' : 'supplier',
        date: today,
        partyId: defaultParty?.id || '',
        partyName: defaultParty?.name || '',
        amount: 0,
        currencyCode: currencies[0]?.code || 'YER',
        exchangeRate: currencies[0]?.exchangeRate || 1,
        cashboxId: cashboxes[0]?.id || 'cb_1',
        notes: '',
        invoiceRef: '',
        status: 'draft',
        isPosted: false,
        orgId: activeOrgId || ORG_ID,
        createdBy: userProfile?.uid || '',
      },
    ]);
  };

  const addBatchLine = () => {
    if (!editingLines || editingLines.length === 0) return;
    const base = editingLines[0];
    setEditingLines([
      ...editingLines,
      {
        ...base,
        id: generateId('v'),
        amount: 0,
        notes: '',
        invoiceRef: '',
      },
    ]);
  };

  const removeActiveBatchLine = () => {
    if (!editingLines || editingLines.length <= 1) return;
    const idx =
      activeBatchLineIdx !== null && activeBatchLineIdx >= 0 && activeBatchLineIdx < editingLines.length
        ? activeBatchLineIdx
        : editingLines.length - 1;
    const removed = editingLines[idx];
    if (removed) setRemovedLineIds((prev) => [...prev, removed.id]);
    setEditingLines(editingLines.filter((_, i) => i !== idx));
  };

  useShortcutAction((action) => {
    if (action === 'action:new' && view === 'vouchers' && can('create')) startNewVoucher('receipt');
    if (action === 'grid:add-row' && editingLines && editingLines.length > 0) addBatchLine();
    if (action === 'grid:delete-row' && editingLines && editingLines.length > 1) removeActiveBatchLine();
    if (action === 'action:toggle-post' && editingLines && editingLines.length > 0) {
      const toggledType = editingLines[0].type === 'receipt' ? 'payment' : 'receipt';
      setEditingLines(editingLines.map((l) => ({ ...l, type: toggledType })));
    }
    if (action === 'action:save' && editingLines && editingLines.length > 0) {
      const shouldAutoPost = Boolean(systemSettings.autoPostEntries && isOnline && !isOfflineSession && can('post'));
      void handleSaveBatch(shouldAutoPost);
    }
    if (
      action === 'action:print' &&
      can('print') &&
      (printBatch || printClosure || view === 'statement' || view === 'vouchers' || view === 'closures')
    ) {
      window.print();
    }
  });

  const openSaveVoucherRecurringModal = () => {
    if (!editingLines || editingLines.length === 0) return;
    if (editingLines.some((l) => !l.partyId || l.amount <= 0)) {
      notify('warning', 'يرجى تحديد الجهة وإدخال مبلغ أكبر من صفر لكل سطر قبل الحفظ كسند دوري.');
      return;
    }
    const first = editingLines[0];
    setRecurringForm({
      id: undefined,
      title: first.notes || `${first.type === 'receipt' ? 'سند قبض دوري' : 'سند صرف دوري'} (${first.partyName})`,
      frequency: 'monthly',
      intervalDays: 30,
      nextRunDate: first.date || new Date().toISOString().slice(0, 10),
      endDate: '',
      autoPost: false,
    });
    setRecurringModalOpen(true);
  };

  const handleSaveVoucherRecurring = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingLines || editingLines.length === 0) return;
    if (!can('create')) {
      notify('error', 'ليس لديك صلاحية إنشاء سندات دورية.');
      return;
    }
    if (!isOnline || isOfflineSession) {
      notify('warning', 'حفظ السندات الدورية يتطلب اتصالاً بالإنترنت وتسجيل الدخول السحابي.');
      return;
    }
    setRecurringSaving(true);
    try {
      const first = editingLines[0];
      const tplPayload: Omit<RecurringTemplate, 'id' | 'orgId' | 'createdBy'> & { id?: string } = {
        id: recurringForm.id,
        title: recurringForm.title.trim(),
        targetType: 'voucher',
        frequency: recurringForm.frequency,
        intervalDays: recurringForm.frequency === 'custom_days' ? recurringForm.intervalDays : undefined,
        startDate: recurringForm.nextRunDate,
        nextRunDate: recurringForm.nextRunDate,
        endDate: recurringForm.endDate || undefined,
        isActive: true,
        autoPost: recurringForm.autoPost,
        runCount: 0,
        voucherPayload: {
          type: first.type,
          cashboxId: first.cashboxId,
          currencyCode: first.currencyCode,
          exchangeRate: first.exchangeRate,
          invoiceRef: first.invoiceRef || undefined,
          items: editingLines.map((l) => ({
            id: l.id || generateId('rvi'),
            partyType: l.partyType,
            partyId: l.partyId,
            partyName: l.partyName,
            amount: l.amount,
            notes: l.notes || recurringForm.title.trim(),
          })),
        },
      };
      await saveRecurringTemplate(tplPayload, !recurringForm.id);
      notify('success', `تم حفظ السند الدوري "${recurringForm.title}" بنجاح`);
      setRecurringModalOpen(false);
      setEditingLines(null);
      setView('recurring');
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'تعذر حفظ السند الدوري');
    } finally {
      setRecurringSaving(false);
    }
  };

  const getPartyOptions = (pType: Voucher['partyType']) => {
    if (pType === 'customer') {
      return creditBuyers.map((c) => ({
        id: c.id,
        name: c.sourceType === 'supplier' ? `${c.name} (مورد عميل)` : c.name,
      }));
    }
    if (pType === 'supplier') return farmers.map((f) => ({ id: f.id, name: f.name }));
    if (pType === 'broker') return brokers.map((b) => ({ id: b.id, name: b.name }));
    return chartAccounts.filter((a) => !a.isGroup).map((a) => ({ id: a.id, name: `${a.code} - ${a.name}` }));
  };

  const handleSaveBatch = async (postNow: boolean) => {
    if (!editingLines) return;
    if (editingLines.some((l) => !l.partyId || l.amount <= 0)) {
      notify('error', 'يجب تحديد الجهة وإدخال مبلغ أكبر من صفر لكل سطر');
      return;
    }
    try {
      const scopedLines = editingLines.map((l) => ({ ...l, orgId: activeOrgId }));
      const offlineLines = scopedLines.map((l) => ({
        ...l,
        status: 'draft' as const,
        isPosted: false,
      }));
      const first = scopedLines[0];
      const { savedOffline } = await saveWithOfflineFallback({
        onlineAction: () => saveVoucherBatch(scopedLines, postNow, removedLineIds),
        offlineDraft: {
          idempotencyKey: `vch_${first.batchId}`,
          orgId: activeOrgId,
          entityType: 'voucher',
          title: `${first.type === 'receipt' ? 'سند قبض' : 'سند صرف'} #${first.voucherNo} - ${first.partyName}`,
          payload: offlineLines,
          isNew: true,
          createdAt: new Date().toISOString(),
          syncStatus: 'pending',
        },
      });
      if (savedOffline) {
        notify(
          'info',
          postNow
            ? 'لا يوجد اتصال حالياً، تم حفظ السند كمسودة محلياً للمزامنة والترحيل عند عودة الشبكة.'
            : 'تم حفظ مسودة السند محلياً وسيتم مزامنتها تلقائياً عند توفر الاتصال.'
        );
      } else {
        notify('success', postNow ? 'تم حفظ وترحيل السند وتوليد القيد المحاسبي' : 'تم حفظ مسودة السند');
      }
      setEditingLines(null);
      setRemovedLineIds([]);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'تعذر حفظ السند');
    }
  };

  // Cashbox balances computed uniformly via computeCashboxStatement
  const cashboxBalances = useMemo(() => {
    const map = new Map<string, { receipts: number; payments: number; current: number }>();
    for (const cb of cashboxes) {
      const stmt = computeCashboxStatement({ cashbox: cb, vouchers, invoices, loans, settlements });
      map.set(cb.id, {
        receipts: stmt.allTimeIn,
        payments: stmt.allTimeOut,
        current: stmt.allTimeClosing,
      });
    }
    return map;
  }, [cashboxes, vouchers, invoices, loans, settlements]);

  const currencyBalanceTotals = useMemo(() => {
    const byCur = new Map<string, number>();
    let baseEquivalent = 0;
    for (const cb of cashboxes) {
      const bal = cashboxBalances.get(cb.id)?.current ?? cb.openingBalance;
      const cur = currencies.find((c) => c.code === cb.currencyCode);
      const rate = cur?.exchangeRate || 1;
      byCur.set(cb.currencyCode, roundMoney((byCur.get(cb.currencyCode) || 0) + bal / rate));
      baseEquivalent = roundMoney(baseEquivalent + bal);
    }
    return {
      byCurrency: Array.from(byCur.entries()).map(([code, amount]) => ({ code, amount })),
      baseEquivalent,
    };
  }, [cashboxes, cashboxBalances, currencies]);

  const activeStatementCashbox = useMemo(
    () => cashboxes.find((c) => c.id === statementCashboxId) || cashboxes[0] || null,
    [cashboxes, statementCashboxId]
  );

  const statementData = useMemo(() => {
    if (!activeStatementCashbox) return null;
    return computeCashboxStatement({
      cashbox: activeStatementCashbox,
      vouchers,
      invoices,
      loans,
      settlements,
      fromDate: stmtFromDate,
      toDate: stmtToDate,
    });
  }, [activeStatementCashbox, vouchers, invoices, loans, settlements, stmtFromDate, stmtToDate]);

  const sortedStatementRows = useMemo(
    () =>
      sortTableRows(statementData?.rows || [], statementSort, {
        date: (r) => r.date,
        refNo: (r) => r.refNo,
        description: (r) => r.description,
        cashIn: (r) => r.cashIn,
        cashOut: (r) => r.cashOut,
        runningBalance: (r) => r.runningBalance,
      }),
    [statementData, statementSort]
  );

  const statementPagination = usePagination(sortedStatementRows, 25);

  const openTransferModal = () => {
    const cb1 = cashboxes[0];
    const cb2 = cashboxes[1] || cashboxes[0];
    setTransferForm({
      fromId: cb1?.id || '',
      toId: cb2?.id || '',
      date: new Date().toISOString().slice(0, 10),
      amount: 0,
      receivedAmount: 0,
      reference: '',
      notes: '',
    });
    setTransferModalOpen(true);
  };

  const openClosureForCashbox = (cb: Cashbox) => {
    const today = new Date().toISOString().slice(0, 10);
    const todayStmt = computeCashboxStatement({
      cashbox: cb,
      vouchers,
      invoices,
      loans,
      settlements,
      fromDate: today,
      toDate: today,
    });
    const expected = cashboxBalances.get(cb.id)?.current ?? cb.openingBalance;

    setClosureForm({
      id: generateId('cls'),
      closureNo: generateUniqueDocCode('CLS'),
      cashboxId: cb.id,
      cashboxName: cb.name,
      date: today,
      currencyCode: cb.currencyCode,
      openingBalance: todayStmt.periodOpeningBalance,
      totalReceipts: todayStmt.totalIn,
      totalPayments: todayStmt.totalOut,
      expectedClosing: expected,
      actualCounted: expected,
      variance: 0,
      bankStatementRef: '',
      notes: '',
      status: 'posted',
      orgId: activeOrgId || ORG_ID,
      createdBy: userProfile?.uid || '',
    });
  };

  return (
    <div className="space-y-4">
      <div className="bg-paper border border-slate-200 dark:border-[#263934] rounded-xl p-4 flex flex-wrap items-center justify-between gap-3 no-print">
        <div className="flex flex-wrap items-center gap-1.5 bg-slate-100 dark:bg-[#192723] p-1 rounded-lg">
          <button onClick={() => setView('vouchers')} className={`px-3 py-1.5 text-xs font-semibold rounded-md cursor-pointer whitespace-nowrap ${view === 'vouchers' ? 'bg-paper text-teal-800 dark:text-emerald-300 shadow-xs' : 'text-slate-600 dark:text-[#a8bcb4]'}`}>
            سندات القبض والصرف
          </button>
          <button onClick={() => setView('recurring')} className={`inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold rounded-md cursor-pointer whitespace-nowrap ${view === 'recurring' ? 'bg-paper text-teal-800 dark:text-emerald-300 shadow-xs' : 'text-slate-600 dark:text-[#a8bcb4]'}`}>
            <Repeat className="w-3.5 h-3.5" />
            السندات الدورية ({voucherRecurringTemplates.length})
          </button>
          <button onClick={() => setView('cashboxes')} className={`px-3 py-1.5 text-xs font-semibold rounded-md cursor-pointer whitespace-nowrap ${view === 'cashboxes' ? 'bg-paper text-teal-800 dark:text-emerald-300 shadow-xs' : 'text-slate-600 dark:text-[#a8bcb4]'}`}>
            الصناديق والبنوك
          </button>
          <button onClick={() => setView('statement')} className={`px-3 py-1.5 text-xs font-semibold rounded-md cursor-pointer whitespace-nowrap ${view === 'statement' ? 'bg-paper text-teal-800 dark:text-emerald-300 shadow-xs' : 'text-slate-600 dark:text-[#a8bcb4]'}`}>
            كشف حركة الصندوق
          </button>
          <button onClick={() => setView('closures')} className={`px-3 py-1.5 text-xs font-semibold rounded-md cursor-pointer whitespace-nowrap ${view === 'closures' ? 'bg-paper text-teal-800 dark:text-emerald-300 shadow-xs' : 'text-slate-600 dark:text-[#a8bcb4]'}`}>
            إقفال اليومية والتسوية البنكية
          </button>
        </div>

        {view === 'vouchers' && (
          <div className="flex flex-wrap items-center gap-2">
            <input
              type="date"
              value={voucherFromDate}
              onChange={(e) => setVoucherFromDate(e.target.value)}
              title="من تاريخ"
              className="border border-slate-300 dark:border-[#324942] bg-paper text-slate-900 dark:text-[#e6ede9] rounded-lg px-2 py-1 text-xs tabular-nums"
            />
            <span className="text-xs text-slate-400">إلى</span>
            <input
              type="date"
              value={voucherToDate}
              onChange={(e) => setVoucherToDate(e.target.value)}
              title="إلى تاريخ"
              className="border border-slate-300 dark:border-[#324942] bg-paper text-slate-900 dark:text-[#e6ede9] rounded-lg px-2 py-1 text-xs tabular-nums"
            />
            <div className="w-36">
              <SearchableSelect
                variant="compact"
                value={filterType}
                onChange={(val) => setFilterType(val as 'all' | 'receipt' | 'payment')}
                options={[
                  { value: 'all', label: 'كل السندات' },
                  { value: 'receipt', label: 'سندات القبض' },
                  { value: 'payment', label: 'سندات الصرف' },
                ]}
              />
            </div>
            {can('print') && (
              <button
                type="button"
                onClick={() => window.print()}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 border border-slate-300 dark:border-[#324942] text-slate-700 dark:text-[#c7d5cf] text-xs font-medium rounded-lg hover:bg-slate-50 dark:hover:bg-[#192723] whitespace-nowrap cursor-pointer"
              >
                <Printer className="w-3.5 h-3.5" />
                طباعة PDF
              </button>
            )}
            {can('create') && (
              <>
                <button onClick={() => startNewVoucher('receipt')} className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-emerald-700 text-white text-xs font-medium rounded-lg hover:bg-emerald-800 whitespace-nowrap cursor-pointer">
                  <Plus className="w-3.5 h-3.5" />
                  سند قبض جديد
                </button>
                <button onClick={() => startNewVoucher('payment')} className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-amber-700 text-white text-xs font-medium rounded-lg hover:bg-amber-800 whitespace-nowrap cursor-pointer">
                  <Plus className="w-3.5 h-3.5" />
                  سند صرف جديد
                </button>
              </>
            )}
          </div>
        )}

        {view === 'cashboxes' && (
          <div className="flex flex-wrap items-center gap-2">
            {can('post') && cashboxes.length >= 2 && (
              <button
                onClick={openTransferModal}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 border border-teal-700 dark:border-emerald-700 text-teal-800 dark:text-emerald-300 text-xs font-semibold rounded-lg hover:bg-teal-50 dark:hover:bg-emerald-950/50 cursor-pointer"
              >
                <ArrowLeftRight className="w-4 h-4" />
                تحويل بين الصناديق والبنوك
              </button>
            )}
            {can('create') && (
              <button
                onClick={() =>
                  setEditingCashbox({
                    id: generateId('cb'),
                    name: '',
                    kind: 'cashbox',
                    currencyCode: currencies[0]?.code || 'YER',
                    openingBalance: 0,
                    orgId: activeOrgId || ORG_ID,
                    createdBy: userProfile?.uid || '',
                  })
                }
                className="inline-flex items-center gap-1.5 px-4 py-2 bg-teal-700 text-white text-xs font-medium rounded-lg hover:bg-teal-800 cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                صندوق / حساب بنكي جديد
              </button>
            )}
          </div>
        )}
      </div>

      {/* VOUCHERS LIST */}
      {view === 'vouchers' && (
        <>
          <div className="bg-paper border border-slate-200 dark:border-[#263934] rounded-xl overflow-hidden no-print">
            <table className="w-full text-sm">
              <thead className="bg-slate-50 dark:bg-[#192723] border-b border-slate-200 dark:border-[#263934] text-slate-600 dark:text-[#a8bcb4]">
                <tr>
                  <SortableTh label="رقم السند" sortKey="voucherNo" sort={vouchersSort} onSort={(k) => setVouchersSort((prev) => nextSortState(prev, k))} className="px-4 py-3 text-right" />
                  <SortableTh label="النوع" sortKey="type" sort={vouchersSort} onSort={(k) => setVouchersSort((prev) => nextSortState(prev, k))} className="px-4 py-3 text-right" />
                  <SortableTh label="التاريخ" sortKey="date" sort={vouchersSort} onSort={(k) => setVouchersSort((prev) => nextSortState(prev, k))} className="px-4 py-3 text-right" />
                  <SortableTh label="الجهة / المستفيد" sortKey="partyName" sort={vouchersSort} onSort={(k) => setVouchersSort((prev) => nextSortState(prev, k))} className="px-4 py-3 text-right" />
                  <SortableTh label="الصندوق / البنك" sortKey="cashbox" sort={vouchersSort} onSort={(k) => setVouchersSort((prev) => nextSortState(prev, k))} className="px-4 py-3 text-right" />
                  <SortableTh label="الأسطر" sortKey="linesCount" sort={vouchersSort} onSort={(k) => setVouchersSort((prev) => nextSortState(prev, k))} align="center" className="px-4 py-3 text-center" />
                  <SortableTh label="إجمالي الأساس" sortKey="totalAmount" sort={vouchersSort} onSort={(k) => setVouchersSort((prev) => nextSortState(prev, k))} align="left" className="px-4 py-3 text-left" />
                  <SortableTh label="الحالة" sortKey="status" sort={vouchersSort} onSort={(k) => setVouchersSort((prev) => nextSortState(prev, k))} align="center" className="px-4 py-3 text-center" />
                  <th className="px-4 py-3 text-center">إجراءات</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-[#22342f] tabular-nums">
                {vouchersPagination.paginatedItems.map(({ batchId, first, lines, totalAmount }) => {
                  return (
                    <tr key={batchId} className="hover:bg-slate-50 dark:hover:bg-[#192723]">
                      <td className="px-4 py-3 font-mono font-bold text-slate-800 dark:text-[#dce5e0]">{first.voucherNo}</td>
                      <td className="px-4 py-3 font-medium">
                        <span className={first.type === 'receipt' ? 'text-emerald-700 dark:text-emerald-400' : 'text-amber-700 dark:text-amber-400'}>
                          {first.invoiceRef === 'TRANSFER' ? 'تحويل نقدي/بنكي' : first.type === 'receipt' ? 'سند قبض' : 'سند صرف'}
                        </span>
                      </td>
                      <td className="px-4 py-3">{formatDateSlash(first.date)}</td>
                      <td className="px-4 py-3 text-slate-800 dark:text-[#dce5e0]">
                        {first.partyName} {lines.length > 1 ? `(+${lines.length - 1} أطراف)` : ''}
                      </td>
                      <td className="px-4 py-3 text-slate-600 dark:text-[#a8bcb4]">{resolveCashboxDisplayName(first.cashboxId)}</td>
                      <td className="px-4 py-3 text-center">{lines.length}</td>
                      <td className="px-4 py-3 text-left font-bold text-slate-900 dark:text-[#e6ede9]">{formatNum(totalAmount)}</td>
                      <td className="px-4 py-3 text-center text-xs">
                        {first.status === 'reversed' ? (
                          <span className="text-rose-700 dark:text-rose-400 font-semibold">معكوس</span>
                        ) : first.isPosted ? (
                          <span className="text-emerald-700 dark:text-emerald-400 font-semibold">مرحّل</span>
                        ) : (
                          <span className="text-amber-700 dark:text-amber-400">مسودة</span>
                        )}
                      </td>
                      <td className="px-4 py-3 text-center">
                        <div className="inline-flex items-center gap-2">
                          <button onClick={() => setPrintBatch(lines)} className="text-slate-600 dark:text-[#a8bcb4] hover:text-slate-900 dark:hover:text-[#e6ede9] cursor-pointer" title="طباعة">
                            <Printer className="w-4 h-4" />
                          </button>
                          {!first.isPosted && first.status !== 'reversed' && can('update') && (
                            <button onClick={() => { setRemovedLineIds([]); setEditingLines(lines); }} className="text-teal-700 dark:text-emerald-400 hover:text-teal-900 dark:hover:text-emerald-300 cursor-pointer" title="تعديل">
                              <Edit3 className="w-4 h-4" />
                            </button>
                          )}
                          {first.isPosted && first.status === 'posted' && can('reverse') && first.invoiceRef !== 'TRANSFER' && (
                            <button
                              onClick={async () => {
                                if (!isOnline || isOfflineSession) {
                                  notify('warning', 'عكس السندات يتطلب اتصالاً بالإنترنت وتسجيل الدخول السحابي.');
                                  return;
                                }
                                try {
                                  await reverseVoucherBatch(lines);
                                  notify('success', `تم إنشاء قيد عكسي للسند ${first.voucherNo}`);
                                } catch (err) {
                                  notify('error', err instanceof Error ? err.message : 'تعذر عكس السند');
                                }
                              }}
                              className="text-amber-700 dark:text-amber-400 hover:text-rose-600 dark:hover:text-rose-400 cursor-pointer"
                              title="عكس السند محاسبياً"
                            >
                              <RotateCcw className="w-4 h-4" />
                            </button>
                          )}
                          {!first.isPosted && first.status !== 'reversed' && can('delete') && (
                            <button
                              onClick={async () => {
                                if (!isOnline || isOfflineSession) {
                                  notify('warning', 'حذف السندات يتطلب اتصالاً بالإنترنت وتسجيل الدخول السحابي.');
                                  return;
                                }
                                try {
                                  for (const ln of lines) {
                                    await softDeleteRecord('vouchers', ln.id, 'حذف سند من الشاشة', `${ln.voucherNo} - ${ln.partyName}`);
                                  }
                                  notify('success', `تم نقل السند ${first.voucherNo} إلى سلة المحذوفات`);
                                } catch (err) {
                                  notify('error', err instanceof Error ? err.message : 'تعذر حذف السند');
                                }
                              }}
                              className="text-slate-400 dark:text-[#738a82] hover:text-rose-600 dark:hover:text-rose-400 cursor-pointer"
                              title="حذف"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            <PaginationControls
              page={vouchersPagination.page}
              pageSize={vouchersPagination.pageSize}
              totalItems={vouchersPagination.totalItems}
              totalPages={vouchersPagination.totalPages}
              onPageChange={vouchersPagination.setPage}
              onPageSizeChange={vouchersPagination.setPageSize}
            />
          </div>

          {!printBatch && !printClosure && !editingLines && !closureForm && !transferModalOpen && !editingCashbox && (
            <div className="print-only-table bg-white text-slate-900 p-4">
              <ReportLetterhead
                title="سجل سندات القبض والصرف"
                subtitle={`عدد السندات: ${sortedVoucherBatches.length}`}
              />
              <table className="w-full text-xs border-collapse border border-slate-300 tabular-nums">
                <thead className="bg-slate-100">
                  <tr>
                    <th className="border border-slate-300 px-2 py-1.5 text-right">رقم السند</th>
                    <th className="border border-slate-300 px-2 py-1.5 text-right">النوع</th>
                    <th className="border border-slate-300 px-2 py-1.5 text-right">التاريخ</th>
                    <th className="border border-slate-300 px-2 py-1.5 text-right">الجهة / المستفيد</th>
                    <th className="border border-slate-300 px-2 py-1.5 text-right">الصندوق / البنك</th>
                    <th className="border border-slate-300 px-2 py-1.5 text-center">الأسطر</th>
                    <th className="border border-slate-300 px-2 py-1.5 text-left">إجمالي الأساس</th>
                    <th className="border border-slate-300 px-2 py-1.5 text-center">الحالة</th>
                  </tr>
                </thead>
                <tbody>
                  {sortedVoucherBatches.map(({ batchId, first, lines, totalAmount }) => (
                    <tr key={batchId}>
                      <td className="border border-slate-300 px-2 py-1 font-mono">{first.voucherNo}</td>
                      <td className="border border-slate-300 px-2 py-1">
                        {first.invoiceRef === 'TRANSFER' ? 'تحويل نقدي/بنكي' : first.type === 'receipt' ? 'سند قبض' : 'سند صرف'}
                      </td>
                      <td className="border border-slate-300 px-2 py-1">{formatDateSlash(first.date)}</td>
                      <td className="border border-slate-300 px-2 py-1">{first.partyName} {lines.length > 1 ? `(+${lines.length - 1})` : ''}</td>
                      <td className="border border-slate-300 px-2 py-1">{resolveCashboxDisplayName(first.cashboxId)}</td>
                      <td className="border border-slate-300 px-2 py-1 text-center">{lines.length}</td>
                      <td className="border border-slate-300 px-2 py-1 text-left font-bold">{formatNum(totalAmount)}</td>
                      <td className="border border-slate-300 px-2 py-1 text-center">
                        {first.status === 'reversed' ? 'معكوس' : first.isPosted ? 'مرحّل' : 'مسودة'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}

      {/* RECURRING VOUCHERS */}
      {view === 'recurring' && (
        <div className="bg-paper border border-slate-200 dark:border-[#263934] rounded-xl p-5 space-y-4 no-print">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 dark:border-[#263934] pb-3">
            <div>
              <h2 className="font-bold text-slate-900 dark:text-[#e6ede9]">السندات الدورية المتكررة (قبض وصرف)</h2>
              <p className="text-xs text-slate-500 dark:text-[#8fa59d] mt-0.5">
                تحويل سندات القبض أو الصرف الدورية إلى قوالب متكررة وتوليدها تلقائياً مع تحديث تاريخ الاستحقاق القادم.
              </p>
            </div>
            {can('create') && (
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => startNewVoucher('receipt')}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-emerald-700 text-white text-xs font-medium rounded-lg hover:bg-emerald-800 cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  إنشاء سند قبض لتحويله لدوري
                </button>
                <button
                  type="button"
                  onClick={() => startNewVoucher('payment')}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-amber-700 text-white text-xs font-medium rounded-lg hover:bg-amber-800 cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  إنشاء سند صرف لتحويله لدوري
                </button>
              </div>
            )}
          </div>

          {voucherRecurringTemplates.length === 0 ? (
            <div className="py-12 text-center text-sm text-slate-400 dark:text-[#738a82] space-y-2">
              <Repeat className="w-8 h-8 mx-auto opacity-50" />
              <div>لا توجد سندات دورية محفوظة بعد.</div>
              <div className="text-xs">افتح أي سند قبض أو صرف واضغط «حفظ كسند دوري» لإضافته هنا.</div>
            </div>
          ) : (
            <div className="overflow-x-auto border border-slate-200 dark:border-[#263934] rounded-lg">
              <table className="w-full text-xs text-right tabular-nums">
                <thead className="bg-slate-50 dark:bg-[#192723] text-slate-700 dark:text-[#c7d5cf]">
                  <tr>
                    <th className="px-3 py-2.5">عنوان السند الدوري</th>
                    <th className="px-3 py-2.5">النوع</th>
                    <th className="px-3 py-2.5">الصندوق</th>
                    <th className="px-3 py-2.5">التكرار</th>
                    <th className="px-3 py-2.5">الموعد القادم</th>
                    <th className="px-3 py-2.5">آخر تشغيل</th>
                    <th className="px-3 py-2.5 text-center">مرات التنفيذ</th>
                    <th className="px-3 py-2.5 text-left">إجمالي السند</th>
                    <th className="px-3 py-2.5 text-center">الحالة</th>
                    <th className="px-3 py-2.5 text-center">إجراءات</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-[#22342f]">
                  {voucherRecurringTemplates.map((tpl) => {
                    const vp = tpl.voucherPayload;
                    const totalAmt = vp
                      ? roundMoney(vp.items.reduce((s, it) => s + (Number(it.amount) || 0), 0))
                      : 0;
                    return (
                      <tr key={tpl.id} className="hover:bg-slate-50/70 dark:hover:bg-[#192723]/60">
                        <td className="px-3 py-2.5 font-semibold text-slate-900 dark:text-[#e6ede9]">
                          {tpl.title}
                          {vp && vp.items.length > 0 && (
                            <div className="text-[11px] font-normal text-slate-500 dark:text-[#8fa59d]">
                              {vp.items[0].partyName}
                              {vp.items.length > 1 ? ` (+${vp.items.length - 1} أطراف)` : ''}
                            </div>
                          )}
                        </td>
                        <td className="px-3 py-2.5">
                          <span className={vp?.type === 'receipt' ? 'text-emerald-700 dark:text-emerald-400 font-semibold' : 'text-amber-700 dark:text-amber-400 font-semibold'}>
                            {vp?.type === 'receipt' ? 'سند قبض' : 'سند صرف'}
                          </span>
                        </td>
                        <td className="px-3 py-2.5">{vp ? resolveCashboxDisplayName(vp.cashboxId) : '—'}</td>
                        <td className="px-3 py-2.5">
                          {VOUCHER_FREQ_LABELS[tpl.frequency]}
                          {tpl.frequency === 'custom_days' && tpl.intervalDays ? ` (${tpl.intervalDays} يوم)` : ''}
                        </td>
                        <td className="px-3 py-2.5 font-mono">{formatDateSlash(tpl.nextRunDate)}</td>
                        <td className="px-3 py-2.5 font-mono text-slate-500 dark:text-[#8fa59d]">
                          {tpl.lastRunAt ? formatDateSlash(tpl.lastRunAt) : '—'}
                        </td>
                        <td className="px-3 py-2.5 text-center font-semibold">{tpl.runCount}</td>
                        <td className="px-3 py-2.5 text-left font-bold">
                          {formatNum(totalAmt)} {vp?.currencyCode || 'YER'}
                        </td>
                        <td className="px-3 py-2.5 text-center">
                          <span className={tpl.isActive ? 'text-emerald-700 dark:text-emerald-400 font-semibold' : 'text-slate-500'}>
                            {tpl.isActive ? 'نشط' : 'موقوف'}
                          </span>
                        </td>
                        <td className="px-3 py-2.5 text-center">
                          <div className="inline-flex items-center gap-1.5">
                            {(can('create') || can('post')) && (
                              <button
                                type="button"
                                disabled={!tpl.isActive}
                                onClick={async () => {
                                  if (!isOnline || isOfflineSession) {
                                    notify('warning', 'تنفيذ السندات الدورية يتطلب اتصالاً بالإنترنت.');
                                    return;
                                  }
                                  try {
                                    const res = await executeRecurringTemplate(tpl, {
                                      postNow: tpl.autoPost && can('post'),
                                    });
                                    notify('success', `تم توليد السند ${res.generatedNo}، والموعد القادم ${formatDateSlash(res.nextRunDate)}`);
                                  } catch (err) {
                                    notify('error', err instanceof Error ? err.message : 'تعذر تنفيذ السند الدوري');
                                  }
                                }}
                                className="inline-flex items-center gap-1 px-2.5 py-1 bg-teal-700 text-white rounded hover:bg-teal-800 disabled:opacity-40 cursor-pointer whitespace-nowrap"
                              >
                                <Play className="w-3 h-3" />
                                توليد الآن
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => {
                                if (!vp) return;
                                const batchId = generateId('batch');
                                const vNo = generateUniqueDocCode(vp.type === 'receipt' ? 'RV' : 'PV');
                                const today = new Date().toISOString().slice(0, 10);
                                setRemovedLineIds([]);
                                setEditingLines(
                                  vp.items.map((it) => ({
                                    id: generateId('v'),
                                    voucherNo: vNo,
                                    batchId,
                                    type: vp.type,
                                    partyType: it.partyType,
                                    date: today,
                                    partyId: it.partyId,
                                    partyName: it.partyName,
                                    amount: it.amount,
                                    currencyCode: vp.currencyCode,
                                    exchangeRate: vp.exchangeRate,
                                    cashboxId: vp.cashboxId,
                                    notes: it.notes,
                                    invoiceRef: vp.invoiceRef || '',
                                    status: 'draft',
                                    isPosted: false,
                                    orgId: activeOrgId || ORG_ID,
                                    createdBy: userProfile?.uid || '',
                                  }))
                                );
                              }}
                              className="px-2 py-1 border border-slate-300 dark:border-[#324942] rounded text-slate-700 dark:text-[#c7d5cf] hover:bg-slate-50 dark:hover:bg-[#192723] cursor-pointer whitespace-nowrap"
                            >
                              تحميل
                            </button>
                            {can('update') && (
                              <button
                                type="button"
                                onClick={async () => {
                                  try {
                                    await saveRecurringTemplate({ ...tpl, isActive: !tpl.isActive }, false);
                                    notify('success', tpl.isActive ? 'تم إيقاف القالب' : 'تم تفعيل القالب');
                                  } catch (err) {
                                    notify('error', err instanceof Error ? err.message : 'تعذر التحديث');
                                  }
                                }}
                                className="p-1 text-slate-500 hover:text-amber-700 cursor-pointer"
                                title={tpl.isActive ? 'إيقاف مؤقت' : 'تفعيل'}
                              >
                                {tpl.isActive ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
                              </button>
                            )}
                            {can('delete') && (
                              <button
                                type="button"
                                onClick={async () => {
                                  try {
                                    await deleteRecurringTemplate(tpl.id, tpl.title);
                                    notify('success', `تم حذف السند الدوري "${tpl.title}"`);
                                  } catch (err) {
                                    notify('error', err instanceof Error ? err.message : 'تعذر الحذف');
                                  }
                                }}
                                className="p-1 text-rose-500 hover:text-rose-700 cursor-pointer"
                                title="حذف القالب"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* CASHBOXES & BANKS */}
      {view === 'cashboxes' && (
        <div className="space-y-4">
          <div className="bg-paper border border-slate-200 dark:border-[#263934] rounded-xl p-4 flex flex-wrap items-center justify-between gap-3 tabular-nums">
            <div className="flex flex-wrap items-center gap-3 text-xs">
              <span className="font-bold text-slate-800 dark:text-[#e6ede9]">ملخص الأرصدة حسب العملة:</span>
              {currencyBalanceTotals.byCurrency.map((item) => (
                <span key={item.code} className="px-2.5 py-1 rounded-md bg-slate-100 dark:bg-[#192723] text-slate-800 dark:text-[#dce5e0] font-semibold">
                  {formatNum(item.amount)} {item.code}
                </span>
              ))}
            </div>
            <div className="text-xs font-bold text-teal-800 dark:text-emerald-300">
              المعادل الإجمالي بعملة الأساس: {formatNum(currencyBalanceTotals.baseEquivalent)} {currencies[0]?.code || 'YER'}
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            {cashboxes.map((cb) => {
              const stats = cashboxBalances.get(cb.id) || { receipts: 0, payments: 0, current: cb.openingBalance };
              return (
                <div key={cb.id} className="bg-paper border border-slate-200 dark:border-[#263934] rounded-xl p-5 space-y-3">
                  <div className="flex items-start justify-between">
                    <div className="flex items-center gap-2.5">
                      {cb.kind === 'bank' ? (
                        <Landmark className="w-5 h-5 text-sky-700 dark:text-sky-400" />
                      ) : (
                        <Wallet className="w-5 h-5 text-teal-700 dark:text-emerald-400" />
                      )}
                      <div>
                        <h3 className="font-bold text-slate-900 dark:text-[#e6ede9]">{cb.name}</h3>
                        <div className="text-xs text-slate-500 dark:text-[#8fa59d]">
                          {cb.kind === 'bank' ? `حساب بنكي · ${cb.bankName || ''}` : 'صندوق نقدي'} · {cb.currencyCode}
                        </div>
                        {cb.chartAccountId && (() => {
                          const linkedAcc = chartAccounts.find((a) => a.id === cb.chartAccountId);
                          return linkedAcc ? (
                            <div className="text-[11px] font-mono text-teal-700 dark:text-emerald-400 mt-0.5">
                              حساب الدليل: {linkedAcc.code} - {linkedAcc.name}
                            </div>
                          ) : null;
                        })()}
                      </div>
                    </div>
                    {can('update') && (
                      <button onClick={() => setEditingCashbox(cb)} className="text-slate-400 dark:text-[#738a82] hover:text-teal-700 dark:hover:text-emerald-400 cursor-pointer">
                        <Edit3 className="w-4 h-4" />
                      </button>
                    )}
                  </div>

                  <div className="grid grid-cols-3 gap-2 text-xs pt-2 border-t border-slate-100 dark:border-[#22342f] tabular-nums">
                    <div>
                      <div className="text-slate-500 dark:text-[#8fa59d]">الافتتاحي</div>
                      <div className="font-semibold">{formatNum(cb.openingBalance)}</div>
                    </div>
                    <div>
                      <div className="text-emerald-600 dark:text-emerald-400">الوارد</div>
                      <div className="font-semibold text-emerald-700 dark:text-emerald-400">+{formatNum(stats.receipts)}</div>
                    </div>
                    <div>
                      <div className="text-rose-600 dark:text-rose-400">المنصرف</div>
                      <div className="font-semibold text-rose-700 dark:text-rose-400">-{formatNum(stats.payments)}</div>
                    </div>
                  </div>

                  <div className="p-3 bg-slate-50 dark:bg-[#192723] border border-slate-200 dark:border-[#263934] rounded-lg flex items-center justify-between tabular-nums">
                    <span className="text-xs font-medium text-slate-600 dark:text-[#a8bcb4]">الرصيد الدفتري الحالي</span>
                    <span className="text-base font-bold text-teal-900 dark:text-emerald-300">{formatNum(stats.current)} {cb.currencyCode}</span>
                  </div>

                  <div className="flex items-center gap-2">
                    <button
                      onClick={() => {
                        setStatementCashboxId(cb.id);
                        setView('statement');
                      }}
                      className="flex-1 py-2 text-xs font-semibold border border-slate-300 dark:border-[#324942] text-slate-700 dark:text-[#c7d5cf] rounded-lg hover:bg-slate-50 dark:hover:bg-[#192723] flex items-center justify-center gap-1.5 cursor-pointer"
                    >
                      <FileSpreadsheet className="w-3.5 h-3.5" />
                      كشف الحركة
                    </button>
                    {can('post') && (
                      <button
                        onClick={() => openClosureForCashbox(cb)}
                        className="flex-1 py-2 text-xs font-semibold border border-teal-700 dark:border-emerald-700 text-teal-800 dark:text-emerald-300 rounded-lg hover:bg-teal-50 dark:hover:bg-emerald-950/50 flex items-center justify-center gap-1.5 cursor-pointer"
                      >
                        <Lock className="w-3.5 h-3.5" />
                        إقفال اليومية
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* CASHBOX MOVEMENT STATEMENT */}
      {view === 'statement' && statementData && activeStatementCashbox && (
        <div className="space-y-4">
          <div className="bg-paper border border-slate-200 dark:border-[#263934] rounded-xl p-4 flex flex-wrap items-center justify-between gap-3 no-print">
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <div className="w-56">
                <SearchableSelect
                  variant="compact"
                  value={activeStatementCashbox.id}
                  onChange={setStatementCashboxId}
                  options={cashboxes.map((cb) => ({
                    value: cb.id,
                    label: `${cb.name} (${cb.currencyCode})`,
                  }))}
                />
              </div>
              <input type="date" value={stmtFromDate} onChange={(e) => setStmtFromDate(e.target.value)} className="border border-slate-300 dark:border-[#324942] bg-paper dark:text-[#e6ede9] rounded-lg px-2.5 py-1.5 tabular-nums" />
              <span className="text-slate-400">إلى</span>
              <input type="date" value={stmtToDate} onChange={(e) => setStmtToDate(e.target.value)} className="border border-slate-300 dark:border-[#324942] bg-paper dark:text-[#e6ede9] rounded-lg px-2.5 py-1.5 tabular-nums" />
            </div>
            <div className="flex items-center gap-2">
              {can('export') && (
                <button
                  onClick={() => {
                    exportToCsv(
                      `كشف_حركة_${activeStatementCashbox.name}.csv`,
                      ['التاريخ', 'المرجع', 'المصدر', 'البيان', 'وارد (قبض)', 'صادر (صرف)', 'الرصيد'],
                      statementData.rows.map((r) => [formatDateSlash(r.date), r.refNo, r.sourceType, r.description, r.cashIn, r.cashOut, r.runningBalance])
                    );
                    notify('success', 'تم تصدير كشف حركة الصندوق بصيغة CSV');
                  }}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 border border-slate-300 dark:border-[#324942] text-slate-700 dark:text-[#c7d5cf] rounded-lg text-xs hover:bg-slate-50 dark:hover:bg-[#192723] cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" />
                  CSV
                </button>
              )}
              {can('print') && (
                <button onClick={() => window.print()} className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-slate-900 dark:bg-teal-700 text-white rounded-lg text-xs hover:bg-slate-800 dark:hover:bg-teal-600 cursor-pointer">
                  <Printer className="w-3.5 h-3.5" />
                  طباعة
                </button>
              )}
            </div>
          </div>

          <div className="bg-paper border border-slate-200 dark:border-[#263934] print:bg-white print:text-slate-900 print:border-none rounded-xl p-5 space-y-4">
            <ReportLetterhead
              title={`كشف حركة: ${activeStatementCashbox.name}`}
              subtitle={`الفترة من ${formatDateSlash(stmtFromDate)} إلى ${formatDateSlash(stmtToDate)} · العملة: ${activeStatementCashbox.currencyCode}`}
              themeAware
            />

            <div className="grid grid-cols-2 md:grid-cols-4 gap-3 tabular-nums text-xs">
              <div className="p-3 bg-slate-50 dark:bg-[#192723] border border-slate-200 dark:border-[#263934] rounded-lg">
                <div className="text-slate-500 dark:text-[#8fa59d]">الرصيد الافتتاحي للفترة</div>
                <div className="text-base font-bold mt-0.5">{formatNum(statementData.periodOpeningBalance)}</div>
              </div>
              <div className="p-3 bg-slate-50 dark:bg-[#192723] border border-slate-200 dark:border-[#263934] rounded-lg">
                <div className="text-emerald-600 dark:text-emerald-400">إجمالي المقبوضات / الوارد</div>
                <div className="text-base font-bold text-emerald-700 dark:text-emerald-400 mt-0.5">+{formatNum(statementData.totalIn)}</div>
              </div>
              <div className="p-3 bg-slate-50 dark:bg-[#192723] border border-slate-200 dark:border-[#263934] rounded-lg">
                <div className="text-rose-600 dark:text-rose-400">إجمالي المدفوعات / الصادر</div>
                <div className="text-base font-bold text-rose-700 dark:text-rose-400 mt-0.5">-{formatNum(statementData.totalOut)}</div>
              </div>
              <div className="p-3 bg-teal-50 dark:bg-emerald-950/50 border border-teal-200 dark:border-emerald-800/60 rounded-lg">
                <div className="text-teal-700 dark:text-emerald-400">الرصيد الختامي</div>
                <div className="text-base font-bold text-teal-900 dark:text-emerald-200 mt-0.5">{formatNum(statementData.closingBalance)}</div>
              </div>
            </div>

            <div className="overflow-x-auto no-print">
              <table className="w-full text-xs border-collapse border border-slate-200 dark:border-[#263934] tabular-nums">
                <thead className="bg-slate-50 dark:bg-[#192723] text-slate-700 dark:text-[#c7d5cf]">
                  <tr>
                    <SortableTh label="التاريخ" sortKey="date" sort={statementSort} onSort={(k) => setStatementSort((prev) => nextSortState(prev, k))} className="border border-slate-200 dark:border-[#263934] px-3 py-2 text-right" />
                    <SortableTh label="المرجع" sortKey="refNo" sort={statementSort} onSort={(k) => setStatementSort((prev) => nextSortState(prev, k))} className="border border-slate-200 dark:border-[#263934] px-3 py-2 text-right" />
                    <SortableTh label="البيان" sortKey="description" sort={statementSort} onSort={(k) => setStatementSort((prev) => nextSortState(prev, k))} className="border border-slate-200 dark:border-[#263934] px-3 py-2 text-right" />
                    <SortableTh label="وارد (+)" sortKey="cashIn" sort={statementSort} onSort={(k) => setStatementSort((prev) => nextSortState(prev, k))} align="left" className="border border-slate-200 dark:border-[#263934] px-3 py-2 text-left" />
                    <SortableTh label="صادر (-)" sortKey="cashOut" sort={statementSort} onSort={(k) => setStatementSort((prev) => nextSortState(prev, k))} align="left" className="border border-slate-200 dark:border-[#263934] px-3 py-2 text-left" />
                    <SortableTh label="الرصيد" sortKey="runningBalance" sort={statementSort} onSort={(k) => setStatementSort((prev) => nextSortState(prev, k))} align="left" className="border border-slate-200 dark:border-[#263934] px-3 py-2 text-left" />
                  </tr>
                </thead>
                <tbody>
                  <tr className="bg-slate-50/70 dark:bg-[#192723]/60 font-medium">
                    <td colSpan={5} className="border border-slate-200 dark:border-[#263934] px-3 py-2">رصيد أول المدة / ما قبله</td>
                    <td className="border border-slate-200 dark:border-[#263934] px-3 py-2 text-left">{formatNum(statementData.periodOpeningBalance)}</td>
                  </tr>
                  {statementPagination.paginatedItems.map((r) => (
                    <tr key={r.id} className="hover:bg-slate-50 dark:hover:bg-[#192723]/70">
                      <td className="border border-slate-200 dark:border-[#263934] px-3 py-2">{formatDateSlash(r.date)}</td>
                      <td className="border border-slate-200 dark:border-[#263934] px-3 py-2 font-mono">{r.refNo}</td>
                      <td className="border border-slate-200 dark:border-[#263934] px-3 py-2">{r.description}</td>
                      <td className="border border-slate-200 dark:border-[#263934] px-3 py-2 text-left text-emerald-700 dark:text-emerald-400">{r.cashIn > 0 ? formatNum(r.cashIn) : '—'}</td>
                      <td className="border border-slate-200 dark:border-[#263934] px-3 py-2 text-left text-rose-700 dark:text-rose-400">{r.cashOut > 0 ? formatNum(r.cashOut) : '—'}</td>
                      <td className="border border-slate-200 dark:border-[#263934] px-3 py-2 text-left font-bold">{formatNum(r.runningBalance)}</td>
                    </tr>
                  ))}
                  {sortedStatementRows.length === 0 && (
                    <tr>
                      <td colSpan={6} className="border border-slate-200 dark:border-[#263934] px-3 py-8 text-center text-slate-400 dark:text-[#738a82]">لا توجد حركات خلال الفترة المحددة</td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
            <div className="no-print">
              <PaginationControls
                page={statementPagination.page}
                pageSize={statementPagination.pageSize}
                totalItems={statementPagination.totalItems}
                totalPages={statementPagination.totalPages}
                onPageChange={statementPagination.setPage}
                onPageSizeChange={statementPagination.setPageSize}
              />
            </div>

            {!printBatch && !printClosure && !editingLines && !closureForm && !transferModalOpen && !editingCashbox && (
              <div className="print-only-table">
                <table className="w-full text-xs border-collapse border border-slate-300 tabular-nums">
                  <thead className="bg-slate-100 text-slate-800">
                    <tr>
                      <th className="border border-slate-300 px-2 py-1.5 text-right">التاريخ</th>
                      <th className="border border-slate-300 px-2 py-1.5 text-right">المرجع</th>
                      <th className="border border-slate-300 px-2 py-1.5 text-right">البيان</th>
                      <th className="border border-slate-300 px-2 py-1.5 text-left">وارد (+)</th>
                      <th className="border border-slate-300 px-2 py-1.5 text-left">صادر (-)</th>
                      <th className="border border-slate-300 px-2 py-1.5 text-left">الرصيد</th>
                    </tr>
                  </thead>
                  <tbody>
                    <tr className="bg-slate-50 font-medium">
                      <td colSpan={5} className="border border-slate-300 px-2 py-1.5">رصيد أول المدة / ما قبله</td>
                      <td className="border border-slate-300 px-2 py-1.5 text-left">{formatNum(statementData.periodOpeningBalance)}</td>
                    </tr>
                    {sortedStatementRows.map((r) => (
                      <tr key={r.id}>
                        <td className="border border-slate-300 px-2 py-1">{formatDateSlash(r.date)}</td>
                        <td className="border border-slate-300 px-2 py-1 font-mono">{r.refNo}</td>
                        <td className="border border-slate-300 px-2 py-1">{r.description}</td>
                        <td className="border border-slate-300 px-2 py-1 text-left">{r.cashIn > 0 ? formatNum(r.cashIn) : '—'}</td>
                        <td className="border border-slate-300 px-2 py-1 text-left">{r.cashOut > 0 ? formatNum(r.cashOut) : '—'}</td>
                        <td className="border border-slate-300 px-2 py-1 text-left font-bold">{formatNum(r.runningBalance)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* CLOSURES & RECONCILIATION */}
      {view === 'closures' && (
        <div className="space-y-3">
          {can('print') && (
            <div className="flex justify-end no-print">
              <button
                type="button"
                onClick={() => window.print()}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-slate-900 dark:bg-teal-700 text-white rounded-lg text-xs hover:bg-slate-800 dark:hover:bg-teal-600 cursor-pointer"
              >
                <Printer className="w-3.5 h-3.5" />
                طباعة سجل الإقفالات PDF
              </button>
            </div>
          )}
          <div className="bg-paper border border-slate-200 dark:border-[#263934] rounded-xl overflow-hidden no-print">
            <table className="w-full text-sm">
              <thead className="bg-slate-50 dark:bg-[#192723] border-b border-slate-200 dark:border-[#263934] text-slate-600 dark:text-[#a8bcb4]">
                <tr>
                  <SortableTh label="رقم الإقفال" sortKey="closureNo" sort={closuresSort} onSort={(k) => setClosuresSort((prev) => nextSortState(prev, k))} className="px-4 py-3 text-right" />
                  <SortableTh label="الصندوق / البنك" sortKey="cashboxName" sort={closuresSort} onSort={(k) => setClosuresSort((prev) => nextSortState(prev, k))} className="px-4 py-3 text-right" />
                  <SortableTh label="التاريخ" sortKey="date" sort={closuresSort} onSort={(k) => setClosuresSort((prev) => nextSortState(prev, k))} className="px-4 py-3 text-right" />
                  <SortableTh label="الرصيد الدفتري المتوقع" sortKey="expectedClosing" sort={closuresSort} onSort={(k) => setClosuresSort((prev) => nextSortState(prev, k))} align="left" className="px-4 py-3 text-left" />
                  <SortableTh label="المجرود الفعلي" sortKey="actualCounted" sort={closuresSort} onSort={(k) => setClosuresSort((prev) => nextSortState(prev, k))} align="left" className="px-4 py-3 text-left" />
                  <SortableTh label="الفارق (عجز/زيادة)" sortKey="variance" sort={closuresSort} onSort={(k) => setClosuresSort((prev) => nextSortState(prev, k))} align="left" className="px-4 py-3 text-left" />
                  <SortableTh label="مرجع الكشف البنكي" sortKey="bankStatementRef" sort={closuresSort} onSort={(k) => setClosuresSort((prev) => nextSortState(prev, k))} className="px-4 py-3 text-right" />
                  <th className="px-4 py-3 text-center">طباعة</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-[#22342f] tabular-nums">
                {closuresPagination.paginatedItems.map((cls) => (
                  <tr key={cls.id} className="hover:bg-slate-50/70 dark:hover:bg-[#192723]/70">
                    <td className="px-4 py-3 font-mono font-bold">{cls.closureNo}</td>
                    <td className="px-4 py-3 font-medium">{cls.cashboxName}</td>
                    <td className="px-4 py-3">{formatDateSlash(cls.date)}</td>
                    <td className="px-4 py-3 text-left">{formatNum(cls.expectedClosing)}</td>
                    <td className="px-4 py-3 text-left font-bold">{formatNum(cls.actualCounted)}</td>
                    <td className={`px-4 py-3 text-left font-bold ${cls.variance === 0 ? 'text-emerald-700 dark:text-emerald-400' : 'text-rose-700 dark:text-rose-400'}`}>
                      {formatNum(cls.variance)}
                    </td>
                    <td className="px-4 py-3 text-slate-600 dark:text-[#a8bcb4]">{cls.bankStatementRef || '-'}</td>
                    <td className="px-4 py-3 text-center">
                      <button onClick={() => setPrintClosure(cls)} className="text-slate-600 dark:text-[#a8bcb4] hover:text-slate-900 dark:hover:text-[#e6ede9] cursor-pointer" title="طباعة محضر الإقفال">
                        <Printer className="w-4 h-4 inline" />
                      </button>
                    </td>
                  </tr>
                ))}
                {sortedClosures.length === 0 && (
                  <tr>
                    <td colSpan={8} className="px-4 py-10 text-center text-slate-400 dark:text-[#738a82]">لا توجد إقفالات يومية مسجلة بعد — ابدأ من تبويب الصناديق والبنوك</td>
                  </tr>
                )}
              </tbody>
            </table>
            <PaginationControls
              page={closuresPagination.page}
              pageSize={closuresPagination.pageSize}
              totalItems={closuresPagination.totalItems}
              totalPages={closuresPagination.totalPages}
              onPageChange={closuresPagination.setPage}
              onPageSizeChange={closuresPagination.setPageSize}
            />
          </div>

          {!printBatch && !printClosure && !editingLines && !closureForm && !transferModalOpen && !editingCashbox && (
            <div className="print-only-table bg-white text-slate-900 p-4">
              <ReportLetterhead
                title="سجل إقفالات اليومية والتسوية البنكية"
                subtitle={`عدد المحاضر: ${sortedClosures.length}`}
              />
              <table className="w-full text-xs border-collapse border border-slate-300 tabular-nums">
                <thead className="bg-slate-100">
                  <tr>
                    <th className="border border-slate-300 px-2 py-1.5 text-right">رقم الإقفال</th>
                    <th className="border border-slate-300 px-2 py-1.5 text-right">الصندوق / البنك</th>
                    <th className="border border-slate-300 px-2 py-1.5 text-right">التاريخ</th>
                    <th className="border border-slate-300 px-2 py-1.5 text-left">الرصيد الدفتري المتوقع</th>
                    <th className="border border-slate-300 px-2 py-1.5 text-left">المجرود الفعلي</th>
                    <th className="border border-slate-300 px-2 py-1.5 text-left">الفارق</th>
                    <th className="border border-slate-300 px-2 py-1.5 text-right">مرجع الكشف البنكي</th>
                  </tr>
                </thead>
                <tbody>
                  {sortedClosures.map((cls) => (
                    <tr key={cls.id}>
                      <td className="border border-slate-300 px-2 py-1 font-mono">{cls.closureNo}</td>
                      <td className="border border-slate-300 px-2 py-1">{cls.cashboxName}</td>
                      <td className="border border-slate-300 px-2 py-1">{formatDateSlash(cls.date)}</td>
                      <td className="border border-slate-300 px-2 py-1 text-left">{formatNum(cls.expectedClosing)}</td>
                      <td className="border border-slate-300 px-2 py-1 text-left font-bold">{formatNum(cls.actualCounted)}</td>
                      <td className="border border-slate-300 px-2 py-1 text-left font-bold">{formatNum(cls.variance)}</td>
                      <td className="border border-slate-300 px-2 py-1">{cls.bankStatementRef || '-'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* VOUCHER BATCH BUILDER MODAL */}
      {editingLines && (
        <div className="fixed inset-0 z-50 bg-slate-900/55 backdrop-blur-[2px] flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-paper border border-slate-200 dark:border-[#263934] rounded-xl w-full max-w-4xl p-5 space-y-4 my-8 shadow-xl">
            <div className="flex items-center justify-between border-b border-slate-200 dark:border-[#263934] pb-3">
              <h3 className="font-bold text-slate-900 dark:text-[#e6ede9]">
                {editingLines[0].type === 'receipt' ? 'تحرير سند قبض (متعدد الأسطر)' : 'تحرير سند صرف (متعدد الأسطر)'}
              </h3>
              <button onClick={() => setEditingLines(null)} className="text-slate-400 dark:text-[#738a82] hover:text-slate-700 dark:hover:text-[#e6ede9] cursor-pointer"><X className="w-5 h-5" /></button>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-4 gap-3 bg-slate-50 dark:bg-[#192723] p-3 rounded-lg border border-slate-200 dark:border-[#263934]">
              <div>
                <label className="block text-xs text-slate-600 dark:text-[#a8bcb4] mb-1">رقم السند</label>
                <input
                  value={editingLines[0].voucherNo}
                  onChange={(e) => setEditingLines(editingLines.map((l) => ({ ...l, voucherNo: e.target.value })))}
                  className="w-full border border-slate-300 dark:border-[#324942] text-slate-900 dark:text-[#e6ede9] rounded-lg px-2.5 py-1.5 text-sm font-mono bg-paper"
                />
              </div>
              <div>
                <label className="block text-xs text-slate-600 dark:text-[#a8bcb4] mb-1">نوع السند (F4)</label>
                <SearchableSelect
                  value={editingLines[0].type}
                  onChange={(val) => setEditingLines(editingLines.map((l) => ({ ...l, type: val as 'receipt' | 'payment' })))}
                  options={[
                    { value: 'receipt', label: 'سند قبض' },
                    { value: 'payment', label: 'سند صرف' },
                  ]}
                />
              </div>
              <div>
                <label className="block text-xs text-slate-600 dark:text-[#a8bcb4] mb-1">التاريخ</label>
                <input
                  type="date"
                  value={editingLines[0].date}
                  onChange={(e) => setEditingLines(editingLines.map((l) => ({ ...l, date: e.target.value })))}
                  className="w-full border border-slate-300 dark:border-[#324942] text-slate-900 dark:text-[#e6ede9] rounded-lg px-2.5 py-1.5 text-sm bg-paper tabular-nums"
                />
              </div>
              <div>
                <label className="block text-xs text-slate-600 dark:text-[#a8bcb4] mb-1">الصندوق / البنك / المتحصل</label>
                <SearchableSelect
                  value={editingLines[0].cashboxId}
                  onChange={(val) => setEditingLines(editingLines.map((l) => ({ ...l, cashboxId: val })))}
                  options={voucherCashboxOptions}
                />
              </div>
            </div>

            <div className="overflow-x-auto border border-slate-200 dark:border-[#263934] rounded-lg">
              <table className="w-full text-xs">
                <thead className="bg-slate-100 dark:bg-[#192723] text-slate-700 dark:text-[#c7d5cf]">
                  <tr>
                    <th className="px-2 py-2 text-right">نوع الطرف</th>
                    <th className="px-2 py-2 text-right">الجهة / المستفيد</th>
                    <th className="px-2 py-2 text-right">العملة</th>
                    <th className="px-2 py-2 text-left">سعر الصرف</th>
                    <th className="px-2 py-2 text-left">المبلغ</th>
                    <th className="px-2 py-2 text-right">مرجع الفاتورة</th>
                    <th className="px-2 py-2 text-right">البيان</th>
                    <th className="px-2 py-2" />
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-[#22342f]">
                  {editingLines.map((line, idx) => {
                    const opts = getPartyOptions(line.partyType);
                    return (
                      <tr
                        key={line.id}
                        onFocusCapture={() => setActiveBatchLineIdx(idx)}
                        className={activeBatchLineIdx === idx ? 'bg-teal-50/35 dark:bg-emerald-950/20' : ''}
                      >
                        <td className="p-1.5 w-28">
                          <SearchableSelect
                            variant="compact"
                            value={line.partyType}
                            onChange={(val) => {
                              const newType = val as Voucher['partyType'];
                              const nextOpts = getPartyOptions(newType);
                              setEditingLines(
                                editingLines.map((x, i) =>
                                  i === idx
                                    ? { ...x, partyType: newType, partyId: nextOpts[0]?.id || '', partyName: nextOpts[0]?.name || '' }
                                    : x
                                )
                              );
                            }}
                            options={[
                              { value: 'customer', label: 'عميل' },
                              { value: 'supplier', label: 'مزارع' },
                              { value: 'broker', label: 'دلال/موظف' },
                              { value: 'account', label: 'حساب عام' },
                            ]}
                          />
                        </td>
                        <td className="p-1.5 min-w-[175px]">
                          <SearchableSelect
                            variant="compact"
                            value={line.partyId}
                            onChange={(val) => {
                              const chosen = opts.find((o) => o.id === val);
                              setEditingLines(
                                editingLines.map((x, i) =>
                                  i === idx ? { ...x, partyId: val, partyName: chosen?.name || '' } : x
                                )
                              );
                            }}
                            options={opts.map((o) => ({ value: o.id, label: o.name }))}
                          />
                        </td>
                        <td className="p-1.5 w-24">
                          <SearchableSelect
                            variant="compact"
                            value={line.currencyCode}
                            onChange={(val) => {
                              const cur = currencies.find((c) => c.code === val);
                              setEditingLines(
                                editingLines.map((x, i) =>
                                  i === idx ? { ...x, currencyCode: val, exchangeRate: cur?.exchangeRate || 1 } : x
                                )
                              );
                            }}
                            options={currencies.map((c) => ({ value: c.code, label: c.code, subLabel: c.name }))}
                          />
                        </td>
                        <td className="p-1.5">
                          <input
                            type="number"
                            value={line.exchangeRate}
                            onChange={(e) =>
                              setEditingLines(editingLines.map((x, i) => (i === idx ? { ...x, exchangeRate: Number(e.target.value) } : x)))
                            }
                            className="w-16 bg-paper border border-slate-300 dark:border-[#324942] text-slate-900 dark:text-[#e6ede9] rounded px-2 py-1 text-left tabular-nums"
                          />
                        </td>
                        <td className="p-1.5">
                          <input
                            type="number"
                            min={0}
                            value={line.amount}
                            onChange={(e) =>
                              setEditingLines(editingLines.map((x, i) => (i === idx ? { ...x, amount: Number(e.target.value) } : x)))
                            }
                            className="w-24 bg-paper border border-slate-300 dark:border-[#324942] text-slate-900 dark:text-[#e6ede9] rounded px-2 py-1 text-left font-bold tabular-nums"
                          />
                        </td>
                        <td className="p-1.5">
                          <input
                            value={line.invoiceRef || ''}
                            onChange={(e) =>
                              setEditingLines(editingLines.map((x, i) => (i === idx ? { ...x, invoiceRef: e.target.value } : x)))
                            }
                            placeholder="رقم الفاتورة"
                            className="w-24 bg-paper border border-slate-300 dark:border-[#324942] text-slate-900 dark:text-[#e6ede9] rounded px-2 py-1"
                          />
                        </td>
                        <td className="p-1.5">
                          <DescriptionAutocompleteInput
                            value={line.notes}
                            onChange={(nextVal) =>
                              setEditingLines(editingLines.map((x, i) => (i === idx ? { ...x, notes: nextVal } : x)))
                            }
                            suggestions={voucherNoteSuggestions}
                            placeholder="البيان..."
                            className="w-full min-w-[160px] bg-paper border border-slate-300 dark:border-[#324942] text-slate-900 dark:text-[#e6ede9] rounded px-2 py-1"
                          />
                        </td>
                        <td className="p-1.5 text-center">
                          {editingLines.length > 1 && (
                            <button
                              type="button"
                              onClick={() => {
                                setRemovedLineIds((prev) => [...prev, line.id]);
                                setEditingLines(editingLines.filter((_, i) => i !== idx));
                              }}
                              className="text-rose-500 dark:text-rose-400 hover:text-rose-700 dark:hover:text-rose-300 cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3">
              <button type="button" onClick={addBatchLine} className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium border border-slate-300 dark:border-[#324942] text-slate-700 dark:text-[#c7d5cf] rounded-lg hover:bg-slate-50 dark:hover:bg-[#192723] cursor-pointer">
                <Plus className="w-3.5 h-3.5" />
                إضافة سطر جديد للسند
              </button>
              <div className="text-sm font-bold text-slate-900 dark:text-[#e6ede9] tabular-nums">
                الإجمالي بالعملة الأساسية: {formatNum(editingLines.reduce((s, l) => s + l.amount * l.exchangeRate, 0))}
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-200 dark:border-[#263934]">
              <div className="text-xs text-teal-700 dark:text-emerald-400">
                {systemSettings.autoPostEntries && can('post')
                  ? 'الترحيل التلقائي مفعّل: الضغط على الحفظ أو Ctrl+S سيرحّل السند ويولّد القيد فوراً.'
                  : ''}
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button type="button" onClick={() => setEditingLines(null)} className="px-4 py-2 text-sm border border-slate-300 dark:border-[#324942] text-slate-700 dark:text-[#c7d5cf] rounded-lg hover:bg-slate-50 dark:hover:bg-[#192723] cursor-pointer">إلغاء</button>
                {can('create') && (
                  <button
                    type="button"
                    onClick={openSaveVoucherRecurringModal}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 text-sm border border-teal-300 dark:border-emerald-700/60 text-teal-800 dark:text-emerald-300 bg-teal-50 dark:bg-emerald-950/40 rounded-lg hover:bg-teal-100 dark:hover:bg-emerald-900/50 cursor-pointer"
                  >
                    <Repeat className="w-4 h-4" />
                    حفظ كسند دوري
                  </button>
                )}
                <button
                  type="button"
                  onClick={() =>
                    handleSaveBatch(
                      Boolean(systemSettings.autoPostEntries && isOnline && !isOfflineSession && can('post'))
                    )
                  }
                  className="px-4 py-2 text-sm border border-teal-700 dark:border-emerald-700 text-teal-800 dark:text-emerald-300 rounded-lg hover:bg-teal-50 dark:hover:bg-emerald-950/50 cursor-pointer"
                >
                  {systemSettings.autoPostEntries && isOnline && !isOfflineSession && can('post')
                    ? 'حفظ (ترحيل تلقائي)'
                    : 'حفظ كمسودة'}
                </button>
                {can('post') && (
                  <button type="button" onClick={() => handleSaveBatch(true)} className="inline-flex items-center gap-1.5 px-5 py-2 text-sm bg-teal-700 text-white rounded-lg hover:bg-teal-800 cursor-pointer">
                    <CheckCircle2 className="w-4 h-4" />
                    حفظ وترحيل وتوليد القيد
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* RECURRING VOUCHER SAVE MODAL */}
      {recurringModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/55 backdrop-blur-[2px] flex items-center justify-center p-4">
          <form
            onSubmit={handleSaveVoucherRecurring}
            className="bg-paper border border-slate-200 dark:border-[#263934] rounded-xl w-full max-w-md p-5 space-y-4 shadow-xl"
          >
            <div className="flex items-center justify-between border-b border-slate-200 dark:border-[#263934] pb-3">
              <h3 className="font-bold text-slate-900 dark:text-[#e6ede9]">حفظ السند كسند دوري متكرر</h3>
              <button
                type="button"
                onClick={() => setRecurringModalOpen(false)}
                className="text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="space-y-3 text-xs">
              <div>
                <label className="block text-slate-600 dark:text-[#a8bcb4] mb-1">اسم السند الدوري</label>
                <input
                  required
                  value={recurringForm.title}
                  onChange={(e) => setRecurringForm({ ...recurringForm, title: e.target.value })}
                  className="w-full bg-paper border border-slate-300 dark:border-[#324942] rounded-lg px-3 py-2 text-slate-900 dark:text-[#e6ede9]"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-slate-600 dark:text-[#a8bcb4] mb-1">دورية التكرار</label>
                  <SearchableSelect
                    value={recurringForm.frequency}
                    onChange={(val) => setRecurringForm({ ...recurringForm, frequency: val as RecurringFrequency })}
                    options={[
                      { value: 'weekly', label: 'أسبوعي' },
                      { value: 'monthly', label: 'شهري' },
                      { value: 'quarterly', label: 'ربع سنوي' },
                      { value: 'custom_days', label: 'كل عدد محدد من الأيام' },
                    ]}
                  />
                </div>
                {recurringForm.frequency === 'custom_days' && (
                  <div>
                    <label className="block text-slate-600 dark:text-[#a8bcb4] mb-1">عدد الأيام</label>
                    <input
                      type="number"
                      min={1}
                      max={365}
                      required
                      value={recurringForm.intervalDays}
                      onChange={(e) => setRecurringForm({ ...recurringForm, intervalDays: Number(e.target.value) || 30 })}
                      className="w-full bg-paper border border-slate-300 dark:border-[#324942] rounded-lg px-3 py-2 tabular-nums"
                    />
                  </div>
                )}
                <div>
                  <label className="block text-slate-600 dark:text-[#a8bcb4] mb-1">تاريخ التنفيذ القادم</label>
                  <input
                    type="date"
                    required
                    value={recurringForm.nextRunDate}
                    onChange={(e) => setRecurringForm({ ...recurringForm, nextRunDate: e.target.value })}
                    className="w-full bg-paper border border-slate-300 dark:border-[#324942] rounded-lg px-3 py-2 tabular-nums"
                  />
                </div>
                <div>
                  <label className="block text-slate-600 dark:text-[#a8bcb4] mb-1">تاريخ الانتهاء (اختياري)</label>
                  <input
                    type="date"
                    value={recurringForm.endDate}
                    onChange={(e) => setRecurringForm({ ...recurringForm, endDate: e.target.value })}
                    className="w-full bg-paper border border-slate-300 dark:border-[#324942] rounded-lg px-3 py-2 tabular-nums"
                  />
                </div>
              </div>
              <label className="inline-flex items-center gap-2 cursor-pointer pt-1">
                <input
                  type="checkbox"
                  checked={recurringForm.autoPost}
                  onChange={(e) => setRecurringForm({ ...recurringForm, autoPost: e.target.checked })}
                />
                <span className="text-slate-700 dark:text-[#c7d5cf]">ترحيل السند المتولد تلقائياً عند التنفيذ</span>
              </label>
            </div>
            <div className="flex justify-end gap-2 pt-2 border-t border-slate-200 dark:border-[#263934]">
              <button
                type="button"
                onClick={() => setRecurringModalOpen(false)}
                className="px-4 py-2 text-xs border border-slate-300 dark:border-[#324942] rounded-lg cursor-pointer"
              >
                إلغاء
              </button>
              <button
                type="submit"
                disabled={recurringSaving}
                className="px-5 py-2 text-xs font-semibold bg-teal-700 text-white rounded-lg hover:bg-teal-800 disabled:opacity-50 cursor-pointer"
              >
                {recurringSaving ? 'جارٍ الحفظ...' : 'حفظ السند الدوري'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* PRINT MODAL */}
      {printBatch && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-[2px] flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-paper border border-slate-200 dark:border-[#263934] rounded-xl w-full max-w-4xl p-5 space-y-4 my-8 shadow-xl">
            <div className="flex items-center justify-between no-print border-b border-slate-200 dark:border-[#263934] pb-3">
              <h3 className="font-bold text-slate-900 dark:text-[#e6ede9]">معاينة طباعة السند النقدي</h3>
              <div className="flex items-center gap-2">
                <button onClick={() => window.print()} className="inline-flex items-center gap-1.5 px-4 py-1.5 bg-slate-900 dark:bg-teal-700 text-white text-xs rounded-lg hover:bg-slate-800 dark:hover:bg-teal-600 cursor-pointer">
                  <Printer className="w-4 h-4" />
                  طباعة
                </button>
                <button onClick={() => setPrintBatch(null)} className="text-slate-500 dark:text-[#8fa59d] hover:text-slate-900 dark:hover:text-[#e6ede9] cursor-pointer"><X className="w-5 h-5" /></button>
              </div>
            </div>
            <div className="bg-white text-slate-900 rounded-lg p-3 overflow-x-auto">
              <PrintableCashVoucher lines={printBatch} cashboxes={cashboxes} currencies={currencies} />
            </div>
          </div>
        </div>
      )}

      {/* CASHBOX EDIT MODAL */}
      {editingCashbox && (
        <div className="fixed inset-0 z-50 bg-slate-900/55 backdrop-blur-[2px] flex items-center justify-center p-4">
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              try {
                const isNew = !cashboxes.some((c) => c.id === editingCashbox.id);
                const scopedCashbox: Cashbox = { ...editingCashbox, orgId: activeOrgId };
                const { savedOffline } = await saveWithOfflineFallback({
                  onlineAction: () => saveMasterRecord('cashboxes', scopedCashbox, isNew),
                  offlineDraft: {
                    idempotencyKey: `mst_cashboxes_${scopedCashbox.id}`,
                    orgId: activeOrgId,
                    entityType: 'master',
                    collectionName: 'cashboxes',
                    title: `صندوق/بنك: ${scopedCashbox.name}`,
                    payload: scopedCashbox,
                    isNew,
                    createdAt: new Date().toISOString(),
                    syncStatus: 'pending',
                  },
                });
                notify(
                  savedOffline ? 'info' : 'success',
                  savedOffline
                    ? `تم حفظ الصندوق/البنك "${scopedCashbox.name}" محلياً للمزامنة عند الاتصال.`
                    : `تم حفظ الصندوق/البنك "${scopedCashbox.name}"`
                );
                setEditingCashbox(null);
              } catch (err) {
                notify('error', err instanceof Error ? err.message : 'تعذر حفظ الصندوق / البنك');
              }
            }}
            className="bg-paper border border-slate-200 dark:border-[#263934] rounded-xl w-full max-w-md p-5 space-y-4 shadow-xl"
          >
            <div className="flex items-center justify-between border-b border-slate-200 dark:border-[#263934] pb-3">
              <h3 className="font-bold text-slate-900 dark:text-[#e6ede9]">بيانات الصندوق / الحساب البنكي</h3>
              <button type="button" onClick={() => setEditingCashbox(null)} className="text-slate-400 dark:text-[#738a82] hover:text-slate-700 dark:hover:text-[#e6ede9] cursor-pointer"><X className="w-5 h-5" /></button>
            </div>
            <div className="space-y-3">
              <div>
                <label className="block text-xs text-slate-600 dark:text-[#a8bcb4] mb-1">الاسم</label>
                <input required value={editingCashbox.name} onChange={(e) => setEditingCashbox({ ...editingCashbox, name: e.target.value })} className="w-full bg-paper border border-slate-300 dark:border-[#324942] text-slate-900 dark:text-[#e6ede9] rounded-lg px-3 py-2 text-sm" />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs text-slate-600 dark:text-[#a8bcb4] mb-1">النوع</label>
                  <SearchableSelect
                    value={editingCashbox.kind || 'cashbox'}
                    onChange={(val) => setEditingCashbox({ ...editingCashbox, kind: val as 'cashbox' | 'bank' })}
                    options={[
                      { value: 'cashbox', label: 'صندوق نقدي' },
                      { value: 'bank', label: 'حساب بنكي' },
                    ]}
                  />
                </div>
                <div>
                  <label className="block text-xs text-slate-600 dark:text-[#a8bcb4] mb-1">العملة</label>
                  <SearchableSelect
                    value={editingCashbox.currencyCode}
                    onChange={(val) => setEditingCashbox({ ...editingCashbox, currencyCode: val })}
                    options={currencies.map((c) => ({ value: c.code, label: `${c.code} - ${c.name}` }))}
                  />
                </div>
              </div>
              {editingCashbox.kind === 'bank' && (
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs text-slate-600 dark:text-[#a8bcb4] mb-1">اسم البنك</label>
                    <input value={editingCashbox.bankName || ''} onChange={(e) => setEditingCashbox({ ...editingCashbox, bankName: e.target.value })} className="w-full bg-paper border border-slate-300 dark:border-[#324942] text-slate-900 dark:text-[#e6ede9] rounded-lg px-3 py-2 text-sm" />
                  </div>
                  <div>
                    <label className="block text-xs text-slate-600 dark:text-[#a8bcb4] mb-1">رقم الحساب</label>
                    <input value={editingCashbox.accountNumber || ''} onChange={(e) => setEditingCashbox({ ...editingCashbox, accountNumber: e.target.value })} className="w-full bg-paper border border-slate-300 dark:border-[#324942] text-slate-900 dark:text-[#e6ede9] rounded-lg px-3 py-2 text-sm font-mono" />
                  </div>
                </div>
              )}
              <div>
                <label className="block text-xs text-slate-600 dark:text-[#a8bcb4] mb-1">حساب الصندوق في الدليل المحاسبي (اختياري)</label>
                <SearchableSelect
                  value={editingCashbox.chartAccountId || ''}
                  onChange={(val) => setEditingCashbox({ ...editingCashbox, chartAccountId: val || undefined })}
                  options={[
                    { value: '', label: 'الافتراضي من إعدادات النظام (حساب الصندوق الرئيسي)' },
                    ...leafChartAccounts.map((a) => ({
                      value: a.id,
                      label: `${a.code} - ${a.name}`,
                      subLabel: a.nature,
                    })),
                  ]}
                />
              </div>
              <div>
                <label className="block text-xs text-slate-600 dark:text-[#a8bcb4] mb-1">الرصيد الافتتاحي</label>
                <input type="number" value={editingCashbox.openingBalance} onChange={(e) => setEditingCashbox({ ...editingCashbox, openingBalance: Number(e.target.value) })} className="w-full bg-paper border border-slate-300 dark:border-[#324942] text-slate-900 dark:text-[#e6ede9] rounded-lg px-3 py-2 text-sm tabular-nums" />
              </div>
            </div>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setEditingCashbox(null)} className="px-4 py-2 text-sm border border-slate-300 dark:border-[#324942] text-slate-700 dark:text-[#c7d5cf] rounded-lg hover:bg-slate-50 dark:hover:bg-[#192723] cursor-pointer">إلغاء</button>
              <button type="submit" className="px-5 py-2 text-sm bg-teal-700 text-white rounded-lg hover:bg-teal-800 cursor-pointer">حفظ</button>
            </div>
          </form>
        </div>
      )}

      {/* DAILY CLOSURE MODAL */}
      {closureForm && (
        <div className="fixed inset-0 z-50 bg-slate-900/55 backdrop-blur-[2px] flex items-center justify-center p-4">
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              try {
                const scopedClosure: CashboxClosure = { ...closureForm, orgId: activeOrgId };
                const { savedOffline } = await saveWithOfflineFallback({
                  onlineAction: () => saveCashboxClosure(scopedClosure),
                  offlineDraft: {
                    idempotencyKey: `cls_${scopedClosure.id}`,
                    orgId: activeOrgId,
                    entityType: 'cashbox_closure',
                    title: `إقفال يومية: ${scopedClosure.cashboxName} (${scopedClosure.closureNo})`,
                    payload: scopedClosure,
                    isNew: true,
                    createdAt: new Date().toISOString(),
                    syncStatus: 'pending',
                  },
                });
                notify(
                  savedOffline ? 'info' : 'success',
                  savedOffline
                    ? `تم حفظ إقفال يومية ${scopedClosure.cashboxName} محلياً للمزامنة عند الاتصال.`
                    : `تم إقفال يومية ${scopedClosure.cashboxName} بنجاح`
                );
                setClosureForm(null);
                setView('closures');
              } catch (err) {
                notify('error', err instanceof Error ? err.message : 'تعذر اعتماد إقفال اليومية');
              }
            }}
            className="bg-paper border border-slate-200 dark:border-[#263934] rounded-xl w-full max-w-md p-5 space-y-4 shadow-xl"
          >
            <div className="flex items-center justify-between border-b border-slate-200 dark:border-[#263934] pb-3">
              <h3 className="font-bold text-slate-900 dark:text-[#e6ede9]">إقفال اليومية والمطابقة: {closureForm.cashboxName}</h3>
              <button type="button" onClick={() => setClosureForm(null)} className="text-slate-400 dark:text-[#738a82] hover:text-slate-700 dark:hover:text-[#e6ede9] cursor-pointer"><X className="w-5 h-5" /></button>
            </div>
            <div className="space-y-3 text-sm tabular-nums">
              <div className="p-3 bg-slate-50 dark:bg-[#192723] border border-slate-200 dark:border-[#263934] rounded-lg flex justify-between">
                <span>الرصيد الدفتري المتوقع:</span>
                <strong>{formatNum(closureForm.expectedClosing)} {closureForm.currencyCode}</strong>
              </div>
              <div>
                <label className="block text-xs text-slate-600 dark:text-[#a8bcb4] mb-1">الجرد الفعلي / رصيد كشف البنك</label>
                <input
                  type="number"
                  required
                  value={closureForm.actualCounted}
                  onChange={(e) => {
                    const actual = Number(e.target.value);
                    setClosureForm({
                      ...closureForm,
                      actualCounted: actual,
                      variance: roundMoney(actual - closureForm.expectedClosing),
                    });
                  }}
                  className="w-full bg-paper border border-slate-300 dark:border-[#324942] text-slate-900 dark:text-[#e6ede9] rounded-lg px-3 py-2 font-bold"
                />
              </div>
              <div className="flex justify-between px-1">
                <span>الفارق (عجز / زيادة):</span>
                <strong className={closureForm.variance === 0 ? 'text-emerald-700 dark:text-emerald-400' : 'text-rose-700 dark:text-rose-400'}>
                  {formatNum(closureForm.variance)}
                </strong>
              </div>
              {closureForm.variance !== 0 && (() => {
                const targetId = closureForm.variance < 0 ? systemSettings.cashShortageAccountId : systemSettings.cashSurplusAccountId;
                const targetAcc = chartAccounts.find((a) => a.id === targetId);
                return (
                  <div className="text-[11px] px-2.5 py-1.5 rounded-lg bg-slate-50 dark:bg-[#192723] border border-slate-200 dark:border-[#263934] text-slate-600 dark:text-[#a8bcb4]">
                    {closureForm.variance < 0 ? 'حساب عجز النقدية المعتمد: ' : 'حساب فائض النقدية المعتمد: '}
                    <span className="font-semibold text-slate-800 dark:text-[#e6ede9]">
                      {targetAcc ? `${targetAcc.code} - ${targetAcc.name}` : 'غير محدد في إعدادات النظام'}
                    </span>
                  </div>
                );
              })()}
              <div>
                <label className="block text-xs text-slate-600 dark:text-[#a8bcb4] mb-1">مرجع كشف الحساب البنكي (اختياري)</label>
                <input value={closureForm.bankStatementRef || ''} onChange={(e) => setClosureForm({ ...closureForm, bankStatementRef: e.target.value })} className="w-full bg-paper border border-slate-300 dark:border-[#324942] text-slate-900 dark:text-[#e6ede9] rounded-lg px-3 py-2 text-sm" />
              </div>
              <div>
                <label className="block text-xs text-slate-600 dark:text-[#a8bcb4] mb-1">ملاحظات الإقفال</label>
                <input value={closureForm.notes} onChange={(e) => setClosureForm({ ...closureForm, notes: e.target.value })} className="w-full bg-paper border border-slate-300 dark:border-[#324942] text-slate-900 dark:text-[#e6ede9] rounded-lg px-3 py-2 text-sm" />
              </div>
            </div>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setClosureForm(null)} className="px-4 py-2 text-sm border border-slate-300 dark:border-[#324942] text-slate-700 dark:text-[#c7d5cf] rounded-lg hover:bg-slate-50 dark:hover:bg-[#192723] cursor-pointer">إلغاء</button>
              <button type="submit" className="px-5 py-2 text-sm bg-teal-700 text-white rounded-lg hover:bg-teal-800 cursor-pointer">اعتماد الإقفال</button>
            </div>
          </form>
        </div>
      )}

      {/* TRANSFER BETWEEN CASHBOXES / BANKS MODAL */}
      {transferModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/55 backdrop-blur-[2px] flex items-center justify-center p-4">
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              if (!isOnline || isOfflineSession) {
                notify('warning', 'التحويل بين الصناديق والبنوك يتطلب اتصالاً بالإنترنت وتسجيل الدخول السحابي.');
                return;
              }
              const fromCb = cashboxes.find((c) => c.id === transferForm.fromId);
              const toCb = cashboxes.find((c) => c.id === transferForm.toId);
              if (!fromCb || !toCb || fromCb.id === toCb.id) {
                notify('error', 'يجب اختيار صندوقين أو حسابين مختلفين.');
                return;
              }
              const fromRate = currencies.find((c) => c.code === fromCb.currencyCode)?.exchangeRate || 1;
              const toRate = currencies.find((c) => c.code === toCb.currencyCode)?.exchangeRate || 1;
              const recvAmt =
                fromCb.currencyCode === toCb.currencyCode
                  ? transferForm.amount
                  : transferForm.receivedAmount || roundMoney((transferForm.amount * fromRate) / toRate);

              try {
                await transferBetweenCashboxes({
                  fromCashbox: fromCb,
                  toCashbox: toCb,
                  amount: Number(transferForm.amount),
                  receivedAmount: Number(recvAmt),
                  fromRate,
                  toRate,
                  date: transferForm.date,
                  reference: transferForm.reference,
                  notes: transferForm.notes,
                });
                notify('success', `تم تنفيذ التحويل من ${fromCb.name} إلى ${toCb.name} وتوليد القيد المحاسبي`);
                setTransferModalOpen(false);
              } catch (err) {
                notify('error', err instanceof Error ? err.message : 'تعذر تنفيذ التحويل');
              }
            }}
            className="bg-paper border border-slate-200 dark:border-[#263934] rounded-xl w-full max-w-md p-5 space-y-4 shadow-xl"
          >
            <div className="flex items-center justify-between border-b border-slate-200 dark:border-[#263934] pb-3">
              <div className="flex items-center gap-2">
                <ArrowLeftRight className="w-4 h-4 text-teal-700 dark:text-emerald-400" />
                <h3 className="font-bold text-slate-900 dark:text-[#e6ede9]">تحويل بين الصناديق والبنوك</h3>
              </div>
              <button type="button" onClick={() => setTransferModalOpen(false)} className="text-slate-400 hover:text-slate-700 cursor-pointer"><X className="w-5 h-5" /></button>
            </div>
            <div className="space-y-3 text-xs">
              <div>
                <label className="block text-slate-600 dark:text-[#a8bcb4] mb-1">من (المصدر)</label>
                <SearchableSelect
                  value={transferForm.fromId}
                  onChange={(val) => setTransferForm({ ...transferForm, fromId: val })}
                  options={cashboxes.map((cb) => ({ value: cb.id, label: `${cb.name} (${cb.currencyCode})` }))}
                />
              </div>
              <div>
                <label className="block text-slate-600 dark:text-[#a8bcb4] mb-1">إلى (الوجهة)</label>
                <SearchableSelect
                  value={transferForm.toId}
                  onChange={(val) => setTransferForm({ ...transferForm, toId: val })}
                  options={cashboxes.map((cb) => ({ value: cb.id, label: `${cb.name} (${cb.currencyCode})` }))}
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-slate-600 dark:text-[#a8bcb4] mb-1">التاريخ</label>
                  <input type="date" required value={transferForm.date} onChange={(e) => setTransferForm({ ...transferForm, date: e.target.value })} className="w-full border border-slate-300 dark:border-[#324942] rounded-lg px-3 py-2 bg-paper text-slate-900 dark:text-[#e6ede9]" />
                </div>
                <div>
                  <label className="block text-slate-600 dark:text-[#a8bcb4] mb-1">المبلغ المحول</label>
                  <input
                    type="number"
                    min={1}
                    required
                    value={transferForm.amount || ''}
                    onChange={(e) => {
                      const amt = Number(e.target.value);
                      const fromCb = cashboxes.find((c) => c.id === transferForm.fromId);
                      const toCb = cashboxes.find((c) => c.id === transferForm.toId);
                      const fromRate = currencies.find((c) => c.code === fromCb?.currencyCode)?.exchangeRate || 1;
                      const toRate = currencies.find((c) => c.code === toCb?.currencyCode)?.exchangeRate || 1;
                      setTransferForm({
                        ...transferForm,
                        amount: amt,
                        receivedAmount: fromCb?.currencyCode === toCb?.currencyCode ? amt : roundMoney((amt * fromRate) / toRate),
                      });
                    }}
                    className="w-full border border-slate-300 dark:border-[#324942] rounded-lg px-3 py-2 bg-paper text-slate-900 dark:text-[#e6ede9] tabular-nums font-bold"
                  />
                </div>
              </div>
              {(() => {
                const fromCb = cashboxes.find((c) => c.id === transferForm.fromId);
                const toCb = cashboxes.find((c) => c.id === transferForm.toId);
                if (fromCb && toCb && fromCb.currencyCode !== toCb.currencyCode) {
                  return (
                    <div>
                      <label className="block text-slate-600 dark:text-[#a8bcb4] mb-1">المبلغ المستلم بعملة الوجهة ({toCb.currencyCode})</label>
                      <input
                        type="number"
                        min={1}
                        required
                        value={transferForm.receivedAmount || ''}
                        onChange={(e) => setTransferForm({ ...transferForm, receivedAmount: Number(e.target.value) })}
                        className="w-full border border-slate-300 dark:border-[#324942] rounded-lg px-3 py-2 bg-paper text-slate-900 dark:text-[#e6ede9] tabular-nums"
                      />
                    </div>
                  );
                }
                return null;
              })()}
              <div>
                <label className="block text-slate-600 dark:text-[#a8bcb4] mb-1">مرجع الإيداع / الحوالة</label>
                <input value={transferForm.reference} onChange={(e) => setTransferForm({ ...transferForm, reference: e.target.value })} placeholder="رقم الحوالة أو قسيمة الإيداع" className="w-full border border-slate-300 dark:border-[#324942] rounded-lg px-3 py-2 bg-paper text-slate-900 dark:text-[#e6ede9]" />
              </div>
              <div>
                <label className="block text-slate-600 dark:text-[#a8bcb4] mb-1">ملاحظات</label>
                <input value={transferForm.notes} onChange={(e) => setTransferForm({ ...transferForm, notes: e.target.value })} placeholder="بيان التحويل..." className="w-full border border-slate-300 dark:border-[#324942] rounded-lg px-3 py-2 bg-paper text-slate-900 dark:text-[#e6ede9]" />
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setTransferModalOpen(false)} className="px-4 py-2 text-xs border border-slate-300 dark:border-[#324942] rounded-lg cursor-pointer">إلغاء</button>
              <button type="submit" className="px-5 py-2 text-xs font-semibold bg-teal-700 text-white rounded-lg hover:bg-teal-800 cursor-pointer">تنفيذ وترحيل التحويل</button>
            </div>
          </form>
        </div>
      )}

      {/* PRINT CLOSURE MODAL */}
      {printClosure && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-[2px] flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-paper border border-slate-200 dark:border-[#263934] rounded-xl w-full max-w-2xl p-5 space-y-4 shadow-xl">
            <div className="flex items-center justify-between no-print border-b border-slate-200 dark:border-[#263934] pb-3">
              <h3 className="font-bold text-slate-900 dark:text-[#e6ede9]">محضر إقفال اليومية #{printClosure.closureNo}</h3>
              <div className="flex items-center gap-2">
                <button onClick={() => window.print()} className="inline-flex items-center gap-1.5 px-4 py-1.5 bg-slate-900 dark:bg-teal-700 text-white text-xs rounded-lg cursor-pointer">
                  <Printer className="w-4 h-4" />
                  طباعة
                </button>
                <button onClick={() => setPrintClosure(null)} className="text-slate-500 hover:text-slate-900 cursor-pointer"><X className="w-5 h-5" /></button>
              </div>
            </div>
            <div className="bg-white text-slate-900 rounded-lg p-5 space-y-4 text-xs tabular-nums">
              <ReportLetterhead title={`محضر إقفال وجرد: ${printClosure.cashboxName}`} subtitle={`رقم الإقفال: ${printClosure.closureNo} · التاريخ: ${formatDateSlash(printClosure.date)}`} />
              <div className="grid grid-cols-2 gap-3 border border-slate-200 rounded-lg p-3">
                <div>الرصيد الافتتاحي لليوم: <strong>{formatNum(printClosure.openingBalance)} {printClosure.currencyCode}</strong></div>
                <div>إجمالي المقبوضات: <strong className="text-emerald-700">+{formatNum(printClosure.totalReceipts)}</strong></div>
                <div>إجمالي المدفوعات: <strong className="text-rose-700">-{formatNum(printClosure.totalPayments)}</strong></div>
                <div>الرصيد الدفتري المتوقع: <strong>{formatNum(printClosure.expectedClosing)}</strong></div>
                <div>المجرود الفعلي / رصيد البنك: <strong>{formatNum(printClosure.actualCounted)}</strong></div>
                <div>الفارق (عجز / زيادة): <strong className={printClosure.variance === 0 ? 'text-emerald-700' : 'text-rose-700'}>{formatNum(printClosure.variance)}</strong></div>
              </div>
              {printClosure.bankStatementRef && <div>مرجع الكشف البنكي: {printClosure.bankStatementRef}</div>}
              {printClosure.notes && <div>ملاحظات: {printClosure.notes}</div>}
              <div className="grid grid-cols-2 gap-8 pt-6 text-center text-slate-600">
                <div className="border-t border-slate-300 pt-2">توقيع أمين الصندوق</div>
                <div className="border-t border-slate-300 pt-2">اعتماد المحاسب / الإدارة</div>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

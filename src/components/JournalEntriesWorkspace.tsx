import React, { useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  Download,
  Edit3,
  ExternalLink,
  Pause,
  Play,
  Plus,
  Printer,
  Repeat,
  RotateCcw,
  Scale,
  Trash2,
  X,
} from 'lucide-react';
import { useErp } from '../context/ErpContext';
import { ORG_ID } from '../data/seedData';
import {
  deleteRecurringTemplate,
  executeRecurringTemplate,
  reverseJournalEntry,
  saveJournalEntry,
  saveRecurringTemplate,
  softDeleteRecord,
} from '../services/erpService';
import {
  JournalEntry,
  JournalEntryLine,
  JournalEntryType,
  RecurringFrequency,
  RecurringTemplate,
} from '../types/accounting';
import {
  calculateJournalBalance,
  exportToCsv,
  formatDateSlash,
  formatNum,
  generateId,
  getDefaultDocumentDateRange,
  roundDecimal,
  roundMoney,
} from '../utils/format';
import { useShortcutAction } from '../utils/shortcuts';
import { ReportLetterhead } from './PrintableVoucher';
import { PaginationControls, usePagination } from './PaginationControls';
import { SearchableSelect } from './SearchableSelect';

const FREQUENCY_LABELS: Record<RecurringFrequency, string> = {
  weekly: 'أسبوعي',
  monthly: 'شهري',
  quarterly: 'ربع سنوي',
  custom_days: 'كل فترة أيام',
};

const ENTRY_TYPE_LABELS: Record<JournalEntryType, string> = {
  daily: 'قيد يومية',
  adjustment: 'قيد تسوية',
  opening: 'قيد افتتاحي',
  closing: 'قيد إقفال',
};

export const JournalEntriesWorkspace: React.FC<{ mode: 'entry' | 'report' }> = ({ mode }) => {
  const {
    journalEntries,
    recurringTemplates,
    chartAccounts,
    currencies,
    farmers,
    customers,
    brokers,
    cashboxes,
    openInvoiceById,
    preselectedJournalDraft,
    setPreselectedJournalDraft,
    openJournalEntryForEdit,
    userProfile,
    activeOrgId,
    systemSettings,
    isOnline,
    isOfflineSession,
    saveWithOfflineFallback,
    can,
    notify,
  } = useErp();

  const leafAccounts = useMemo(() => chartAccounts.filter((a) => !a.isGroup), [chartAccounts]);

  const buildBlankEntry = (): JournalEntry => {
    const cur = currencies[0];
    const acc1 = leafAccounts[0];
    const acc2 = leafAccounts[1] || leafAccounts[0];
    return {
      id: generateId('je'),
      entryNo: `JV-${2000 + journalEntries.length + 1}`,
      date: new Date().toISOString().slice(0, 10),
      type: 'daily',
      currencyCode: cur?.code || 'YER',
      exchangeRate: cur?.exchangeRate || 1,
      reference: '',
      sourceType: 'manual',
      description: '',
      isPosted: false,
      status: 'draft',
      orgId: activeOrgId || ORG_ID,
      createdBy: userProfile?.uid || '',
      lines: [
        {
          id: generateId('jl'),
          accountId: acc1?.id || '',
          accountCode: acc1?.code || '',
          accountName: acc1?.name || '',
          currencyCode: cur?.code || 'YER',
          exchangeRate: cur?.exchangeRate || 1,
          debit: 0,
          credit: 0,
          description: '',
        },
        {
          id: generateId('jl'),
          accountId: acc2?.id || '',
          accountCode: acc2?.code || '',
          accountName: acc2?.name || '',
          currencyCode: cur?.code || 'YER',
          exchangeRate: cur?.exchangeRate || 1,
          debit: 0,
          credit: 0,
          description: '',
        },
      ],
    };
  };

  const defaultRange = useMemo(() => getDefaultDocumentDateRange(systemSettings), [systemSettings]);
  const [draft, setDraft] = useState<JournalEntry>(() => buildBlankEntry());
  const [entrySubTab, setEntrySubTab] = useState<'editor' | 'recurring'>('editor');
  const [activeLineIdx, setActiveLineIdx] = useState<number | null>(null);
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

  const [reportTypeFilter, setReportTypeFilter] = useState<string>('ALL');
  const [reportStatusFilter, setReportStatusFilter] = useState<string>('ALL');
  const [fromDate, setFromDate] = useState(() => defaultRange.fromDate || '2026-01-01');
  const [toDate, setToDate] = useState(() => defaultRange.toDate || '2026-12-31');

  useEffect(() => {
    if (defaultRange.fromDate) setFromDate(defaultRange.fromDate);
    if (defaultRange.toDate) setToDate(defaultRange.toDate);
  }, [defaultRange.fromDate, defaultRange.toDate]);

  const journalRecurringTemplates = useMemo(
    () => recurringTemplates.filter((t) => t.targetType === 'journal' && !t.deletedAt),
    [recurringTemplates]
  );

  // Normalize loaded draft lines so older records always have line-level currency & exchange rate
  useEffect(() => {
    if (mode === 'entry' && preselectedJournalDraft) {
      const cloned = JSON.parse(JSON.stringify(preselectedJournalDraft)) as JournalEntry;
      cloned.lines = (cloned.lines || []).map((l) => ({
        ...l,
        currencyCode: l.currencyCode || cloned.currencyCode || currencies[0]?.code || 'YER',
        exchangeRate: l.exchangeRate || cloned.exchangeRate || 1,
      }));
      setDraft(cloned);
      setPreselectedJournalDraft(null);
    }
  }, [mode, preselectedJournalDraft, setPreselectedJournalDraft, currencies]);

  const balance = useMemo(
    () => calculateJournalBalance(draft.lines, draft.exchangeRate),
    [draft.lines, draft.exchangeRate]
  );

  // Per-currency totals summary for multi-currency entries
  const currencyBreakdown = useMemo(() => {
    const map = new Map<string, { currencyCode: string; debit: number; credit: number }>();
    for (const line of draft.lines) {
      const code = line.currencyCode || draft.currencyCode || 'YER';
      const entry = map.get(code) || { currencyCode: code, debit: 0, credit: 0 };
      entry.debit = roundMoney(entry.debit + (Number(line.debit) || 0));
      entry.credit = roundMoney(entry.credit + (Number(line.credit) || 0));
      map.set(code, entry);
    }
    return Array.from(map.values());
  }, [draft.lines, draft.currencyCode]);

  const applyHeaderCurrencyToAllLines = () => {
    setDraft((prev) => ({
      ...prev,
      lines: prev.lines.map((l) => ({
        ...l,
        currencyCode: prev.currencyCode,
        exchangeRate: prev.exchangeRate,
      })),
    }));
    notify('info', `تم تعميم العملة (${draft.currencyCode}) على جميع أسطر القيد`);
  };

  // F10 auto-balance diff on the last line (converts base-currency diff into last line's currency)
  const autoBalanceLastLine = () => {
    if (draft.lines.length === 0) return;
    const diff = balance.diff;
    if (Math.abs(diff) < 0.01) {
      notify('info', 'القيد متوازن بالفعل');
      return;
    }
    const lastIdx = draft.lines.length - 1;
    const last = draft.lines[lastIdx];
    const lineRate = last.exchangeRate || draft.exchangeRate || 1;
    const updated = [...draft.lines];
    if (diff > 0) {
      // Debit > Credit -> add diff in base currency converted to last line's currency to Credit
      updated[lastIdx] = {
        ...last,
        debit: 0,
        credit: roundMoney((Number(last.credit) || 0) + diff / lineRate),
      };
    } else {
      // Credit > Debit -> add abs(diff) converted to last line's currency to Debit
      updated[lastIdx] = {
        ...last,
        credit: 0,
        debit: roundMoney((Number(last.debit) || 0) + Math.abs(diff) / lineRate),
      };
    }
    setDraft({ ...draft, lines: updated });
    notify('success', `تم موازنة فرق القيد تلقائياً بعملة السطر (${last.currencyCode || draft.currencyCode})`);
  };

  const handleSave = async (postNow: boolean) => {
    if (draft.lines.length === 0 || (balance.totalDebit === 0 && balance.totalCredit === 0)) {
      notify('warning', 'يرجى إدخال مبالغ في أسطر القيد المحاسبي قبل الحفظ.');
      return;
    }
    if (postNow && !balance.isBalanced) {
      notify('error', `لا يمكن ترحيل قيد غير متوازن (الفرق: ${formatNum(balance.diff)}).`);
      return;
    }
    try {
      const isNew = !journalEntries.some((j) => j.id === draft.id);
      const scopedDraft: JournalEntry = { ...draft, orgId: activeOrgId };
      const offlineDraftPayload: JournalEntry = {
        ...scopedDraft,
        status: 'draft',
        isPosted: false,
      };
      const { savedOffline } = await saveWithOfflineFallback({
        onlineAction: () => saveJournalEntry(scopedDraft, postNow),
        offlineDraft: {
          idempotencyKey: `je_${scopedDraft.id}`,
          orgId: activeOrgId,
          entityType: 'journal',
          title: `قيد يومية #${scopedDraft.entryNo}${scopedDraft.description ? ` - ${scopedDraft.description}` : ''}`,
          payload: offlineDraftPayload,
          isNew,
          createdAt: new Date().toISOString(),
          syncStatus: 'pending',
        },
      });
      if (savedOffline) {
        notify(
          'info',
          postNow
            ? 'لا يوجد اتصال حالياً، تم حفظ القيد كمسودة محلياً للمزامنة والترحيل عند عودة الشبكة.'
            : 'تم حفظ مسودة القيد محلياً وسيتم مزامنتها تلقائياً عند توفر الاتصال.'
        );
      } else {
        notify('success', postNow ? `تم ترحيل القيد ${scopedDraft.entryNo}` : `تم حفظ مسودة القيد ${scopedDraft.entryNo}`);
      }
      setDraft(buildBlankEntry());
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'تعذر حفظ القيد');
    }
  };

  const filteredReport = useMemo(() => {
    return journalEntries.filter((je) => {
      if (je.date < fromDate || je.date > toDate) return false;
      if (reportTypeFilter !== 'ALL' && je.type !== reportTypeFilter) return false;
      if (reportStatusFilter !== 'ALL' && je.status !== reportStatusFilter) return false;
      return true;
    });
  }, [journalEntries, fromDate, toDate, reportTypeFilter, reportStatusFilter]);

  const reportPagination = usePagination(filteredReport, 25);

  const appendBlankJournalLine = () => {
    const acc = leafAccounts[0];
    const newLine: JournalEntryLine = {
      id: generateId('jl'),
      accountId: acc?.id || '',
      accountCode: acc?.code || '',
      accountName: acc?.name || '',
      currencyCode: draft.currencyCode,
      exchangeRate: draft.exchangeRate,
      debit: 0,
      credit: 0,
      description: '',
    };
    setDraft((prev) => ({ ...prev, lines: [...prev.lines, newLine] }));
  };

  const removeActiveJournalLine = () => {
    if (draft.lines.length <= 2) return;
    const targetIdx =
      activeLineIdx !== null && activeLineIdx >= 0 && activeLineIdx < draft.lines.length
        ? activeLineIdx
        : draft.lines.length - 1;
    setDraft((prev) => ({ ...prev, lines: prev.lines.filter((_, i) => i !== targetIdx) }));
  };

  const openSaveRecurringModal = () => {
    if (draft.lines.length < 2) {
      notify('warning', 'يجب أن يحتوي القيد الدوري على سطرين محاسبيين على الأقل.');
      return;
    }
    setRecurringForm({
      id: undefined,
      title: draft.description || `قيد دوري (${draft.entryNo})`,
      frequency: 'monthly',
      intervalDays: 30,
      nextRunDate: draft.date || new Date().toISOString().slice(0, 10),
      endDate: '',
      autoPost: false,
    });
    setRecurringModalOpen(true);
  };

  const handleSaveRecurringTemplate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!can('create')) {
      notify('error', 'ليس لديك صلاحية إنشاء قيود دورية.');
      return;
    }
    if (!isOnline || isOfflineSession) {
      notify('warning', 'حفظ القوالب الدورية يتطلب اتصالاً بالإنترنت وتسجيل الدخول السحابي.');
      return;
    }
    setRecurringSaving(true);
    try {
      const templatePayload: Omit<RecurringTemplate, 'id' | 'orgId' | 'createdBy'> & { id?: string } = {
        id: recurringForm.id,
        title: recurringForm.title.trim(),
        targetType: 'journal',
        frequency: recurringForm.frequency,
        intervalDays: recurringForm.frequency === 'custom_days' ? recurringForm.intervalDays : undefined,
        startDate: recurringForm.nextRunDate,
        nextRunDate: recurringForm.nextRunDate,
        endDate: recurringForm.endDate || undefined,
        isActive: true,
        autoPost: recurringForm.autoPost,
        runCount: 0,
        journalPayload: {
          type: draft.type,
          currencyCode: draft.currencyCode,
          exchangeRate: draft.exchangeRate,
          reference: draft.reference,
          description: draft.description || recurringForm.title.trim(),
          lines: draft.lines,
        },
      };
      await saveRecurringTemplate(templatePayload, !recurringForm.id);
      notify('success', `تم حفظ القيد الدوري "${recurringForm.title}" بنجاح`);
      setRecurringModalOpen(false);
      setEntrySubTab('recurring');
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'تعذر حفظ القيد الدوري');
    } finally {
      setRecurringSaving(false);
    }
  };

  useShortcutAction((action) => {
    if (mode === 'entry') {
      if (action === 'action:balance-journal' && entrySubTab === 'editor') autoBalanceLastLine();
      if (action === 'action:new' && entrySubTab === 'editor') setDraft(buildBlankEntry());
      if (action === 'grid:add-row' && entrySubTab === 'editor') appendBlankJournalLine();
      if (action === 'grid:delete-row' && entrySubTab === 'editor') removeActiveJournalLine();
      if (action === 'action:save' && entrySubTab === 'editor') {
        const shouldAutoPost = Boolean(
          systemSettings.autoPostEntries &&
            isOnline &&
            !isOfflineSession &&
            can('post') &&
            balance.isBalanced &&
            balance.totalDebit > 0
        );
        handleSave(shouldAutoPost);
      }
    } else {
      if (action === 'action:print' && can('print')) window.print();
      if (action === 'action:export' && can('export')) {
        exportToCsv(
          'تقرير_القيود_المحاسبية.csv',
          ['رقم القيد', 'التاريخ', 'النوع', 'المرجع', 'البيان', 'الحالة'],
          filteredReport.map((j) => [j.entryNo, formatDateSlash(j.date), ENTRY_TYPE_LABELS[j.type], j.reference, j.description, j.status])
        );
        notify('success', 'تم تصدير تقرير القيود بصيغة CSV');
      }
    }
  });

  if (mode === 'entry') {
    return (
      <div className="space-y-4">
        <div className="bg-paper border border-slate-200 dark:border-[#263934] rounded-xl p-3 flex flex-wrap items-center justify-between gap-2">
          <div className="inline-flex items-center gap-1 bg-slate-100 dark:bg-[#192723] p-1 rounded-lg">
            <button
              type="button"
              onClick={() => setEntrySubTab('editor')}
              className={`px-3 py-1.5 text-xs font-semibold rounded-md cursor-pointer whitespace-nowrap ${
                entrySubTab === 'editor'
                  ? 'bg-paper text-teal-800 dark:text-emerald-300 shadow-xs'
                  : 'text-slate-600 dark:text-[#a8bcb4]'
              }`}
            >
              إدخال القيد المحاسبي
            </button>
            <button
              type="button"
              onClick={() => setEntrySubTab('recurring')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-md cursor-pointer whitespace-nowrap ${
                entrySubTab === 'recurring'
                  ? 'bg-paper text-teal-800 dark:text-emerald-300 shadow-xs'
                  : 'text-slate-600 dark:text-[#a8bcb4]'
              }`}
            >
              <Repeat className="w-3.5 h-3.5" />
              القيود الدورية ({journalRecurringTemplates.length})
            </button>
          </div>
          {entrySubTab === 'editor' && can('create') && (
            <button
              type="button"
              onClick={openSaveRecurringModal}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold border border-teal-300 dark:border-emerald-700/60 text-teal-800 dark:text-emerald-300 bg-teal-50 dark:bg-emerald-950/40 rounded-lg hover:bg-teal-100 dark:hover:bg-emerald-900/50 cursor-pointer whitespace-nowrap"
            >
              <Repeat className="w-3.5 h-3.5" />
              حفظ كقيد دوري
            </button>
          )}
        </div>

        {entrySubTab === 'recurring' ? (
          <div className="bg-paper border border-slate-200 dark:border-[#263934] rounded-xl p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 dark:border-[#263934] pb-3">
              <div>
                <h2 className="font-bold text-slate-900 dark:text-[#e6ede9]">إدارة القيود الدورية المتكررة</h2>
                <p className="text-xs text-slate-500 dark:text-[#8fa59d] mt-0.5">
                  احفظ قوالب القيود المتكررة (إيجارات، رواتب، إهلاك، مصروفات شهرية) وولّد القيد بنقرة واحدة مع تحديث الموعد القادم تلقائياً.
                </p>
              </div>
              {can('create') && (
                <button
                  type="button"
                  onClick={openSaveRecurringModal}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold bg-teal-700 text-white rounded-lg hover:bg-teal-800 cursor-pointer whitespace-nowrap"
                >
                  <Plus className="w-3.5 h-3.5" />
                  إنشاء قيد دوري من المسودة الحالية
                </button>
              )}
            </div>

            {journalRecurringTemplates.length === 0 ? (
              <div className="py-12 text-center text-sm text-slate-400 dark:text-[#738a82] space-y-2">
                <Repeat className="w-8 h-8 mx-auto opacity-50" />
                <div>لا توجد قيود دورية محفوظة بعد.</div>
                <div className="text-xs">أدخل أسطر القيد في المحرر ثم اضغط «حفظ كقيد دوري».</div>
              </div>
            ) : (
              <div className="overflow-x-auto border border-slate-200 dark:border-[#263934] rounded-lg">
                <table className="w-full text-xs text-right tabular-nums">
                  <thead className="bg-slate-50 dark:bg-[#192723] text-slate-700 dark:text-[#c7d5cf]">
                    <tr>
                      <th className="px-3 py-2.5">عنوان القيد الدوري</th>
                      <th className="px-3 py-2.5">التكرار</th>
                      <th className="px-3 py-2.5">التشغيل القادم</th>
                      <th className="px-3 py-2.5">آخر تشغيل</th>
                      <th className="px-3 py-2.5 text-center">مرات التنفيذ</th>
                      <th className="px-3 py-2.5 text-left">إجمالي المبلغ</th>
                      <th className="px-3 py-2.5 text-center">ترحيل تلقائي</th>
                      <th className="px-3 py-2.5 text-center">الحالة</th>
                      <th className="px-3 py-2.5 text-center">إجراءات</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-[#22342f]">
                    {journalRecurringTemplates.map((tpl) => {
                      const jp = tpl.journalPayload;
                      const bal = jp ? calculateJournalBalance(jp.lines, jp.exchangeRate) : { totalDebit: 0 };
                      return (
                        <tr key={tpl.id} className="hover:bg-slate-50/70 dark:hover:bg-[#192723]/60">
                          <td className="px-3 py-2.5 font-semibold text-slate-900 dark:text-[#e6ede9]">
                            {tpl.title}
                            {jp?.description && (
                              <div className="text-[11px] font-normal text-slate-500 dark:text-[#8fa59d] truncate max-w-[240px]">
                                {jp.description}
                              </div>
                            )}
                          </td>
                          <td className="px-3 py-2.5">
                            {FREQUENCY_LABELS[tpl.frequency]}
                            {tpl.frequency === 'custom_days' && tpl.intervalDays ? ` (${tpl.intervalDays} يوم)` : ''}
                          </td>
                          <td className="px-3 py-2.5 font-mono">{formatDateSlash(tpl.nextRunDate)}</td>
                          <td className="px-3 py-2.5 font-mono text-slate-500 dark:text-[#8fa59d]">
                            {tpl.lastRunAt ? formatDateSlash(tpl.lastRunAt) : '—'}
                          </td>
                          <td className="px-3 py-2.5 text-center font-semibold">{tpl.runCount}</td>
                          <td className="px-3 py-2.5 text-left font-bold">
                            {formatNum(bal.totalDebit)} {currencies[0]?.code || 'YER'}
                          </td>
                          <td className="px-3 py-2.5 text-center">
                            {tpl.autoPost ? 'نعم' : 'مسودة'}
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
                                      notify('warning', 'تنفيذ القيود الدورية يتطلب اتصالاً بالإنترنت.');
                                      return;
                                    }
                                    try {
                                      const res = await executeRecurringTemplate(tpl, {
                                        postNow: tpl.autoPost && can('post'),
                                      });
                                      notify('success', `تم توليد القيد ${res.generatedNo}، والموعد القادم ${formatDateSlash(res.nextRunDate)}`);
                                    } catch (err) {
                                      notify('error', err instanceof Error ? err.message : 'تعذر تنفيذ القيد الدوري');
                                    }
                                  }}
                                  className="inline-flex items-center gap-1 px-2.5 py-1 bg-teal-700 text-white rounded hover:bg-teal-800 disabled:opacity-40 cursor-pointer whitespace-nowrap"
                                  title="توليد القيد الآن"
                                >
                                  <Play className="w-3 h-3" />
                                  توليد الآن
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() => {
                                  if (!jp) return;
                                  setDraft({
                                    ...buildBlankEntry(),
                                    type: jp.type,
                                    currencyCode: jp.currencyCode,
                                    exchangeRate: jp.exchangeRate,
                                    reference: jp.reference || '',
                                    description: jp.description,
                                    lines: jp.lines.map((l) => ({ ...l, id: generateId('jl') })),
                                  });
                                  setEntrySubTab('editor');
                                  notify('info', `تم تحميل قالب "${tpl.title}" في المحرر`);
                                }}
                                className="px-2 py-1 border border-slate-300 dark:border-[#324942] rounded text-slate-700 dark:text-[#c7d5cf] hover:bg-slate-50 dark:hover:bg-[#192723] cursor-pointer whitespace-nowrap"
                                title="فتح في المحرر"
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
                                      notify('error', err instanceof Error ? err.message : 'تعذر تحديث الحالة');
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
                                      notify('success', `تم حذف القيد الدوري "${tpl.title}"`);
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
        ) : (
        <div className="bg-paper border border-slate-200 dark:border-[#263934] rounded-xl p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 dark:border-[#263934] pb-3">
            <div className="flex items-center gap-2">
              <Scale className="w-5 h-5 text-teal-700 dark:text-emerald-400" />
              <h2 className="font-bold text-slate-900 dark:text-[#e6ede9]">إدخال وتحرير القيد المحاسبي</h2>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                onClick={autoBalanceLastLine}
                className="px-3 py-1.5 text-xs font-medium border border-amber-400 dark:border-amber-700/70 text-amber-800 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/40 rounded-lg hover:bg-amber-100 dark:hover:bg-amber-900/50 cursor-pointer"
              >
                موازنة الفرق تلقائياً (F10)
              </button>
              <button
                onClick={() => setDraft(buildBlankEntry())}
                className="px-3 py-1.5 text-xs font-medium border border-slate-300 dark:border-[#324942] text-slate-700 dark:text-[#c7d5cf] rounded-lg hover:bg-slate-50 dark:hover:bg-[#192723] cursor-pointer"
              >
                قيد جديد (F2)
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-5 gap-3">
            <div>
              <label className="block text-xs text-slate-600 dark:text-[#a8bcb4] mb-1">رقم القيد</label>
              <input value={draft.entryNo} onChange={(e) => setDraft({ ...draft, entryNo: e.target.value })} className="w-full bg-paper border border-slate-300 dark:border-[#324942] text-slate-900 dark:text-[#e6ede9] rounded-lg px-3 py-2 text-sm font-mono" />
            </div>
            <div>
              <label className="block text-xs text-slate-600 dark:text-[#a8bcb4] mb-1">التاريخ</label>
              <input type="date" value={draft.date} onChange={(e) => setDraft({ ...draft, date: e.target.value })} className="w-full bg-paper border border-slate-300 dark:border-[#324942] text-slate-900 dark:text-[#e6ede9] rounded-lg px-3 py-2 text-sm tabular-nums" />
            </div>
            <div>
              <label className="block text-xs text-slate-600 dark:text-[#a8bcb4] mb-1">نوع القيد</label>
              <SearchableSelect
                value={draft.type}
                onChange={(val) => setDraft({ ...draft, type: val as JournalEntryType })}
                options={Object.entries(ENTRY_TYPE_LABELS).map(([k, lbl]) => ({
                  value: k,
                  label: lbl,
                }))}
              />
            </div>
            <div>
              <label className="block text-xs text-slate-600 dark:text-[#a8bcb4] mb-1">المرجع</label>
              <input value={draft.reference} onChange={(e) => setDraft({ ...draft, reference: e.target.value })} placeholder="اختياري" className="w-full bg-paper border border-slate-300 dark:border-[#324942] text-slate-900 dark:text-[#e6ede9] rounded-lg px-3 py-2 text-sm" />
            </div>
            <div>
              <label className="block text-xs text-slate-600 dark:text-[#a8bcb4] mb-1">العملة الافتراضية للقيد</label>
              <div className="flex items-center gap-1">
                <div className="flex-1 min-w-0">
                  <SearchableSelect
                    value={draft.currencyCode}
                    onChange={(val) => {
                      const cur = currencies.find((c) => c.code === val);
                      const nextCode = val;
                      const nextRate = cur?.exchangeRate || 1;
                      setDraft({
                        ...draft,
                        currencyCode: nextCode,
                        exchangeRate: nextRate,
                        lines: draft.lines.map((l) =>
                          (Number(l.debit) || 0) === 0 && (Number(l.credit) || 0) === 0
                            ? { ...l, currencyCode: nextCode, exchangeRate: nextRate }
                            : l
                        ),
                      });
                    }}
                    options={currencies.map((c) => ({
                      value: c.code,
                      label: c.code,
                      subLabel: c.name,
                    }))}
                  />
                </div>
                <button
                  type="button"
                  onClick={applyHeaderCurrencyToAllLines}
                  title="تعميم العملة الافتراضية على جميع الأسطر"
                  className="px-2 py-2 text-[11px] border border-slate-300 dark:border-[#324942] text-slate-600 dark:text-[#a8bcb4] rounded-lg hover:bg-slate-50 dark:hover:bg-[#192723] cursor-pointer whitespace-nowrap"
                >
                  تعميم
                </button>
              </div>
            </div>
          </div>

          <div>
            <label className="block text-xs text-slate-600 dark:text-[#a8bcb4] mb-1">البيان العام للقيد</label>
            <input value={draft.description} onChange={(e) => setDraft({ ...draft, description: e.target.value })} placeholder="شرح القيد المحاسبي..." className="w-full bg-paper border border-slate-300 dark:border-[#324942] text-slate-900 dark:text-[#e6ede9] rounded-lg px-3 py-2 text-sm" />
          </div>

          <div className="overflow-x-auto border border-slate-200 dark:border-[#263934] rounded-lg">
            <table className="w-full text-xs">
              <thead className="bg-slate-100 dark:bg-[#192723] text-slate-700 dark:text-[#c7d5cf]">
                <tr>
                  <th className="px-3 py-2 text-right">الحساب</th>
                  <th className="px-3 py-2 text-right">الطرف التحليلي (اختياري)</th>
                  <th className="px-2 py-2 text-right">العملة</th>
                  <th className="px-2 py-2 text-left">سعر الصرف</th>
                  <th className="px-3 py-2 text-left">مدين</th>
                  <th className="px-3 py-2 text-left">دائن</th>
                  <th className="px-2 py-2 text-left">المعادل الأساسي</th>
                  <th className="px-3 py-2 text-right">البيان</th>
                  <th className="px-3 py-2" />
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-[#22342f]">
                {draft.lines.map((line, idx) => {
                  const pType = line.partyType || 'none';
                  const partyOptions =
                    pType === 'supplier'
                      ? farmers.map((f) => ({ id: f.id, name: f.name }))
                      : pType === 'customer'
                        ? customers.map((c) => ({ id: c.id, name: c.name }))
                        : pType === 'broker'
                          ? brokers.map((b) => ({ id: b.id, name: b.name }))
                          : pType === 'cashbox'
                            ? cashboxes.map((cb) => ({ id: cb.id, name: cb.name }))
                            : [];
                  const lineCurrency = line.currencyCode || draft.currencyCode || 'YER';
                  const lineRate = line.exchangeRate || draft.exchangeRate || 1;
                  const baseEquiv = roundMoney(((Number(line.debit) || 0) - (Number(line.credit) || 0)) * lineRate);
                  return (
                    <tr
                      key={line.id}
                      onFocusCapture={() => setActiveLineIdx(idx)}
                      className={activeLineIdx === idx ? 'bg-teal-50/35 dark:bg-emerald-950/20' : ''}
                    >
                      <td className="p-2">
                        <div className="min-w-[180px]">
                          <SearchableSelect
                            variant="compact"
                            value={line.accountId}
                            onChange={(val) => {
                              const acc = leafAccounts.find((a) => a.id === val);
                              setDraft({
                                ...draft,
                                lines: draft.lines.map((l, i) =>
                                  i === idx
                                    ? { ...l, accountId: acc?.id || '', accountCode: acc?.code || '', accountName: acc?.name || '' }
                                    : l
                                ),
                              });
                            }}
                            options={leafAccounts.map((a) => ({
                              value: a.id,
                              label: `${a.code} - ${a.name}`,
                              keywords: `${a.code} ${a.name}`,
                            }))}
                            placeholder="اختر الحساب..."
                          />
                        </div>
                      </td>
                      <td className="p-2">
                        <div className="flex gap-1 min-w-[200px]">
                          <div className="w-[95px] shrink-0">
                            <SearchableSelect
                              variant="compact"
                              value={pType}
                              onChange={(val) => {
                                const nextType = val as NonNullable<JournalEntryLine['partyType']>;
                                const firstList =
                                  nextType === 'supplier'
                                    ? farmers
                                    : nextType === 'customer'
                                      ? customers
                                      : nextType === 'broker'
                                        ? brokers
                                        : nextType === 'cashbox'
                                          ? cashboxes
                                          : [];
                                const first = firstList[0];
                                setDraft({
                                  ...draft,
                                  lines: draft.lines.map((l, i) =>
                                    i === idx
                                      ? {
                                          ...l,
                                          partyType: nextType,
                                          partyId: nextType === 'none' ? undefined : first?.id,
                                          partyName: nextType === 'none' ? undefined : first?.name,
                                        }
                                      : l
                                  ),
                                });
                              }}
                              options={[
                                { value: 'none', label: 'بدون طرف' },
                                { value: 'supplier', label: 'مزارع' },
                                { value: 'customer', label: 'عميل' },
                                { value: 'broker', label: 'دلال' },
                                { value: 'cashbox', label: 'صندوق' },
                              ]}
                            />
                          </div>
                          {pType !== 'none' && (
                            <div className="flex-1 min-w-[115px]">
                              <SearchableSelect
                                variant="compact"
                                value={line.partyId || ''}
                                onChange={(val) => {
                                  const chosen = partyOptions.find((p) => p.id === val);
                                  setDraft({
                                    ...draft,
                                    lines: draft.lines.map((l, i) =>
                                      i === idx ? { ...l, partyId: chosen?.id, partyName: chosen?.name } : l
                                    ),
                                  });
                                }}
                                options={partyOptions.map((p) => ({
                                  value: p.id,
                                  label: p.name,
                                }))}
                                placeholder="اختر الطرف..."
                              />
                            </div>
                          )}
                        </div>
                      </td>
                      <td className="p-2">
                        <div className="w-20">
                          <SearchableSelect
                            variant="compact"
                            ariaLabel={`عملة السطر ${idx + 1}`}
                            value={lineCurrency}
                            onChange={(val) => {
                              const chosenCur = currencies.find((c) => c.code === val);
                              setDraft({
                                ...draft,
                                lines: draft.lines.map((l, i) =>
                                  i === idx
                                    ? {
                                        ...l,
                                        currencyCode: val,
                                        exchangeRate: chosenCur?.exchangeRate || 1,
                                      }
                                    : l
                                ),
                              });
                            }}
                            options={currencies.map((c) => ({
                              value: c.code,
                              label: c.code,
                              subLabel: c.name,
                            }))}
                            className="font-mono"
                          />
                        </div>
                      </td>
                      <td className="p-2">
                        <input
                          aria-label={`سعر صرف السطر ${idx + 1}`}
                          type="number"
                          min={0.0001}
                          step="0.0001"
                          value={lineRate}
                          onChange={(e) => {
                            const rateVal = Math.max(0.0001, roundDecimal(Number(e.target.value) || 1, 4));
                            setDraft({
                              ...draft,
                              lines: draft.lines.map((l, i) =>
                                i === idx ? { ...l, exchangeRate: rateVal } : l
                              ),
                            });
                          }}
                          className="w-20 bg-paper border border-slate-300 dark:border-[#324942] text-slate-900 dark:text-[#e6ede9] rounded px-1.5 py-1.5 text-left tabular-nums font-mono"
                        />
                      </td>
                      <td className="p-2">
                        <input
                          type="number"
                          min={0}
                          step="0.01"
                          value={line.debit}
                          onChange={(e) => {
                            const val = Number(e.target.value);
                            setDraft({
                              ...draft,
                              lines: draft.lines.map((l, i) => (i === idx ? { ...l, debit: val, credit: val > 0 ? 0 : l.credit } : l)),
                            });
                          }}
                          className="w-24 bg-paper border border-slate-300 dark:border-[#324942] text-slate-900 dark:text-[#e6ede9] rounded px-2 py-1.5 text-left tabular-nums font-semibold"
                        />
                      </td>
                      <td className="p-2">
                        <input
                          type="number"
                          min={0}
                          step="0.01"
                          value={line.credit}
                          onChange={(e) => {
                            const val = Number(e.target.value);
                            setDraft({
                              ...draft,
                              lines: draft.lines.map((l, i) => (i === idx ? { ...l, credit: val, debit: val > 0 ? 0 : l.debit } : l)),
                            });
                          }}
                          className="w-24 bg-paper border border-slate-300 dark:border-[#324942] text-slate-900 dark:text-[#e6ede9] rounded px-2 py-1.5 text-left tabular-nums font-semibold"
                        />
                      </td>
                      <td className="p-2 text-left tabular-nums text-[11px] text-slate-600 dark:text-[#a8bcb4] whitespace-nowrap">
                        {baseEquiv !== 0 ? (
                          <span className={baseEquiv > 0 ? 'text-teal-700 dark:text-emerald-400' : 'text-amber-700 dark:text-amber-300'}>
                            {formatNum(Math.abs(baseEquiv))} {baseEquiv > 0 ? 'مدين' : 'دائن'}
                          </span>
                        ) : (
                          '—'
                        )}
                      </td>
                      <td className="p-2">
                        <input
                          value={line.description}
                          onChange={(e) =>
                            setDraft({
                              ...draft,
                              lines: draft.lines.map((l, i) => (i === idx ? { ...l, description: e.target.value } : l)),
                            })
                          }
                          placeholder="شرح السطر..."
                          className="w-full min-w-[140px] bg-paper border border-slate-300 dark:border-[#324942] text-slate-900 dark:text-[#e6ede9] rounded px-2 py-1.5"
                        />
                      </td>
                      <td className="p-2 text-center">
                        {draft.lines.length > 2 && (
                          <button
                            onClick={() => setDraft({ ...draft, lines: draft.lines.filter((_, i) => i !== idx) })}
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
            <button
              onClick={appendBlankJournalLine}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs border border-slate-300 dark:border-[#324942] text-slate-700 dark:text-[#c7d5cf] rounded-lg hover:bg-slate-50 dark:hover:bg-[#192723] cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              إضافة سطر
            </button>

            <div className="flex flex-wrap items-center gap-4 text-sm tabular-nums">
              {currencyBreakdown.length > 1 && (
                <div className="flex flex-wrap items-center gap-2 text-xs text-slate-600 dark:text-[#a8bcb4]">
                  {currencyBreakdown.map((cb) => (
                    <span key={cb.currencyCode} className="px-2 py-0.5 rounded bg-slate-100 dark:bg-[#192723] font-mono">
                      {cb.currencyCode}: م {formatNum(cb.debit)} / د {formatNum(cb.credit)}
                    </span>
                  ))}
                </div>
              )}
              <span>المدين الأساسي: <strong>{formatNum(balance.totalDebit)}</strong></span>
              <span>الدائن الأساسي: <strong>{formatNum(balance.totalCredit)}</strong></span>
              <span className={balance.isBalanced ? 'text-emerald-700 dark:text-emerald-400 font-bold' : 'text-rose-700 dark:text-rose-400 font-bold'}>
                {balance.isBalanced ? 'القيد متوازن' : `الفرق: ${formatNum(balance.diff)}`}
              </span>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-slate-200 dark:border-[#263934]">
            <div className="text-xs text-slate-500 dark:text-[#8fa59d]">
              {systemSettings.autoPostEntries && can('post') && (
                <span>وضع الترحيل التلقائي مفعّل عند الحفظ عبر F9 للقيود المتوازنة.</span>
              )}
            </div>
            <div className="flex justify-end gap-2">
              {can('create') && !systemSettings.autoPostEntries && (
                <button onClick={() => handleSave(false)} className="px-4 py-2 text-sm border border-slate-300 dark:border-[#324942] text-slate-700 dark:text-[#c7d5cf] rounded-lg hover:bg-slate-50 dark:hover:bg-[#192723] cursor-pointer">
                  حفظ مسودة
                </button>
              )}
              {can('create') && systemSettings.autoPostEntries && (
                <button onClick={() => handleSave(false)} className="px-4 py-2 text-sm border border-slate-300 dark:border-[#324942] text-slate-700 dark:text-[#c7d5cf] rounded-lg hover:bg-slate-50 dark:hover:bg-[#192723] cursor-pointer">
                  حفظ كمسودة
                </button>
              )}
              {can('post') && (
                <button
                  disabled={!balance.isBalanced || balance.totalDebit <= 0}
                  onClick={() => handleSave(true)}
                  className="inline-flex items-center gap-1.5 px-5 py-2 text-sm bg-teal-700 text-white rounded-lg hover:bg-teal-800 disabled:opacity-50 cursor-pointer"
                >
                  <CheckCircle2 className="w-4 h-4" />
                  حفظ وترحيل القيد
                </button>
              )}
            </div>
          </div>
        </div>
        )}

        {recurringModalOpen && (
          <div className="fixed inset-0 z-50 bg-slate-900/55 backdrop-blur-[2px] flex items-center justify-center p-4">
            <form
              onSubmit={handleSaveRecurringTemplate}
              className="bg-paper border border-slate-200 dark:border-[#263934] rounded-xl w-full max-w-md p-5 space-y-4 shadow-xl"
            >
              <div className="flex items-center justify-between border-b border-slate-200 dark:border-[#263934] pb-3">
                <h3 className="font-bold text-slate-900 dark:text-[#e6ede9]">حفظ القيد كقيد دوري متكرر</h3>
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
                  <label className="block text-slate-600 dark:text-[#a8bcb4] mb-1">اسم القيد الدوري</label>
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
                  <span className="text-slate-700 dark:text-[#c7d5cf]">ترحيل القيد المتولد تلقائياً عند التنفيذ</span>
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
                  {recurringSaving ? 'جارٍ الحفظ...' : 'حفظ القيد الدوري'}
                </button>
              </div>
            </form>
          </div>
        )}
      </div>
    );
  }

  // REPORT MODE
  return (
    <div className="space-y-4">
      <div className="bg-paper border border-slate-200 dark:border-[#263934] rounded-xl p-4 flex flex-wrap items-center justify-between gap-3 no-print">
        <div className="flex flex-wrap items-center gap-2">
          <input type="date" value={fromDate} onChange={(e) => setFromDate(e.target.value)} className="bg-paper border border-slate-300 dark:border-[#324942] text-slate-900 dark:text-[#e6ede9] rounded-lg px-2.5 py-1.5 text-xs tabular-nums" />
          <span className="text-xs text-slate-400 dark:text-[#738a82]">إلى</span>
          <input type="date" value={toDate} onChange={(e) => setToDate(e.target.value)} className="bg-paper border border-slate-300 dark:border-[#324942] text-slate-900 dark:text-[#e6ede9] rounded-lg px-2.5 py-1.5 text-xs tabular-nums" />
          <div className="w-40">
            <SearchableSelect
              variant="compact"
              value={reportTypeFilter}
              onChange={(val) => setReportTypeFilter(val)}
              options={[
                { value: 'ALL', label: 'كل أنواع القيود' },
                ...Object.entries(ENTRY_TYPE_LABELS).map(([k, lbl]) => ({
                  value: k,
                  label: lbl,
                })),
              ]}
            />
          </div>
          <div className="w-36">
            <SearchableSelect
              variant="compact"
              value={reportStatusFilter}
              onChange={(val) => setReportStatusFilter(val)}
              options={[
                { value: 'ALL', label: 'كل الحالات' },
                { value: 'posted', label: 'مرحّل' },
                { value: 'draft', label: 'مسودة' },
                { value: 'reversed', label: 'معكوس' },
              ]}
            />
          </div>
        </div>
        <div className="flex items-center gap-2">
          {can('export') && (
            <button
              onClick={() => {
                exportToCsv(
                  'تقرير_القيود.csv',
                  ['رقم القيد', 'التاريخ', 'النوع', 'البيان', 'الحالة'],
                  filteredReport.map((j) => [j.entryNo, formatDateSlash(j.date), ENTRY_TYPE_LABELS[j.type], j.description, j.status])
                );
                notify('success', 'تم تصدير التقرير');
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
        <ReportLetterhead title="تقرير القيود المحاسبية" subtitle={`للفترة من ${formatDateSlash(fromDate)} إلى ${formatDateSlash(toDate)}`} themeAware />

        <div className="space-y-4 no-print">
          {reportPagination.paginatedItems.map((je) => {
            const bal = calculateJournalBalance(je.lines, je.exchangeRate);
            return (
              <div key={je.id} className="border border-slate-200 dark:border-[#263934] rounded-lg overflow-hidden">
                <div className="bg-slate-50 dark:bg-[#192723] px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs border-b border-slate-200 dark:border-[#263934]">
                  <div className="flex flex-wrap items-center gap-3">
                    <span className="font-mono font-bold text-slate-900 dark:text-[#e6ede9]">{je.entryNo}</span>
                    <span className="text-slate-500 dark:text-[#8fa59d]">· {formatDateSlash(je.date)}</span>
                    <span className="text-slate-700 dark:text-[#c7d5cf]">· {ENTRY_TYPE_LABELS[je.type]}</span>
                    <span className={je.status === 'posted' ? 'text-emerald-700 dark:text-emerald-400 font-semibold' : je.status === 'reversed' ? 'text-rose-700 dark:text-rose-400' : 'text-amber-700 dark:text-amber-400'}>
                      · {je.status === 'posted' ? 'مرحّل' : je.status === 'reversed' ? 'معكوس' : 'مسودة'}
                    </span>
                    <span className="text-slate-800 dark:text-[#dce5e0] font-medium">{je.description}</span>
                  </div>
                  <div className="flex items-center gap-2 no-print">
                    {je.sourceType === 'invoice' && je.sourceId && (
                      <button onClick={() => openInvoiceById(je.sourceId!)} className="text-teal-700 dark:text-emerald-400 hover:underline inline-flex items-center gap-1 cursor-pointer">
                        فتح الفاتورة
                        <ExternalLink className="w-3 h-3" />
                      </button>
                    )}
                    {je.status === 'posted' && can('reverse') && (
                      <button
                        onClick={async () => {
                          if (!isOnline || isOfflineSession) {
                            notify('warning', 'عكس القيود المحاسبية يتطلب اتصالاً بالإنترنت وتسجيل الدخول السحابي.');
                            return;
                          }
                          try {
                            await reverseJournalEntry(je);
                            notify('success', `تم إنشاء قيد عكسي للقيد ${je.entryNo}`);
                          } catch (err) {
                            notify('error', err instanceof Error ? err.message : 'تعذر عكس القيد');
                          }
                        }}
                        className="text-rose-700 dark:text-rose-400 hover:underline inline-flex items-center gap-1 cursor-pointer"
                      >
                        <RotateCcw className="w-3 h-3" />
                        عكس القيد
                      </button>
                    )}
                    {je.status === 'draft' && can('update') && (
                      <button
                        onClick={() => openJournalEntryForEdit(je)}
                        className="text-teal-700 dark:text-emerald-400 hover:underline inline-flex items-center gap-1 cursor-pointer"
                      >
                        <Edit3 className="w-3 h-3" />
                        تعديل / ترحيل
                      </button>
                    )}
                    {je.status === 'draft' && can('delete') && (
                      <button
                        onClick={async () => {
                          if (!isOnline || isOfflineSession) {
                            notify('warning', 'حذف القيود يتطلب اتصالاً بالإنترنت وتسجيل الدخول السحابي.');
                            return;
                          }
                          try {
                            await softDeleteRecord('journal_entries', je.id, 'حذف مسودة قيد', je.entryNo);
                            notify('success', `تم حذف المسودة ${je.entryNo}`);
                          } catch (err) {
                            notify('error', err instanceof Error ? err.message : 'تعذر حذف المسودة');
                          }
                        }}
                        className="text-slate-400 dark:text-[#738a82] hover:text-rose-600 dark:hover:text-rose-400 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>
                <table className="w-full text-xs tabular-nums">
                  <thead className="bg-slate-50/50 dark:bg-[#192723]/50 text-slate-500 dark:text-[#8fa59d]">
                    <tr>
                      <th className="px-3 py-1.5 text-right">رقم الحساب</th>
                      <th className="px-3 py-1.5 text-right">اسم الحساب</th>
                      <th className="px-3 py-1.5 text-right">البيان</th>
                      <th className="px-2 py-1.5 text-center">العملة / السعر</th>
                      <th className="px-3 py-1.5 text-left">مدين</th>
                      <th className="px-3 py-1.5 text-left">دائن</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-[#22342f]">
                    {je.lines.map((l) => {
                      const lCurr = l.currencyCode || je.currencyCode || 'YER';
                      const lRate = l.exchangeRate || je.exchangeRate || 1;
                      return (
                        <tr key={l.id}>
                          <td className="px-3 py-1.5 font-mono">{l.accountCode}</td>
                          <td className="px-3 py-1.5">
                            {l.accountName}
                            {l.partyName && (
                              <span className="mr-1.5 px-1.5 py-0.5 text-[10px] rounded bg-slate-100 dark:bg-[#192723] text-slate-600 dark:text-[#a8bcb4]">
                                {l.partyName}
                              </span>
                            )}
                          </td>
                          <td className="px-3 py-1.5 text-slate-600 dark:text-[#a8bcb4]">{l.description}</td>
                          <td className="px-2 py-1.5 text-center font-mono text-[11px] text-slate-600 dark:text-[#a8bcb4]">
                            {lCurr} × {lRate}
                          </td>
                          <td className="px-3 py-1.5 text-left">
                            {l.debit > 0 ? (
                              <span>
                                {formatNum(l.debit)}
                                {lRate !== 1 && (
                                  <span className="block text-[10px] text-slate-400 dark:text-[#738a82]">
                                    ({formatNum(roundMoney(l.debit * lRate))})
                                  </span>
                                )}
                              </span>
                            ) : (
                              '—'
                            )}
                          </td>
                          <td className="px-3 py-1.5 text-left">
                            {l.credit > 0 ? (
                              <span>
                                {formatNum(l.credit)}
                                {lRate !== 1 && (
                                  <span className="block text-[10px] text-slate-400 dark:text-[#738a82]">
                                    ({formatNum(roundMoney(l.credit * lRate))})
                                  </span>
                                )}
                              </span>
                            ) : (
                              '—'
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                  <tfoot className="bg-slate-50 dark:bg-[#192723] font-bold">
                    <tr>
                      <td colSpan={4} className="px-3 py-1.5 text-left">الإجمالي (بالعملة الأساسية):</td>
                      <td className="px-3 py-1.5 text-left">{formatNum(bal.totalDebit)}</td>
                      <td className="px-3 py-1.5 text-left">{formatNum(bal.totalCredit)}</td>
                    </tr>
                  </tfoot>
                </table>
              </div>
            );
          })}
          {filteredReport.length === 0 && (
            <div className="py-10 text-center text-slate-400 dark:text-[#738a82] text-sm">لا توجد قيود مطابقة للمرشحات</div>
          )}
        </div>

        {/* Full unpaginated entries for PDF printing */}
        <div className="print-only-table space-y-4">
          {filteredReport.map((je) => {
            const bal = calculateJournalBalance(je.lines, je.exchangeRate);
            return (
              <div key={`p_${je.id}`} className="border border-slate-300 rounded-lg overflow-hidden">
                <div className="bg-slate-100 px-3 py-2 flex flex-wrap items-center gap-3 text-xs border-b border-slate-300">
                  <span className="font-mono font-bold">{je.entryNo}</span>
                  <span>· {formatDateSlash(je.date)}</span>
                  <span>· {ENTRY_TYPE_LABELS[je.type]}</span>
                  <span>· {je.status === 'posted' ? 'مرحّل' : je.status === 'reversed' ? 'معكوس' : 'مسودة'}</span>
                  <span className="font-medium">{je.description}</span>
                </div>
                <table className="w-full text-xs tabular-nums">
                  <thead className="bg-slate-50 text-slate-700 border-b border-slate-200">
                    <tr>
                      <th className="px-3 py-1.5 text-right">رقم الحساب</th>
                      <th className="px-3 py-1.5 text-right">اسم الحساب</th>
                      <th className="px-3 py-1.5 text-right">البيان</th>
                      <th className="px-2 py-1.5 text-center">العملة / السعر</th>
                      <th className="px-3 py-1.5 text-left">مدين</th>
                      <th className="px-3 py-1.5 text-left">دائن</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200">
                    {je.lines.map((l) => {
                      const lCurr = l.currencyCode || je.currencyCode || 'YER';
                      const lRate = l.exchangeRate || je.exchangeRate || 1;
                      return (
                        <tr key={`pl_${l.id}`}>
                          <td className="px-3 py-1.5 font-mono">{l.accountCode}</td>
                          <td className="px-3 py-1.5">{l.accountName}{l.partyName ? ` (${l.partyName})` : ''}</td>
                          <td className="px-3 py-1.5">{l.description}</td>
                          <td className="px-2 py-1.5 text-center font-mono">{lCurr} × {lRate}</td>
                          <td className="px-3 py-1.5 text-left">{l.debit > 0 ? formatNum(l.debit) : '—'}</td>
                          <td className="px-3 py-1.5 text-left">{l.credit > 0 ? formatNum(l.credit) : '—'}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                  <tfoot className="bg-slate-50 font-bold border-t border-slate-300">
                    <tr>
                      <td colSpan={4} className="px-3 py-1.5 text-left">الإجمالي (بالعملة الأساسية):</td>
                      <td className="px-3 py-1.5 text-left">{formatNum(bal.totalDebit)}</td>
                      <td className="px-3 py-1.5 text-left">{formatNum(bal.totalCredit)}</td>
                    </tr>
                  </tfoot>
                </table>
              </div>
            );
          })}
        </div>

        <PaginationControls
          page={reportPagination.page}
          pageSize={reportPagination.pageSize}
          totalItems={reportPagination.totalItems}
          totalPages={reportPagination.totalPages}
          onPageChange={reportPagination.setPage}
          onPageSizeChange={reportPagination.setPageSize}
        />
      </div>
    </div>
  );
};

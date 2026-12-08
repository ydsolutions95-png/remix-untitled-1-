import React, { useMemo, useState } from 'react';
import { CalendarClock, CheckCircle2, Eye, HandCoins, Plus, RotateCcw, Search, Trash2, X } from 'lucide-react';
import { useErp } from '../context/ErpContext';
import { ORG_ID, WAREHOUSES } from '../data/seedData';
import { createAndPostLoan, postDraftLoan, recordLoanRepayment, rescheduleLoan, reverseLoan, softDeleteRecord } from '../services/erpService';
import { FarmerLoan } from '../types/accounting';
import { formatDateSlash, formatNum, generateId, roundMoney } from '../utils/format';
import { SearchableSelect } from './SearchableSelect';

export const LoansWorkspace: React.FC = () => {
  const {
    loans,
    farmers,
    currencies,
    cashboxes,
    produceItems,
    measureUnits,
    userProfile,
    activeOrgId,
    systemSettings,
    isOnline,
    isOfflineSession,
    saveWithOfflineFallback,
    can,
    notify,
  } = useErp();

  const [search, setSearch] = useState('');
  const [kindFilter, setKindFilter] = useState<'all' | 'cash' | 'in_kind'>('all');
  const [newModalOpen, setNewModalOpen] = useState(false);
  const [detailTarget, setDetailTarget] = useState<FarmerLoan | null>(null);
  const [repayTarget, setRepayTarget] = useState<FarmerLoan | null>(null);
  const [repayAmount, setRepayAmount] = useState(0);
  const [repayDate, setRepayDate] = useState(new Date().toISOString().slice(0, 10));
  const [repayCashbox, setRepayCashbox] = useState(cashboxes[0]?.id || 'cb_main');
  const [repayNotes, setRepayNotes] = useState('');

  const [rescheduleTarget, setRescheduleTarget] = useState<FarmerLoan | null>(null);
  const [rescheduleDate, setRescheduleDate] = useState('');

  const [form, setForm] = useState({
    kind: 'cash' as 'cash' | 'in_kind',
    farmerId: farmers[0]?.id || '',
    date: new Date().toISOString().slice(0, 10),
    currencyCode: 'YER',
    amount: 100000,
    reason: '',
    cashboxId: cashboxes[0]?.id || 'cb_main',
    item: produceItems[0]?.name || 'بطاط',
    qty: 10,
    unit: measureUnits[0]?.name || 'سلة',
    unitCost: produceItems[0]?.defaultPrice || 6000,
    warehouse: WAREHOUSES[0] as string,
    installmentsCount: 2,
    firstDueDate: new Date(Date.now() + 14 * 86400000).toISOString().slice(0, 10),
    postNow: true,
  });

  const filtered = useMemo(() => {
    return loans.filter((l) => {
      if (kindFilter !== 'all' && l.kind !== kindFilter) return false;
      if (search.trim()) {
        const q = search.trim().toLowerCase();
        return (
          l.loanNo.toLowerCase().includes(q) ||
          l.farmerName.toLowerCase().includes(q) ||
          l.reason.toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [loans, kindFilter, search]);

  const handleCreateLoan = async (e: React.FormEvent) => {
    e.preventDefault();
    const farmer = farmers.find((f) => f.id === form.farmerId);
    if (!farmer) {
      notify('error', 'يرجى اختيار المزارع.');
      return;
    }
    const cur = currencies.find((c) => c.code === form.currencyCode);
    const totalAmt =
      form.kind === 'cash' ? Number(form.amount) : roundMoney(Number(form.qty) * Number(form.unitCost));
    if (totalAmt <= 0) {
      notify('error', 'قيمة القرض يجب أن تكون أكبر من صفر.');
      return;
    }

    const count = Math.max(1, Number(form.installmentsCount) || 1);
    const instAmt = roundMoney(totalAmt / count);
    const installments = Array.from({ length: count }).map((_, idx) => {
      const d = new Date(form.firstDueDate);
      d.setDate(d.getDate() + idx * 15);
      return {
        id: generateId('inst'),
        dueDate: d.toISOString().slice(0, 10),
        amount: idx === count - 1 ? roundMoney(totalAmt - instAmt * (count - 1)) : instAmt,
        paidAmount: 0,
        status: 'pending' as const,
      };
    });

    const shouldAutoPost = Boolean(
      can('post') && (form.postNow || systemSettings.autoPostEntries)
    );

    const loan: FarmerLoan = {
      id: generateId('ln'),
      loanNo: `LN-${703 + loans.length}`,
      kind: form.kind,
      farmerId: farmer.id,
      farmerName: farmer.name,
      date: form.date,
      currencyCode: form.currencyCode,
      exchangeRate: cur?.exchangeRate || 1,
      amount: totalAmt,
      reason: form.reason || (form.kind === 'cash' ? 'سلفة نقدية للمزارع' : 'قرض عيني من المخزن'),
      cashboxId: form.kind === 'cash' ? form.cashboxId : undefined,
      item: form.kind === 'in_kind' ? form.item : undefined,
      qty: form.kind === 'in_kind' ? Number(form.qty) : undefined,
      unit: form.kind === 'in_kind' ? form.unit : undefined,
      unitCost: form.kind === 'in_kind' ? Number(form.unitCost) : undefined,
      warehouse: form.kind === 'in_kind' ? form.warehouse : undefined,
      paidAmount: 0,
      remainingAmount: totalAmt,
      status: shouldAutoPost ? 'posted' : 'draft',
      isPosted: shouldAutoPost,
      installments,
      repayments: [],
      orgId: activeOrgId || ORG_ID,
      createdBy: userProfile?.uid || '',
    };

    try {
      const offlineLoan: FarmerLoan = {
        ...loan,
        status: 'draft',
        isPosted: false,
      };
      const { savedOffline } = await saveWithOfflineFallback({
        onlineAction: () => createAndPostLoan(loan, shouldAutoPost),
        offlineDraft: {
          idempotencyKey: `ln_${offlineLoan.id}`,
          orgId: activeOrgId,
          entityType: 'loan',
          title: `قرض ${offlineLoan.loanNo} - ${farmer.name}`,
          payload: offlineLoan,
          isNew: true,
          createdAt: new Date().toISOString(),
          syncStatus: 'pending',
        },
      });
      notify(
        savedOffline ? 'info' : 'success',
        savedOffline
          ? 'تم حفظ مسودة القرض محلياً وسيتم مزامنتها تلقائياً عند توفر الاتصال.'
          : shouldAutoPost
            ? `تم تسجيل وترحيل القرض ${loan.loanNo} للمزارع ${farmer.name} تلقائياً`
            : `تم تسجيل مسودة القرض ${loan.loanNo} للمزارع ${farmer.name}`
      );
      setNewModalOpen(false);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'تعذر تسجيل القرض');
    }
  };

  const handleRepay = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!repayTarget) return;
    if (!isOnline || isOfflineSession) {
      notify('warning', 'تسجيل سداد القروض يتطلب اتصالاً بالإنترنت وتسجيل الدخول السحابي.');
      return;
    }
    try {
      await recordLoanRepayment(repayTarget, Number(repayAmount), repayDate, repayCashbox, repayNotes);
      notify('success', `تم سداد ${formatNum(repayAmount)} من القرض ${repayTarget.loanNo}`);
      setRepayTarget(null);
      setRepayNotes('');
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'تعذر تسجيل السداد');
    }
  };

  const handleReschedule = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!rescheduleTarget || !rescheduleDate) return;
    if (!isOnline || isOfflineSession) {
      notify('warning', 'إعادة جدولة الأقساط تتطلب اتصالاً بالإنترنت وتسجيل الدخول السحابي.');
      return;
    }
    try {
      await rescheduleLoan(rescheduleTarget, rescheduleDate);
      notify('success', `تمت إعادة جدولة الأقساط المتبقية للقرض ${rescheduleTarget.loanNo}`);
      setRescheduleTarget(null);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'تعذر إعادة جدولة القرض');
    }
  };

  return (
    <div className="space-y-5">
      <div className="bg-paper border border-slate-200 dark:border-[#263934] rounded-xl p-4 flex flex-wrap items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-3">
          <div className="relative">
            <Search className="w-4 h-4 text-slate-400 dark:text-[#738a82] absolute right-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="بحث برقم القرض أو المزارع..."
              className="pr-9 pl-3 py-1.5 text-xs bg-paper text-slate-900 dark:text-[#e6ede9] border border-slate-200 dark:border-[#263934] rounded-lg w-60"
            />
          </div>
          <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-[#192723] rounded-lg text-xs">
            {([
              ['all', 'الكل'],
              ['cash', 'قروض نقدية'],
              ['in_kind', 'قروض عينية'],
            ] as const).map(([v, l]) => (
              <button
                key={v}
                type="button"
                onClick={() => setKindFilter(v)}
                className={`px-3 py-1 rounded-md cursor-pointer ${
                  kindFilter === v ? 'bg-paper text-slate-900 dark:text-[#e6ede9] font-semibold shadow-sm' : 'text-slate-600 dark:text-[#a8bcb4]'
                }`}
              >
                {l}
              </button>
            ))}
          </div>
        </div>

        {can('create') && (
          <button
            type="button"
            onClick={() => {
              setForm((prev) => ({
                ...prev,
                postNow: can('post') && (systemSettings.autoPostEntries || prev.postNow),
              }));
              setNewModalOpen(true);
            }}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold bg-teal-700 text-white rounded-lg hover:bg-teal-800 cursor-pointer whitespace-nowrap"
          >
            <Plus className="w-4 h-4" />
            صرف قرض / سلفة جديدة
          </button>
        )}
      </div>

      <div className="bg-paper border border-slate-200 dark:border-[#263934] rounded-xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-xs text-right tabular-nums">
            <thead className="bg-slate-50 dark:bg-[#192723] border-b border-slate-200 dark:border-[#263934] text-slate-600 dark:text-[#a8bcb4]">
              <tr>
                <th className="px-3 py-3 font-semibold">رقم القرض</th>
                <th className="px-3 py-3 font-semibold">النوع</th>
                <th className="px-3 py-3 font-semibold">التاريخ</th>
                <th className="px-3 py-3 font-semibold">المزارع</th>
                <th className="px-3 py-3 font-semibold">التفاصيل / السبب</th>
                <th className="px-3 py-3 font-semibold text-left">مبلغ القرض</th>
                <th className="px-3 py-3 font-semibold text-left">المسدد</th>
                <th className="px-3 py-3 font-semibold text-left">المتبقي</th>
                <th className="px-3 py-3 font-semibold">الحالة</th>
                <th className="px-3 py-3 font-semibold text-left">إجراءات</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-[#22342f]">
              {filtered.map((l) => (
                <tr key={l.id} className="hover:bg-slate-50/70 dark:hover:bg-[#192723]">
                  <td className="px-3 py-2.5 font-mono font-semibold text-slate-900 dark:text-[#e6ede9]">{l.loanNo}</td>
                  <td className="px-3 py-2.5 text-slate-700 dark:text-[#c7d5cf]">
                    {l.kind === 'cash' ? 'قرض نقدي' : `قرض عيني (${l.qty} ${l.unit} ${l.item})`}
                  </td>
                  <td className="px-3 py-2.5 text-slate-600 dark:text-[#a8bcb4]">{formatDateSlash(l.date)}</td>
                  <td className="px-3 py-2.5 font-medium text-slate-900 dark:text-[#e6ede9]">{l.farmerName}</td>
                  <td className="px-3 py-2.5 text-slate-600 dark:text-[#a8bcb4]">{l.reason}</td>
                  <td className="px-3 py-2.5 text-left font-semibold text-slate-900 dark:text-[#e6ede9]">
                    {formatNum(l.amount)} {l.currencyCode}
                  </td>
                  <td className="px-3 py-2.5 text-left text-emerald-700 dark:text-emerald-400">{formatNum(l.paidAmount)}</td>
                  <td className="px-3 py-2.5 text-left font-bold text-rose-700 dark:text-rose-400">{formatNum(l.remainingAmount)}</td>
                  <td className="px-3 py-2.5">
                    {l.status === 'reversed' ? (
                      <span className="text-rose-700 dark:text-rose-400 font-medium">معكوس</span>
                    ) : !l.isPosted ? (
                      <span className="text-slate-600 dark:text-[#a8bcb4] font-medium">مسودة</span>
                    ) : l.remainingAmount <= 0 ? (
                      <span className="text-emerald-700 dark:text-emerald-400 font-medium">مسدد بالكامل</span>
                    ) : l.settlementId ? (
                      <span className="text-teal-700 dark:text-emerald-300 font-medium">تمت تسويته</span>
                    ) : (
                      <span className="text-amber-700 dark:text-amber-400 font-medium">قائم</span>
                    )}
                  </td>
                  <td className="px-3 py-2.5">
                    <div className="flex items-center justify-end gap-1.5">
                      <button
                        type="button"
                        onClick={() => setDetailTarget(l)}
                        className="p-1 text-slate-500 dark:text-[#8fa59d] hover:text-teal-700 dark:hover:text-emerald-400 cursor-pointer"
                        title="تفاصيل وجدول الأقساط"
                      >
                        <Eye className="w-3.5 h-3.5" />
                      </button>
                      {!l.isPosted && l.status === 'draft' && can('post') && (
                        <button
                          type="button"
                          onClick={async () => {
                            if (!isOnline || isOfflineSession) {
                              notify('warning', 'ترحيل القروض يتطلب اتصالاً بالإنترنت وتسجيل الدخول السحابي.');
                              return;
                            }
                            try {
                              await postDraftLoan(l);
                              notify('success', `تم ترحيل القرض ${l.loanNo}`);
                            } catch (err) {
                              notify('error', err instanceof Error ? err.message : 'تعذر ترحيل القرض');
                            }
                          }}
                          className="inline-flex items-center gap-1 px-2 py-1 bg-teal-700 text-white rounded hover:bg-teal-800 cursor-pointer"
                        >
                          <CheckCircle2 className="w-3 h-3" />
                          ترحيل
                        </button>
                      )}
                      {l.isPosted && l.status === 'posted' && l.remainingAmount > 0 && can('post') && (
                        <>
                          <button
                            type="button"
                            onClick={() => {
                              setRepayTarget(l);
                              setRepayAmount(l.remainingAmount);
                            }}
                            className="inline-flex items-center gap-1 px-2.5 py-1 bg-teal-700 text-white rounded hover:bg-teal-800 cursor-pointer"
                          >
                            <CheckCircle2 className="w-3 h-3" />
                            سداد
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setRescheduleTarget(l);
                              setRescheduleDate(l.installments[0]?.dueDate || l.date);
                            }}
                            className="inline-flex items-center gap-1 px-2 py-1 border border-slate-200 dark:border-[#263934] text-slate-700 dark:text-[#c7d5cf] rounded hover:bg-slate-100 dark:hover:bg-[#1f302b] cursor-pointer"
                            title="إعادة جدولة"
                          >
                            <CalendarClock className="w-3 h-3" />
                            جدولة
                          </button>
                        </>
                      )}
                      {l.isPosted && l.status === 'posted' && l.paidAmount === 0 && !l.settlementId && can('reverse') && (
                        <button
                          type="button"
                          onClick={async () => {
                            if (!isOnline || isOfflineSession) {
                              notify('warning', 'عكس القروض يتطلب اتصالاً بالإنترنت وتسجيل الدخول السحابي.');
                              return;
                            }
                            try {
                              await reverseLoan(l);
                              notify('success', `تم عكس القرض ${l.loanNo} محاسبياً`);
                            } catch (err) {
                              notify('error', err instanceof Error ? err.message : 'تعذر عكس القرض');
                            }
                          }}
                          className="p-1 text-amber-700 dark:text-amber-400 hover:text-rose-700 cursor-pointer"
                          title="عكس القرض"
                        >
                          <RotateCcw className="w-3.5 h-3.5" />
                        </button>
                      )}
                      {!l.isPosted && l.status === 'draft' && can('delete') && (
                        <button
                          type="button"
                          onClick={async () => {
                            if (!isOnline || isOfflineSession) {
                              notify('warning', 'حذف القروض يتطلب اتصالاً بالإنترنت وتسجيل الدخول السحابي.');
                              return;
                            }
                            try {
                              await softDeleteRecord('loans', l.id, 'حذف مسودة قرض', `${l.loanNo} - ${l.farmerName}`);
                              notify('success', `تم نقل القرض ${l.loanNo} إلى سلة المحذوفات`);
                            } catch (err) {
                              notify('error', err instanceof Error ? err.message : 'تعذر حذف القرض');
                            }
                          }}
                          className="p-1 text-rose-600 dark:text-rose-400 hover:text-rose-800 cursor-pointer"
                          title="حذف مسودة"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Create Loan Modal */}
      {newModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-4">
          <form onSubmit={handleCreateLoan} className="bg-paper border border-slate-200 dark:border-[#263934] rounded-xl max-w-xl w-full p-6 space-y-4 text-xs">
            <div className="flex items-center justify-between border-b border-slate-200 dark:border-[#263934] pb-3">
              <div className="flex items-center gap-2">
                <HandCoins className="w-4 h-4 text-teal-700 dark:text-emerald-400" />
                <h3 className="text-sm font-bold text-slate-900 dark:text-[#e6ede9]">تسجيل قرض نقدي أو عيني للمزارع</h3>
              </div>
              <button type="button" onClick={() => setNewModalOpen(false)} className="text-slate-400 dark:text-[#738a82] hover:text-slate-700 dark:hover:text-[#e6ede9] cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-slate-600 dark:text-[#a8bcb4] mb-1">نوع القرض</label>
                <SearchableSelect
                  value={form.kind}
                  onChange={(val) => setForm({ ...form, kind: val as 'cash' | 'in_kind' })}
                  options={[
                    { value: 'cash', label: 'قرض نقدي' },
                    { value: 'in_kind', label: 'قرض عيني (بضاعة / عبوات من المخزون)' },
                  ]}
                />
              </div>
              <div>
                <label className="block text-slate-600 dark:text-[#a8bcb4] mb-1">المزارع</label>
                <SearchableSelect
                  value={form.farmerId}
                  onChange={(val) => setForm({ ...form, farmerId: val })}
                  options={farmers.map((f) => ({
                    value: f.id,
                    label: f.name,
                    keywords: f.code,
                  }))}
                  placeholder="اختر المزارع..."
                />
              </div>
              <div>
                <label className="block text-slate-600 dark:text-[#a8bcb4] mb-1">التاريخ</label>
                <input
                  type="date"
                  required
                  value={form.date}
                  onChange={(e) => setForm({ ...form, date: e.target.value })}
                  className="w-full px-3 py-2 bg-paper text-slate-900 dark:text-[#e6ede9] border border-slate-200 dark:border-[#263934] rounded-lg"
                />
              </div>
              <div>
                <label className="block text-slate-600 dark:text-[#a8bcb4] mb-1">العملة</label>
                <SearchableSelect
                  value={form.currencyCode}
                  onChange={(val) => setForm({ ...form, currencyCode: val })}
                  options={currencies.map((c) => ({
                    value: c.code,
                    label: `${c.name} (${c.code})`,
                    keywords: c.code,
                  }))}
                  placeholder="اختر العملة..."
                />
              </div>

              {form.kind === 'cash' ? (
                <>
                  <div>
                    <label className="block text-slate-600 dark:text-[#a8bcb4] mb-1">المبلغ النقدي</label>
                    <input
                      type="number"
                      min={1}
                      required
                      value={form.amount}
                      onChange={(e) => setForm({ ...form, amount: Number(e.target.value) })}
                      className="w-full px-3 py-2 bg-paper text-slate-900 dark:text-[#e6ede9] border border-slate-200 dark:border-[#263934] rounded-lg tabular-nums"
                    />
                  </div>
                  <div>
                    <label className="block text-slate-600 dark:text-[#a8bcb4] mb-1">الصندوق الصارف</label>
                    <SearchableSelect
                      value={form.cashboxId}
                      onChange={(val) => setForm({ ...form, cashboxId: val })}
                      options={cashboxes.map((cb) => ({
                        value: cb.id,
                        label: cb.name,
                        subLabel: cb.currencyCode,
                      }))}
                      placeholder="اختر الصندوق..."
                    />
                  </div>
                </>
              ) : (
                <>
                  <div>
                    <label className="block text-slate-600 dark:text-[#a8bcb4] mb-1">الصنف المصروف</label>
                    <SearchableSelect
                      value={form.item}
                      onChange={(val) => setForm({ ...form, item: val })}
                      options={produceItems.map((p) => ({
                        value: p.name,
                        label: p.name,
                        keywords: p.code,
                      }))}
                      placeholder="اختر الصنف..."
                    />
                  </div>
                  <div>
                    <label className="block text-slate-600 dark:text-[#a8bcb4] mb-1">المخزن</label>
                    <SearchableSelect
                      value={form.warehouse}
                      onChange={(val) => setForm({ ...form, warehouse: val })}
                      options={WAREHOUSES.map((w) => ({
                        value: w,
                        label: w,
                      }))}
                      placeholder="اختر المخزن..."
                    />
                  </div>
                  <div>
                    <label className="block text-slate-600 dark:text-[#a8bcb4] mb-1">الكمية</label>
                    <input
                      type="number"
                      min={1}
                      value={form.qty}
                      onChange={(e) => setForm({ ...form, qty: Number(e.target.value) })}
                      className="w-full px-3 py-2 bg-paper text-slate-900 dark:text-[#e6ede9] border border-slate-200 dark:border-[#263934] rounded-lg tabular-nums"
                    />
                  </div>
                  <div>
                    <label className="block text-slate-600 dark:text-[#a8bcb4] mb-1">سعر التكلفة للوحدة</label>
                    <input
                      type="number"
                      min={1}
                      value={form.unitCost}
                      onChange={(e) => setForm({ ...form, unitCost: Number(e.target.value) })}
                      className="w-full px-3 py-2 bg-paper text-slate-900 dark:text-[#e6ede9] border border-slate-200 dark:border-[#263934] rounded-lg tabular-nums"
                    />
                  </div>
                </>
              )}

              <div>
                <label className="block text-slate-600 dark:text-[#a8bcb4] mb-1">عدد أقساط الجدول</label>
                <input
                  type="number"
                  min={1}
                  max={12}
                  value={form.installmentsCount}
                  onChange={(e) => setForm({ ...form, installmentsCount: Number(e.target.value) })}
                  className="w-full px-3 py-2 bg-paper text-slate-900 dark:text-[#e6ede9] border border-slate-200 dark:border-[#263934] rounded-lg tabular-nums"
                />
              </div>
              <div>
                <label className="block text-slate-600 dark:text-[#a8bcb4] mb-1">تاريخ استحقاق أول قسط</label>
                <input
                  type="date"
                  value={form.firstDueDate}
                  onChange={(e) => setForm({ ...form, firstDueDate: e.target.value })}
                  className="w-full px-3 py-2 bg-paper text-slate-900 dark:text-[#e6ede9] border border-slate-200 dark:border-[#263934] rounded-lg"
                />
              </div>
            </div>

            <div>
              <label className="block text-slate-600 dark:text-[#a8bcb4] mb-1">السبب / البيان</label>
              <input
                type="text"
                required
                value={form.reason}
                onChange={(e) => setForm({ ...form, reason: e.target.value })}
                placeholder="مثال: سلفة نقل وتكاليف حصاد"
                className="w-full px-3 py-2 bg-paper text-slate-900 dark:text-[#e6ede9] border border-slate-200 dark:border-[#263934] rounded-lg"
              />
            </div>

            <label className="inline-flex items-center gap-2 text-slate-700 dark:text-[#c7d5cf] cursor-pointer">
              <input
                type="checkbox"
                checked={form.postNow}
                onChange={(e) => setForm({ ...form, postNow: e.target.checked })}
              />
              <span>ترحيل القرض محاسبياً ومخزنياً فور الحفظ</span>
            </label>

            <div className="flex justify-end gap-2 pt-3 border-t border-slate-200 dark:border-[#263934]">
              <button type="button" onClick={() => setNewModalOpen(false)} className="px-4 py-2 border border-slate-200 dark:border-[#263934] text-slate-700 dark:text-[#c7d5cf] rounded-lg cursor-pointer">
                إلغاء
              </button>
              <button type="submit" className="px-4 py-2 font-semibold bg-teal-700 text-white rounded-lg hover:bg-teal-800 cursor-pointer">
                حفظ وصرف القرض
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Repayment Modal */}
      {repayTarget && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-4">
          <form onSubmit={handleRepay} className="bg-paper border border-slate-200 dark:border-[#263934] rounded-xl max-w-md w-full p-5 space-y-4 text-xs">
            <div className="flex items-center justify-between border-b border-slate-200 dark:border-[#263934] pb-3">
              <h3 className="text-sm font-bold text-slate-900 dark:text-[#e6ede9]">سداد قرض {repayTarget.loanNo} ({repayTarget.farmerName})</h3>
              <button type="button" onClick={() => setRepayTarget(null)} className="text-slate-400 dark:text-[#738a82] hover:text-slate-700 dark:hover:text-[#e6ede9] cursor-pointer"><X className="w-4 h-4" /></button>
            </div>
            <div className="p-2.5 bg-slate-50 dark:bg-[#192723] rounded-lg tabular-nums text-slate-700 dark:text-[#c7d5cf]">
              الرصيد المتبقي: <strong className="text-rose-700 dark:text-rose-400">{formatNum(repayTarget.remainingAmount)} {repayTarget.currencyCode}</strong>
            </div>
            <div className="space-y-3">
              <div>
                <label className="block text-slate-600 dark:text-[#a8bcb4] mb-1">المبلغ المسدد (جزئي أو كلي)</label>
                <input
                  type="number"
                  min={1}
                  max={repayTarget.remainingAmount}
                  required
                  value={repayAmount}
                  onChange={(e) => setRepayAmount(Number(e.target.value))}
                  className="w-full px-3 py-2 bg-paper text-slate-900 dark:text-[#e6ede9] border border-slate-200 dark:border-[#263934] rounded-lg tabular-nums"
                />
              </div>
              <div>
                <label className="block text-slate-600 dark:text-[#a8bcb4] mb-1">التاريخ</label>
                <input type="date" value={repayDate} onChange={(e) => setRepayDate(e.target.value)} className="w-full px-3 py-2 bg-paper text-slate-900 dark:text-[#e6ede9] border border-slate-200 dark:border-[#263934] rounded-lg" />
              </div>
              <div>
                <label className="block text-slate-600 dark:text-[#a8bcb4] mb-1">الصندوق المستلم</label>
                <SearchableSelect
                  value={repayCashbox}
                  onChange={(val) => setRepayCashbox(val)}
                  options={cashboxes.map((cb) => ({
                    value: cb.id,
                    label: cb.name,
                    subLabel: cb.currencyCode,
                  }))}
                  placeholder="اختر الصندوق..."
                />
              </div>
              <div>
                <label className="block text-slate-600 dark:text-[#a8bcb4] mb-1">ملاحظات</label>
                <input type="text" value={repayNotes} onChange={(e) => setRepayNotes(e.target.value)} className="w-full px-3 py-2 bg-paper text-slate-900 dark:text-[#e6ede9] border border-slate-200 dark:border-[#263934] rounded-lg" />
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setRepayTarget(null)} className="px-3 py-1.5 border border-slate-200 dark:border-[#263934] text-slate-700 dark:text-[#c7d5cf] rounded-lg cursor-pointer">إلغاء</button>
              <button type="submit" className="px-4 py-1.5 font-semibold bg-teal-700 text-white rounded-lg cursor-pointer">تأكيد السداد</button>
            </div>
          </form>
        </div>
      )}

      {/* Loan Details, Installments & Repayments Modal */}
      {detailTarget && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-paper border border-slate-200 dark:border-[#263934] rounded-xl max-w-2xl w-full p-5 space-y-4 text-xs">
            <div className="flex items-center justify-between border-b border-slate-200 dark:border-[#263934] pb-3">
              <h3 className="text-sm font-bold text-slate-900 dark:text-[#e6ede9]">
                تفاصيل القرض {detailTarget.loanNo} — {detailTarget.farmerName}
              </h3>
              <button type="button" onClick={() => setDetailTarget(null)} className="text-slate-400 hover:text-slate-700 cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-3 gap-3 tabular-nums">
              <div className="p-3 bg-slate-50 dark:bg-[#192723] rounded-lg border border-slate-200 dark:border-[#263934]">
                <div className="text-slate-500 dark:text-[#8fa59d]">أصل القرض</div>
                <div className="text-base font-bold mt-0.5">{formatNum(detailTarget.amount)} {detailTarget.currencyCode}</div>
              </div>
              <div className="p-3 bg-slate-50 dark:bg-[#192723] rounded-lg border border-slate-200 dark:border-[#263934]">
                <div className="text-emerald-600 dark:text-emerald-400">المسدد</div>
                <div className="text-base font-bold text-emerald-700 dark:text-emerald-400 mt-0.5">{formatNum(detailTarget.paidAmount)}</div>
              </div>
              <div className="p-3 bg-rose-50 dark:bg-rose-950/30 rounded-lg border border-rose-200 dark:border-rose-800/60">
                <div className="text-rose-700 dark:text-rose-400">المتبقي</div>
                <div className="text-base font-bold text-rose-800 dark:text-rose-300 mt-0.5">{formatNum(detailTarget.remainingAmount)}</div>
              </div>
            </div>

            <div>
              <h4 className="font-bold text-slate-900 dark:text-[#e6ede9] mb-2">جدول الأقساط</h4>
              <table className="w-full border border-slate-200 dark:border-[#263934] rounded-lg tabular-nums">
                <thead className="bg-slate-50 dark:bg-[#192723] text-slate-600 dark:text-[#a8bcb4]">
                  <tr>
                    <th className="px-3 py-2 text-right">#</th>
                    <th className="px-3 py-2 text-right">تاريخ الاستحقاق</th>
                    <th className="px-3 py-2 text-left">مبلغ القسط</th>
                    <th className="px-3 py-2 text-left">المسدد</th>
                    <th className="px-3 py-2 text-center">الحالة</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-[#22342f]">
                  {detailTarget.installments.map((inst, idx) => (
                    <tr key={inst.id}>
                      <td className="px-3 py-2">{idx + 1}</td>
                      <td className="px-3 py-2">{formatDateSlash(inst.dueDate)}</td>
                      <td className="px-3 py-2 text-left font-semibold">{formatNum(inst.amount)}</td>
                      <td className="px-3 py-2 text-left text-emerald-700 dark:text-emerald-400">{formatNum(inst.paidAmount)}</td>
                      <td className="px-3 py-2 text-center">
                        <span className={inst.status === 'paid' ? 'text-emerald-700 font-semibold' : inst.status === 'partial' ? 'text-amber-700 font-semibold' : 'text-slate-500'}>
                          {inst.status === 'paid' ? 'مسدد' : inst.status === 'partial' ? 'سداد جزئي' : 'مستحق'}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div>
              <h4 className="font-bold text-slate-900 dark:text-[#e6ede9] mb-2">سجل الدفعات ({detailTarget.repayments.length})</h4>
              <table className="w-full border border-slate-200 dark:border-[#263934] rounded-lg tabular-nums">
                <thead className="bg-slate-50 dark:bg-[#192723] text-slate-600 dark:text-[#a8bcb4]">
                  <tr>
                    <th className="px-3 py-2 text-right">التاريخ</th>
                    <th className="px-3 py-2 text-right">المرجع</th>
                    <th className="px-3 py-2 text-right">الطريقة</th>
                    <th className="px-3 py-2 text-left">المبلغ</th>
                    <th className="px-3 py-2 text-right">ملاحظات</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-[#22342f]">
                  {detailTarget.repayments.map((rep) => (
                    <tr key={rep.id}>
                      <td className="px-3 py-2">{formatDateSlash(rep.date)}</td>
                      <td className="px-3 py-2 font-mono">{rep.refNo}</td>
                      <td className="px-3 py-2">{rep.method === 'cash' ? 'نقدي' : 'خصم تسوية'}</td>
                      <td className="px-3 py-2 text-left font-semibold text-emerald-700 dark:text-emerald-400">{formatNum(rep.amount)}</td>
                      <td className="px-3 py-2 text-slate-600 dark:text-[#a8bcb4]">{rep.notes || '-'}</td>
                    </tr>
                  ))}
                  {detailTarget.repayments.length === 0 && (
                    <tr>
                      <td colSpan={5} className="px-3 py-4 text-center text-slate-400 dark:text-[#738a82]">لا توجد دفعات سداد مسجلة بعد</td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>

            <div className="flex justify-end">
              <button type="button" onClick={() => setDetailTarget(null)} className="px-4 py-2 bg-slate-900 dark:bg-teal-700 text-white rounded-lg cursor-pointer">
                إغلاق
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Reschedule Modal */}
      {rescheduleTarget && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-4">
          <form onSubmit={handleReschedule} className="bg-paper border border-slate-200 dark:border-[#263934] rounded-xl max-w-sm w-full p-5 space-y-4 text-xs">
            <h3 className="text-sm font-bold text-slate-900 dark:text-[#e6ede9]">إعادة جدولة أقساط {rescheduleTarget.loanNo}</h3>
            <div>
              <label className="block text-slate-600 dark:text-[#a8bcb4] mb-1">تاريخ الاستحقاق الجديد</label>
              <input type="date" required value={rescheduleDate} onChange={(e) => setRescheduleDate(e.target.value)} className="w-full px-3 py-2 bg-paper text-slate-900 dark:text-[#e6ede9] border border-slate-200 dark:border-[#263934] rounded-lg" />
            </div>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setRescheduleTarget(null)} className="px-3 py-1.5 border border-slate-200 dark:border-[#263934] text-slate-700 dark:text-[#c7d5cf] rounded-lg cursor-pointer">إلغاء</button>
              <button type="submit" className="px-4 py-1.5 bg-teal-700 text-white rounded-lg cursor-pointer">حفظ الجدولة</button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};

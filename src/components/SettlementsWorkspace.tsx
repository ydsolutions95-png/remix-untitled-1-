import React, { useMemo, useState } from 'react';
import { CheckCircle2, FileCheck2, Printer, RotateCcw, X } from 'lucide-react';
import { useErp } from '../context/ErpContext';
import { ORG_ID } from '../data/seedData';
import { postFarmerSettlement, reverseFarmerSettlement } from '../services/erpService';
import { FarmerSettlement } from '../types/accounting';
import { calculateInvoiceTotals, formatDateSlash, formatNum, generateId, generateUniqueDocCode, getDefaultDocumentDateRange, roundMoney } from '../utils/format';
import { PrintableSettlement } from './PrintableVoucher';
import { SearchableSelect } from './SearchableSelect';

export const SettlementsWorkspace: React.FC = () => {
  const {
    settlements,
    farmers,
    invoices,
    loans,
    vouchers,
    brokers,
    cashboxes,
    activeOrgId,
    activeCompany,
    currencies,
    userProfile,
    systemSettings,
    isOnline,
    isOfflineSession,
    can,
    notify,
  } = useErp();

  const baseCurrency =
    activeCompany?.defaultCurrencyCode ||
    currencies.find((c) => c.isDefault)?.code ||
    'YER';
  const baseCurrencySymbol =
    currencies.find((c) => c.code === baseCurrency)?.symbol || 'ر.ي';

  const defaultRange = useMemo(
    () => getDefaultDocumentDateRange(systemSettings, '2026-11-01', new Date().toISOString().slice(0, 10)),
    [systemSettings]
  );

  const [farmerId, setFarmerId] = useState(farmers[0]?.id || '');
  const [mode, setMode] = useState<'instant' | 'periodic'>('periodic');
  const [periodFrom, setPeriodFrom] = useState(defaultRange.fromDate);
  const [periodTo, setPeriodTo] = useState(defaultRange.toDate);
  const [selectedInvoiceIds, setSelectedInvoiceIds] = useState<string[]>([]);
  const [selectedLoanIds, setSelectedLoanIds] = useState<string[]>([]);
  const [advances, setAdvances] = useState(0);
  const [creditAdjustments, setCreditAdjustments] = useState(0);
  const [paidNow, setPaidNow] = useState(0);
  const [cashboxId, setCashboxId] = useState(cashboxes[0]?.id || 'cb_main');
  const [notes, setNotes] = useState('');
  const [printing, setPrinting] = useState<FarmerSettlement | null>(null);

  const selectedFarmer = farmers.find((f) => f.id === farmerId) || farmers[0];

  const eligibleInvoices = useMemo(() => {
    return invoices.filter(
      (i) =>
        !i.deletedAt &&
        i.farmerId === farmerId &&
        i.isPosted &&
        i.status === 'posted' &&
        !i.settlementId &&
        (mode === 'instant' || ((!periodFrom || i.date >= periodFrom) && (!periodTo || i.date <= periodTo)))
    );
  }, [invoices, farmerId, mode, periodFrom, periodTo]);

  const eligibleLoans = useMemo(() => {
    return loans.filter(
      (l) =>
        !l.deletedAt &&
        l.farmerId === farmerId &&
        l.isPosted &&
        l.status === 'posted' &&
        !l.settlementId &&
        l.remainingAmount > 0
    );
  }, [loans, farmerId]);

  const prevPaymentVouchers = useMemo(() => {
    return vouchers
      .filter(
        (v) =>
          !v.deletedAt &&
          v.partyType === 'supplier' &&
          v.partyId === farmerId &&
          v.type === 'payment' &&
          v.isPosted &&
          v.status === 'posted' &&
          (!periodFrom || v.date >= periodFrom) &&
          (!periodTo || v.date <= periodTo)
      )
      .reduce((s, v) => s + (Number(v.amount) || 0) * (Number(v.exchangeRate) || 1), 0);
  }, [vouchers, farmerId, periodFrom, periodTo]);

  const summary = useMemo(() => {
    const chosenInvoices = eligibleInvoices.filter((i) => selectedInvoiceIds.includes(i.id));
    const chosenLoans = eligibleLoans.filter((l) => selectedLoanIds.includes(l.id));

    let grossSales = 0;
    let discounts = 0;
    let agencyCommission = 0;
    let brokerCommission = 0;
    let expenses = 0;
    let invoicePaid = 0;

    for (const inv of chosenInvoices) {
      const t = calculateInvoiceTotals(inv);
      const rate = Number(inv.exchangeRate) || 1;
      grossSales += t.totalSales * rate;
      discounts += (inv.discounts || 0) * rate;
      agencyCommission += t.appliedCommission * rate;
      const brk = brokers.find((b) => b.name === inv.brokerName);
      if (brk && brk.commissionShare > 0) {
        brokerCommission += Math.round((t.cashTotal * rate * brk.commissionShare) / 100);
      }
      expenses += t.totalExpenses * rate;
      invoicePaid += (inv.paidAmount || 0) * rate;
    }

    const loansDeducted = chosenLoans.reduce(
      (s, l) => s + (Number(l.remainingAmount) || 0) * (Number(l.exchangeRate) || 1),
      0
    );
    const previousPayments = roundMoney(invoicePaid + prevPaymentVouchers);
    const netPayable = roundMoney(
      grossSales -
        discounts -
        agencyCommission -
        brokerCommission -
        expenses -
        Number(advances) -
        loansDeducted -
        previousPayments +
        Number(creditAdjustments)
    );

    const remainingBalance = roundMoney(netPayable - Number(paidNow));

    return {
      grossSales: roundMoney(grossSales),
      discounts: roundMoney(discounts),
      agencyCommission: roundMoney(agencyCommission),
      brokerCommission: roundMoney(brokerCommission),
      expenses: roundMoney(expenses),
      loansDeducted: roundMoney(loansDeducted),
      previousPayments,
      netPayable,
      remainingBalance,
    };
  }, [eligibleInvoices, eligibleLoans, selectedInvoiceIds, selectedLoanIds, brokers, prevPaymentVouchers, advances, creditAdjustments, paidNow]);

  const handlePostSettlement = async () => {
    if (!selectedFarmer) return;
    if (!isOnline || isOfflineSession) {
      notify('warning', 'اعتماد وترحيل التسويات يتطلب اتصالاً بالإنترنت وتسجيل الدخول السحابي.');
      return;
    }
    if (selectedInvoiceIds.length === 0 && selectedLoanIds.length === 0) {
      notify('error', 'يرجى تحديد فاتورة أو قرض واحد على الأقل للتسوية.');
      return;
    }

    const existingNums = settlements
      .map((s) => {
        const m = /^STL-(\d+)$/.exec(s.settlementNo);
        return m ? Number(m[1]) : 0;
      })
      .filter((n) => Number.isFinite(n));
    const nextSeq = existingNums.length > 0 ? Math.max(...existingNums) + 1 : 101;
    const settlementNo = `STL-${nextSeq}`;
    const resolvedNo = settlements.some((s) => s.settlementNo === settlementNo)
      ? generateUniqueDocCode('STL')
      : settlementNo;

    const settlement: FarmerSettlement = {
      id: generateId('stl'),
      settlementNo: resolvedNo,
      mode,
      date: new Date().toISOString().slice(0, 10),
      periodFrom,
      periodTo,
      farmerId: selectedFarmer.id,
      farmerName: selectedFarmer.name,
      currencyCode: baseCurrency,
      exchangeRate: 1,
      invoiceIds: selectedInvoiceIds,
      loanIds: selectedLoanIds,
      grossSales: summary.grossSales,
      discounts: summary.discounts,
      agencyCommission: summary.agencyCommission,
      brokerCommission: summary.brokerCommission,
      expenses: summary.expenses,
      advances: Number(advances) || 0,
      loansDeducted: summary.loansDeducted,
      previousPayments: summary.previousPayments,
      creditAdjustments: Number(creditAdjustments) || 0,
      netPayable: summary.netPayable,
      paidNow: Number(paidNow) || 0,
      remainingBalance: summary.remainingBalance,
      cashboxId,
      notes,
      status: 'posted',
      isPosted: true,
      orgId: activeOrgId || ORG_ID,
      createdBy: userProfile?.uid || '',
    };

    try {
      await postFarmerSettlement(settlement);
      notify('success', `تم اعتماد وترحيل التسوية ${settlement.settlementNo} وإغلاق الحركات المشمولة`);
      setSelectedInvoiceIds([]);
      setSelectedLoanIds([]);
      setPaidNow(0);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'تعذر ترحيل التسوية');
    }
  };

  const handleReverseSettlement = async (stl: FarmerSettlement) => {
    if (!isOnline || isOfflineSession) {
      notify('warning', 'عكس التسويات يتطلب اتصالاً بالإنترنت.');
      return;
    }
    try {
      await reverseFarmerSettlement(stl);
      notify('success', `تم عكس التسوية ${stl.settlementNo} وإعادة فتح الفواتير والقروض المرتبطة`);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'تعذر عكس التسوية');
    }
  };

  return (
    <div className="space-y-6">
      {/* Builder Card */}
      <div className="bg-paper border border-slate-200 dark:border-[#263934] rounded-xl p-5 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 dark:border-[#263934] pb-3">
          <div className="flex items-center gap-2">
            <FileCheck2 className="w-5 h-5 text-teal-700 dark:text-emerald-400" />
            <h2 className="text-sm font-bold text-slate-900 dark:text-[#e6ede9]">إعداد تسوية مستحقات مزارع (فورية / دورية)</h2>
          </div>
          <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-[#192723] rounded-lg text-xs">
            <button
              type="button"
              onClick={() => setMode('instant')}
              className={`px-3 py-1 rounded-md cursor-pointer ${mode === 'instant' ? 'bg-paper font-semibold shadow-sm text-slate-900 dark:text-[#e6ede9]' : 'text-slate-600 dark:text-[#a8bcb4]'}`}
            >
              تسوية فورية
            </button>
            <button
              type="button"
              onClick={() => setMode('periodic')}
              className={`px-3 py-1 rounded-md cursor-pointer ${mode === 'periodic' ? 'bg-paper font-semibold shadow-sm text-slate-900 dark:text-[#e6ede9]' : 'text-slate-600 dark:text-[#a8bcb4]'}`}
            >
              تسوية دورية
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-4 gap-3 text-xs">
          <div>
            <label className="block text-slate-500 dark:text-[#8fa59d] mb-1">المزارع</label>
            <SearchableSelect
              value={farmerId}
              onChange={(val) => {
                setFarmerId(val);
                setSelectedInvoiceIds([]);
                setSelectedLoanIds([]);
              }}
              options={farmers.map((f) => ({
                value: f.id,
                label: f.name,
                keywords: f.code,
              }))}
              placeholder="اختر المزارع..."
            />
          </div>
          <div>
            <label className="block text-slate-500 dark:text-[#8fa59d] mb-1">من تاريخ</label>
            <input type="date" value={periodFrom} onChange={(e) => setPeriodFrom(e.target.value)} className="w-full px-3 py-2 bg-paper border border-slate-200 dark:border-[#263934] text-slate-900 dark:text-[#e6ede9] rounded-lg" />
          </div>
          <div>
            <label className="block text-slate-500 dark:text-[#8fa59d] mb-1">إلى تاريخ</label>
            <input type="date" value={periodTo} onChange={(e) => setPeriodTo(e.target.value)} className="w-full px-3 py-2 bg-paper border border-slate-200 dark:border-[#263934] text-slate-900 dark:text-[#e6ede9] rounded-lg" />
          </div>
          <div>
            <label className="block text-slate-500 dark:text-[#8fa59d] mb-1">الصندوق الصارف</label>
            <SearchableSelect
              value={cashboxId}
              onChange={(val) => setCashboxId(val)}
              options={cashboxes.map((cb) => ({
                value: cb.id,
                label: cb.name,
                subLabel: cb.currencyCode,
              }))}
              placeholder="اختر الصندوق..."
            />
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 text-xs">
          {/* Eligible Invoices & Loans */}
          <div className="lg:col-span-7 space-y-4">
            <div>
              <div className="flex items-center justify-between mb-2">
                <h3 className="font-bold text-slate-800 dark:text-[#dce5e0]">فواتير مرحلة غير مسوّاة ({eligibleInvoices.length})</h3>
                {eligibleInvoices.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setSelectedInvoiceIds(eligibleInvoices.map((i) => i.id))}
                    className="text-teal-700 dark:text-emerald-400 hover:underline cursor-pointer"
                  >
                    تحديد الكل
                  </button>
                )}
              </div>
              <div className="border border-slate-200 dark:border-[#263934] rounded-lg divide-y divide-slate-100 dark:divide-[#22342f] max-h-48 overflow-y-auto tabular-nums">
                {eligibleInvoices.length === 0 ? (
                  <div className="p-4 text-center text-slate-400 dark:text-[#738a82]">لا توجد فواتير غير مسوّاة لهذا المزارع</div>
                ) : (
                  eligibleInvoices.map((inv) => {
                    const t = calculateInvoiceTotals(inv);
                    const checked = selectedInvoiceIds.includes(inv.id);
                    return (
                      <label key={inv.id} className="flex items-center justify-between p-2.5 hover:bg-slate-50 dark:hover:bg-[#192723] cursor-pointer">
                        <span className="flex items-center gap-2">
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={(e) =>
                              setSelectedInvoiceIds((prev) =>
                                e.target.checked ? [...prev, inv.id] : prev.filter((id) => id !== inv.id)
                              )
                            }
                          />
                          <span className="font-mono font-semibold">#{inv.refNo}</span>
                          <span className="text-slate-500 dark:text-[#8fa59d]">{formatDateSlash(inv.date)}</span>
                        </span>
                        <span>إجمالي: {formatNum(t.totalSales)} · صافي: {formatNum(t.netPayable)}</span>
                      </label>
                    );
                  })
                )}
              </div>
            </div>

            <div>
              <h3 className="font-bold text-slate-800 dark:text-[#dce5e0] mb-2">قروض قائمة لخصمها ({eligibleLoans.length})</h3>
              <div className="border border-slate-200 dark:border-[#263934] rounded-lg divide-y divide-slate-100 dark:divide-[#22342f] max-h-36 overflow-y-auto tabular-nums">
                {eligibleLoans.length === 0 ? (
                  <div className="p-3 text-center text-slate-400 dark:text-[#738a82]">لا توجد قروض قائمة</div>
                ) : (
                  eligibleLoans.map((ln) => (
                    <label key={ln.id} className="flex items-center justify-between p-2.5 hover:bg-slate-50 dark:hover:bg-[#192723] cursor-pointer">
                      <span className="flex items-center gap-2">
                        <input
                          type="checkbox"
                          checked={selectedLoanIds.includes(ln.id)}
                          onChange={(e) =>
                            setSelectedLoanIds((prev) =>
                              e.target.checked ? [...prev, ln.id] : prev.filter((id) => id !== ln.id)
                            )
                          }
                        />
                        <span className="font-mono font-semibold">{ln.loanNo}</span>
                        <span className="text-slate-500 dark:text-[#8fa59d]">{ln.reason}</span>
                      </span>
                      <span className="text-rose-700 dark:text-rose-400 font-semibold">{formatNum(ln.remainingAmount)}</span>
                    </label>
                  ))
                )}
              </div>
            </div>
          </div>

          {/* Settlement Breakdown */}
          <div className="lg:col-span-5 border border-slate-200 dark:border-[#263934] rounded-xl p-4 space-y-2.5 tabular-nums bg-slate-50/50 dark:bg-[#192723]/70">
            <h3 className="font-bold text-slate-900 dark:text-[#e6ede9] border-b border-slate-200 dark:border-[#263934] pb-2">ملخص التسوية المالية</h3>
            <div className="flex justify-between"><span>إجمالي المبيعات:</span><strong>{formatNum(summary.grossSales)}</strong></div>
            <div className="flex justify-between text-slate-600 dark:text-[#a8bcb4]"><span>عمولة الوكالة:</span><span>- {formatNum(summary.agencyCommission)}</span></div>
            <div className="flex justify-between text-slate-600 dark:text-[#a8bcb4]"><span>عمولة الدلالين:</span><span>- {formatNum(summary.brokerCommission)}</span></div>
            <div className="flex justify-between text-slate-600 dark:text-[#a8bcb4]"><span>المصروفات والخصميات:</span><span>- {formatNum(summary.expenses + summary.discounts)}</span></div>
            <div className="flex justify-between text-slate-600 dark:text-[#a8bcb4]"><span>القروض المخصومة:</span><span>- {formatNum(summary.loansDeducted)}</span></div>
            <div className="flex justify-between text-slate-600 dark:text-[#a8bcb4]"><span>التسديدات السابقة:</span><span>- {formatNum(summary.previousPayments)}</span></div>

            <div className="grid grid-cols-2 gap-2 pt-2 border-t border-slate-200 dark:border-[#263934]">
              <div>
                <label className="block text-slate-500 dark:text-[#8fa59d] mb-1">سلف إضافية</label>
                <input type="number" value={advances} onChange={(e) => setAdvances(Number(e.target.value))} className="w-full px-2 py-1.5 bg-paper border border-slate-200 dark:border-[#263934] text-slate-900 dark:text-[#e6ede9] rounded" />
              </div>
              <div>
                <label className="block text-slate-500 dark:text-[#8fa59d] mb-1">تسويات دائنة (+)</label>
                <input type="number" value={creditAdjustments} onChange={(e) => setCreditAdjustments(Number(e.target.value))} className="w-full px-2 py-1.5 bg-paper border border-slate-200 dark:border-[#263934] text-slate-900 dark:text-[#e6ede9] rounded" />
              </div>
            </div>

            <div className="flex justify-between text-sm font-bold text-slate-900 dark:text-[#e6ede9] border-t border-slate-200 dark:border-[#263934] pt-2">
              <span>صافي المستحق للتسوية:</span>
              <span>{formatNum(summary.netPayable)} {baseCurrencySymbol}</span>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block text-slate-500 dark:text-[#8fa59d] mb-1">المبلغ المصروف الآن</label>
                <input type="number" value={paidNow} onChange={(e) => setPaidNow(Number(e.target.value))} className="w-full px-2 py-1.5 bg-paper border border-slate-200 dark:border-[#263934] text-slate-900 dark:text-[#e6ede9] rounded font-semibold" />
              </div>
              <div>
                <label className="block text-slate-500 dark:text-[#8fa59d] mb-1">ملاحظات</label>
                <input type="text" value={notes} onChange={(e) => setNotes(e.target.value)} className="w-full px-2 py-1.5 bg-paper border border-slate-200 dark:border-[#263934] text-slate-900 dark:text-[#e6ede9] rounded" />
              </div>
            </div>

            <div className="flex justify-between font-bold text-teal-800 dark:text-emerald-300">
              <span>الرصيد المتبقي بعد التسوية:</span>
              <span>{formatNum(summary.remainingBalance)} {baseCurrencySymbol}</span>
            </div>

            {can('post') && (
              <button
                type="button"
                onClick={handlePostSettlement}
                className="w-full mt-2 inline-flex items-center justify-center gap-2 px-4 py-2.5 text-xs font-semibold bg-teal-700 text-white rounded-lg hover:bg-teal-800 cursor-pointer"
              >
                <CheckCircle2 className="w-4 h-4" />
                اعتماد وترحيل التسوية وإغلاق الحركات
              </button>
            )}
          </div>
        </div>
      </div>

      {/* History */}
      <div className="bg-paper border border-slate-200 dark:border-[#263934] rounded-xl overflow-hidden">
        <div className="px-5 py-3 border-b border-slate-200 dark:border-[#263934] font-bold text-sm text-slate-900 dark:text-[#e6ede9]">
          سجل التسويات المعتمدة ({settlements.length})
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-xs text-right tabular-nums">
            <thead className="bg-slate-50 dark:bg-[#192723] border-b border-slate-200 dark:border-[#263934] text-slate-600 dark:text-[#a8bcb4]">
              <tr>
                <th className="px-3 py-2.5">رقم التسوية</th>
                <th className="px-3 py-2.5">التاريخ</th>
                <th className="px-3 py-2.5">النوع</th>
                <th className="px-3 py-2.5">المزارع</th>
                <th className="px-3 py-2.5 text-left">المبيعات</th>
                <th className="px-3 py-2.5 text-left">صافي المستحق</th>
                <th className="px-3 py-2.5 text-left">المصروف</th>
                <th className="px-3 py-2.5 text-left">المتبقي</th>
                <th className="px-3 py-2.5">الحالة</th>
                <th className="px-3 py-2.5 text-left">إجراءات</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-[#22342f]">
              {settlements.length === 0 ? (
                <tr>
                  <td colSpan={10} className="px-4 py-8 text-center text-slate-400 dark:text-[#738a82]">لم يتم تسجيل تسويات معتمدة بعد.</td>
                </tr>
              ) : (
                settlements.map((s) => (
                  <tr key={s.id} className="hover:bg-slate-50/70 dark:hover:bg-[#192723]/70">
                    <td className="px-3 py-2 font-mono font-semibold">{s.settlementNo}</td>
                    <td className="px-3 py-2">{formatDateSlash(s.date)}</td>
                    <td className="px-3 py-2">{s.mode === 'instant' ? 'فورية' : 'دورية'}</td>
                    <td className="px-3 py-2 font-medium">{s.farmerName}</td>
                    <td className="px-3 py-2 text-left">{formatNum(s.grossSales)}</td>
                    <td className="px-3 py-2 text-left font-semibold">{formatNum(s.netPayable)}</td>
                    <td className="px-3 py-2 text-left text-emerald-700 dark:text-emerald-400">{formatNum(s.paidNow)}</td>
                    <td className="px-3 py-2 text-left font-bold">{formatNum(s.remainingBalance)}</td>
                    <td className="px-3 py-2 text-xs">
                      <span className={s.status === 'reversed' ? 'text-rose-600 dark:text-rose-400 font-semibold' : 'text-emerald-700 dark:text-emerald-400 font-semibold'}>
                        {s.status === 'reversed' ? 'معكوسة' : 'معتمدة'}
                      </span>
                    </td>
                    <td className="px-3 py-2 text-left">
                      <div className="inline-flex items-center gap-2">
                        {can('print') && (
                          <button type="button" onClick={() => setPrinting(s)} title="طباعة" className="text-slate-600 dark:text-[#a8bcb4] hover:text-slate-900 dark:hover:text-[#e6ede9] cursor-pointer">
                            <Printer className="w-4 h-4" />
                          </button>
                        )}
                        {s.isPosted && s.status === 'posted' && can('reverse') && (
                          <button type="button" onClick={() => handleReverseSettlement(s)} title="عكس التسوية" className="text-rose-600 dark:text-rose-400 hover:text-rose-800 cursor-pointer">
                            <RotateCcw className="w-4 h-4" />
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {printing && (
        <div className="fixed inset-0 z-50 bg-slate-900/55 backdrop-blur-[2px] flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-paper border border-slate-200 dark:border-[#263934] rounded-xl max-w-3xl w-full p-5 space-y-4 shadow-xl">
            <div className="no-print flex justify-between border-b border-slate-200 dark:border-[#263934] pb-3">
              <span className="font-bold text-sm text-slate-900 dark:text-[#e6ede9]">طباعة سند التسوية</span>
              <div className="flex gap-2">
                <button type="button" onClick={() => window.print()} className="px-4 py-1.5 text-xs bg-teal-700 text-white rounded-lg hover:bg-teal-800 cursor-pointer">طباعة</button>
                <button type="button" onClick={() => setPrinting(null)} className="px-3 py-1.5 text-xs border border-slate-200 dark:border-[#263934] text-slate-600 dark:text-[#a8bcb4] rounded-lg hover:bg-slate-50 dark:hover:bg-[#192723] cursor-pointer"><X className="w-4 h-4" /></button>
              </div>
            </div>
            <div className="bg-white text-slate-900 rounded-lg p-3 overflow-x-auto">
              <PrintableSettlement settlement={printing} />
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

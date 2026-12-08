import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Bot,
  Loader2,
  Send,
  ShieldCheck,
  Sparkles,
  WifiOff,
} from 'lucide-react';
import { useErp } from '../context/ErpContext';
import { auth } from '../lib/firebase';
import {
  calculateInvoiceTotals,
  formatNum,
  roundMoney,
} from '../utils/format';

interface AiMessage {
  id: string;
  question: string;
  answer: string;
  generatedAt: string;
  model?: string;
}

const PRESET_PROMPTS = [
  {
    title: 'كشف الشذوذ المحاسبي والمستندات المعلقة',
    prompt:
      'حلل وضع الفواتير والسندات والقيود الحالية، وحدد أي مستندات مسودة أو معلقة أو متأخرة تتطلب مراجعة أو ترحيل عاجل.',
  },
  {
    title: 'تحليل السيولة وأرصدة الصناديق',
    prompt:
      'قدم ملخصاً عن وضع السيولة النقدية في الصناديق والبنوك والفروق المسجلة في الإقفالات اليومية إن وجدت.',
  },
  {
    title: 'متابعة القروض والتسويات للمزارعين',
    prompt:
      'راجع القروض القائمة والمتأخرة وأرصدة التسويات للمزارعين، وحدد أهم المخاطر أو المبالغ الواجب تحصيلها.',
  },
  {
    title: 'ملخص المبيعات والعمولات والرسوم',
    prompt:
      'حلل حجم المبيعات النقدية والآجلة، إجمالي عمولات الوكالة، والرسوم والمصاريف مقارنة بعدد الفواتير المرحلة.',
  },
];

export const AiAssistantWorkspace: React.FC = () => {
  const {
    activeCompany,
    currencies,
    cashboxes,
    cashboxClosures,
    invoices,
    consignments,
    loans,
    settlements,
    vouchers,
    journalEntries,
    farmers,
    creditBuyers,
    isOnline,
    isOfflineSession,
    offlineDrafts,
    notify,
  } = useErp();

  const [question, setQuestion] = useState('');
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [history, setHistory] = useState<AiMessage[]>([]);

  const auditSummaryContext = useMemo(() => {
    const activeInvoices = invoices.filter((i) => !i.deletedAt && i.status !== 'cancelled' && i.status !== 'reversed');
    const postedInvoices = activeInvoices.filter((i) => i.isPosted && i.status === 'posted');
    const draftInvoices = activeInvoices.filter((i) => !i.isPosted);

    let totalSalesBase = 0;
    let totalCommissionBase = 0;
    let totalFeesBase = 0;
    let totalCashSalesBase = 0;
    let totalCreditSalesBase = 0;

    for (const inv of postedInvoices) {
      const t = calculateInvoiceTotals(inv);
      const rate = Number(inv.exchangeRate) || 1;
      totalSalesBase += t.totalSales * rate;
      totalCommissionBase += t.appliedCommission * rate;
      totalFeesBase += t.creditFees * rate;
      totalCashSalesBase += t.cashTotal * rate;
      totalCreditSalesBase += t.creditTotal * rate;
    }

    const activeLoans = loans.filter((l) => !l.deletedAt && l.isPosted && l.status === 'posted');
    const totalLoansRemaining = roundMoney(
      activeLoans.reduce((s, l) => s + (Number(l.remainingAmount) || 0) * (Number(l.exchangeRate) || 1), 0)
    );
    const today = new Date().toISOString().slice(0, 10);
    const overdueLoans = activeLoans
      .filter((l) =>
        (l.remainingAmount || 0) > 0 &&
        (l.installments || []).some((inst) => inst.status !== 'paid' && inst.dueDate < today)
      )
      .slice(0, 10)
      .map((l) => ({
        loanNo: l.loanNo,
        farmerName: l.farmerName,
        remainingAmount: l.remainingAmount,
        currencyCode: l.currencyCode,
      }));

    const cashboxSummary = cashboxes.map((cb) => {
      let receipts = 0;
      let payments = 0;
      for (const v of vouchers) {
        if (v.deletedAt || !v.isPosted || v.status !== 'posted' || v.cashboxId !== cb.id) continue;
        if (v.type === 'receipt') receipts += Number(v.amount) || 0;
        else payments += Number(v.amount) || 0;
      }
      for (const inv of postedInvoices) {
        if (inv.cashboxId === cb.id && (inv.paidAmount || 0) > 0) {
          payments += Number(inv.paidAmount) || 0;
        }
      }
      for (const ln of activeLoans) {
        if (ln.kind === 'cash' && ln.cashboxId === cb.id) {
          payments += Number(ln.amount) || 0;
        }
      }
      for (const st of settlements) {
        if (!st.deletedAt && st.isPosted && st.status === 'posted' && st.cashboxId === cb.id) {
          payments += Number(st.paidNow) || 0;
        }
      }
      return {
        name: cb.name,
        kind: cb.kind || 'cashbox',
        currencyCode: cb.currencyCode,
        balance: roundMoney((Number(cb.openingBalance) || 0) + receipts - payments),
      };
    });

    const recentClosureVariances = cashboxClosures
      .filter((c) => !c.deletedAt && Math.abs(Number(c.variance) || 0) >= 0.01)
      .slice(0, 8)
      .map((c) => ({
        closureNo: c.closureNo,
        cashboxName: c.cashboxName,
        date: c.date,
        variance: c.variance,
      }));

    const draftVouchersCount = vouchers.filter((v) => !v.deletedAt && !v.isPosted && v.status !== 'reversed').length;
    const draftJournalsCount = journalEntries.filter((j) => !j.deletedAt && j.status === 'draft').length;
    const openConsignments = consignments
      .filter((c) => !c.deletedAt && (Number(c.remainingCount) || 0) > 0)
      .slice(0, 10)
      .map((c) => ({
        receiptNo: c.receiptNo,
        item: c.item,
        remainingCount: c.remainingCount,
        unit: c.unit,
      }));

    return {
      companyName: activeCompany?.name || 'الوكالة الرئيسية',
      baseCurrency: activeCompany?.defaultCurrencyCode || currencies.find((c) => c.isDefault)?.code || 'YER',
      asOfDate: today,
      counts: {
        farmers: farmers.length,
        creditCustomers: creditBuyers.length,
        postedInvoices: postedInvoices.length,
        draftOrPendingInvoices: draftInvoices.length,
        draftInvoiceRefs: draftInvoices.slice(0, 8).map((d) => d.refNo),
        draftVouchersCount,
        draftJournalsCount,
        postedSettlements: settlements.filter((s) => !s.deletedAt && s.isPosted && s.status === 'posted').length,
        offlinePendingDrafts: offlineDrafts.length,
      },
      financialsBase: {
        totalPostedSales: roundMoney(totalSalesBase),
        cashSales: roundMoney(totalCashSalesBase),
        creditSales: roundMoney(totalCreditSalesBase),
        agencyCommission: roundMoney(totalCommissionBase),
        creditFees: roundMoney(totalFeesBase),
        outstandingLoans: totalLoansRemaining,
      },
      cashboxes: cashboxSummary,
      recentClosureVariances,
      overdueLoans,
      openConsignments,
    };
  }, [
    activeCompany,
    currencies,
    cashboxes,
    cashboxClosures,
    invoices,
    consignments,
    loans,
    settlements,
    vouchers,
    journalEntries,
    farmers,
    creditBuyers,
    offlineDrafts.length,
  ]);

  const askAssistant = async (promptText: string) => {
    const clean = promptText.trim();
    if (!clean) return;
    if (!isOnline || isOfflineSession || !auth.currentUser) {
      notify('warning', 'المساعد الذكي يتطلب اتصالاً بالإنترنت وتسجيل الدخول السحابي.');
      return;
    }

    setLoading(true);
    setErrorMsg(null);
    try {
      const idToken = await auth.currentUser.getIdToken();
      const response = await fetch('/api/ai/assistant', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify({
          question: clean,
          context: auditSummaryContext,
        }),
      });
      const data = (await response.json()) as {
        answer?: string;
        error?: string;
        model?: string;
        generatedAt?: string;
      };
      if (!response.ok) {
        throw new Error(data.error || 'تعذر الحصول على تحليل من المساعد الذكي.');
      }

      setHistory((prev) => [
        {
          id: `ai_${Date.now()}`,
          question: clean,
          answer: data.answer || '',
          generatedAt: data.generatedAt || new Date().toISOString(),
          model: data.model,
        },
        ...prev,
      ]);
      setQuestion('');
    } catch (err) {
      const message = err instanceof Error ? err.message : 'تعذر الاتصال بالمساعد المالي الذكي.';
      setErrorMsg(message);
      notify('error', message);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="space-y-5" dir="rtl">
      <div className="bg-paper border border-slate-200 dark:border-[#263934] rounded-xl p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="flex items-start gap-3">
            <div className="w-10 h-10 rounded-xl bg-teal-700 text-white flex items-center justify-center shrink-0">
              <Sparkles className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base font-bold text-slate-900 dark:text-[#e6ede9]">
                FARMER TRUST AI ASSISTANT — المساعد المحاسبي والتدقيقي الذكي
              </h2>
              <p className="text-xs text-slate-500 dark:text-[#8fa59d] mt-1">
                تحليل مالي وتشغيلي ذكي مبني على المؤشرات الفعلية للوكالة (المبيعات، السيولة، القروض، التسويات، والمستندات المعلقة)
              </p>
            </div>
          </div>

          <div className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-emerald-200 dark:border-emerald-800/60 bg-emerald-50 dark:bg-emerald-950/40 text-[11px] font-semibold text-emerald-800 dark:text-emerald-300">
            <ShieldCheck className="w-4 h-4 shrink-0" />
            وضع تدقيقي للقراءة فقط — لا يعدّل الأرصدة أو القيود تلقائياً
          </div>
        </div>

        {/* Live Metrics Context Preview */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-2 border-t border-slate-100 dark:border-[#22342f] text-xs tabular-nums">
          <div className="p-3 rounded-lg bg-slate-50 dark:bg-[#192723] border border-slate-200 dark:border-[#263934]">
            <div className="text-slate-500 dark:text-[#8fa59d]">المبيعات المرحلة ({auditSummaryContext.baseCurrency})</div>
            <div className="text-sm font-bold text-slate-900 dark:text-[#e6ede9] mt-0.5">
              {formatNum(auditSummaryContext.financialsBase.totalPostedSales)}
            </div>
          </div>
          <div className="p-3 rounded-lg bg-slate-50 dark:bg-[#192723] border border-slate-200 dark:border-[#263934]">
            <div className="text-slate-500 dark:text-[#8fa59d]">إجمالي العمولات والرسوم</div>
            <div className="text-sm font-bold text-teal-800 dark:text-emerald-300 mt-0.5">
              {formatNum(
                auditSummaryContext.financialsBase.agencyCommission + auditSummaryContext.financialsBase.creditFees
              )}
            </div>
          </div>
          <div className="p-3 rounded-lg bg-slate-50 dark:bg-[#192723] border border-slate-200 dark:border-[#263934]">
            <div className="text-slate-500 dark:text-[#8fa59d]">القروض القائمة</div>
            <div className="text-sm font-bold text-amber-700 dark:text-amber-300 mt-0.5">
              {formatNum(auditSummaryContext.financialsBase.outstandingLoans)}
            </div>
          </div>
          <div className="p-3 rounded-lg bg-slate-50 dark:bg-[#192723] border border-slate-200 dark:border-[#263934]">
            <div className="text-slate-500 dark:text-[#8fa59d]">مستندات مسودة / معلقة</div>
            <div className="text-sm font-bold text-slate-900 dark:text-[#e6ede9] mt-0.5">
              {auditSummaryContext.counts.draftOrPendingInvoices +
                auditSummaryContext.counts.draftVouchersCount +
                auditSummaryContext.counts.draftJournalsCount}
            </div>
          </div>
        </div>

        {(!isOnline || isOfflineSession) && (
          <div className="flex items-center gap-2 p-3 rounded-lg bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/60 text-xs text-amber-800 dark:text-amber-200">
            <WifiOff className="w-4 h-4 shrink-0" />
            أنت في وضع عدم الاتصال أو الجلسة المحلية. يتطلب المساعد الذكي الاتصال بالإنترنت وتسجيل الدخول السحابي.
          </div>
        )}

        {/* Quick Audit Presets */}
        <div className="space-y-2">
          <div className="text-xs font-semibold text-slate-600 dark:text-[#a8bcb4]">تحليلات تدقيقية سريعة:</div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
            {PRESET_PROMPTS.map((item) => (
              <button
                key={item.title}
                type="button"
                disabled={loading || !isOnline || isOfflineSession}
                onClick={() => void askAssistant(item.prompt)}
                className="text-right p-3 rounded-lg border border-slate-200 dark:border-[#263934] bg-slate-50/70 dark:bg-[#192723] hover:border-teal-500 dark:hover:border-emerald-500 transition-colors disabled:opacity-50 cursor-pointer"
              >
                <div className="text-xs font-bold text-slate-900 dark:text-[#e6ede9]">{item.title}</div>
                <div className="text-[11px] text-slate-500 dark:text-[#8fa59d] mt-1 line-clamp-2">{item.prompt}</div>
              </button>
            ))}
          </div>
        </div>

        {/* Custom Question Form */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void askAssistant(question);
          }}
          className="flex flex-col sm:flex-row gap-2.5 pt-1"
        >
          <input
            type="text"
            value={question}
            onChange={(e) => setQuestion(e.target.value)}
            placeholder="اسأل المساعد المالي عن الفواتير، الصناديق، القروض المتأخرة، أو شذوذ القيود..."
            disabled={loading}
            className="flex-1 bg-paper border border-slate-300 dark:border-[#324942] text-slate-900 dark:text-[#e6ede9] rounded-lg px-3.5 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-teal-500/30"
          />
          <button
            type="submit"
            disabled={loading || !question.trim() || !isOnline || isOfflineSession}
            className="inline-flex items-center justify-center gap-2 px-5 py-2.5 bg-teal-700 text-white text-sm font-semibold rounded-lg hover:bg-teal-800 disabled:opacity-50 cursor-pointer whitespace-nowrap"
          >
            {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
            تحليل ذكي
          </button>
        </form>

        {errorMsg && (
          <div className="flex items-start gap-2 p-3 rounded-lg bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800/60 text-xs text-rose-800 dark:text-rose-200">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{errorMsg}</span>
          </div>
        )}
      </div>

      {/* Responses History */}
      <div className="space-y-4">
        {history.map((item) => (
          <div
            key={item.id}
            className="bg-paper border border-slate-200 dark:border-[#263934] rounded-xl p-5 space-y-3"
          >
            <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5 border-b border-slate-100 dark:border-[#22342f]">
              <div className="flex items-center gap-2 text-sm font-bold text-slate-900 dark:text-[#e6ede9]">
                <Bot className="w-4 h-4 text-teal-700 dark:text-emerald-400 shrink-0" />
                <span>{item.question}</span>
              </div>
              <span className="text-[11px] font-mono text-slate-400 dark:text-[#738a82]">
                {item.generatedAt.slice(0, 16).replace('T', ' ')}
              </span>
            </div>
            <div className="text-sm text-slate-800 dark:text-[#dce5e0] leading-relaxed whitespace-pre-wrap">
              {item.answer}
            </div>
          </div>
        ))}

        {history.length === 0 && !loading && (
          <div className="bg-paper border border-dashed border-slate-200 dark:border-[#263934] rounded-xl p-10 text-center text-xs text-slate-500 dark:text-[#8fa59d]">
            اختر أحد التحليلات السريعة أعلاه أو اكتب سؤالك المالي للحصول على قراءة فورية مدعومة بالذكاء الاصطناعي.
          </div>
        )}
      </div>
    </div>
  );
};

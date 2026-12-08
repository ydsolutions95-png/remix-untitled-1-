import React from 'react';
import {
  ConsignmentInvoice,
  ConsignmentReceipt,
  FarmerSettlement,
  InvoiceExpenseRule,
  Voucher,
} from '../types/accounting';
import {
  calculateInvoiceTotals,
  formatDateSlash,
  formatNum,
  getInvoiceExpenseLabel,
  groupSalesByItemAndPrice,
  roundMoney,
} from '../utils/format';
import { tafqeet } from '../utils/tafqeet';

export const AgencySealSvg: React.FC<{ className?: string }> = ({ className = 'w-20 h-20' }) => (
  <svg viewBox="0 0 120 120" className={className} aria-label="ختم الوكالة">
    <circle cx="60" cy="60" r="54" fill="none" stroke="#0f766e" strokeWidth="2.5" strokeDasharray="4 2" />
    <circle cx="60" cy="60" r="46" fill="none" stroke="#0f766e" strokeWidth="1.5" />
    <text x="60" y="42" textAnchor="middle" fill="#0f766e" fontSize="11" fontWeight="700">
      FARMER TRUST
    </text>
    <text x="60" y="62" textAnchor="middle" fill="#0f766e" fontSize="12" fontWeight="700">
      وكالة أمانات المزارعين
    </text>
    <text x="60" y="80" textAnchor="middle" fill="#0f766e" fontSize="9">
      معتمد ومطابق
    </text>
  </svg>
);

export const InvoiceCrestSvg: React.FC<{ className?: string }> = ({ className = 'w-14 h-14' }) => (
  <svg viewBox="0 0 100 100" className={className} aria-label="شعار الوكالة">
    <circle cx="50" cy="50" r="46" fill="#fffdf5" stroke="#a16207" strokeWidth="2.2" />
    <circle cx="50" cy="50" r="37" fill="#fef3c7" stroke="#166534" strokeWidth="1.4" />
    <path
      d="M50 24 C40 34, 38 48, 50 64 C62 48, 60 34, 50 24 Z"
      fill="#ca8a04"
      opacity="0.88"
    />
    <path
      d="M34 52 C38 62, 46 68, 50 72 C54 68, 62 62, 66 52"
      fill="none"
      stroke="#15803d"
      strokeWidth="3"
      strokeLinecap="round"
    />
    <circle cx="50" cy="50" r="24" fill="none" stroke="#b45309" strokeWidth="0.9" strokeDasharray="3 2" />
    <text x="50" y="83" textAnchor="middle" fill="#14532d" fontSize="7.5" fontWeight="700">
      للمنتجات الزراعية
    </text>
  </svg>
);

export const ReportLetterhead: React.FC<{
  title: string;
  subtitle?: string;
  branchName?: string;
  themeAware?: boolean;
}> = ({ title, subtitle, branchName = 'الفرع الرئيسي - السوق المركزي', themeAware = false }) => (
  <div
    className={`border-b-2 pb-3 mb-4 flex items-center justify-between gap-4 ${
      themeAware ? 'border-slate-800 dark:border-[#324942] print:border-slate-800' : 'border-slate-800'
    }`}
  >
    <div>
      <div className={`text-lg font-bold ${themeAware ? 'text-slate-900 dark:text-[#e6ede9] print:text-slate-900' : 'text-slate-900'}`}>
        FARMER TRUST ERP
      </div>
      <div className={`text-xs ${themeAware ? 'text-slate-600 dark:text-[#a8bcb4] print:text-slate-600' : 'text-slate-600'}`}>
        وكالة أمانات المزارعين وتسويق المنتجات الزراعية · {branchName}
      </div>
    </div>
    <div className="text-center">
      <div className={`text-base font-bold ${themeAware ? 'text-slate-900 dark:text-[#e6ede9] print:text-slate-900' : 'text-slate-900'}`}>
        {title}
      </div>
      {subtitle && (
        <div className={`text-xs ${themeAware ? 'text-slate-600 dark:text-[#a8bcb4] print:text-slate-600' : 'text-slate-600'}`}>
          {subtitle}
        </div>
      )}
    </div>
    <div className={`text-left text-xs tabular-nums ${themeAware ? 'text-slate-600 dark:text-[#a8bcb4] print:text-slate-600' : 'text-slate-600'}`}>
      <div>تاريخ الطباعة: {formatDateSlash(new Date().toISOString().slice(0, 10))}</div>
    </div>
  </div>
);

export const PrintableSalesInvoice: React.FC<{
  invoice: ConsignmentInvoice;
  currencyName?: string;
  fractionName?: string;
  companyName?: string;
  companySubtitle?: string;
  companyPhone?: string;
  expenseRules?: InvoiceExpenseRule[];
}> = ({
  invoice,
  currencyName = 'ريال',
  fractionName = 'فلس',
  companyName = 'وكالة أمانات المزارعين',
  companySubtitle = 'لتسويق المنتجات الزراعية',
  companyPhone,
  expenseRules,
}) => {
  const totals = calculateInvoiceTotals(invoice);
  const priceBreakdown = groupSalesByItemAndPrice(invoice);
  const afterCommission = roundMoney(totals.totalSales - totals.appliedCommission);
  const extraDiscounts = roundMoney(Number(invoice.discounts) || 0);
  const totalDeductionsOnSupplier = roundMoney(totals.totalExpenses + extraDiscounts);

  const expenseRows: { key: 'bags' | 'gate' | 'worker' | 'cash' | 'guard'; label: string; amount: number }[] = [
    {
      key: 'bags',
      label: getInvoiceExpenseLabel(expenseRules, 'bags'),
      amount: Number(invoice.expenses?.bags) || 0,
    },
    {
      key: 'gate',
      label: getInvoiceExpenseLabel(expenseRules, 'gate'),
      amount: Number(invoice.expenses?.gate) || 0,
    },
    {
      key: 'worker',
      label: getInvoiceExpenseLabel(expenseRules, 'worker'),
      amount: Number(invoice.expenses?.worker) || 0,
    },
    {
      key: 'cash',
      label: getInvoiceExpenseLabel(expenseRules, 'cash'),
      amount: Number(invoice.expenses?.cash) || 0,
    },
    {
      key: 'guard',
      label: getInvoiceExpenseLabel(expenseRules, 'guard'),
      amount: Number(invoice.expenses?.guard) || 0,
    },
  ];

  const displayRowCount = Math.max(priceBreakdown.length, 1);

  return (
    <div
      className="print-page bg-white text-slate-900 p-5 max-w-[820px] mx-auto text-[12px] leading-snug space-y-3 [print-color-adjust:exact]"
      dir="rtl"
    >
      {/* 1. Top Company Header Banner */}
      <div className="rounded-2xl border-[1.5px] border-[#4472c4] bg-[#f4f8ff] px-6 py-2.5 grid grid-cols-3 items-center gap-3">
        <div className="text-right">
          <div className="text-[16px] font-extrabold text-slate-900 tracking-tight">{companyName}</div>
          <div className="text-[11px] font-bold text-slate-800 mt-0.5">{companySubtitle}</div>
        </div>
        <div className="flex justify-center">
          <InvoiceCrestSvg className="w-14 h-14" />
        </div>
        <div className="text-left text-[10px] text-slate-600 font-medium tabular-nums">
          {companyPhone ? <div>هاتف: {companyPhone}</div> : null}
          {invoice.center ? <div>{invoice.center}</div> : null}
        </div>
      </div>

      {/* 2. Metadata Row 1: Type / Invoice No / Date */}
      <div className="flex flex-wrap sm:flex-nowrap items-center justify-between gap-3">
        <div className="flex items-center gap-2 flex-[1.5] min-w-[225px]">
          <span className="font-bold text-slate-900 whitespace-nowrap">النوع :</span>
          <div className="flex-1 rounded-xl border border-slate-500 bg-slate-50 px-4 py-1 flex items-center justify-between gap-4 font-bold text-slate-900">
            <span>فاتورة مبيعات مورد</span>
            <span>{invoice.saleType}</span>
          </div>
        </div>

        <div className="flex items-center gap-2 min-w-[165px]">
          <span className="font-bold text-slate-900 whitespace-nowrap">رقم الفاتورة</span>
          <div className="flex-1 rounded-xl border border-slate-500 bg-slate-50 px-4 py-1 text-center font-bold tabular-nums text-slate-900">
            {invoice.refNo}
          </div>
        </div>

        <div className="flex items-center gap-2 min-w-[170px]">
          <span className="font-bold text-slate-900 whitespace-nowrap">التاريخ :</span>
          <div className="flex-1 rounded-xl border border-slate-500 bg-slate-50 px-4 py-1 text-center font-bold tabular-nums text-slate-900">
            {formatDateSlash(invoice.date)}
          </div>
        </div>
      </div>

      {/* 3. Metadata Row 2: Supplier */}
      <div className="flex items-center gap-2">
        <span className="font-bold text-slate-900 whitespace-nowrap">المورد :</span>
        <div className="flex-1 rounded-xl border border-slate-500 bg-slate-50 px-4 py-1.5 flex items-center justify-between gap-4 font-bold text-slate-900">
          <span>{invoice.farmerName || '-'}</span>
          <div className="flex items-center gap-3 text-[11px] font-medium text-slate-600 tabular-nums">
            {invoice.brokerName ? <span>الدلال: {invoice.brokerName}</span> : null}
            {invoice.currencyCode && invoice.currencyCode !== 'YER' ? (
              <span>العملة: {currencyName} ({invoice.currencyCode})</span>
            ) : null}
          </div>
        </div>
      </div>

      {/* 4. Main Sales Grid (Right to Left: الإجمالي | السعر | الكمية | الوحدة | الوصف | رقم) */}
      <div>
        <div className="rounded-xl border border-slate-500 bg-slate-200/75 grid grid-cols-[124px_96px_74px_72px_1fr_52px] divide-x divide-x-reverse divide-slate-500 font-bold text-slate-900 text-center">
          <div className="py-1.5 px-2">الإجمالي</div>
          <div className="py-1.5 px-2">السعر</div>
          <div className="py-1.5 px-2">الكمية</div>
          <div className="py-1.5 px-2">الوحدة</div>
          <div className="py-1.5 px-2">الوصف</div>
          <div className="py-1.5 px-2">رقم</div>
        </div>

        <div className="rounded-xl border border-slate-500 bg-white overflow-hidden mt-1">
          {priceBreakdown.length === 0 ? (
            <div className="grid grid-cols-[124px_96px_74px_72px_1fr_52px] divide-x divide-x-reverse divide-slate-400 text-slate-400 tabular-nums">
              <div className="py-4 px-2 text-center">0</div>
              <div className="py-4 px-2 text-center">0</div>
              <div className="py-4 px-2 text-center">0</div>
              <div className="py-4 px-2 text-center">-</div>
              <div className="py-4 px-3 text-center">لا توجد مبيعات مسجلة</div>
              <div className="py-4 px-2 text-center">-</div>
            </div>
          ) : (
            <div className="py-1">
              {priceBreakdown.map((row, idx) => (
                <div
                  key={`${row.item}_${row.price}_${idx}`}
                  className="grid grid-cols-[124px_96px_74px_72px_1fr_52px] divide-x divide-x-reverse divide-slate-400 tabular-nums text-slate-900 font-semibold"
                >
                  <div className="py-1 px-3 text-left">{formatNum(row.total)}</div>
                  <div className="py-1 px-2 text-center">{formatNum(row.price)}</div>
                  <div className="py-1 px-2 text-center">{formatNum(row.qty)}</div>
                  <div className="py-1 px-2 text-center font-normal">{invoice.unit || '-'}</div>
                  <div className="py-1 px-3 text-right">{row.item}</div>
                  <div className="py-1 px-2 text-center">{idx + 1}</div>
                </div>
              ))}
              {displayRowCount < 4 && (
                <div
                  aria-hidden="true"
                  className="grid grid-cols-[124px_96px_74px_72px_1fr_52px] divide-x divide-x-reverse divide-slate-400 h-6"
                >
                  <div />
                  <div />
                  <div />
                  <div />
                  <div />
                  <div />
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      {/* 5. Lower Financial Summary (Right) + Qty Badge / Big Net / Tafqeet (Center) + Expenses Breakdown (Left) */}
      <div className="flex items-stretch gap-2.5 pt-0.5 tabular-nums">
        {/* Right Financial Stack: Aligned directly under الإجمالي (124px) + السعر (96px) = 220px */}
        <div className="w-[220px] shrink-0 flex flex-col justify-between gap-1">
          <div className="rounded-xl border border-slate-500 bg-slate-50 px-3 py-1 flex items-center justify-between font-bold text-slate-900">
            <span>المجموع</span>
            <span className="underline underline-offset-2">{formatNum(totals.totalSales)}</span>
          </div>
          <div className="rounded-xl border border-slate-500 bg-slate-50 px-3 py-1 flex items-center justify-between font-semibold text-slate-900">
            <span>عمولة</span>
            <span>{formatNum(totals.appliedCommission)}</span>
          </div>
          <div className="rounded-xl border border-slate-500 bg-slate-50 px-3 py-1 flex items-center justify-between font-bold text-slate-900">
            <span>الباقي</span>
            <span>{formatNum(afterCommission)}</span>
          </div>
          <div className="rounded-xl border border-slate-500 bg-slate-50 px-3 py-1 flex items-center justify-between font-semibold text-slate-900">
            <span>عليكم</span>
            <span>{formatNum(totalDeductionsOnSupplier)}</span>
          </div>
          <div className="rounded-xl border border-slate-500 bg-slate-50 px-3 py-1 flex items-center justify-between font-semibold text-slate-900">
            <span>مسلم</span>
            <span>{formatNum(invoice.paidAmount)}</span>
          </div>
          <div className="rounded-xl border border-slate-500 bg-slate-50 px-3 py-1 flex items-center justify-between font-bold text-slate-900">
            <span>الباقي</span>
            <span className="underline underline-offset-2">{formatNum(totals.remainingBalance)}</span>
          </div>
        </div>

        {/* Center Zone: Total Qty Badge (aligned under الكمية) + Big Blue Balance + Bottom Tafqeet */}
        <div className="flex-1 flex flex-col justify-between gap-1 min-w-0">
          <div className="flex items-center justify-start">
            <div className="w-[74px] rounded-xl border border-slate-500 bg-slate-50 py-1 text-center font-bold text-slate-900">
              {formatNum(totals.totalQty)}
            </div>
          </div>

          <div className="flex-1 flex items-center justify-center py-2">
            <div className="text-[20px] font-extrabold text-[#1e40af] underline underline-offset-4">
              {formatNum(totals.remainingBalance)}
            </div>
          </div>

          <div className="rounded-xl border border-slate-500 bg-slate-50 px-4 py-1 text-center font-bold text-slate-900 truncate">
            {tafqeet(totals.remainingBalance, currencyName, fractionName)}
          </div>
        </div>

        {/* Left Expenses Stack */}
        <div className="w-[164px] shrink-0 flex flex-col justify-between gap-1">
          {expenseRows.map((exp) => (
            <div
              key={exp.key}
              className="rounded-xl border border-slate-500 bg-slate-50 px-3 py-1 flex items-center justify-between font-semibold text-slate-900"
            >
              <span>{exp.label}</span>
              <span>{formatNum(exp.amount)}</span>
            </div>
          ))}
          <div className="rounded-xl border border-slate-500 bg-slate-100 px-3 py-1 flex items-center justify-between font-bold text-slate-900">
            <span>إجمالي</span>
            <span>{formatNum(totalDeductionsOnSupplier)}</span>
          </div>
        </div>
      </div>

      {(extraDiscounts > 0 || invoice.notes?.trim()) && (
        <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-[11px] text-slate-600 border-t border-slate-200">
          {invoice.notes?.trim() ? <div>ملاحظات: {invoice.notes}</div> : <div />}
          {extraDiscounts > 0 ? (
            <div className="tabular-nums">خصميات إضافية مضمنة في عليكم: {formatNum(extraDiscounts)}</div>
          ) : null}
        </div>
      )}
    </div>
  );
};

export const PrintableSuppliersReport: React.FC<{
  invoices: ConsignmentInvoice[];
  fromDate: string;
  toDate: string;
}> = ({ invoices, fromDate, toDate }) => {
  return (
    <div className="print-page bg-white text-slate-900 p-4 border border-slate-300 rounded-lg text-[11px] space-y-3" dir="rtl">
      <ReportLetterhead
        title="تقرير فواتير الموردين التفصيلي"
        subtitle={`للفترة من ${formatDateSlash(fromDate)} إلى ${formatDateSlash(toDate)}`}
      />
      <div className="overflow-x-auto">
        <table className="w-full border-collapse border border-slate-300 tabular-nums">
          <thead className="bg-slate-100">
            <tr>
              <th className="border border-slate-300 px-1.5 py-1">المستند</th>
              <th className="border border-slate-300 px-1.5 py-1">المورد</th>
              <th className="border border-slate-300 px-1.5 py-1">النقد</th>
              <th className="border border-slate-300 px-1.5 py-1">الآجل</th>
              <th className="border border-slate-300 px-1.5 py-1">الإجمالي</th>
              <th className="border border-slate-300 px-1.5 py-1">العمولة</th>
              <th className="border border-slate-300 px-1.5 py-1">الأكياس</th>
              <th className="border border-slate-300 px-1.5 py-1">البوابة</th>
              <th className="border border-slate-300 px-1.5 py-1">العمال</th>
              <th className="border border-slate-300 px-1.5 py-1">الحراسة</th>
              <th className="border border-slate-300 px-1.5 py-1">عليكم</th>
              <th className="border border-slate-300 px-1.5 py-1">المدفوع</th>
              <th className="border border-slate-300 px-1.5 py-1">الباقي</th>
              <th className="border border-slate-300 px-1.5 py-1">المندوب</th>
              <th className="border border-slate-300 px-1.5 py-1">التاريخ</th>
              <th className="border border-slate-300 px-1.5 py-1">الصنف</th>
            </tr>
          </thead>
          <tbody>
            {invoices.map((inv) => {
              const t = calculateInvoiceTotals(inv);
              return (
                <tr key={inv.id}>
                  <td className="border border-slate-300 px-1.5 py-1 font-mono">{inv.refNo}</td>
                  <td className="border border-slate-300 px-1.5 py-1">{inv.farmerName}</td>
                  <td className="border border-slate-300 px-1.5 py-1 text-left">{formatNum(t.cashTotal)}</td>
                  <td className="border border-slate-300 px-1.5 py-1 text-left">{formatNum(t.creditTotal)}</td>
                  <td className="border border-slate-300 px-1.5 py-1 text-left font-semibold">{formatNum(t.totalSales)}</td>
                  <td className="border border-slate-300 px-1.5 py-1 text-left">{formatNum(t.appliedCommission)}</td>
                  <td className="border border-slate-300 px-1.5 py-1 text-left">{formatNum(inv.expenses.bags)}</td>
                  <td className="border border-slate-300 px-1.5 py-1 text-left">{formatNum(inv.expenses.gate)}</td>
                  <td className="border border-slate-300 px-1.5 py-1 text-left">{formatNum(inv.expenses.worker)}</td>
                  <td className="border border-slate-300 px-1.5 py-1 text-left">{formatNum(inv.expenses.guard)}</td>
                  <td className="border border-slate-300 px-1.5 py-1 text-left">{formatNum(inv.discounts + inv.expenses.cash)}</td>
                  <td className="border border-slate-300 px-1.5 py-1 text-left">{formatNum(inv.paidAmount)}</td>
                  <td className="border border-slate-300 px-1.5 py-1 text-left font-semibold">{formatNum(t.remainingBalance)}</td>
                  <td className="border border-slate-300 px-1.5 py-1">{inv.brokerName}</td>
                  <td className="border border-slate-300 px-1.5 py-1">{formatDateSlash(inv.date)}</td>
                  <td className="border border-slate-300 px-1.5 py-1">{inv.defaultItem}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
};

export const PrintableConsignmentReceipt: React.FC<{ consignment: ConsignmentReceipt }> = ({ consignment }) => (
  <div className="print-page bg-white text-slate-900 p-6 border border-slate-300 rounded-lg text-xs space-y-4" dir="rtl">
    <ReportLetterhead
      title="سند استلام أمانة زراعية"
      subtitle={`رقم السند: ${consignment.receiptNo} · الدفعة: ${consignment.batchNo}`}
      branchName={`${consignment.branch} - ${consignment.center}`}
    />
    <div className="grid grid-cols-3 gap-3 border border-slate-300 p-3 rounded bg-slate-50">
      <div>المزارع: <strong>{consignment.farmerName}</strong></div>
      <div>التاريخ والوقت: <strong className="tabular-nums">{formatDateSlash(consignment.date)} {consignment.time}</strong></div>
      <div>الدلال: <strong>{consignment.brokerName}</strong></div>
      <div>الصنف والدرجة: <strong>{consignment.item} ({consignment.grade})</strong></div>
      <div>المخزن: <strong>{consignment.warehouse}</strong></div>
      <div>نوع العبوة: <strong>{consignment.packageType} ({consignment.unit})</strong></div>
      <div>عدد العبوات: <strong className="tabular-nums">{formatNum(consignment.packageCount)}</strong></div>
      <div>الوزن الإجمالي: <strong className="tabular-nums">{formatNum(consignment.grossWeight)} كجم</strong></div>
      <div>الوزن الصافي: <strong className="tabular-nums">{formatNum(consignment.netWeight)} كجم</strong></div>
    </div>
    {consignment.notes && (
      <div className="p-2.5 border border-slate-200 rounded">ملاحظات: {consignment.notes}</div>
    )}
    <div className="flex items-center justify-between pt-4 border-t border-slate-200">
      <div className="text-center space-y-6">
        <div className="font-semibold">موظف الاستلام</div>
        <div className="w-36 border-b border-slate-400" />
      </div>
      <AgencySealSvg className="w-16 h-16" />
      <div className="text-center space-y-6">
        <div className="font-semibold">توقيع المزارع / السائق</div>
        <div className="w-36 border-b border-slate-400" />
      </div>
    </div>
  </div>
);

export const PrintableSettlement: React.FC<{ settlement: FarmerSettlement }> = ({ settlement }) => (
  <div className="print-page bg-white text-slate-900 p-6 border border-slate-300 rounded-lg text-xs space-y-4" dir="rtl">
    <ReportLetterhead
      title="سند تسوية مستحقات مزارع"
      subtitle={`رقم التسوية: ${settlement.settlementNo} · (${settlement.mode === 'instant' ? 'تسوية فورية' : 'تسوية دورية'})`}
    />
    <div className="grid grid-cols-3 gap-3 border border-slate-300 p-3 rounded bg-slate-50 tabular-nums">
      <div>المزارع: <strong>{settlement.farmerName}</strong></div>
      <div>التاريخ: <strong>{formatDateSlash(settlement.date)}</strong></div>
      <div>الفترة: <strong>{formatDateSlash(settlement.periodFrom)} — {formatDateSlash(settlement.periodTo)}</strong></div>
    </div>
    <table className="w-full border-collapse border border-slate-300 tabular-nums">
      <tbody>
        <tr><td className="border border-slate-300 px-3 py-1.5">إجمالي المبيعات</td><td className="border border-slate-300 px-3 py-1.5 text-left font-bold">{formatNum(settlement.grossSales)}</td></tr>
        <tr><td className="border border-slate-300 px-3 py-1.5">عمولة الوكالة</td><td className="border border-slate-300 px-3 py-1.5 text-left">- {formatNum(settlement.agencyCommission)}</td></tr>
        <tr><td className="border border-slate-300 px-3 py-1.5">عمولة الدلالين</td><td className="border border-slate-300 px-3 py-1.5 text-left">- {formatNum(settlement.brokerCommission)}</td></tr>
        <tr><td className="border border-slate-300 px-3 py-1.5">المصروفات والخصميات</td><td className="border border-slate-300 px-3 py-1.5 text-left">- {formatNum(settlement.expenses + settlement.discounts)}</td></tr>
        <tr><td className="border border-slate-300 px-3 py-1.5">القروض والسلف المخصومة</td><td className="border border-slate-300 px-3 py-1.5 text-left">- {formatNum(settlement.loansDeducted + settlement.advances)}</td></tr>
        <tr><td className="border border-slate-300 px-3 py-1.5">تسديدات سابقة</td><td className="border border-slate-300 px-3 py-1.5 text-left">- {formatNum(settlement.previousPayments)}</td></tr>
        <tr><td className="border border-slate-300 px-3 py-1.5">تسويات دائنة مضافة</td><td className="border border-slate-300 px-3 py-1.5 text-left">+ {formatNum(settlement.creditAdjustments)}</td></tr>
        <tr className="bg-slate-100 font-bold"><td className="border border-slate-300 px-3 py-2">صافي المستحق للتسوية</td><td className="border border-slate-300 px-3 py-2 text-left">{formatNum(settlement.netPayable)} {settlement.currencyCode}</td></tr>
        <tr><td className="border border-slate-300 px-3 py-1.5">المبلغ المصروف فعلياً</td><td className="border border-slate-300 px-3 py-1.5 text-left">{formatNum(settlement.paidNow)}</td></tr>
        <tr className="font-bold text-teal-800"><td className="border border-slate-300 px-3 py-1.5">الرصيد المتبقي</td><td className="border border-slate-300 px-3 py-1.5 text-left">{formatNum(settlement.remainingBalance)}</td></tr>
      </tbody>
    </table>
    <div className="p-2.5 bg-slate-50 border border-slate-300 rounded font-medium">
      المبلغ المصروف كتابةً: {tafqeet(settlement.paidNow)}
    </div>
  </div>
);

// Re-export Voucher print alias if referenced from PrintableVoucher
export { PrintableCashVoucher as PrintableBatchVoucher } from './PrintableCashVoucher';
export type { Voucher };

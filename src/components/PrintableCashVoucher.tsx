import React from 'react';
import { Cashbox, Currency, Voucher } from '../types/accounting';
import { formatDateSlash, formatNum, roundMoney } from '../utils/format';
import { tafqeet } from '../utils/tafqeet';
import { AgencySealSvg, ReportLetterhead } from './PrintableVoucher';

const PARTY_TYPE_LABELS: Record<Voucher['partyType'], string> = {
  customer: 'عميل / تاجر',
  supplier: 'مزارع / مورد',
  broker: 'دلال / موظف',
  account: 'حساب عام',
};

export const PrintableCashVoucher: React.FC<{
  lines: Voucher[];
  cashboxes: Cashbox[];
  currencies: Currency[];
}> = ({ lines, cashboxes, currencies }) => {
  if (lines.length === 0) return null;
  const first = lines[0];
  const cashbox = cashboxes.find((c) => c.id === first.cashboxId);
  const defaultCur = currencies.find((c) => c.isDefault) || currencies[0];

  const totalBase = roundMoney(
    lines.reduce((sum, l) => sum + (Number(l.amount) || 0) * (Number(l.exchangeRate) || 1), 0)
  );
  const sameCurrency = lines.every((l) => l.currencyCode === first.currencyCode);
  const totalInFirstCur = roundMoney(
    lines.reduce((sum, l) => sum + (Number(l.amount) || 0), 0)
  );

  const displayTotal = sameCurrency ? totalInFirstCur : totalBase;
  const displayCurObj = sameCurrency
    ? currencies.find((c) => c.code === first.currencyCode) || defaultCur
    : defaultCur;

  return (
    <div className="print-page bg-white text-slate-900 p-6 border border-slate-300 rounded-lg text-xs space-y-4" dir="rtl">
      <ReportLetterhead
        title={first.type === 'receipt' ? 'سند قبض نقدي' : 'سند صرف نقدي'}
        subtitle={`رقم السند: ${first.voucherNo} · (${lines.length > 1 ? 'سند متعدد الأسطر' : 'سند مفرد'})`}
      />

      <div className="grid grid-cols-3 gap-3 border border-slate-300 p-3 rounded bg-slate-50">
        <div>
          <span className="text-slate-500">رقم السند: </span>
          <strong className="font-mono">{first.voucherNo}</strong>
        </div>
        <div>
          <span className="text-slate-500">التاريخ: </span>
          <strong className="tabular-nums">{formatDateSlash(first.date)}</strong>
        </div>
        <div>
          <span className="text-slate-500">الصندوق / البنك: </span>
          <strong>{cashbox?.name || first.cashboxId}</strong>
        </div>
      </div>

      <table className="w-full border-collapse border border-slate-300 tabular-nums">
        <thead className="bg-slate-100">
          <tr>
            <th className="border border-slate-300 px-2 py-1.5 text-right">#</th>
            <th className="border border-slate-300 px-2 py-1.5 text-right">نوع الجهة</th>
            <th className="border border-slate-300 px-2 py-1.5 text-right">اسم الطرف / الحساب</th>
            <th className="border border-slate-300 px-2 py-1.5 text-right">مرجع الفاتورة</th>
            <th className="border border-slate-300 px-2 py-1.5 text-right">البيان</th>
            <th className="border border-slate-300 px-2 py-1.5 text-center">العملة</th>
            <th className="border border-slate-300 px-2 py-1.5 text-left">سعر الصرف</th>
            <th className="border border-slate-300 px-2 py-1.5 text-left">المبلغ</th>
          </tr>
        </thead>
        <tbody>
          {lines.map((line, idx) => (
            <tr key={line.id}>
              <td className="border border-slate-300 px-2 py-1.5">{idx + 1}</td>
              <td className="border border-slate-300 px-2 py-1.5">{PARTY_TYPE_LABELS[line.partyType]}</td>
              <td className="border border-slate-300 px-2 py-1.5 font-medium">{line.partyName}</td>
              <td className="border border-slate-300 px-2 py-1.5 font-mono">{line.invoiceRef || '-'}</td>
              <td className="border border-slate-300 px-2 py-1.5">{line.notes || '-'}</td>
              <td className="border border-slate-300 px-2 py-1.5 text-center">{line.currencyCode}</td>
              <td className="border border-slate-300 px-2 py-1.5 text-left">{formatNum(line.exchangeRate)}</td>
              <td className="border border-slate-300 px-2 py-1.5 text-left font-bold">{formatNum(line.amount)}</td>
            </tr>
          ))}
        </tbody>
        <tfoot className="bg-slate-50 font-bold">
          <tr>
            <td colSpan={7} className="border border-slate-300 px-2 py-2 text-left">
              الإجمالي ({displayCurObj?.code || 'YER'}):
            </td>
            <td className="border border-slate-300 px-2 py-2 text-left text-sm">
              {formatNum(displayTotal)}
            </td>
          </tr>
        </tfoot>
      </table>

      <div className="p-2.5 bg-slate-50 border border-slate-300 rounded font-semibold text-slate-800">
        المبلغ كتابةً: {tafqeet(displayTotal, displayCurObj?.name || 'ريال', displayCurObj?.fractionName || 'فلس')}
      </div>

      <div className="flex items-center justify-between pt-4 border-t border-slate-200">
        <div className="text-center space-y-6">
          <div className="font-semibold">توقيع أمين الصندوق</div>
          <div className="w-36 border-b border-slate-400" />
        </div>
        <AgencySealSvg className="w-16 h-16 opacity-90" />
        <div className="text-center space-y-6">
          <div className="font-semibold">توقيع المحاسب / المعتمد</div>
          <div className="w-36 border-b border-slate-400" />
        </div>
      </div>
    </div>
  );
};

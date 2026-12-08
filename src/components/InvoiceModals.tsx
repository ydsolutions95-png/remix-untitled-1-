import React, { useMemo, useState } from 'react';
import { Printer, Search, Trash2, UserPlus, X } from 'lucide-react';
import { useErp } from '../context/ErpContext';
import { ORG_ID } from '../data/seedData';
import { saveMasterRecord } from '../services/erpService';
import {
  ConsignmentInvoice,
  CreditCustomer,
  FarmerSupplier,
} from '../types/accounting';
import {
  calculateInvoiceTotals,
  formatDateSlash,
  formatNum,
  generateId,
  getDefaultDocumentDateRange,
  isValidInternationalPhone,
  normalizeInternationalPhone,
} from '../utils/format';
import { PrintableSalesInvoice, PrintableSuppliersReport } from './PrintableVoucher';
import { SearchableSelect } from './SearchableSelect';

export const BrowseInvoicesModal: React.FC<{
  open: boolean;
  onClose: () => void;
  onSelect: (id: string) => void;
}> = ({ open, onClose, onSelect }) => {
  const { invoices } = useErp();
  const [refQuery, setRefQuery] = useState('');
  const [farmerQuery, setFarmerQuery] = useState('');
  const [itemQuery, setItemQuery] = useState('');
  const [brokerQuery, setBrokerQuery] = useState('');
  const [dateFilter, setDateFilter] = useState('');

  const filtered = useMemo(() => {
    return invoices.filter((inv) => {
      if (refQuery.trim() && !inv.refNo.toLowerCase().includes(refQuery.trim().toLowerCase())) return false;
      if (farmerQuery.trim() && !inv.farmerName.toLowerCase().includes(farmerQuery.trim().toLowerCase())) return false;
      if (itemQuery.trim() && !inv.defaultItem.toLowerCase().includes(itemQuery.trim().toLowerCase())) return false;
      if (brokerQuery.trim() && !inv.brokerName.toLowerCase().includes(brokerQuery.trim().toLowerCase())) return false;
      if (dateFilter && inv.date !== dateFilter) return false;
      return true;
    });
  }, [invoices, refQuery, farmerQuery, itemQuery, brokerQuery, dateFilter]);

  if (!open) return null;

  return (
    <div className="no-print fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
      <div className="bg-paper border border-slate-200 dark:border-[#263934] rounded-xl max-w-5xl w-full max-h-[88vh] flex flex-col">
        <div className="px-5 py-4 border-b border-slate-200 dark:border-[#263934] flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Search className="w-4 h-4 text-teal-700 dark:text-emerald-400" />
            <h3 className="text-sm font-bold text-slate-900 dark:text-[#e6ede9]">استعراض وبحث فواتير الموردين ({filtered.length})</h3>
          </div>
          <button type="button" onClick={onClose} className="text-slate-400 dark:text-[#738a82] hover:text-slate-700 dark:hover:text-[#e6ede9] cursor-pointer">
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-4 border-b border-slate-200 dark:border-[#263934] grid grid-cols-2 sm:grid-cols-5 gap-2.5 text-xs">
          <input
            type="text"
            value={refQuery}
            onChange={(e) => setRefQuery(e.target.value)}
            placeholder="رقم المرجع..."
            className="px-2.5 py-1.5 bg-paper text-slate-900 dark:text-[#e6ede9] border border-slate-200 dark:border-[#263934] rounded-lg"
          />
          <input
            type="text"
            value={farmerQuery}
            onChange={(e) => setFarmerQuery(e.target.value)}
            placeholder="اسم المورد / المزارع..."
            className="px-2.5 py-1.5 bg-paper text-slate-900 dark:text-[#e6ede9] border border-slate-200 dark:border-[#263934] rounded-lg"
          />
          <input
            type="text"
            value={itemQuery}
            onChange={(e) => setItemQuery(e.target.value)}
            placeholder="الصنف..."
            className="px-2.5 py-1.5 bg-paper text-slate-900 dark:text-[#e6ede9] border border-slate-200 dark:border-[#263934] rounded-lg"
          />
          <input
            type="text"
            value={brokerQuery}
            onChange={(e) => setBrokerQuery(e.target.value)}
            placeholder="المندوب / الدلال..."
            className="px-2.5 py-1.5 bg-paper text-slate-900 dark:text-[#e6ede9] border border-slate-200 dark:border-[#263934] rounded-lg"
          />
          <input
            type="date"
            value={dateFilter}
            onChange={(e) => setDateFilter(e.target.value)}
            className="px-2.5 py-1.5 bg-paper text-slate-900 dark:text-[#e6ede9] border border-slate-200 dark:border-[#263934] rounded-lg"
          />
        </div>

        <div className="flex-1 overflow-y-auto">
          <table className="w-full text-xs text-right tabular-nums">
            <thead className="bg-slate-50 dark:bg-[#192723] border-b border-slate-200 dark:border-[#263934] text-slate-600 dark:text-[#a8bcb4] sticky top-0">
              <tr>
                <th className="px-3 py-2.5">المرجع</th>
                <th className="px-3 py-2.5">التاريخ</th>
                <th className="px-3 py-2.5">المورد / المزارع</th>
                <th className="px-3 py-2.5">الصنف</th>
                <th className="px-3 py-2.5 text-left">العدد</th>
                <th className="px-3 py-2.5 text-left">الإجمالي</th>
                <th className="px-3 py-2.5 text-left">الصافي</th>
                <th className="px-3 py-2.5">الحالة</th>
                <th className="px-3 py-2.5 text-left">إجراء</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-[#22342f]">
              {filtered.map((inv) => {
                const t = calculateInvoiceTotals(inv);
                return (
                  <tr key={inv.id} className="hover:bg-slate-50 dark:hover:bg-[#192723]">
                    <td className="px-3 py-2 font-mono font-semibold text-slate-900 dark:text-[#e6ede9]">{inv.refNo}</td>
                    <td className="px-3 py-2 text-slate-600 dark:text-[#a8bcb4]">{formatDateSlash(inv.date)}</td>
                    <td className="px-3 py-2 font-medium text-slate-900 dark:text-[#e6ede9]">{inv.farmerName}</td>
                    <td className="px-3 py-2 text-slate-700 dark:text-[#c7d5cf]">{inv.defaultItem}</td>
                    <td className="px-3 py-2 text-left text-slate-700 dark:text-[#c7d5cf]">{formatNum(t.totalQty)}</td>
                    <td className="px-3 py-2 text-left font-semibold text-slate-900 dark:text-[#e6ede9]">{formatNum(t.totalSales)}</td>
                    <td className="px-3 py-2 text-left font-semibold text-teal-700 dark:text-emerald-400">{formatNum(t.netPayable)}</td>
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
                          onSelect(inv.id);
                          onClose();
                        }}
                        className="px-2.5 py-1 bg-teal-700 text-white rounded hover:bg-teal-800 cursor-pointer"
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
    </div>
  );
};

export const QuickAddPartyModal: React.FC<{
  mode: 'supplier' | 'customer' | null;
  onClose: () => void;
  onCreatedSupplier?: (s: FarmerSupplier) => void;
  onCreatedCustomer?: (c: CreditCustomer) => void;
}> = ({ mode, onClose, onCreatedSupplier, onCreatedCustomer }) => {
  const {
    supplierGroups,
    customerGroups,
    farmers,
    customers,
    systemSettings,
    userProfile,
    activeOrgId,
    saveWithOfflineFallback,
    notify,
  } = useErp();

  const [name, setName] = useState('');
  const [groupId, setGroupId] = useState('');
  const [code, setCode] = useState('');
  const [phone, setPhone] = useState('');
  const [region, setRegion] = useState('');
  const [openingBalance, setOpeningBalance] = useState(0);
  const [isAlsoCustomer, setIsAlsoCustomer] = useState(false);
  const [isSubjectToFees, setIsSubjectToFees] = useState(false);
  const [feeAmount, setFeeAmount] = useState('');
  const [commissionRate, setCommissionRate] = useState('');
  const [enableSms, setEnableSms] = useState(false);
  const [enableWhatsapp, setEnableWhatsapp] = useState(false);
  const [saving, setSaving] = useState(false);

  if (!mode) return null;

  const isSupplier = mode === 'supplier';
  const defaultGroup = isSupplier ? supplierGroups[0]?.id || '' : customerGroups[0]?.id || '';
  const defaultCode = isSupplier
    ? `2101-00${farmers.length + 1}`
    : `1102-00${customers.length + 1}`;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    const normalizedPhone = normalizeInternationalPhone(phone);
    if (enableSms || enableWhatsapp) {
      if (!normalizedPhone) {
        notify('error', 'رقم الهاتف إجباري عند تفعيل رسائل SMS أو واتس آب.');
        return;
      }
      if (!isValidInternationalPhone(normalizedPhone)) {
        notify('error', 'يجب إدخال رقم الهاتف بالصيغة الدولية الصحيحة (مثال: +967770000000).');
        return;
      }
    }
    const parsedCommission = commissionRate.trim() !== '' ? Number(commissionRate) : null;
    if (isSupplier && parsedCommission !== null && (Number.isNaN(parsedCommission) || parsedCommission < 0 || parsedCommission > 100)) {
      notify('error', 'نسبة العمولة يجب أن تكون بين 0 و 100.');
      return;
    }

    setSaving(true);
    try {
      if (isSupplier) {
        const rec: FarmerSupplier = {
          id: generateId('frm'),
          code: code.trim() || defaultCode,
          externalRef: '',
          name: name.trim(),
          phone: normalizedPhone,
          region: region.trim() || 'ذمار',
          groupId: groupId || defaultGroup,
          openingBalance: Number(openingBalance) || 0,
          commissionRate: parsedCommission,
          enableSms,
          enableWhatsapp,
          isAlsoCustomer,
          isSubjectToFees: isAlsoCustomer ? isSubjectToFees : false,
          feeAmount: isAlsoCustomer && feeAmount.trim() !== '' ? Number(feeAmount) : null,
          orgId: activeOrgId,
          createdBy: userProfile?.uid || '',
        };
        const { savedOffline } = await saveWithOfflineFallback({
          onlineAction: () => saveMasterRecord('farmers', rec, true),
          offlineDraft: {
            idempotencyKey: `mst_farmers_${rec.id}`,
            orgId: activeOrgId,
            entityType: 'master',
            collectionName: 'farmers',
            title: `مزارع: ${rec.name}`,
            payload: rec,
            isNew: true,
            createdAt: new Date().toISOString(),
            syncStatus: 'pending',
          },
        });
        notify(
          savedOffline ? 'info' : 'success',
          savedOffline
            ? `تم حفظ المزارع ${rec.name} محلياً وربطه بالفاتورة للمزامنة عند الاتصال.`
            : `تمت إضافة المزارع ${rec.name} وربطه بالفاتورة`
        );
        onCreatedSupplier?.(rec);
      } else {
        const grp = customerGroups.find((g) => g.id === (groupId || defaultGroup));
        const rec: CreditCustomer = {
          id: generateId('cus'),
          code: code.trim() || defaultCode,
          name: name.trim(),
          phone: normalizedPhone,
          groupId: groupId || defaultGroup,
          creditLimit: grp?.defaultCreditLimit || 1000000,
          openingBalance: Number(openingBalance) || 0,
          enableSms,
          enableWhatsapp,
          isSubjectToFees,
          feeAmount: feeAmount.trim() !== '' ? Number(feeAmount) : null,
          orgId: activeOrgId,
          createdBy: userProfile?.uid || '',
        };
        const { savedOffline } = await saveWithOfflineFallback({
          onlineAction: () => saveMasterRecord('customers', rec, true),
          offlineDraft: {
            idempotencyKey: `mst_customers_${rec.id}`,
            orgId: activeOrgId,
            entityType: 'master',
            collectionName: 'customers',
            title: `عميل: ${rec.name}`,
            payload: rec,
            isNew: true,
            createdAt: new Date().toISOString(),
            syncStatus: 'pending',
          },
        });
        notify(
          savedOffline ? 'info' : 'success',
          savedOffline
            ? `تم حفظ العميل ${rec.name} محلياً وإعادته للفاتورة للمزامنة عند الاتصال.`
            : `تمت إضافة العميل ${rec.name} وإعادته للفاتورة`
        );
        onCreatedCustomer?.(rec);
      }
      setName('');
      setCode('');
      setPhone('');
      setRegion('');
      setOpeningBalance(0);
      setIsAlsoCustomer(false);
      setIsSubjectToFees(false);
      setFeeAmount('');
      setCommissionRate('');
      setEnableSms(false);
      setEnableWhatsapp(false);
      onClose();
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'تعذر حفظ بيانات الطرف');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="no-print fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-4">
      <form onSubmit={handleSubmit} className="bg-paper border border-slate-200 dark:border-[#263934] rounded-xl max-w-md w-full p-5 space-y-4 text-xs">
        <div className="flex items-center justify-between border-b border-slate-200 dark:border-[#263934] pb-3">
          <div className="flex items-center gap-2">
            <UserPlus className="w-4 h-4 text-teal-700 dark:text-emerald-400" />
            <h3 className="text-sm font-bold text-slate-900 dark:text-[#e6ede9]">
              {isSupplier ? 'إضافة مزارع / مورد سريع' : 'إضافة عميل آجل سريع'}
            </h3>
          </div>
          <button type="button" onClick={onClose} className="text-slate-400 dark:text-[#738a82] hover:text-slate-700 dark:hover:text-[#e6ede9] cursor-pointer">
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="space-y-3">
          <div>
            <label className="block text-slate-600 dark:text-[#a8bcb4] mb-1">الاسم الكامل</label>
            <input
              type="text"
              required
              autoFocus
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="w-full px-3 py-2 bg-paper text-slate-900 dark:text-[#e6ede9] border border-slate-200 dark:border-[#263934] rounded-lg"
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-slate-600 dark:text-[#a8bcb4] mb-1">المجموعة</label>
              <SearchableSelect
                value={groupId || defaultGroup}
                onChange={setGroupId}
                options={(isSupplier ? supplierGroups : customerGroups).map((g) => ({
                  value: g.id,
                  label: g.name,
                }))}
              />
            </div>
            <div>
              <label className="block text-slate-600 dark:text-[#a8bcb4] mb-1">رقم الحساب</label>
              <input
                type="text"
                value={code || defaultCode}
                onChange={(e) => setCode(e.target.value)}
                className="w-full px-3 py-2 bg-paper text-slate-900 dark:text-[#e6ede9] border border-slate-200 dark:border-[#263934] rounded-lg font-mono"
              />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-slate-600 dark:text-[#a8bcb4] mb-1">
                رقم الهاتف {(enableSms || enableWhatsapp) ? <span className="text-rose-600">* (دولي)</span> : ''}
              </label>
              <input
                type="text"
                dir="ltr"
                required={enableSms || enableWhatsapp}
                placeholder="+967770000000"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                className="w-full px-3 py-2 bg-paper text-slate-900 dark:text-[#e6ede9] border border-slate-200 dark:border-[#263934] rounded-lg font-mono text-left"
              />
            </div>
            <div>
              <label className="block text-slate-600 dark:text-[#a8bcb4] mb-1">الرصيد الافتتاحي</label>
              <input
                type="number"
                value={openingBalance}
                onChange={(e) => setOpeningBalance(Number(e.target.value))}
                className="w-full px-3 py-2 bg-paper text-slate-900 dark:text-[#e6ede9] border border-slate-200 dark:border-[#263934] rounded-lg tabular-nums"
              />
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-4 px-2.5 py-2 rounded-lg bg-slate-50/70 dark:bg-[#192723]/60 border border-slate-200 dark:border-[#263934]">
            <label className="inline-flex items-center gap-2 text-slate-800 dark:text-[#e6ede9] cursor-pointer">
              <input
                type="checkbox"
                checked={enableSms}
                onChange={(e) => setEnableSms(e.target.checked)}
                className="rounded text-teal-700"
              />
              <span>تفعيل رسائل SMS</span>
            </label>
            <label className="inline-flex items-center gap-2 text-slate-800 dark:text-[#e6ede9] cursor-pointer">
              <input
                type="checkbox"
                checked={enableWhatsapp}
                onChange={(e) => setEnableWhatsapp(e.target.checked)}
                className="rounded text-teal-700"
              />
              <span>تفعيل واتس آب</span>
            </label>
          </div>
          {isSupplier && (
            <>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-slate-600 dark:text-[#a8bcb4] mb-1">المنطقة / المصدر</label>
                  <input
                    type="text"
                    value={region}
                    onChange={(e) => setRegion(e.target.value)}
                    placeholder="مثال: قاع جهران - ذمار"
                    className="w-full px-3 py-2 bg-paper text-slate-900 dark:text-[#e6ede9] border border-slate-200 dark:border-[#263934] rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-slate-600 dark:text-[#a8bcb4] mb-1">نسبة العمولة %</label>
                  <input
                    type="number"
                    min={0}
                    max={100}
                    step="0.5"
                    placeholder="حسب المجموعة"
                    value={commissionRate}
                    onChange={(e) => setCommissionRate(e.target.value)}
                    className="w-full px-3 py-2 bg-paper text-slate-900 dark:text-[#e6ede9] border border-slate-200 dark:border-[#263934] rounded-lg tabular-nums"
                  />
                </div>
              </div>
              <label className="inline-flex items-center gap-2 text-slate-800 dark:text-[#e6ede9] cursor-pointer">
                <input
                  type="checkbox"
                  checked={isAlsoCustomer}
                  onChange={(e) => setIsAlsoCustomer(e.target.checked)}
                  className="rounded text-teal-700"
                />
                <span>مورد عميل</span>
              </label>
            </>
          )}
          {(!isSupplier || isAlsoCustomer) && (
            <div className="grid grid-cols-2 gap-3 p-2.5 rounded-lg bg-slate-50/70 dark:bg-[#192723]/60 border border-slate-200 dark:border-[#263934]">
              <div className="flex items-center">
                <label className="inline-flex items-center gap-2 text-slate-800 dark:text-[#e6ede9] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={isSubjectToFees}
                    onChange={(e) => setIsSubjectToFees(e.target.checked)}
                    className="rounded text-teal-700"
                  />
                  <span>خاضع للرسوم</span>
                </label>
              </div>
              <div>
                <label className="block text-slate-600 dark:text-[#a8bcb4] mb-1">مبلغ الرسوم</label>
                <input
                  type="number"
                  min={0}
                  step="any"
                  value={feeAmount}
                  placeholder={`افتراضي (${formatNum(systemSettings.defaultInvoiceFee)})`}
                  onChange={(e) => setFeeAmount(e.target.value)}
                  className="w-full px-2.5 py-1.5 bg-paper text-slate-900 dark:text-[#e6ede9] border border-slate-200 dark:border-[#263934] rounded-lg tabular-nums"
                />
              </div>
            </div>
          )}
        </div>

        <div className="flex justify-end gap-2 pt-3 border-t border-slate-200 dark:border-[#263934]">
          <button type="button" onClick={onClose} className="px-3 py-2 border border-slate-200 dark:border-[#263934] text-slate-700 dark:text-[#c7d5cf] rounded-lg hover:bg-slate-50 dark:hover:bg-[#192723] cursor-pointer">
            إلغاء
          </button>
          <button
            type="submit"
            disabled={saving}
            className="px-4 py-2 font-semibold bg-teal-700 text-white rounded-lg hover:bg-teal-800 cursor-pointer"
          >
            {saving ? 'جارٍ الحفظ...' : 'حفظ وربط بالفاتورة'}
          </button>
        </div>
      </form>
    </div>
  );
};

export const PrintModal: React.FC<{
  open: boolean;
  onClose: () => void;
  invoice: ConsignmentInvoice;
}> = ({ open, onClose, invoice }) => {
  const { invoices, currencies, activeCompany, systemSettings } = useErp();
  const defaultRange = useMemo(() => getDefaultDocumentDateRange(systemSettings), [systemSettings]);
  const [printMode, setPrintMode] = useState<'invoice' | 'report'>('invoice');
  const [fromDate, setFromDate] = useState(defaultRange.fromDate);
  const [toDate, setToDate] = useState(defaultRange.toDate);

  const cur = currencies.find((c) => c.code === invoice.currencyCode);
  const reportInvoices = useMemo(
    () => invoices.filter((i) => (!fromDate || i.date >= fromDate) && (!toDate || i.date <= toDate)),
    [invoices, fromDate, toDate]
  );

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4 overflow-y-auto print:static print:bg-white print:p-0 print:block print:overflow-visible">
      <div className="bg-paper border border-slate-200 dark:border-[#263934] rounded-xl max-w-5xl w-full p-5 space-y-4 max-h-[92vh] overflow-y-auto print:border-0 print:rounded-none print:max-w-none print:max-h-none print:overflow-visible print:p-0 print:bg-white">
        <div className="no-print flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 dark:border-[#263934] pb-3">
          <div className="flex items-center gap-3">
            <Printer className="w-4 h-4 text-teal-700 dark:text-emerald-400" />
            <span className="text-sm font-bold text-slate-900 dark:text-[#e6ede9]">إعداد ومعاينة الطباعة</span>
            <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-[#192723] rounded-lg text-xs">
              <button
                type="button"
                onClick={() => setPrintMode('invoice')}
                className={`px-3 py-1 rounded-md cursor-pointer ${printMode === 'invoice' ? 'bg-paper text-slate-900 dark:text-[#e6ede9] font-semibold shadow-sm' : 'text-slate-600 dark:text-[#a8bcb4]'}`}
              >
                الفاتورة الحالية
              </button>
              <button
                type="button"
                onClick={() => setPrintMode('report')}
                className={`px-3 py-1 rounded-md cursor-pointer ${printMode === 'report' ? 'bg-paper text-slate-900 dark:text-[#e6ede9] font-semibold shadow-sm' : 'text-slate-600 dark:text-[#a8bcb4]'}`}
              >
                تقرير الموردين التفصيلي
              </button>
            </div>
          </div>

          {printMode === 'report' && (
            <div className="flex items-center gap-2 text-xs text-slate-700 dark:text-[#c7d5cf]">
              <span>من:</span>
              <input type="date" value={fromDate} onChange={(e) => setFromDate(e.target.value)} className="px-2 py-1 bg-paper border border-slate-200 dark:border-[#263934] rounded" />
              <span>إلى:</span>
              <input type="date" value={toDate} onChange={(e) => setToDate(e.target.value)} className="px-2 py-1 bg-paper border border-slate-200 dark:border-[#263934] rounded" />
            </div>
          )}

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => window.print()}
              className="px-4 py-1.5 text-xs font-semibold bg-teal-700 text-white rounded-lg hover:bg-teal-800 cursor-pointer"
            >
              تنفيذ الطباعة
            </button>
            <button
              type="button"
              onClick={onClose}
              className="px-3 py-1.5 text-xs border border-slate-200 dark:border-[#263934] text-slate-700 dark:text-[#c7d5cf] rounded-lg hover:bg-slate-50 dark:hover:bg-[#192723] cursor-pointer"
            >
              إغلاق
            </button>
          </div>
        </div>

        <div className="bg-white text-slate-900 rounded-lg p-3 overflow-x-auto print:p-0 print:rounded-none print:overflow-visible">
          {printMode === 'invoice' ? (
            <PrintableSalesInvoice
              invoice={invoice}
              currencyName={cur?.name || 'ريال'}
              fractionName={cur?.fractionName || 'فلس'}
              companyName={activeCompany?.name || 'وكالة أمانات المزارعين'}
              companySubtitle={activeCompany?.address || 'لتسويق المنتجات الزراعية'}
              companyPhone={activeCompany?.phone}
              expenseRules={systemSettings.invoiceExpenseRules}
            />
          ) : (
            <PrintableSuppliersReport invoices={reportInvoices} fromDate={fromDate} toDate={toDate} />
          )}
        </div>
      </div>
    </div>
  );
};

export const DeleteConfirmModal: React.FC<{
  invoice: ConsignmentInvoice | null;
  onClose: () => void;
  onConfirm: (reason: string) => Promise<void>;
}> = ({ invoice, onClose, onConfirm }) => {
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);

  if (!invoice) return null;

  return (
    <div className="no-print fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-4">
      <div className="bg-paper border border-slate-200 dark:border-[#263934] rounded-xl max-w-md w-full p-5 space-y-4 text-xs">
        <div className="flex items-center gap-2 text-rose-700 dark:text-rose-400">
          <Trash2 className="w-4 h-4" />
          <h3 className="text-sm font-bold">تأكيد الحذف المنطقي للفاتورة #{invoice.refNo}</h3>
        </div>
        {invoice.isPosted ? (
          <p className="text-rose-700 dark:text-rose-300 bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800/60 p-3 rounded-lg">
            هذه الفاتورة مرحلة محاسبياً! لا يمكن حذفها مباشرة؛ يجب إلغاء الترحيل أو عمل عكس محاسبي أولاً.
          </p>
        ) : (
          <>
            <p className="text-slate-600 dark:text-[#a8bcb4]">
              سيتم نقل الفاتورة إلى سلة المحذوفات مع الاحتفاظ بها في سجل التدقيق وإمكانية استرجاعها لاحقاً.
            </p>
            <div>
              <label className="block text-slate-600 dark:text-[#a8bcb4] mb-1">سبب الحذف (إلزامي)</label>
              <input
                type="text"
                autoFocus
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                placeholder="اكتب سبب الحذف..."
                className="w-full px-3 py-2 bg-paper text-slate-900 dark:text-[#e6ede9] border border-slate-200 dark:border-[#263934] rounded-lg"
              />
            </div>
          </>
        )}

        <div className="flex justify-end gap-2 pt-2">
          <button type="button" onClick={onClose} className="px-3 py-1.5 border border-slate-200 dark:border-[#263934] text-slate-700 dark:text-[#c7d5cf] rounded-lg cursor-pointer">
            إغلاق
          </button>
          {!invoice.isPosted && (
            <button
              type="button"
              disabled={!reason.trim() || busy}
              onClick={async () => {
                setBusy(true);
                try {
                  await onConfirm(reason.trim());
                  setReason('');
                  onClose();
                } finally {
                  setBusy(false);
                }
              }}
              className="px-4 py-1.5 font-semibold bg-rose-700 text-white rounded-lg disabled:opacity-50 cursor-pointer"
            >
              {busy ? 'جارٍ الحذف...' : 'نقل إلى سلة المحذوفات'}
            </button>
          )}
        </div>
      </div>
    </div>
  );
};

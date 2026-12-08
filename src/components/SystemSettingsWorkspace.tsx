import React, { useEffect, useMemo, useState } from 'react';
import { Building2, Calculator, Check, Package, RotateCcw, Save, Settings, Sprout } from 'lucide-react';
import { useErp } from '../context/ErpContext';
import { saveCompanySettings } from '../services/erpService';
import { SystemSettings } from '../types/accounting';
import { DEFAULT_SYSTEM_SETTINGS, formatNum, normalizeInvoiceExpenseRules } from '../utils/format';
import { SearchableSelect } from './SearchableSelect';

type SettingsTab = 'general' | 'consignment' | 'commercial';

export const SystemSettingsWorkspace: React.FC = () => {
  const {
    activeCompany,
    activeOrgId,
    chartAccounts,
    systemSettings,
    saveWithOfflineFallback,
    setActiveTab,
    can,
    notify,
  } = useErp();

  const [settingsTab, setSettingsTab] = useState<SettingsTab>('general');
  const [form, setForm] = useState<SystemSettings>(systemSettings);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    setForm(systemSettings);
  }, [systemSettings]);

  const canManage = can('manage');

  const leafAccountOptions = useMemo(() => {
    const leaf = chartAccounts.filter((a) => !a.isGroup && !a.deletedAt);
    return [
      { value: '', label: '— غير محدد (افتراضي النظام) —' },
      ...leaf.map((a) => ({
        value: a.id,
        label: `${a.code} — ${a.name}`,
        subLabel: a.category,
        keywords: `${a.code} ${a.name}`,
      })),
    ];
  }, [chartAccounts]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canManage) return;
    const feeValue = Number(form.defaultInvoiceFee);
    if (!Number.isFinite(feeValue) || feeValue < 0) {
      notify('error', 'مبلغ الرسوم الافتراضي يجب أن يكون رقماً غير سالب.');
      return;
    }

    const fromDate = (form.defaultDocumentFromDate || '').trim();
    const toDate = (form.defaultDocumentToDate || '').trim();
    if (fromDate && toDate && fromDate > toDate) {
      notify('error', 'تاريخ بداية الفترة الافتراضية يجب أن يكون قبل أو يساوي تاريخ النهاية.');
      return;
    }

    const cleanSettings: SystemSettings = {
      enableInvoiceFees: Boolean(form.enableInvoiceFees),
      allowEditInvoiceFees: Boolean(form.allowEditInvoiceFees),
      defaultInvoiceFee: feeValue,
      showInvoiceLineDate: Boolean(form.showInvoiceLineDate),
      postWithdrawalsAsLumpSum: Boolean(form.postWithdrawalsAsLumpSum),
      showCollectorsInCashboxes: Boolean(form.showCollectorsInCashboxes),
      enterKeyNavigation: Boolean(form.enterKeyNavigation),
      autoPostEntries: Boolean(form.autoPostEntries),
      mainCashboxAccountId: (form.mainCashboxAccountId || '').trim(),
      cashShortageAccountId: (form.cashShortageAccountId || '').trim(),
      cashSurplusAccountId: (form.cashSurplusAccountId || '').trim(),
      invoiceExpenseRules: normalizeInvoiceExpenseRules(form.invoiceExpenseRules),
      backupSchedule: form.backupSchedule || systemSettings.backupSchedule,
      defaultDocumentFromDate: fromDate,
      defaultDocumentToDate: toDate,
      defaultInventoryValuationMethod: form.defaultInventoryValuationMethod || 'moving_avg',
      allowNegativeCommercialStock: Boolean(form.allowNegativeCommercialStock),
      autoReserveOnSalesOrder: form.autoReserveOnSalesOrder !== false,
      requireGrnBeforePurchaseInvoice: Boolean(form.requireGrnBeforePurchaseInvoice),
      enableCommercialLineDiscount: form.enableCommercialLineDiscount !== false,
      enableCommercialLineTax: form.enableCommercialLineTax !== false,
      defaultCommercialInventoryAccountId: (form.defaultCommercialInventoryAccountId || 'acc_1106').trim(),
      defaultCommercialApAccountId: (form.defaultCommercialApAccountId || 'acc_2103').trim(),
      defaultGrniAccountId: (form.defaultGrniAccountId || 'acc_2104').trim(),
      defaultCommercialSalesAccountId: (form.defaultCommercialSalesAccountId || 'acc_4103').trim(),
      defaultSalesReturnAccountId: (form.defaultSalesReturnAccountId || 'acc_4104').trim(),
      defaultCogsAccountId: (form.defaultCogsAccountId || 'acc_5103').trim(),
      defaultInventoryVarianceAccountId: (form.defaultInventoryVarianceAccountId || 'acc_5104').trim(),
    };

    setSaving(true);
    try {
      const { savedOffline } = await saveWithOfflineFallback({
        onlineAction: () => saveCompanySettings(cleanSettings, activeOrgId),
        offlineDraft: {
          idempotencyKey: `cmp_settings_${activeOrgId}`,
          orgId: activeOrgId,
          entityType: 'company_settings',
          title: `إعدادات النظام (${activeCompany?.name || activeOrgId})`,
          payload: cleanSettings,
          isNew: false,
          createdAt: new Date().toISOString(),
          syncStatus: 'pending',
        },
      });
      notify(
        savedOffline ? 'info' : 'success',
        savedOffline
          ? 'تم حفظ إعدادات النظام محلياً للمزامنة عند الاتصال.'
          : 'تم حفظ إعدادات النظام بنجاح.'
      );
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'تعذر حفظ إعدادات النظام');
    } finally {
      setSaving(false);
    }
  };

  const handleResetDefaults = () => {
    setForm({
      ...DEFAULT_SYSTEM_SETTINGS,
      invoiceExpenseRules: normalizeInvoiceExpenseRules(form.invoiceExpenseRules),
      backupSchedule: form.backupSchedule || DEFAULT_SYSTEM_SETTINGS.backupSchedule,
    });
  };

  return (
    <div className="max-w-4xl space-y-5">
      <div className="bg-paper border border-slate-200 dark:border-[#263934] rounded-xl p-5 flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-lg bg-teal-50 dark:bg-emerald-950/50 border border-teal-200 dark:border-emerald-800/60 flex items-center justify-center text-teal-700 dark:text-emerald-400">
            <Settings className="w-5 h-5" />
          </div>
          <div>
            <h2 className="text-base font-bold text-slate-900 dark:text-[#e6ede9]">إعدادات النظام</h2>
            <p className="text-xs text-slate-500 dark:text-[#8fa59d] mt-0.5">
              الشركة النشطة: <strong className="text-slate-700 dark:text-[#c7d5cf]">{activeCompany?.name || activeOrgId}</strong>
            </p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setActiveTab('invoice-expenses')}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg border border-teal-200 dark:border-emerald-800/60 bg-teal-50 dark:bg-emerald-950/40 text-teal-800 dark:text-emerald-300 hover:bg-teal-100 cursor-pointer whitespace-nowrap shrink-0"
          >
            <Calculator className="w-3.5 h-3.5" />
            شاشة مصروفات الفاتورة
          </button>
          {!canManage && (
            <span className="px-3 py-1 text-xs rounded-lg bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/50 text-amber-800 dark:text-amber-300">
              وضع العرض فقط
            </span>
          )}
        </div>
      </div>

      {/* 3 Settings Category Tabs */}
      <div className="bg-paper border border-slate-200 dark:border-[#263934] rounded-xl p-1.5 flex flex-wrap items-center gap-1.5">
        <button
          type="button"
          onClick={() => setSettingsTab('general')}
          className={`flex-1 min-w-[140px] inline-flex items-center justify-center gap-2 px-4 py-2 text-xs font-semibold rounded-lg cursor-pointer whitespace-nowrap ${
            settingsTab === 'general'
              ? 'bg-teal-700 text-white shadow-xs'
              : 'text-slate-600 dark:text-[#a8bcb4] hover:bg-slate-50 dark:hover:bg-[#192723]'
          }`}
        >
          <Building2 className="w-4 h-4" />
          إعدادات عامة
        </button>
        <button
          type="button"
          onClick={() => setSettingsTab('consignment')}
          className={`flex-1 min-w-[140px] inline-flex items-center justify-center gap-2 px-4 py-2 text-xs font-semibold rounded-lg cursor-pointer whitespace-nowrap ${
            settingsTab === 'consignment'
              ? 'bg-teal-700 text-white shadow-xs'
              : 'text-slate-600 dark:text-[#a8bcb4] hover:bg-slate-50 dark:hover:bg-[#192723]'
          }`}
        >
          <Sprout className="w-4 h-4" />
          نظام الأمانات
        </button>
        <button
          type="button"
          onClick={() => setSettingsTab('commercial')}
          className={`flex-1 min-w-[140px] inline-flex items-center justify-center gap-2 px-4 py-2 text-xs font-semibold rounded-lg cursor-pointer whitespace-nowrap ${
            settingsTab === 'commercial'
              ? 'bg-teal-700 text-white shadow-xs'
              : 'text-slate-600 dark:text-[#a8bcb4] hover:bg-slate-50 dark:hover:bg-[#192723]'
          }`}
        >
          <Package className="w-4 h-4" />
          النظام التجاري
        </button>
      </div>

      <form
        onSubmit={handleSave}
        className="bg-paper border border-slate-200 dark:border-[#263934] rounded-xl p-6 space-y-6"
      >
        {settingsTab === 'general' && (
          <>
            <div className="space-y-4">
              <h3 className="text-sm font-bold text-slate-800 dark:text-[#e6ede9] border-b border-slate-100 dark:border-[#22342f] pb-2">
                إعدادات الترحيل والتنقل والفترة الافتراضية
              </h3>

              <label className="flex items-start gap-3 p-3.5 rounded-lg border border-slate-200 dark:border-[#263934] bg-slate-50/70 dark:bg-[#192723]/60 cursor-pointer">
                <input
                  type="checkbox"
                  disabled={!canManage}
                  checked={form.autoPostEntries}
                  onChange={(e) => setForm({ ...form, autoPostEntries: e.target.checked })}
                  className="mt-0.5 rounded text-teal-700 focus:ring-teal-500"
                />
                <div className="space-y-1">
                  <div className="text-sm font-semibold text-slate-900 dark:text-[#e6ede9]">
                    الترحيل التلقائي للقيود المحاسبية عند الحفظ
                  </div>
                  <p className="text-xs text-slate-500 dark:text-[#8fa59d]">
                    عند تفعيل هذا الخيار يتم ترحيل القيود المحاسبية وحركات المخزون تلقائياً فور حفظ الفواتير والسندات والأمانات والقروض والقيود (للمستخدمين المخولين بالترحيل).
                  </p>
                </div>
              </label>

              <label className="flex items-start gap-3 p-3.5 rounded-lg border border-slate-200 dark:border-[#263934] bg-slate-50/70 dark:bg-[#192723]/60 cursor-pointer">
                <input
                  type="checkbox"
                  disabled={!canManage}
                  checked={form.enterKeyNavigation}
                  onChange={(e) => setForm({ ...form, enterKeyNavigation: e.target.checked })}
                  className="mt-0.5 rounded text-teal-700 focus:ring-teal-500"
                />
                <div className="space-y-1">
                  <div className="text-sm font-semibold text-slate-900 dark:text-[#e6ede9]">
                    استخدام زر Enter للانتقال بين أدوات التحكم
                  </div>
                  <p className="text-xs text-slate-500 dark:text-[#8fa59d]">
                    عند تفعيل هذا الخيار ينتقل المؤشر تلقائياً من عنصر تحكم إلى آخر داخل جميع الشاشات والنوافذ بالضغط على زر Enter.
                  </p>
                </div>
              </label>

              <div className="p-4 rounded-lg border border-slate-200 dark:border-[#263934] space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="text-sm font-semibold text-slate-900 dark:text-[#e6ede9]">
                      الفترة الافتراضية لعرض المستندات والتقارير
                    </div>
                    <p className="text-xs text-slate-500 dark:text-[#8fa59d] mt-0.5">
                      تُستخدم تلقائياً لتعبئة فلاتر «من تاريخ» و«إلى تاريخ» عند فتح شاشات الفواتير والسندات والقيود والتقارير. اتركها فارغة لاستخدام تاريخ بداية الشهر وحتى اليوم.
                    </p>
                  </div>
                  {canManage && (form.defaultDocumentFromDate || form.defaultDocumentToDate) && (
                    <button
                      type="button"
                      onClick={() =>
                        setForm({ ...form, defaultDocumentFromDate: '', defaultDocumentToDate: '' })
                      }
                      className="px-2.5 py-1 text-xs font-medium border border-slate-300 dark:border-[#324942] rounded-md text-slate-700 dark:text-[#c7d5cf] hover:bg-slate-50 dark:hover:bg-[#192723] cursor-pointer whitespace-nowrap"
                    >
                      مسح الفترة
                    </button>
                  )}
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 dark:text-[#c7d5cf] mb-1">
                      من تاريخ افتراضي
                    </label>
                    <input
                      type="date"
                      disabled={!canManage}
                      value={form.defaultDocumentFromDate || ''}
                      onChange={(e) =>
                        setForm({ ...form, defaultDocumentFromDate: e.target.value })
                      }
                      className="w-full px-3 py-2 bg-paper border border-slate-300 dark:border-[#324942] text-slate-900 dark:text-[#e6ede9] rounded-lg text-xs tabular-nums"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 dark:text-[#c7d5cf] mb-1">
                      إلى تاريخ افتراضي
                    </label>
                    <input
                      type="date"
                      disabled={!canManage}
                      value={form.defaultDocumentToDate || ''}
                      onChange={(e) =>
                        setForm({ ...form, defaultDocumentToDate: e.target.value })
                      }
                      className="w-full px-3 py-2 bg-paper border border-slate-300 dark:border-[#324942] text-slate-900 dark:text-[#e6ede9] rounded-lg text-xs tabular-nums"
                    />
                  </div>
                </div>
              </div>
            </div>

            <div className="space-y-4">
              <h3 className="text-sm font-bold text-slate-800 dark:text-[#e6ede9] border-b border-slate-100 dark:border-[#22342f] pb-2">
                ربط حسابات الصندوق وفروقات النقدية
              </h3>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-[#c7d5cf] mb-1">
                    حساب الصندوق الرئيسي
                  </label>
                  <SearchableSelect
                    disabled={!canManage}
                    value={form.mainCashboxAccountId}
                    onChange={(val) => setForm({ ...form, mainCashboxAccountId: val })}
                    options={leafAccountOptions}
                    placeholder="اختر حساب الصندوق الرئيسي..."
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-[#c7d5cf] mb-1">
                    حساب عجز النقدية
                  </label>
                  <SearchableSelect
                    disabled={!canManage}
                    value={form.cashShortageAccountId}
                    onChange={(val) => setForm({ ...form, cashShortageAccountId: val })}
                    options={leafAccountOptions}
                    placeholder="اختر حساب عجز النقدية..."
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-[#c7d5cf] mb-1">
                    حساب فائض النقدية
                  </label>
                  <SearchableSelect
                    disabled={!canManage}
                    value={form.cashSurplusAccountId}
                    onChange={(val) => setForm({ ...form, cashSurplusAccountId: val })}
                    options={leafAccountOptions}
                    placeholder="اختر حساب فائض النقدية..."
                  />
                </div>
              </div>
            </div>
          </>
        )}

        {settingsTab === 'consignment' && (
          <>
            <div className="space-y-4">
              <h3 className="text-sm font-bold text-slate-800 dark:text-[#e6ede9] border-b border-slate-100 dark:border-[#22342f] pb-2">
                إعدادات الرسوم في فواتير الأمانات والمبيعات الزراعية
              </h3>

              <label className="flex items-start gap-3 p-3.5 rounded-lg border border-slate-200 dark:border-[#263934] bg-slate-50/70 dark:bg-[#192723]/60 cursor-pointer">
                <input
                  type="checkbox"
                  disabled={!canManage}
                  checked={form.enableInvoiceFees}
                  onChange={(e) => setForm({ ...form, enableInvoiceFees: e.target.checked })}
                  className="mt-0.5 rounded text-teal-700 focus:ring-teal-500"
                />
                <div className="space-y-1">
                  <div className="text-sm font-semibold text-slate-900 dark:text-[#e6ede9]">
                    استخدام الرسوم في فواتير الأمانات
                  </div>
                  <p className="text-xs text-slate-500 dark:text-[#8fa59d]">
                    عند تفعيل هذا الخيار يظهر عمود «الرسوم» في شبكة البيع في فواتير الأمانات، وعند تعطيله يكون العمود مخفياً.
                  </p>
                </div>
              </label>

              <label className="flex items-start gap-3 p-3.5 rounded-lg border border-slate-200 dark:border-[#263934] bg-slate-50/70 dark:bg-[#192723]/60 cursor-pointer">
                <input
                  type="checkbox"
                  disabled={!canManage}
                  checked={form.allowEditInvoiceFees}
                  onChange={(e) => setForm({ ...form, allowEditInvoiceFees: e.target.checked })}
                  className="mt-0.5 rounded text-teal-700 focus:ring-teal-500"
                />
                <div className="space-y-1">
                  <div className="text-sm font-semibold text-slate-900 dark:text-[#e6ede9]">
                    السماح بتعديل الرسوم في شاشة فاتورة الأمانات
                  </div>
                  <p className="text-xs text-slate-500 dark:text-[#8fa59d]">
                    عند تفعيل هذا الخيار يتم تفعيل حقل مبلغ الرسوم في سطور الشبكة في شاشة الفواتير لتعديله يدوياً للعملاء والأصناف الخاضعة للرسوم.
                  </p>
                </div>
              </label>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 items-center p-3.5 rounded-lg border border-slate-200 dark:border-[#263934]">
                <div>
                  <label htmlFor="defaultInvoiceFeeInput" className="block text-sm font-semibold text-slate-900 dark:text-[#e6ede9]">
                    مبلغ الرسوم الافتراضي
                  </label>
                  <p className="text-xs text-slate-500 dark:text-[#8fa59d] mt-0.5">
                    القيمة الافتراضية ({formatNum(100)}) التي تُطبق على سطور البيع الآجل عند خضوع العميل والصنف للرسوم ما لم يُحدد مبلغ مخصص للعميل.
                  </p>
                </div>
                <div>
                  <input
                    id="defaultInvoiceFeeInput"
                    type="number"
                    min={0}
                    step="any"
                    required
                    disabled={!canManage}
                    value={form.defaultInvoiceFee}
                    onChange={(e) =>
                      setForm({
                        ...form,
                        defaultInvoiceFee: e.target.value === '' ? 0 : Number(e.target.value),
                      })
                    }
                    className="w-full px-3.5 py-2 bg-paper border border-slate-300 dark:border-[#324942] text-slate-900 dark:text-[#e6ede9] rounded-lg text-sm font-semibold tabular-nums focus:ring-2 focus:ring-teal-500 outline-none"
                  />
                </div>
              </div>
            </div>

            <div className="space-y-4">
              <h3 className="text-sm font-bold text-slate-800 dark:text-[#e6ede9] border-b border-slate-100 dark:border-[#22342f] pb-2">
                إعدادات الشبكة والمسحوبات والمتحصلين في نظام الأمانات
              </h3>

              <label className="flex items-start gap-3 p-3.5 rounded-lg border border-slate-200 dark:border-[#263934] bg-slate-50/70 dark:bg-[#192723]/60 cursor-pointer">
                <input
                  type="checkbox"
                  disabled={!canManage}
                  checked={form.showInvoiceLineDate}
                  onChange={(e) => setForm({ ...form, showInvoiceLineDate: e.target.checked })}
                  className="mt-0.5 rounded text-teal-700 focus:ring-teal-500"
                />
                <div className="space-y-1">
                  <div className="text-sm font-semibold text-slate-900 dark:text-[#e6ede9]">
                    إظهار عمود التاريخ في سطور الشبكة في فاتورة الأمانات
                  </div>
                  <p className="text-xs text-slate-500 dark:text-[#8fa59d]">
                    يمكنك إظهار أو إخفاء عمود «التاريخ» داخل جدول سطور المبيعات في شاشة فواتير الأمانات.
                  </p>
                </div>
              </label>

              <label className="flex items-start gap-3 p-3.5 rounded-lg border border-slate-200 dark:border-[#263934] bg-slate-50/70 dark:bg-[#192723]/60 cursor-pointer">
                <input
                  type="checkbox"
                  disabled={!canManage}
                  checked={form.postWithdrawalsAsLumpSum}
                  onChange={(e) => setForm({ ...form, postWithdrawalsAsLumpSum: e.target.checked })}
                  className="mt-0.5 rounded text-teal-700 focus:ring-teal-500"
                />
                <div className="space-y-1">
                  <div className="text-sm font-semibold text-slate-900 dark:text-[#e6ede9]">
                    ترحيل مسحوبات الفاتورة كمبلغ إجمالي (أكياس + عمال + بوابة + نقد + حراسة)
                  </div>
                  <p className="text-xs text-slate-500 dark:text-[#8fa59d]">
                    عند تفعيل الخيار يتم ترحيل إجمالي المسحوبات كسطر دائن واحد إلى حساب الدلال (1103)، وإلا يتم ترحيل مبلغ كل بند على حدة إلى حساب الدلال.
                  </p>
                </div>
              </label>

              <label className="flex items-start gap-3 p-3.5 rounded-lg border border-slate-200 dark:border-[#263934] bg-slate-50/70 dark:bg-[#192723]/60 cursor-pointer">
                <input
                  type="checkbox"
                  disabled={!canManage}
                  checked={form.showCollectorsInCashboxes}
                  onChange={(e) => setForm({ ...form, showCollectorsInCashboxes: e.target.checked })}
                  className="mt-0.5 rounded text-teal-700 focus:ring-teal-500"
                />
                <div className="space-y-1">
                  <div className="text-sm font-semibold text-slate-900 dark:text-[#e6ede9]">
                    إظهار المتحصلين ضمن قائمة الصناديق النقدية
                  </div>
                  <p className="text-xs text-slate-500 dark:text-[#8fa59d]">
                    عند التفعيل يتم عرض الموظفين ذوي الدور «متحصل» ضمن قائمة الصناديق النقدية في فاتورة الأمانات وسندات القبض والصرف.
                  </p>
                </div>
              </label>
            </div>
          </>
        )}

        {settingsTab === 'commercial' && (
          <>
            <div className="space-y-4">
              <h3 className="text-sm font-bold text-slate-800 dark:text-[#e6ede9] border-b border-slate-100 dark:border-[#22342f] pb-2">
                سياسات المبيعات والمشتريات والمخزون التجاري
              </h3>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <label className="flex items-start gap-3 p-3.5 rounded-lg border border-slate-200 dark:border-[#263934] bg-slate-50/70 dark:bg-[#192723]/60 cursor-pointer">
                  <input
                    type="checkbox"
                    disabled={!canManage}
                    checked={form.enableCommercialLineDiscount !== false}
                    onChange={(e) =>
                      setForm({ ...form, enableCommercialLineDiscount: e.target.checked })
                    }
                    className="mt-0.5 rounded text-teal-700 focus:ring-teal-500"
                  />
                  <div className="space-y-1">
                    <div className="text-sm font-semibold text-slate-900 dark:text-[#e6ede9]">
                      استخدام حقل الخصم على مستوى الصنف
                    </div>
                    <p className="text-xs text-slate-500 dark:text-[#8fa59d]">
                      يُظهر أو يُخفي عمود «خصم %» في جداول أصناف المبيعات والمشتريات التجارية.
                    </p>
                  </div>
                </label>

                <label className="flex items-start gap-3 p-3.5 rounded-lg border border-slate-200 dark:border-[#263934] bg-slate-50/70 dark:bg-[#192723]/60 cursor-pointer">
                  <input
                    type="checkbox"
                    disabled={!canManage}
                    checked={form.enableCommercialLineTax !== false}
                    onChange={(e) =>
                      setForm({ ...form, enableCommercialLineTax: e.target.checked })
                    }
                    className="mt-0.5 rounded text-teal-700 focus:ring-teal-500"
                  />
                  <div className="space-y-1">
                    <div className="text-sm font-semibold text-slate-900 dark:text-[#e6ede9]">
                      استخدام حقل الضريبة على مستوى الصنف
                    </div>
                    <p className="text-xs text-slate-500 dark:text-[#8fa59d]">
                      يُظهر أو يُخفي عمود «ضريبة %» في جداول أصناف المبيعات والمشتريات التجارية.
                    </p>
                  </div>
                </label>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 items-center p-3.5 rounded-lg border border-slate-200 dark:border-[#263934]">
                <div>
                  <label className="block text-sm font-semibold text-slate-900 dark:text-[#e6ede9]">
                    طريقة تقييم المخزون التجاري الافتراضية
                  </label>
                  <p className="text-xs text-slate-500 dark:text-[#8fa59d] mt-0.5">
                    تُطبق على الأصناف التجارية المملوكة للوكالة ما لم يُحدد أسلوب خاص للصنف.
                  </p>
                </div>
                <SearchableSelect
                  disabled={!canManage}
                  value={form.defaultInventoryValuationMethod || 'moving_avg'}
                  onChange={(val) =>
                    setForm({
                      ...form,
                      defaultInventoryValuationMethod: val as 'moving_avg' | 'fifo',
                    })
                  }
                  options={[
                    { value: 'moving_avg', label: 'المتوسط المرجح المتحرك (Moving Average)' },
                    { value: 'fifo', label: 'الوارد أولاً صادر أولاً (FIFO Layers)' },
                  ]}
                />
              </div>

              <label className="flex items-start gap-3 p-3.5 rounded-lg border border-slate-200 dark:border-[#263934] bg-slate-50/70 dark:bg-[#192723]/60 cursor-pointer">
                <input
                  type="checkbox"
                  disabled={!canManage}
                  checked={form.autoReserveOnSalesOrder !== false}
                  onChange={(e) => setForm({ ...form, autoReserveOnSalesOrder: e.target.checked })}
                  className="mt-0.5 rounded text-teal-700 focus:ring-teal-500"
                />
                <div className="space-y-1">
                  <div className="text-sm font-semibold text-slate-900 dark:text-[#e6ede9]">
                    حجز المخزون تلقائياً عند اعتماد أوامر البيع التجارية
                  </div>
                  <p className="text-xs text-slate-500 dark:text-[#8fa59d]">
                    يحجز الكمية المتاحة للبيع في المستودع تلقائياً ويحرر الحجز عند التسليم أو الإلغاء.
                  </p>
                </div>
              </label>

              <label className="flex items-start gap-3 p-3.5 rounded-lg border border-slate-200 dark:border-[#263934] bg-slate-50/70 dark:bg-[#192723]/60 cursor-pointer">
                <input
                  type="checkbox"
                  disabled={!canManage}
                  checked={Boolean(form.requireGrnBeforePurchaseInvoice)}
                  onChange={(e) => setForm({ ...form, requireGrnBeforePurchaseInvoice: e.target.checked })}
                  className="mt-0.5 rounded text-teal-700 focus:ring-teal-500"
                />
                <div className="space-y-1">
                  <div className="text-sm font-semibold text-slate-900 dark:text-[#e6ede9]">
                    اشتراط إذن استلام مخزني (GRN) قبل ترحيل فاتورة المشتريات
                  </div>
                  <p className="text-xs text-slate-500 dark:text-[#8fa59d]">
                    يفصل الاستلام المخزني الفعلي عبر حساب بضاعة مستلمة غير مفوترة (2104) عن اعتماد فاتورة المورد.
                  </p>
                </div>
              </label>

              <label className="flex items-start gap-3 p-3.5 rounded-lg border border-slate-200 dark:border-[#263934] bg-slate-50/70 dark:bg-[#192723]/60 cursor-pointer">
                <input
                  type="checkbox"
                  disabled={!canManage}
                  checked={Boolean(form.allowNegativeCommercialStock)}
                  onChange={(e) => setForm({ ...form, allowNegativeCommercialStock: e.target.checked })}
                  className="mt-0.5 rounded text-teal-700 focus:ring-teal-500"
                />
                <div className="space-y-1">
                  <div className="text-sm font-semibold text-slate-900 dark:text-[#e6ede9]">
                    السماح بالصرف التجاري بالسالب عند نفاد الرصيد
                  </div>
                  <p className="text-xs text-slate-500 dark:text-[#8fa59d]">
                    يُنصح بإبقائه معطلاً؛ ولا يشمل أمانات المزارعين نهائياً لأنها معزولة بصرامة.
                  </p>
                </div>
              </label>
            </div>

            <div className="space-y-4">
              <h3 className="text-sm font-bold text-slate-800 dark:text-[#e6ede9] border-b border-slate-100 dark:border-[#22342f] pb-2">
                ربط حسابات النشاط التجاري والمخزون
              </h3>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-[#c7d5cf] mb-1">
                    مخزون البضاعة التجارية (1106)
                  </label>
                  <SearchableSelect
                    disabled={!canManage}
                    value={form.defaultCommercialInventoryAccountId || ''}
                    onChange={(val) => setForm({ ...form, defaultCommercialInventoryAccountId: val })}
                    options={leafAccountOptions}
                    placeholder="اختر حساب المخزون التجاري..."
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-[#c7d5cf] mb-1">
                    ذمم الموردين التجاريين (2103)
                  </label>
                  <SearchableSelect
                    disabled={!canManage}
                    value={form.defaultCommercialApAccountId || ''}
                    onChange={(val) => setForm({ ...form, defaultCommercialApAccountId: val })}
                    options={leafAccountOptions}
                    placeholder="اختر حساب ذمم الموردين التجاريين..."
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-[#c7d5cf] mb-1">
                    بضاعة مستلمة غير مفوترة GRNI (2104)
                  </label>
                  <SearchableSelect
                    disabled={!canManage}
                    value={form.defaultGrniAccountId || ''}
                    onChange={(val) => setForm({ ...form, defaultGrniAccountId: val })}
                    options={leafAccountOptions}
                    placeholder="اختر حساب وسيط GRNI..."
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-[#c7d5cf] mb-1">
                    إيراد المبيعات التجارية (4103)
                  </label>
                  <SearchableSelect
                    disabled={!canManage}
                    value={form.defaultCommercialSalesAccountId || ''}
                    onChange={(val) => setForm({ ...form, defaultCommercialSalesAccountId: val })}
                    options={leafAccountOptions}
                    placeholder="اختر حساب المبيعات التجارية..."
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-[#c7d5cf] mb-1">
                    مردودات المبيعات التجارية (4104)
                  </label>
                  <SearchableSelect
                    disabled={!canManage}
                    value={form.defaultSalesReturnAccountId || ''}
                    onChange={(val) => setForm({ ...form, defaultSalesReturnAccountId: val })}
                    options={leafAccountOptions}
                    placeholder="اختر حساب مردودات المبيعات..."
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-[#c7d5cf] mb-1">
                    تكلفة البضاعة المباعة COGS (5103)
                  </label>
                  <SearchableSelect
                    disabled={!canManage}
                    value={form.defaultCogsAccountId || ''}
                    onChange={(val) => setForm({ ...form, defaultCogsAccountId: val })}
                    options={leafAccountOptions}
                    placeholder="اختر حساب تكلفة المبيعات..."
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-[#c7d5cf] mb-1">
                    فروقات وتالف المخزون (5104)
                  </label>
                  <SearchableSelect
                    disabled={!canManage}
                    value={form.defaultInventoryVarianceAccountId || ''}
                    onChange={(val) => setForm({ ...form, defaultInventoryVarianceAccountId: val })}
                    options={leafAccountOptions}
                    placeholder="اختر حساب فروقات المخزون..."
                  />
                </div>
              </div>
            </div>
          </>
        )}

        {canManage && (
          <div className="flex flex-wrap items-center justify-between gap-3 pt-4 border-t border-slate-200 dark:border-[#263934]">
            <button
              type="button"
              onClick={handleResetDefaults}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium border border-slate-300 dark:border-[#324942] text-slate-700 dark:text-[#c7d5cf] rounded-lg hover:bg-slate-50 dark:hover:bg-[#192723] cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              استعادة الافتراضي
            </button>

            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center gap-2 px-5 py-2 text-xs font-semibold bg-teal-700 text-white rounded-lg hover:bg-teal-800 disabled:opacity-50 cursor-pointer"
            >
              {saving ? <Check className="w-4 h-4 animate-pulse" /> : <Save className="w-4 h-4" />}
              {saving ? 'جارٍ الحفظ...' : 'حفظ الإعدادات'}
            </button>
          </div>
        )}
      </form>
    </div>
  );
};


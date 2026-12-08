import React, { useEffect, useMemo, useState } from 'react';
import { Calculator, Check, Plus, RotateCcw, Save, Trash2 } from 'lucide-react';
import { useErp } from '../context/ErpContext';
import { saveCompanySettings } from '../services/erpService';
import {
  InvoiceExpenseKey,
  InvoiceExpenseMode,
  InvoiceExpenseRule,
  InvoiceExpenseTierBasis,
} from '../types/accounting';
import {
  computeInvoiceExpenseRuleAmount,
  DEFAULT_INVOICE_EXPENSE_RULES,
  formatNum,
  normalizeInvoiceExpenseRules,
} from '../utils/format';
import { SearchableSelect } from './SearchableSelect';

const MODE_OPTIONS: { value: InvoiceExpenseMode; label: string }[] = [
  { value: 'manual', label: 'قيمة يدوية في الفاتورة' },
  { value: 'percent_of_sales', label: 'نسبة من قيمة الفاتورة (%)' },
  { value: 'fixed_per_unit', label: 'مبلغ ثابت لكل وحدة' },
  { value: 'tiered', label: 'قيمة متدرجة (شرائح)' },
];

const TIER_BASIS_OPTIONS: { value: InvoiceExpenseTierBasis; label: string }[] = [
  { value: 'qty', label: 'حسب إجمالي الكمية (الوحدات)' },
  { value: 'sales', label: 'حسب إجمالي قيمة الفاتورة' },
];

const DEFAULT_KEY_TITLES: Record<InvoiceExpenseKey, string> = {
  bags: 'أكياس',
  worker: 'عمال',
  gate: 'بوابة',
  cash: 'نقد',
  guard: 'حراسة',
};

export const InvoiceExpensesWorkspace: React.FC = () => {
  const {
    activeCompany,
    activeOrgId,
    systemSettings,
    saveWithOfflineFallback,
    can,
    notify,
  } = useErp();

  const [rules, setRules] = useState<InvoiceExpenseRule[]>(() =>
    normalizeInvoiceExpenseRules(systemSettings.invoiceExpenseRules)
  );
  const [saving, setSaving] = useState(false);
  const [sampleSales, setSampleSales] = useState<number>(100000);
  const [sampleQty, setSampleQty] = useState<number>(50);

  useEffect(() => {
    setRules(normalizeInvoiceExpenseRules(systemSettings.invoiceExpenseRules));
  }, [systemSettings.invoiceExpenseRules]);

  const canManage = can('manage');

  const updateRule = (key: InvoiceExpenseKey, updater: (prev: InvoiceExpenseRule) => InvoiceExpenseRule) => {
    setRules((prev) => prev.map((r) => (r.key === key ? updater(r) : r)));
  };

  const addTier = (key: InvoiceExpenseKey) => {
    updateRule(key, (r) => {
      const lastUpTo = r.tiers.length > 0 ? r.tiers[r.tiers.length - 1].upTo : 0;
      const lastAmt = r.tiers.length > 0 ? r.tiers[r.tiers.length - 1].amount : 0;
      return {
        ...r,
        tiers: [...r.tiers, { upTo: lastUpTo + 50, amount: lastAmt + 500 }],
      };
    });
  };

  const removeTier = (key: InvoiceExpenseKey, idx: number) => {
    updateRule(key, (r) => ({
      ...r,
      tiers: r.tiers.filter((_, i) => i !== idx),
    }));
  };

  const previewTotals = useMemo(() => {
    return rules.map((r) => ({
      key: r.key,
      label: r.label,
      mode: r.mode,
      amount: computeInvoiceExpenseRuleAmount(r, sampleSales, sampleQty),
    }));
  }, [rules, sampleSales, sampleQty]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canManage) return;

    for (const r of rules) {
      if (!r.label.trim()) {
        notify('error', `يرجى إدخال اسم واضح للمصروف (${DEFAULT_KEY_TITLES[r.key]}).`);
        return;
      }
      if (r.value < 0) {
        notify('error', `قيمة المصروف "${r.label}" لا يمكن أن تكون سالبة.`);
        return;
      }
      if (r.mode === 'tiered' && r.tiers.length === 0) {
        notify('error', `يرجى إضافة شريحة واحدة على الأقل للمصروف المتدرج "${r.label}".`);
        return;
      }
    }

    const normalizedRules = normalizeInvoiceExpenseRules(rules);
    const nextSettings = {
      ...systemSettings,
      invoiceExpenseRules: normalizedRules,
    };

    setSaving(true);
    try {
      const { savedOffline } = await saveWithOfflineFallback({
        onlineAction: () => saveCompanySettings(nextSettings, activeOrgId),
        offlineDraft: {
          idempotencyKey: `cmp_settings_${activeOrgId}`,
          orgId: activeOrgId,
          entityType: 'company_settings',
          title: `إعدادات مصروفات الفاتورة (${activeCompany?.name || activeOrgId})`,
          payload: nextSettings,
          isNew: false,
          createdAt: new Date().toISOString(),
          syncStatus: 'pending',
        },
      });
      notify(
        savedOffline ? 'info' : 'success',
        savedOffline
          ? 'تم حفظ قواعد مصروفات الفاتورة محلياً للمزامنة عند الاتصال.'
          : 'تم حفظ إعدادات مصروفات الفاتورة بنجاح.'
      );
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'تعذر حفظ إعدادات المصروفات');
    } finally {
      setSaving(false);
    }
  };

  const handleReset = () => {
    setRules(DEFAULT_INVOICE_EXPENSE_RULES.map((r) => ({ ...r, tiers: [] })));
  };

  return (
    <div className="max-w-5xl space-y-5">
      <div className="bg-paper border border-slate-200 dark:border-[#263934] rounded-xl p-5 flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-lg bg-teal-50 dark:bg-emerald-950/50 border border-teal-200 dark:border-emerald-800/60 flex items-center justify-center text-teal-700 dark:text-emerald-400">
            <Calculator className="w-5 h-5" />
          </div>
          <div>
            <h2 className="text-base font-bold text-slate-900 dark:text-[#e6ede9]">
              مصروفات الفاتورة (أكياس، عمال، بوابة، نقد، حراسة)
            </h2>
            <p className="text-xs text-slate-500 dark:text-[#8fa59d] mt-0.5">
              تعديل مسميات البنود وطرق احتسابها الآلية أو اليدوية — لا تتأثر الفواتير المرحلة السابقة بأي تعديل هنا.
            </p>
          </div>
        </div>
        {!canManage && (
          <span className="px-3 py-1 text-xs rounded-lg bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/50 text-amber-800 dark:text-amber-300">
            وضع العرض فقط — التعديل متاح لمدير النظام أو مدير الوكالة
          </span>
        )}
      </div>

      {/* Interactive Test Preview */}
      <div className="bg-paper border border-slate-200 dark:border-[#263934] rounded-xl p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="text-xs font-bold text-slate-800 dark:text-[#e6ede9]">
            محاكي اختبار احتساب المصروفات
          </div>
          <div className="flex flex-wrap items-center gap-3 text-xs">
            <label className="inline-flex items-center gap-1.5">
              <span className="text-slate-600 dark:text-[#a8bcb4]">قيمة الفاتورة:</span>
              <input
                type="number"
                min={0}
                value={sampleSales}
                onChange={(e) => setSampleSales(Number(e.target.value) || 0)}
                className="w-28 px-2.5 py-1 border border-slate-300 dark:border-[#324942] bg-paper rounded-lg tabular-nums font-semibold"
              />
            </label>
            <label className="inline-flex items-center gap-1.5">
              <span className="text-slate-600 dark:text-[#a8bcb4]">إجمالي الكمية:</span>
              <input
                type="number"
                min={0}
                value={sampleQty}
                onChange={(e) => setSampleQty(Number(e.target.value) || 0)}
                className="w-24 px-2.5 py-1 border border-slate-300 dark:border-[#324942] bg-paper rounded-lg tabular-nums font-semibold"
              />
            </label>
          </div>
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5 text-xs tabular-nums">
          {previewTotals.map((p) => (
            <div
              key={p.key}
              className="px-3 py-2 rounded-lg bg-slate-50 dark:bg-[#192723] border border-slate-200 dark:border-[#263934]"
            >
              <div className="text-[11px] text-slate-500 dark:text-[#8fa59d] truncate">{p.label}</div>
              <div className="font-bold text-teal-800 dark:text-emerald-300 mt-0.5">
                {p.mode === 'manual' ? 'يدوي' : formatNum(p.amount)}
              </div>
            </div>
          ))}
        </div>
      </div>

      <form onSubmit={handleSave} className="space-y-4">
        {rules.map((rule) => (
          <div
            key={rule.key}
            className="bg-paper border border-slate-200 dark:border-[#263934] rounded-xl p-5 space-y-4"
          >
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4 items-end">
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-[#c7d5cf] mb-1">
                  مسمى المصروف (الأساسي: {DEFAULT_KEY_TITLES[rule.key]})
                </label>
                <input
                  type="text"
                  required
                  disabled={!canManage}
                  value={rule.label}
                  onChange={(e) => updateRule(rule.key, (r) => ({ ...r, label: e.target.value }))}
                  className="w-full px-3 py-2 border border-slate-300 dark:border-[#324942] bg-paper text-slate-900 dark:text-[#e6ede9] rounded-lg text-xs font-semibold"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-[#c7d5cf] mb-1">
                  طريقة الاحتساب
                </label>
                <SearchableSelect
                  disabled={!canManage}
                  value={rule.mode}
                  onChange={(val) =>
                    updateRule(rule.key, (r) => ({
                      ...r,
                      mode: val as InvoiceExpenseMode,
                      tiers:
                        val === 'tiered' && r.tiers.length === 0
                          ? [
                              { upTo: 50, amount: 500 },
                              { upTo: 100, amount: 1000 },
                            ]
                          : r.tiers,
                    }))
                  }
                  options={MODE_OPTIONS}
                />
              </div>

              {rule.mode === 'percent_of_sales' && (
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-[#c7d5cf] mb-1">
                    النسبة المئوية من قيمة الفاتورة (%)
                  </label>
                  <input
                    type="number"
                    min={0}
                    max={100}
                    step="any"
                    disabled={!canManage}
                    value={rule.value}
                    onChange={(e) =>
                      updateRule(rule.key, (r) => ({ ...r, value: Number(e.target.value) || 0 }))
                    }
                    className="w-full px-3 py-2 border border-slate-300 dark:border-[#324942] bg-paper rounded-lg text-xs font-semibold tabular-nums"
                  />
                </div>
              )}

              {rule.mode === 'fixed_per_unit' && (
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-[#c7d5cf] mb-1">
                    المبلغ الثابت لكل وحدة
                  </label>
                  <input
                    type="number"
                    min={0}
                    step="any"
                    disabled={!canManage}
                    value={rule.value}
                    onChange={(e) =>
                      updateRule(rule.key, (r) => ({ ...r, value: Number(e.target.value) || 0 }))
                    }
                    className="w-full px-3 py-2 border border-slate-300 dark:border-[#324942] bg-paper rounded-lg text-xs font-semibold tabular-nums"
                  />
                </div>
              )}

              {rule.mode === 'tiered' && (
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-[#c7d5cf] mb-1">
                    أساس الشرائح المتدرجة
                  </label>
                  <SearchableSelect
                    disabled={!canManage}
                    value={rule.tierBasis || 'qty'}
                    onChange={(val) =>
                      updateRule(rule.key, (r) => ({
                        ...r,
                        tierBasis: val as InvoiceExpenseTierBasis,
                      }))
                    }
                    options={TIER_BASIS_OPTIONS}
                  />
                </div>
              )}

              {rule.mode === 'manual' && (
                <div className="text-xs text-slate-500 dark:text-[#8fa59d] py-2">
                  يُدخل المبلغ يدوياً عند تحرير الفاتورة.
                </div>
              )}
            </div>

            {rule.mode === 'tiered' && (
              <div className="border-t border-slate-100 dark:border-[#22342f] pt-3 space-y-2.5">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-slate-700 dark:text-[#c7d5cf]">
                    جدول الشرائح المتدرجة ({rule.tierBasis === 'sales' ? 'حسب القيمة حتى' : 'حسب الكمية حتى'} ← المبلغ)
                  </span>
                  {canManage && (
                    <button
                      type="button"
                      onClick={() => addTier(rule.key)}
                      className="inline-flex items-center gap-1 px-2.5 py-1 text-xs bg-teal-50 dark:bg-emerald-950/40 text-teal-800 dark:text-emerald-300 border border-teal-200 dark:border-emerald-800/50 rounded-lg hover:bg-teal-100 cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      إضافة شريحة
                    </button>
                  )}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5 text-xs">
                  {rule.tiers.map((tier, idx) => (
                    <div
                      key={idx}
                      className="flex items-center gap-2 p-2.5 rounded-lg border border-slate-200 dark:border-[#263934] bg-slate-50/60 dark:bg-[#192723]/60"
                    >
                      <div className="flex-1">
                        <div className="text-[10px] text-slate-500 dark:text-[#8fa59d] mb-0.5">
                          حتى {rule.tierBasis === 'sales' ? 'قيمة' : 'كمية'}
                        </div>
                        <input
                          type="number"
                          min={0}
                          step="any"
                          disabled={!canManage}
                          value={tier.upTo}
                          onChange={(e) => {
                            const nextVal = Number(e.target.value) || 0;
                            updateRule(rule.key, (r) => ({
                              ...r,
                              tiers: r.tiers.map((t, i) => (i === idx ? { ...t, upTo: nextVal } : t)),
                            }));
                          }}
                          className="w-full px-2 py-1 border border-slate-300 dark:border-[#324942] bg-paper rounded tabular-nums"
                        />
                      </div>
                      <div className="flex-1">
                        <div className="text-[10px] text-slate-500 dark:text-[#8fa59d] mb-0.5">المبلغ</div>
                        <input
                          type="number"
                          min={0}
                          step="any"
                          disabled={!canManage}
                          value={tier.amount}
                          onChange={(e) => {
                            const nextAmt = Number(e.target.value) || 0;
                            updateRule(rule.key, (r) => ({
                              ...r,
                              tiers: r.tiers.map((t, i) => (i === idx ? { ...t, amount: nextAmt } : t)),
                            }));
                          }}
                          className="w-full px-2 py-1 border border-slate-300 dark:border-[#324942] bg-paper rounded tabular-nums font-semibold"
                        />
                      </div>
                      {canManage && (
                        <button
                          type="button"
                          onClick={() => removeTier(rule.key, idx)}
                          title="حذف الشريحة"
                          className="p-1.5 text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 rounded cursor-pointer mt-3"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        ))}

        {canManage && (
          <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
            <button
              type="button"
              onClick={handleReset}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium border border-slate-300 dark:border-[#324942] text-slate-700 dark:text-[#c7d5cf] rounded-lg hover:bg-slate-50 dark:hover:bg-[#192723] cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              استعادة البنود الافتراضية
            </button>

            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center gap-2 px-5 py-2 text-xs font-semibold bg-teal-700 text-white rounded-lg hover:bg-teal-800 disabled:opacity-50 cursor-pointer"
            >
              {saving ? <Check className="w-4 h-4 animate-pulse" /> : <Save className="w-4 h-4" />}
              {saving ? 'جارٍ الحفظ...' : 'حفظ إعدادات مصروفات الفاتورة'}
            </button>
          </div>
        )}
      </form>
    </div>
  );
};

import React, { useState } from 'react';
import { BookOpen, Keyboard, X } from 'lucide-react';
import { useErp } from '../context/ErpContext';

const SHORTCUT_GROUPS = [
  {
    title: 'اختصارات التنقل',
    items: [
      { keys: 'Alt + 1', desc: 'فاتورة المبيعات' },
      { keys: 'Alt + 2', desc: 'دليل الأطراف (المزارعون والعملاء والدلالون)' },
      { keys: 'Alt + 3', desc: 'الأصناف الزراعية' },
      { keys: 'Alt + 4', desc: 'وحدات القياس' },
      { keys: 'Alt + 5', desc: 'العملات وأسعار الصرف' },
      { keys: 'Alt + 6', desc: 'مجموعات الحسابات' },
      { keys: 'Alt + 7', desc: 'مجموعات العملاء' },
      { keys: 'Alt + 8', desc: 'مجموعات الموردين' },
      { keys: 'Alt + 9', desc: 'دليل الحسابات الشجري' },
      { keys: 'Alt + 0', desc: 'كشوف الحسابات' },
      { keys: 'Alt + V', desc: 'السندات والصندوق' },
      { keys: 'Alt + J', desc: 'إدخال القيود المحاسبية' },
      { keys: 'Alt + K', desc: 'تقرير القيود' },
      { keys: 'Alt + R', desc: 'التقارير والتحليلات' },
      { keys: 'Alt + N', desc: 'إنشاء فاتورة جديدة' },
      { keys: 'Alt + Backspace', desc: 'رجوع للنافذة السابقة' },
    ],
  },
  {
    title: 'اختصارات العمليات',
    items: [
      { keys: 'F1 / Ctrl+/', desc: 'دليل الاختصارات' },
      { keys: 'F2', desc: 'سجل / فاتورة جديدة' },
      { keys: 'F3 / Ctrl+F', desc: 'البحث المتقدم' },
      { keys: 'F4', desc: 'ترحيل / إلغاء ترحيل / تبديل نوع السند' },
      { keys: 'F6', desc: 'تحرير / الانتقال إلى شبكة الإدخال' },
      { keys: 'F7', desc: 'استعراض السجلات أو الانتقال بالمرجع' },
      { keys: 'F8 / Ctrl+P', desc: 'الطباعة' },
      { keys: 'F9 / Ctrl+S', desc: 'الحفظ' },
      { keys: 'F10', desc: 'موازنة فرق القيد تلقائياً' },
      { keys: 'Alt + Z', desc: 'التراجع عن التعديلات غير المحفوظة' },
      { keys: 'Shift + Del', desc: 'حذف السجل الحالي بعد التأكيد' },
      { keys: 'Alt + E', desc: 'تصدير CSV' },
      { keys: 'Escape', desc: 'إغلاق النافذة المنبثقة' },
    ],
  },
  {
    title: 'التنقل بين السجلات وإدارة الشبكة',
    items: [
      { keys: 'Ctrl+Ins / Alt++', desc: 'إضافة سطر جديد في جدول الإدخال' },
      { keys: 'Ctrl+Del / Alt+-', desc: 'حذف السطر المحدد في جدول الإدخال' },
      { keys: 'Alt + Home', desc: 'السجل الأول' },
      { keys: 'Alt + →', desc: 'السجل السابق' },
      { keys: 'Alt + ←', desc: 'السجل التالي' },
      { keys: 'Alt + End', desc: 'السجل الأخير' },
      { keys: 'Alt + PgDn/PgUp', desc: 'التبديل بين التبويبات الفرعية' },
      { keys: 'Alt + C', desc: 'إضافة عميل آجل سريع' },
      { keys: 'Alt + M', desc: 'إضافة مورد/مزارع سريع' },
      { keys: 'Enter', desc: 'الانتقال بين حقول الإدخال والجدول' },
    ],
  },
];

const OPS_DOCS = [
  {
    title: '1. دورة التشغيل المحاسبية المتكاملة',
    body: 'تبدأ من استلام إرسالية المزارع (سند أمانة) مع قيد كمي مخزني، ثم إنشاء فاتورة مبيعات (نقد / آجل / مختلط) وربطها بالسند. عند الترحيل يتولد القيد المحاسبي وحركة صرف المخزون آلياً وتُحدّث الكميات المتبقية. أخيراً تُغلق مستحقات المزارع عبر شاشة التسويات مع خصم القروض والسلف النقدية أو العينية وتوريد الصافي أو ترحيله لحساب المزارع.',
  },
  {
    title: '2. دورة حياة المستندات والحوكمة',
    body: 'تمر المستندات بحالات: مسودة ← معلقة للمراجعة ← معتمدة ← مرحلة محاسبياً ← معكوسة أو ملغاة. المستندات المرحلة محمية من التعديل أو الحذف النهائي، ويُعالج أي تعديل لاحق عبر العكس المحاسبي (Reversal) أو تسجيل مرتجع مبيعات مع الاحتفاظ بسجل التدقيق الكامل.',
  },
  {
    title: '3. العمل دون اتصال والمزامنة السحابية',
    body: 'يحفظ النظام نسخة تشغيلية من البيانات محلياً في المتصفح (IndexedDB). عند انقطاع الإنترنت يمكنك إنشاء وحفظ مسودات الفواتير والقيود والسندات والأطراف في طابور المزامنة المحلي بمفاتيح منع التكرار، وتتم المزامنة تلقائياً فور عودة الاتصال وتسجيل الدخول السحابي.',
  },
  {
    title: '4. النسخ الاحتياطي والاسترجاع ومركز الإدارة',
    body: 'يتيح مركز الإدارة وسجل التدقيق تصدير نسخة احتياطية كاملة بصيغة JSON واسترجاعها، بالإضافة إلى سلة المحذوفات لإدارة الحذف المنطقي والاسترجاع، وإدارة أدوار وصلاحيات المستخدمين (مدير نظام، مدير وكالة، محاسب، أمين صندوق، موظف تسويات، مراجع).',
  },
];

export const ShortcutsModal: React.FC = () => {
  const { shortcutsOpen, setShortcutsOpen } = useErp();
  const [tab, setTab] = useState<'shortcuts' | 'docs'>('shortcuts');
  if (!shortcutsOpen) return null;

  return (
    <div className="no-print fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4" dir="rtl">
      <div className="bg-paper border border-slate-200 dark:border-[#263934] rounded-xl max-w-4xl w-full max-h-[85vh] flex flex-col">
        <div className="px-6 py-4 border-b border-slate-200 dark:border-[#263934] flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            {tab === 'shortcuts' ? (
              <Keyboard className="w-5 h-5 text-teal-700 dark:text-emerald-400" />
            ) : (
              <BookOpen className="w-5 h-5 text-teal-700 dark:text-emerald-400" />
            )}
            <h2 className="text-base font-bold text-slate-900 dark:text-[#e6ede9]">دليل النظام والاختصارات — FARMER TRUST ERP</h2>
          </div>
          <div className="flex items-center gap-2">
            <div className="flex items-center gap-1 bg-slate-100 dark:bg-[#192723] p-1 rounded-lg text-xs">
              <button
                type="button"
                onClick={() => setTab('shortcuts')}
                className={`px-3 py-1 rounded-md font-semibold cursor-pointer ${
                  tab === 'shortcuts' ? 'bg-paper text-teal-800 dark:text-emerald-300 shadow-xs' : 'text-slate-600 dark:text-[#a8bcb4]'
                }`}
              >
                اختصارات لوحة المفاتيح
              </button>
              <button
                type="button"
                onClick={() => setTab('docs')}
                className={`px-3 py-1 rounded-md font-semibold cursor-pointer ${
                  tab === 'docs' ? 'bg-paper text-teal-800 dark:text-emerald-300 shadow-xs' : 'text-slate-600 dark:text-[#a8bcb4]'
                }`}
              >
                دليل التشغيل والمحاسبة
              </button>
            </div>
            <button
              type="button"
              onClick={() => setShortcutsOpen(false)}
              className="p-1.5 text-slate-400 dark:text-[#738a82] hover:text-slate-700 dark:hover:text-[#e6ede9] rounded-lg cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {tab === 'shortcuts' ? (
          <div className="p-6 overflow-y-auto grid grid-cols-1 md:grid-cols-3 gap-6">
            {SHORTCUT_GROUPS.map((grp) => (
              <div key={grp.title} className="space-y-3">
                <h3 className="text-xs font-bold text-teal-800 dark:text-emerald-300 border-b border-slate-200 dark:border-[#263934] pb-2">{grp.title}</h3>
                <div className="space-y-2">
                  {grp.items.map((item) => (
                    <div key={item.keys} className="flex items-center justify-between gap-2 text-xs">
                      <span className="text-slate-600 dark:text-[#a8bcb4]">{item.desc}</span>
                      <kbd className="px-2 py-0.5 font-mono text-[11px] bg-slate-100 dark:bg-[#192723] border border-slate-200 dark:border-[#263934] rounded text-slate-800 dark:text-[#dce5e0] whitespace-nowrap shrink-0">
                        {item.keys}
                      </kbd>
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </div>
        ) : (
          <div className="p-6 overflow-y-auto grid grid-cols-1 md:grid-cols-2 gap-4">
            {OPS_DOCS.map((docItem) => (
              <div
                key={docItem.title}
                className="p-4 rounded-xl bg-slate-50 dark:bg-[#192723] border border-slate-200 dark:border-[#263934] space-y-2"
              >
                <h3 className="text-sm font-bold text-teal-800 dark:text-emerald-300">{docItem.title}</h3>
                <p className="text-xs leading-relaxed text-slate-700 dark:text-[#c7d5cf]">{docItem.body}</p>
              </div>
            ))}
          </div>
        )}

        <div className="px-6 py-3 border-t border-slate-200 dark:border-[#263934] flex justify-end">
          <button
            type="button"
            onClick={() => setShortcutsOpen(false)}
            className="px-4 py-2 text-xs font-medium bg-slate-900 dark:bg-teal-700 text-white rounded-lg hover:bg-slate-800 dark:hover:bg-teal-600 cursor-pointer"
          >
            إغلاق (Esc)
          </button>
        </div>
      </div>
    </div>
  );
};

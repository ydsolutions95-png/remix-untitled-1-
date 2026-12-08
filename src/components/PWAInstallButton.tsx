import React, { useState } from 'react';
import { CheckCircle2, Download, Info, Smartphone, X } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';

interface PWAInstallButtonProps {
  showStatusWhenUnavailable?: boolean;
}

export const PWAInstallButton: React.FC<PWAInstallButtonProps> = ({
  showStatusWhenUnavailable = false,
}) => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);
  const [showDesktopGuide, setShowDesktopGuide] = useState(false);

  if (isInstalled) {
    if (!showStatusWhenUnavailable) return null;
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-teal-700 dark:text-emerald-400">
        <CheckCircle2 className="w-3.5 h-3.5" />
        <span>مثبّت ويعمل كتطبيق مستقل</span>
      </span>
    );
  }

  if (isInstallable) {
    return (
      <button
        type="button"
        onClick={() => void install()}
        title="تثبيت التطبيق للعمل السريع ودون اتصال"
        className="inline-flex items-center gap-1.5 rounded-lg border border-teal-200 dark:border-emerald-800/60 bg-teal-50 dark:bg-emerald-950/50 px-3 py-1.5 text-xs font-semibold text-teal-800 dark:text-emerald-300 hover:bg-teal-100 dark:hover:bg-emerald-950/80 transition-colors cursor-pointer whitespace-nowrap shrink-0"
      >
        <Download className="w-3.5 h-3.5" />
        <span>تثبيت التطبيق</span>
      </button>
    );
  }

  if (isIOS) {
    return (
      <>
        <button
          type="button"
          onClick={() => setShowIOSGuide(true)}
          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-[#263934] bg-slate-50 dark:bg-[#192723] px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-[#c7d5cf] hover:bg-slate-100 dark:hover:bg-[#1f302b] transition-colors cursor-pointer whitespace-nowrap shrink-0"
        >
          <Smartphone className="w-3.5 h-3.5" />
          <span>تثبيت على iOS</span>
        </button>

        {showIOSGuide && (
          <div className="no-print fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4" dir="rtl">
            <div className="w-full max-w-sm rounded-xl bg-paper p-5 shadow-xl border border-slate-200 dark:border-[#263934] space-y-3">
              <div className="flex items-center justify-between border-b border-slate-100 dark:border-[#22342f] pb-2.5">
                <h3 className="text-sm font-bold text-slate-900 dark:text-[#e6ede9]">تثبيت التطبيق على iPhone / iPad</h3>
                <button
                  type="button"
                  onClick={() => setShowIOSGuide(false)}
                  className="text-slate-400 dark:text-[#738a82] hover:text-slate-700 dark:hover:text-[#e6ede9] cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <p className="text-xs leading-relaxed text-slate-600 dark:text-[#a8bcb4]">
                1. اضغط على زر <strong>المشاركة (Share)</strong> في شريط متصفح Safari.<br />
                2. مرّر للأسفل واختر <strong>إضافة إلى الشاشة الرئيسية (Add to Home Screen)</strong> ثم اضغط إضافة.
              </p>
              <button
                type="button"
                onClick={() => setShowIOSGuide(false)}
                className="w-full rounded-lg bg-teal-700 py-2 text-xs font-semibold text-white hover:bg-teal-800 cursor-pointer"
              >
                فهمت
              </button>
            </div>
          </div>
        )}
      </>
    );
  }

  if (!showStatusWhenUnavailable) {
    return null;
  }

  return (
    <>
      <button
        type="button"
        onClick={() => setShowDesktopGuide(true)}
        className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-[#263934] bg-paper px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-[#c7d5cf] hover:bg-slate-100 dark:hover:bg-[#1f302b] transition-colors cursor-pointer whitespace-nowrap shrink-0"
      >
        <Info className="w-3.5 h-3.5" />
        <span>دليل التثبيت</span>
      </button>

      {showDesktopGuide && (
        <div className="no-print fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4" dir="rtl">
          <div className="w-full max-w-md rounded-xl bg-paper p-5 shadow-xl border border-slate-200 dark:border-[#263934] space-y-3">
            <div className="flex items-center justify-between border-b border-slate-100 dark:border-[#22342f] pb-2.5">
              <h3 className="text-sm font-bold text-slate-900 dark:text-[#e6ede9]">تثبيت التطبيق عبر المتصفح</h3>
              <button
                type="button"
                onClick={() => setShowDesktopGuide(false)}
                className="text-slate-400 dark:text-[#738a82] hover:text-slate-700 dark:hover:text-[#e6ede9] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-xs leading-relaxed text-slate-600 dark:text-[#a8bcb4]">
              • في متصفح Chrome أو Edge: افتح التطبيق في نافذة مستقلة (خارج الإطار المضمن إن وُجد) ثم اضغط أيقونة <strong>تثبيت التطبيق</strong> في شريط العنوان أو من قائمة المتصفح (تثبيت FARMER TRUST ERP).<br />
              • في أجهزة Android: اختر <strong>تثبيت التطبيق / الإضافة إلى الشاشة الرئيسية</strong> من قائمة المتصفح.
            </p>
            <button
              type="button"
              onClick={() => setShowDesktopGuide(false)}
              className="w-full rounded-lg bg-teal-700 py-2 text-xs font-semibold text-white hover:bg-teal-800 cursor-pointer"
            >
              إغلاق
            </button>
          </div>
        </div>
      )}
    </>
  );
};

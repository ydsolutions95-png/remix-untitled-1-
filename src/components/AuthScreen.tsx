import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  Database,
  FileSpreadsheet,
  KeyRound,
  Layers,
  LogIn,
  RefreshCw,
  Scale,
  ShieldCheck,
  Sprout,
  WifiOff,
} from 'lucide-react';
import { useErp } from '../context/ErpContext';
import { PWAInstallButton } from './PWAInstallButton';
import { ThemeSwitcher } from './ThemeSwitcher';

interface BootstrapStatus {
  databaseConfigured: boolean;
  databaseConnected: boolean;
  hasPasswordAdmin: boolean;
  bootPasscodeConfigured: boolean;
  databaseError?: string;
}

export const AuthScreen: React.FC = () => {
  const {
    signInWithGoogle,
    signInWithGoogleRedirect,
    signInWithPostgres,
    bootstrapPostgresAdmin,
    enterOfflineMode,
    isOnline,
    offlineDrafts,
    authError,
    clearAuthError,
  } = useErp();
  const [signingIn, setSigningIn] = useState(false);
  const [authMode, setAuthMode] = useState<'cloud' | 'postgres'>('cloud');
  const [pgStatus, setPgStatus] = useState<BootstrapStatus | null>(null);
  const [pgStatusLoading, setPgStatusLoading] = useState(false);
  const [pgLoginType, setPgLoginType] = useState<'password' | 'boot' | 'bootstrap'>('password');
  const [pgDisplayName, setPgDisplayName] = useState('');
  const [pgEmail, setPgEmail] = useState('');
  const [pgPassword, setPgPassword] = useState('');
  const [pgBootPasscode, setPgBootPasscode] = useState('');

  useEffect(() => {
    if (authMode !== 'postgres' || pgStatus) return;
    setPgStatusLoading(true);
    fetch('/api/auth/bootstrap-status')
      .then((r) => r.json())
      .then((data: BootstrapStatus) => {
        setPgStatus(data);
        if (data.databaseConnected && !data.hasPasswordAdmin) {
          setPgLoginType('bootstrap');
        }
      })
      .catch(() => setPgStatus(null))
      .finally(() => setPgStatusLoading(false));
  }, [authMode, pgStatus]);

  const handleLogin = async () => {
    setSigningIn(true);
    try {
      await signInWithGoogle();
    } finally {
      setSigningIn(false);
    }
  };

  const handleRedirectLogin = async () => {
    setSigningIn(true);
    try {
      await signInWithGoogleRedirect();
    } finally {
      setSigningIn(false);
    }
  };

  const handlePostgresSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSigningIn(true);
    try {
      if (pgLoginType === 'bootstrap') {
        await bootstrapPostgresAdmin({
          displayName: pgDisplayName,
          email: pgEmail,
          password: pgPassword,
        });
      } else if (pgLoginType === 'boot') {
        await signInWithPostgres({ bootPasscode: pgBootPasscode });
      } else {
        await signInWithPostgres({ email: pgEmail, password: pgPassword });
      }
    } catch {
      // Error surfaced via authError
    } finally {
      setSigningIn(false);
    }
  };

  return (
    <div className="min-h-screen bg-canvas relative overflow-hidden flex flex-col justify-between p-6 md:p-12" dir="rtl">
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 opacity-[0.4] dark:opacity-[0.15]"
        style={{
          backgroundImage: 'radial-gradient(var(--s-300) 1px, transparent 1px)',
          backgroundSize: '28px 28px',
        }}
      />

      <header className="relative max-w-5xl w-full mx-auto flex items-center justify-between gap-4 border-b border-slate-200 dark:border-[#263934] pb-4">
        <div className="flex items-center gap-3 whitespace-nowrap shrink-0">
          <div className="w-9 h-9 rounded-lg bg-[var(--erp-sidebar-bg)] text-emerald-400 flex items-center justify-center shadow-xs">
            <Sprout className="w-5 h-5" />
          </div>
          <span className="text-lg font-bold tracking-tight text-slate-900 dark:text-[#e6ede9]">FARMER TRUST ERP</span>
        </div>
        <div className="flex items-center gap-2.5">
          <span className="text-xs font-medium text-slate-500 dark:text-[#8fa59d] whitespace-nowrap shrink-0 hidden md:inline">
            نظام إدارة وكالة أمانات المزارعين والمحاسبة
          </span>
          <PWAInstallButton />
          <ThemeSwitcher />
        </div>
      </header>

      <main className="relative max-w-5xl w-full mx-auto my-auto py-12 grid grid-cols-1 lg:grid-cols-12 gap-10 items-center">
        <div className="lg:col-span-7 space-y-6">
          <p className="text-xs font-semibold text-teal-700 dark:text-emerald-400">
            إدارة الأمانات · المبيعات النقدية والآجلة · القروض · التسويات · القيد المزدوج
          </p>
          <h1 className="text-3xl md:text-4xl font-bold text-slate-900 dark:text-[#e6ede9] leading-tight [text-wrap:balance]">
            النظام المحاسبي والتشغيلي المتكامل لوكالات تسويق المنتجات الزراعية
          </h1>
          <p className="text-base text-slate-600 dark:text-[#a8bcb4] leading-relaxed max-w-2xl">
            بيئة عمل متكاملة تضمن دقة استلام أمانات المزارعين، وتتبع المخزون بالدفعات، وإصدار فواتير البيع النقدي والآجل والمختلط، واحتساب العمولات والتسويات مع ترحيل آلي متوازن إلى دفتر الأستاذ العام والعمل دون اتصال.
          </p>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-5 pt-5 border-t border-slate-200 dark:border-[#263934]">
            <div className="space-y-1.5">
              <div className="flex items-center gap-2 text-sm font-bold text-slate-900 dark:text-[#e6ede9]">
                <span className="w-7 h-7 rounded-md bg-teal-50 dark:bg-emerald-950/50 border border-teal-100 dark:border-emerald-800/60 text-teal-700 dark:text-emerald-400 flex items-center justify-center shrink-0">
                  <Layers className="w-3.5 h-3.5" />
                </span>
                <span>أمانات ومخزون</span>
              </div>
              <p className="text-xs text-slate-500 dark:text-[#8fa59d] leading-relaxed">
                سندات استلام بالوزن والعبوة وتتبع الكميات المتبقية.
              </p>
            </div>
            <div className="space-y-1.5">
              <div className="flex items-center gap-2 text-sm font-bold text-slate-900 dark:text-[#e6ede9]">
                <span className="w-7 h-7 rounded-md bg-teal-50 dark:bg-emerald-950/50 border border-teal-100 dark:border-emerald-800/60 text-teal-700 dark:text-emerald-400 flex items-center justify-center shrink-0">
                  <FileSpreadsheet className="w-3.5 h-3.5" />
                </span>
                <span>فواتير وتسويات</span>
              </div>
              <p className="text-xs text-slate-500 dark:text-[#8fa59d] leading-relaxed">
                بيع نقدي وآجل ومختلط، مصاريف، عمولات، وسداد قروض.
              </p>
            </div>
            <div className="space-y-1.5">
              <div className="flex items-center gap-2 text-sm font-bold text-slate-900 dark:text-[#e6ede9]">
                <span className="w-7 h-7 rounded-md bg-teal-50 dark:bg-emerald-950/50 border border-teal-100 dark:border-emerald-800/60 text-teal-700 dark:text-emerald-400 flex items-center justify-center shrink-0">
                  <Scale className="w-3.5 h-3.5" />
                </span>
                <span>محاسبة وصلاحيات</span>
              </div>
              <p className="text-xs text-slate-500 dark:text-[#8fa59d] leading-relaxed">
                قيد مزدوج ذري، 13 دوراً وظيفياً، وسجل تدقيق غير قابل للتعديل.
              </p>
            </div>
          </div>
        </div>

        <div className="lg:col-span-5">
          <div className="bg-paper border border-slate-200 dark:border-[#263934] rounded-xl p-7 space-y-5 shadow-[0_10px_30px_rgba(14,34,29,0.08)]">
            <div className="space-y-2">
              <div className="flex items-center gap-2 text-teal-700 dark:text-emerald-400">
                <ShieldCheck className="w-5 h-5" />
                <span className="text-xs font-semibold">بوابة الدخول والتسجيل الموثقة</span>
              </div>
              <h2 className="text-xl font-bold text-slate-900 dark:text-[#e6ede9]">تسجيل الدخول / اختيار البيئة</h2>
              <p className="text-xs text-slate-500 dark:text-[#8fa59d] leading-relaxed">
                اختر الدخول عبر السحابة (Google / Firebase)، أو خادم PostgreSQL المحلي/الخاص، أو وضع العمل دون اتصال.
              </p>
            </div>

            <div className="grid grid-cols-2 gap-1.5 p-1 bg-slate-100 dark:bg-[#192723] rounded-lg text-xs">
              <button
                type="button"
                onClick={() => {
                  clearAuthError();
                  setAuthMode('cloud');
                }}
                className={`py-2 px-3 rounded-md font-semibold flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap ${
                  authMode === 'cloud'
                    ? 'bg-paper text-teal-800 dark:text-emerald-300 shadow-xs'
                    : 'text-slate-600 dark:text-[#a8bcb4]'
                }`}
              >
                <LogIn className="w-3.5 h-3.5" />
                Google / Firebase
              </button>
              <button
                type="button"
                onClick={() => {
                  clearAuthError();
                  setAuthMode('postgres');
                }}
                className={`py-2 px-3 rounded-md font-semibold flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap ${
                  authMode === 'postgres'
                    ? 'bg-paper text-teal-800 dark:text-emerald-300 shadow-xs'
                    : 'text-slate-600 dark:text-[#a8bcb4]'
                }`}
              >
                <Database className="w-3.5 h-3.5" />
                PostgreSQL
              </button>
            </div>

            {!isOnline && authMode === 'cloud' && (
              <div className="p-3 bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/60 rounded-lg text-xs text-amber-900 dark:text-amber-200 flex items-start gap-2">
                <WifiOff className="w-4 h-4 shrink-0 mt-0.5 text-amber-700 dark:text-amber-400" />
                <div className="flex-1 leading-relaxed">
                  <strong>لا يوجد اتصال بالإنترنت حالياً.</strong> يمكنك الدخول مباشرة بوضع العمل دون اتصال لاستعراض البيانات المخزنة وحفظ مسودات جديدة للمزامنة لاحقاً.
                </div>
              </div>
            )}

            {authError && (
              <div className="p-3 bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800/50 rounded-lg text-xs text-rose-800 dark:text-rose-300 flex items-start gap-2">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-rose-600 dark:text-rose-400" />
                <div className="flex-1 space-y-1">
                  <div>{authError}</div>
                  <button type="button" onClick={clearAuthError} className="underline font-medium cursor-pointer">
                    إخفاء التنبيه
                  </button>
                </div>
              </div>
            )}

            {authMode === 'cloud' ? (
              <div className="space-y-2.5">
                <button
                  type="button"
                  disabled={signingIn || !isOnline}
                  onClick={handleLogin}
                  className="w-full inline-flex items-center justify-center gap-3 px-5 py-3 text-sm font-semibold text-white bg-teal-700 rounded-lg hover:bg-teal-800 disabled:opacity-50 shadow-xs transition-colors cursor-pointer whitespace-nowrap"
                >
                  <LogIn className="w-4 h-4" />
                  {signingIn ? 'جارٍ التحقق من الحساب...' : 'تسجيل الدخول / التسجيل عبر Google'}
                </button>

                <button
                  type="button"
                  disabled={signingIn || !isOnline}
                  onClick={handleRedirectLogin}
                  className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-xs font-medium text-slate-700 dark:text-[#d0ded8] bg-slate-50 dark:bg-[#192723] border border-slate-300 dark:border-[#324942] rounded-lg hover:bg-slate-100 dark:hover:bg-[#20332d] disabled:opacity-50 transition-colors cursor-pointer"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  تسجيل الدخول بإعادة التوجيه (إذا تم حظر النافذة المنبثقة)
                </button>
              </div>
            ) : (
              <form onSubmit={handlePostgresSubmit} className="space-y-3">
                {pgStatusLoading ? (
                  <div className="text-xs text-slate-500 dark:text-[#8fa59d] py-2">جاري فحص حالة قاعدة PostgreSQL...</div>
                ) : pgStatus && !pgStatus.databaseConnected ? (
                  <div className="p-2.5 bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/60 rounded-lg text-[11px] text-amber-900 dark:text-amber-200">
                    {pgStatus.databaseError || 'تعذر الاتصال بقاعدة بيانات PostgreSQL على الخادم. تحقق من إعداد DATABASE_URL.'}
                  </div>
                ) : null}

                <div className="flex flex-wrap gap-1.5 text-[11px]">
                  <button
                    type="button"
                    onClick={() => setPgLoginType('password')}
                    className={`px-2.5 py-1 rounded border cursor-pointer ${
                      pgLoginType === 'password'
                        ? 'bg-teal-700 text-white border-teal-700'
                        : 'border-slate-300 dark:border-[#324942] text-slate-600 dark:text-[#a8bcb4]'
                    }`}
                  >
                    بريد وكلمة مرور
                  </button>
                  {(!pgStatus || !pgStatus.hasPasswordAdmin) && (
                    <button
                      type="button"
                      onClick={() => setPgLoginType('bootstrap')}
                      className={`px-2.5 py-1 rounded border cursor-pointer ${
                        pgLoginType === 'bootstrap'
                          ? 'bg-teal-700 text-white border-teal-700'
                          : 'border-slate-300 dark:border-[#324942] text-slate-600 dark:text-[#a8bcb4]'
                      }`}
                    >
                      تهيئة المدير الأول
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setPgLoginType('boot')}
                    className={`px-2.5 py-1 rounded border cursor-pointer ${
                      pgLoginType === 'boot'
                        ? 'bg-teal-700 text-white border-teal-700'
                        : 'border-slate-300 dark:border-[#324942] text-slate-600 dark:text-[#a8bcb4]'
                    }`}
                  >
                    رمز التهيئة الإداري
                  </button>
                </div>

                {pgLoginType === 'boot' ? (
                  <div>
                    <label className="block text-xs font-medium mb-1">رمز التهيئة (ADMIN_BOOT_PASSCODE)</label>
                    <input
                      type="password"
                      required
                      value={pgBootPasscode}
                      onChange={(e) => setPgBootPasscode(e.target.value)}
                      placeholder="أدخل رمز التهيئة الإداري"
                      className="w-full px-3 py-2 text-xs border border-slate-300 dark:border-[#324942] rounded-lg bg-paper"
                    />
                  </div>
                ) : (
                  <>
                    {pgLoginType === 'bootstrap' && (
                      <div>
                        <label className="block text-xs font-medium mb-1">اسم المدير الرئيسي</label>
                        <input
                          required
                          value={pgDisplayName}
                          onChange={(e) => setPgDisplayName(e.target.value)}
                          placeholder="مثال: مدير النظام"
                          className="w-full px-3 py-2 text-xs border border-slate-300 dark:border-[#324942] rounded-lg bg-paper"
                        />
                      </div>
                    )}
                    <div>
                      <label className="block text-xs font-medium mb-1">البريد الإلكتروني</label>
                      <input
                        type="email"
                        required
                        dir="ltr"
                        value={pgEmail}
                        onChange={(e) => setPgEmail(e.target.value)}
                        placeholder="admin@company.com"
                        className="w-full px-3 py-2 text-xs border border-slate-300 dark:border-[#324942] rounded-lg bg-paper text-left"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium mb-1">كلمة المرور (8 أحرف فأكثر)</label>
                      <input
                        type="password"
                        required
                        minLength={8}
                        value={pgPassword}
                        onChange={(e) => setPgPassword(e.target.value)}
                        placeholder="••••••••"
                        className="w-full px-3 py-2 text-xs border border-slate-300 dark:border-[#324942] rounded-lg bg-paper"
                      />
                    </div>
                  </>
                )}

                <button
                  type="submit"
                  disabled={signingIn}
                  className="w-full inline-flex items-center justify-center gap-2 px-5 py-2.5 text-sm font-semibold text-white bg-teal-700 rounded-lg hover:bg-teal-800 disabled:opacity-50 cursor-pointer whitespace-nowrap"
                >
                  <KeyRound className="w-4 h-4" />
                  {signingIn
                    ? 'جاري التحقق...'
                    : pgLoginType === 'bootstrap'
                      ? 'إنشاء المدير الرئيسي والدخول'
                      : 'دخول عبر PostgreSQL'}
                </button>
              </form>
            )}

            <button
              type="button"
              onClick={() => void enterOfflineMode()}
              className={`w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-xs font-semibold rounded-lg border transition-colors cursor-pointer ${
                !isOnline
                  ? 'bg-amber-600 hover:bg-amber-700 text-white border-amber-700 shadow-xs'
                  : 'bg-paper hover:bg-slate-50 dark:hover:bg-[#192723] text-slate-700 dark:text-[#d0ded8] border-slate-300 dark:border-[#324942]'
              }`}
            >
              <WifiOff className="w-3.5 h-3.5" />
              <span>
                الدخول في وضع العمل دون اتصال (IndexedDB)
                {offlineDrafts.length > 0 ? ` (${offlineDrafts.length} مسودة معلقة)` : ''}
              </span>
            </button>

            <div className="pt-3 border-t border-slate-100 dark:border-[#22342f] text-xs text-slate-500 dark:text-[#8fa59d] space-y-1">
              <p>يتم منح الصلاحيات التشغيلية والإدارية وفق مصفوفة الأدوار المعتمدة لدى الإدارة.</p>
              <p>يتم حفظ آخر نسخة بيانات محلياً لدعم استمرارية العمل عند انقطاع الشبكة.</p>
            </div>
          </div>
        </div>
      </main>

      <footer className="relative max-w-5xl w-full mx-auto border-t border-slate-200 dark:border-[#263934] pt-4 flex items-center justify-between text-xs text-slate-500 dark:text-[#8fa59d]">
        <span className="font-semibold text-slate-700 dark:text-[#c7d5cf]">FARMER TRUST ERP</span>
        <span>وكالة أمانات المزارعين والمبيعات والتسويات والمحاسبة</span>
      </footer>
    </div>
  );
};

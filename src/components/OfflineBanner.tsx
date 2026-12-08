import React from 'react';
import { LogIn, RefreshCw, Wifi, WifiOff } from 'lucide-react';
import { useErp } from '../context/ErpContext';

interface OfflineBannerProps {
  onOpenQueue: () => void;
}

export const OfflineBanner: React.FC<OfflineBannerProps> = ({ onOpenQueue }) => {
  const {
    isOnline,
    isOfflineSession,
    lastSyncedAt,
    offlineDrafts,
    isSyncingOffline,
    syncOfflineDrafts,
    signInWithGoogle,
  } = useErp();

  if (isOnline && !isOfflineSession && offlineDrafts.length === 0) {
    return null;
  }

  const formattedSyncTime = lastSyncedAt
    ? lastSyncedAt.slice(0, 16).replace('T', ' ')
    : null;

  return (
    <div
      className={`no-print rounded-xl border px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-xs shadow-2xs ${
        !isOnline
          ? 'bg-amber-50 dark:bg-amber-950/40 border-amber-200 dark:border-amber-800/60 text-amber-950 dark:text-amber-200'
          : 'bg-teal-50 dark:bg-emerald-950/50 border-teal-200 dark:border-emerald-800/60 text-teal-950 dark:text-emerald-200'
      }`}
    >
      <div className="flex items-center gap-2.5 min-w-0">
        <div
          className={`w-7 h-7 rounded-lg border flex items-center justify-center shrink-0 ${
            !isOnline
              ? 'bg-paper border-amber-200 dark:border-amber-800/60 text-amber-700 dark:text-amber-400'
              : 'bg-paper border-teal-200 dark:border-emerald-800/60 text-teal-700 dark:text-emerald-400'
          }`}
        >
          {!isOnline ? <WifiOff className="w-3.5 h-3.5" /> : <Wifi className="w-3.5 h-3.5" />}
        </div>
        <div className="leading-relaxed">
          {!isOnline ? (
            <span>
              <strong>وضع العمل دون اتصال:</strong> يتم استعراض البيانات المخزنة محلياً وحفظ المسودات الجديدة للمزامنة تلقائياً عند عودة الشبكة.
              {formattedSyncTime && (
                <span className="opacity-80 mr-2 font-mono">
                  (آخر مزامنة: {formattedSyncTime})
                </span>
              )}
            </span>
          ) : isOfflineSession ? (
            <span>
              <strong>الاتصال متاح الآن:</strong> أنت تعمل في الوضع المحلي غير المتصل. سجّل الدخول عبر Google لمزامنة بياناتك
              {offlineDrafts.length > 0 ? ` ورفع ${offlineDrafts.length} مسودة معلقة` : ''}.
            </span>
          ) : (
            <span>
              توجد <strong className="tabular-nums">{offlineDrafts.length}</strong> مسودة محفوظة محلياً جاهزة للمزامنة مع السحابة.
            </span>
          )}
        </div>
      </div>

      <div className="flex items-center gap-2 shrink-0">
        {isOnline && isOfflineSession && (
          <button
            type="button"
            onClick={() => void signInWithGoogle()}
            className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-3 py-1.5 font-semibold text-white hover:bg-teal-800 transition-colors cursor-pointer whitespace-nowrap"
          >
            <LogIn className="w-3.5 h-3.5" />
            <span>تسجيل الدخول للمزامنة</span>
          </button>
        )}
        {isOnline && !isOfflineSession && offlineDrafts.length > 0 && (
          <button
            type="button"
            disabled={isSyncingOffline}
            onClick={() => syncOfflineDrafts()}
            className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-3 py-1.5 font-semibold text-white hover:bg-teal-800 disabled:opacity-50 transition-colors cursor-pointer whitespace-nowrap"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isSyncingOffline ? 'animate-spin' : ''}`} />
            <span>{isSyncingOffline ? 'جاري المزامنة...' : 'مزامنة الآن'}</span>
          </button>
        )}
        {offlineDrafts.length > 0 && (
          <button
            type="button"
            onClick={onOpenQueue}
            className="rounded-lg border border-slate-200 dark:border-[#263934] bg-paper px-3 py-1.5 font-medium text-slate-700 dark:text-[#dce5e0] hover:bg-slate-50 dark:hover:bg-[#192723] transition-colors cursor-pointer whitespace-nowrap"
          >
            عرض قائمة المسودات ({offlineDrafts.length})
          </button>
        )}
      </div>
    </div>
  );
};

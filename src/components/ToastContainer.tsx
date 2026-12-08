import React, { useEffect, useRef, useState } from 'react';
import { AlertTriangle, CheckCircle2, Info, X, XCircle } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { ToastKind, ToastMessage, useErp } from '../context/ErpContext';

const KIND_STYLES: Record<
  ToastKind,
  {
    defaultTitle: string;
    containerClass: string;
    iconBoxClass: string;
    titleClass: string;
    progressClass: string;
    Icon: React.ComponentType<{ className?: string }>;
  }
> = {
  success: {
    defaultTitle: 'تمت العملية بنجاح',
    containerClass: 'border-emerald-200 dark:border-emerald-800/60 bg-paper',
    iconBoxClass: 'bg-emerald-50 dark:bg-emerald-950/60 border-emerald-200 dark:border-emerald-800/60 text-emerald-700 dark:text-emerald-400',
    titleClass: 'text-emerald-950 dark:text-emerald-200',
    progressClass: 'bg-emerald-600',
    Icon: CheckCircle2,
  },
  error: {
    defaultTitle: 'تعذر إتمام العملية',
    containerClass: 'border-rose-200 dark:border-rose-800/60 bg-paper',
    iconBoxClass: 'bg-rose-50 dark:bg-rose-950/60 border-rose-200 dark:border-rose-800/60 text-rose-700 dark:text-rose-400',
    titleClass: 'text-rose-950 dark:text-rose-200',
    progressClass: 'bg-rose-600',
    Icon: XCircle,
  },
  warning: {
    defaultTitle: 'تنبيه',
    containerClass: 'border-amber-200 dark:border-amber-800/60 bg-paper',
    iconBoxClass: 'bg-amber-50 dark:bg-amber-950/60 border-amber-200 dark:border-amber-800/60 text-amber-700 dark:text-amber-400',
    titleClass: 'text-amber-950 dark:text-amber-200',
    progressClass: 'bg-amber-500',
    Icon: AlertTriangle,
  },
  info: {
    defaultTitle: 'إشعار',
    containerClass: 'border-slate-200 dark:border-[#263934] bg-paper',
    iconBoxClass: 'bg-slate-100 dark:bg-[#192723] border-slate-200 dark:border-[#2a3f39] text-teal-700 dark:text-emerald-400',
    titleClass: 'text-slate-900 dark:text-[#e6ede9]',
    progressClass: 'bg-teal-600',
    Icon: Info,
  },
};

const ToastItem: React.FC<{
  toast: ToastMessage;
  onDismiss: (id: string) => void;
}> = ({ toast, onDismiss }) => {
  const [paused, setPaused] = useState(false);
  const [progress, setProgress] = useState(100);
  const remainingRef = useRef(toast.durationMs);
  const lastTickRef = useRef<number>(Date.now());

  useEffect(() => {
    if (toast.durationMs <= 0) return;

    lastTickRef.current = Date.now();
    if (paused) return;

    const interval = window.setInterval(() => {
      const now = Date.now();
      const elapsed = now - lastTickRef.current;
      lastTickRef.current = now;
      remainingRef.current = Math.max(0, remainingRef.current - elapsed);
      const pct = Math.max(0, (remainingRef.current / toast.durationMs) * 100);
      setProgress(pct);

      if (remainingRef.current <= 0) {
        window.clearInterval(interval);
        onDismiss(toast.id);
      }
    }, 50);

    return () => window.clearInterval(interval);
  }, [paused, toast.durationMs, toast.id, onDismiss]);

  const style = KIND_STYLES[toast.kind];
  const Icon = style.Icon;

  return (
    <motion.div
      layout
      initial={{ opacity: 0, x: -20, scale: 0.97 }}
      animate={{ opacity: 1, x: 0, scale: 1 }}
      exit={{ opacity: 0, x: -20, scale: 0.96 }}
      transition={{ duration: 0.18, ease: 'easeOut' }}
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      role={toast.kind === 'error' ? 'alert' : 'status'}
      className={`pointer-events-auto relative overflow-hidden rounded-xl border shadow-[0_10px_28px_-6px_rgba(14,34,29,0.22)] ${style.containerClass}`}
    >
      <div className="flex items-start gap-3 p-3.5">
        <div className={`w-8 h-8 rounded-lg border flex items-center justify-center shrink-0 ${style.iconBoxClass}`}>
          <Icon className="w-4 h-4" />
        </div>
        <div className="flex-1 min-w-0 space-y-0.5 pt-0.5">
          <div className={`text-xs font-bold ${style.titleClass}`}>
            {toast.title || style.defaultTitle}
          </div>
          <p className="text-xs text-slate-600 dark:text-[#a8bcb4] leading-relaxed break-words">{toast.text}</p>
        </div>
        <button
          type="button"
          onClick={() => onDismiss(toast.id)}
          aria-label="إغلاق الإشعار"
          className="p-1 -m-0.5 text-slate-400 hover:text-slate-700 dark:hover:text-white rounded-md transition-colors cursor-pointer shrink-0"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {toast.durationMs > 0 && (
        <div className="h-0.5 w-full bg-slate-100 dark:bg-[#1f302b]">
          <div
            className={`h-full transition-[width] duration-75 ease-linear ${style.progressClass}`}
            style={{ width: `${progress}%` }}
          />
        </div>
      )}
    </motion.div>
  );
};

export const ToastContainer: React.FC = () => {
  const { toasts, dismissToast } = useErp();

  return (
    <div
      dir="rtl"
      aria-live="polite"
      aria-atomic="false"
      className="no-print fixed bottom-4 left-4 z-[70] flex flex-col gap-2.5 w-[calc(100vw-2rem)] max-w-sm pointer-events-none"
    >
      <AnimatePresence initial={false}>
        {toasts.map((toast) => (
          <ToastItem key={toast.id} toast={toast} onDismiss={dismissToast} />
        ))}
      </AnimatePresence>
    </div>
  );
};

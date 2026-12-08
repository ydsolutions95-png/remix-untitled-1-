import React, { useEffect, useRef, useState } from 'react';
import { Check, Eye, Moon, Palette, Sun } from 'lucide-react';
import { THEMES, useTheme } from '../context/ThemeContext';

interface ThemeSwitcherProps {
  compact?: boolean;
  align?: 'top' | 'bottom';
  variant?: 'light' | 'sidebar';
}

export const ThemeSwitcher: React.FC<ThemeSwitcherProps> = ({
  compact = false,
  align = 'bottom',
  variant = 'light',
}) => {
  const { theme, activeTheme, isDark, setTheme } = useTheme();
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const handleOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('keydown', handleEsc);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('keydown', handleEsc);
    };
  }, [open]);

  const Icon = isDark ? Moon : theme === 'warm-paper' ? Eye : theme === 'botanical-sage' ? Palette : Sun;

  const triggerClasses =
    variant === 'sidebar'
      ? 'w-full inline-flex items-center justify-between gap-2 px-2.5 py-2 text-xs text-[#cde0db] bg-[var(--erp-sidebar-card)] border border-[var(--erp-sidebar-border)] rounded-lg hover:bg-[var(--erp-sidebar-hover)] hover:text-white transition-colors cursor-pointer whitespace-nowrap'
      : 'inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-slate-700 dark:text-[#d0ded8] bg-slate-50 dark:bg-[#192723] border border-slate-200 dark:border-[#2a3f39] rounded-lg hover:bg-slate-100 dark:hover:bg-[#20332d] transition-colors cursor-pointer whitespace-nowrap shrink-0';

  const popoverPosition =
    align === 'top'
      ? 'bottom-full mb-2 right-0 left-0 sm:left-auto sm:w-72'
      : 'top-full mt-2 left-0 w-72';

  return (
    <div ref={containerRef} className="relative">
      <button
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        title="تغيير المظهر الصحي للنظر"
        aria-expanded={open}
        className={triggerClasses}
      >
        <span className="inline-flex items-center gap-1.5 truncate">
          <Icon className="w-3.5 h-3.5 shrink-0 text-teal-600 dark:text-emerald-400" />
          {!compact && <span className="truncate">{variant === 'sidebar' ? `المظهر: ${activeTheme.name}` : 'المظهر'}</span>}
        </span>
        <span className="inline-flex items-center gap-1 shrink-0" aria-hidden="true">
          <span
            className="w-3 h-3 rounded-full border border-black/15 dark:border-white/20"
            style={{ backgroundColor: activeTheme.swatches[2] }}
          />
        </span>
      </button>

      {open && (
        <div
          className={`no-print absolute z-50 ${popoverPosition} bg-paper border border-slate-200 dark:border-[#2b3f3a] rounded-xl p-2 shadow-[0_14px_34px_rgba(14,34,29,0.18)] space-y-1`}
          dir="rtl"
        >
          <div className="px-2.5 py-1.5 border-b border-slate-100 dark:border-[#22342f] flex items-center justify-between">
            <span className="text-xs font-bold text-slate-900 dark:text-[#e6ede9]">المظاهر الصحية للنظر</span>
            <span className="text-[11px] text-slate-500 dark:text-[#8fa59d]">4 خيارات</span>
          </div>

          {THEMES.map((item) => {
            const selected = item.id === theme;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  setTheme(item.id);
                  setOpen(false);
                }}
                className={`w-full text-right p-2.5 rounded-lg flex items-center justify-between gap-3 transition-colors cursor-pointer ${
                  selected
                    ? 'bg-teal-50 dark:bg-emerald-950/60 border border-teal-200 dark:border-emerald-800/60'
                    : 'hover:bg-slate-50 dark:hover:bg-[#1b2b26] border border-transparent'
                }`}
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <div
                    className="w-9 h-7 rounded-md border border-slate-300 dark:border-[#354c45] overflow-hidden flex shrink-0"
                    aria-hidden="true"
                  >
                    <span className="w-1/3 h-full" style={{ backgroundColor: item.swatches[0] }} />
                    <span className="w-1/3 h-full" style={{ backgroundColor: item.swatches[1] }} />
                    <span className="w-1/3 h-full" style={{ backgroundColor: item.swatches[2] }} />
                  </div>
                  <div className="min-w-0">
                    <div className="text-xs font-bold text-slate-900 dark:text-[#e6ede9] truncate">
                      {item.name}
                    </div>
                    <div className="text-[11px] text-slate-500 dark:text-[#96ada4] truncate">
                      {item.subtitle}
                    </div>
                  </div>
                </div>
                {selected && <Check className="w-4 h-4 text-teal-700 dark:text-emerald-400 shrink-0" />}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
};

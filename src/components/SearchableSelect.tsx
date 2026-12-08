import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import ReactDOM from 'react-dom';
import { Check, ChevronDown, Search, X } from 'lucide-react';

export interface SearchableSelectOption {
  value: string;
  label: string;
  subLabel?: string;
  keywords?: string;
  disabled?: boolean;
}

interface DropdownRect {
  top?: number;
  bottom?: number;
  left: number;
  width: number;
  maxHeight: number;
}

function computePortalRect(triggerEl: HTMLElement | null, minWidth = 200): DropdownRect | null {
  if (!triggerEl) return null;
  const r = triggerEl.getBoundingClientRect();
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const width = Math.min(Math.max(r.width, minWidth), Math.min(400, vw - 16));
  // Align right edge to trigger right edge (RTL-friendly), clamped inside viewport
  let left = r.right - width;
  if (left < 8) left = Math.min(r.left, Math.max(8, vw - width - 8));
  if (left + width > vw - 8) left = Math.max(8, vw - width - 8);

  const spaceBelow = vh - r.bottom - 8;
  const spaceAbove = r.top - 8;
  const openUp = spaceBelow < 210 && spaceAbove > spaceBelow;
  if (openUp) {
    return {
      bottom: vh - r.top + 4,
      left,
      width,
      maxHeight: Math.min(280, Math.max(140, spaceAbove - 4)),
    };
  }
  return {
    top: r.bottom + 4,
    left,
    width,
    maxHeight: Math.min(280, Math.max(140, spaceBelow - 4)),
  };
}

import { focusNextControl } from '../utils/focusNav';

export interface SearchableSelectProps {
  value: string;
  onChange: (value: string) => void;
  options: SearchableSelectOption[];
  placeholder?: string;
  searchPlaceholder?: string;
  emptyLabel?: string;
  disabled?: boolean;
  className?: string;
  ariaLabel?: string;
  title?: string;
  variant?: 'default' | 'sidebar' | 'compact';
  triggerRef?: React.RefObject<HTMLButtonElement | null>;
  onTriggerKeyDown?: (e: React.KeyboardEvent<HTMLButtonElement>) => void;
  onSelectAdvance?: () => void;
}

export const SearchableSelect: React.FC<SearchableSelectProps> = ({
  value,
  onChange,
  options,
  placeholder = 'اختر...',
  searchPlaceholder = 'ابحث...',
  emptyLabel = 'لا توجد نتائج مطابقة',
  disabled = false,
  className = '',
  ariaLabel,
  title,
  variant = 'default',
  triggerRef: externalTriggerRef,
  onTriggerKeyDown,
  onSelectAdvance,
}) => {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [highlightIdx, setHighlightIdx] = useState(0);
  const [rect, setRect] = useState<DropdownRect | null>(null);

  const internalTriggerRef = useRef<HTMLButtonElement | null>(null);
  const portalRef = useRef<HTMLDivElement | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);

  const setTriggerRef = useCallback(
    (node: HTMLButtonElement | null) => {
      internalTriggerRef.current = node;
      if (externalTriggerRef) {
        (externalTriggerRef as React.MutableRefObject<HTMLButtonElement | null>).current = node;
      }
    },
    [externalTriggerRef]
  );

  const selectedOption = useMemo(
    () => options.find((o) => o.value === value),
    [options, value]
  );

  const filteredOptions = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return options;
    return options.filter((o) => {
      const hay = `${o.label} ${o.subLabel || ''} ${o.keywords || ''} ${o.value}`.toLowerCase();
      return hay.includes(q);
    });
  }, [options, query]);

  const updatePosition = useCallback(() => {
    setRect(computePortalRect(internalTriggerRef.current, variant === 'compact' ? 170 : 210));
  }, [variant]);

  useEffect(() => {
    if (!open) return;
    updatePosition();
    const timer = window.setTimeout(() => {
      const inp = searchInputRef.current;
      if (inp) {
        inp.focus();
        const len = inp.value.length;
        if (len > 0 && typeof inp.setSelectionRange === 'function') {
          inp.setSelectionRange(len, len);
        }
      }
    }, 10);

    const onScrollOrResize = () => updatePosition();
    const onPointerDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (internalTriggerRef.current?.contains(target)) return;
      if (portalRef.current?.contains(target)) return;
      setOpen(false);
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpen(false);
        internalTriggerRef.current?.focus();
      }
    };

    window.addEventListener('scroll', onScrollOrResize, true);
    window.addEventListener('resize', onScrollOrResize);
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('scroll', onScrollOrResize, true);
      window.removeEventListener('resize', onScrollOrResize);
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [open, updatePosition]);

  useEffect(() => {
    if (!open) {
      setQuery('');
      setHighlightIdx(0);
    } else if (!query.trim()) {
      const idx = filteredOptions.findIndex((o) => o.value === value && !o.disabled);
      setHighlightIdx(idx >= 0 ? idx : 0);
    } else {
      setHighlightIdx(0);
    }
  }, [open, value, filteredOptions.length, query]);

  const handleSelect = (opt: SearchableSelectOption, viaEnter = false) => {
    if (opt.disabled) return;
    onChange(opt.value);
    setOpen(false);
    internalTriggerRef.current?.focus();
    if (viaEnter) {
      if (onSelectAdvance) {
        window.requestAnimationFrame(() => onSelectAdvance());
      } else if (typeof document !== 'undefined' && document.body.dataset.erpEnterNav === '1') {
        window.requestAnimationFrame(() => {
          focusNextControl(internalTriggerRef.current);
        });
      }
    }
  };

  const handleTriggerKeyDown = (e: React.KeyboardEvent<HTMLButtonElement>) => {
    if (onTriggerKeyDown) {
      onTriggerKeyDown(e);
      if (e.defaultPrevented) return;
    }
    if (disabled) return;
    if (!open && e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey && e.key !== ' ') {
      e.preventDefault();
      setQuery(e.key);
      setHighlightIdx(0);
      setOpen(true);
      return;
    }
    if (!open && (e.key === 'ArrowDown' || e.key === ' ')) {
      e.preventDefault();
      setOpen(true);
    }
  };

  const handleSearchKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setHighlightIdx((i) => Math.min(Math.max(0, filteredOptions.length - 1), i + 1));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setHighlightIdx((i) => Math.max(0, i - 1));
    } else if (e.key === 'Enter') {
      e.preventDefault();
      e.stopPropagation();
      const target = filteredOptions[highlightIdx] || filteredOptions.find((o) => !o.disabled);
      if (target) handleSelect(target, true);
    } else if (e.key === 'Tab') {
      const target = filteredOptions[highlightIdx] || filteredOptions.find((o) => !o.disabled);
      if (target && query.trim()) {
        onChange(target.value);
      }
      setOpen(false);
    }
  };

  const baseTriggerCls =
    variant === 'sidebar'
      ? 'w-full flex items-center justify-between gap-1.5 bg-transparent text-white font-semibold focus:outline-none cursor-pointer text-right'
      : variant === 'compact'
        ? 'w-full flex items-center justify-between gap-1.5 px-2 py-1 border border-slate-200 dark:border-[#324942] bg-paper text-slate-900 dark:text-[#e6ede9] rounded text-xs focus:outline-none focus:ring-1 focus:ring-teal-600 text-right'
        : 'w-full flex items-center justify-between gap-2 px-3 py-2 border border-slate-300 dark:border-[#324942] bg-paper text-slate-900 dark:text-[#e6ede9] rounded-lg text-xs focus:outline-none focus:ring-1 focus:ring-teal-600 text-right';

  return (
    <>
      <button
        ref={setTriggerRef}
        type="button"
        disabled={disabled}
        aria-label={ariaLabel}
        title={title || selectedOption?.label || placeholder}
        aria-expanded={open}
        aria-haspopup="listbox"
        data-erp-control={variant === 'sidebar' ? undefined : 'true'}
        onClick={() => !disabled && setOpen((prev) => !prev)}
        onKeyDown={handleTriggerKeyDown}
        className={`${baseTriggerCls} ${disabled ? 'opacity-60 cursor-not-allowed' : 'cursor-pointer'} ${className}`}
      >
        <span className={`truncate flex-1 ${!selectedOption ? (variant === 'sidebar' ? 'text-[#90b5ab]' : 'text-slate-400 dark:text-[#738a82]') : ''}`}>
          {selectedOption ? selectedOption.label : placeholder}
        </span>
        <ChevronDown
          className={`w-3.5 h-3.5 shrink-0 transition-transform ${open ? 'rotate-180' : ''} ${
            variant === 'sidebar' ? 'text-[#90b5ab]' : 'text-slate-400 dark:text-[#8fa59d]'
          }`}
        />
      </button>

      {open &&
        rect &&
        typeof document !== 'undefined' &&
        ReactDOM.createPortal(
          <div
            ref={portalRef}
            dir="rtl"
            data-erp-dropdown="true"
            style={{
              position: 'fixed',
              top: rect.top,
              bottom: rect.bottom,
              left: rect.left,
              width: rect.width,
              zIndex: 9999,
            }}
            className="bg-paper border border-slate-200 dark:border-[#324942] rounded-xl shadow-2xl overflow-hidden flex flex-col"
          >
            <div className="p-2 border-b border-slate-200 dark:border-[#263934] bg-slate-50/80 dark:bg-[#192723] flex items-center gap-1.5">
              <Search className="w-3.5 h-3.5 text-slate-400 dark:text-[#738a82] shrink-0" />
              <input
                ref={searchInputRef}
                type="text"
                value={query}
                onChange={(e) => {
                  setQuery(e.target.value);
                  setHighlightIdx(0);
                }}
                onKeyDown={handleSearchKeyDown}
                placeholder={searchPlaceholder}
                className="w-full bg-transparent text-xs text-slate-900 dark:text-[#e6ede9] placeholder:text-slate-400 dark:placeholder:text-[#738a82] focus:outline-none"
              />
              {query && (
                <button
                  type="button"
                  onClick={() => {
                    setQuery('');
                    searchInputRef.current?.focus();
                  }}
                  className="text-slate-400 hover:text-slate-700 dark:hover:text-white cursor-pointer"
                >
                  <X className="w-3 h-3" />
                </button>
              )}
            </div>

            <div
              role="listbox"
              style={{ maxHeight: rect.maxHeight }}
              className="overflow-y-auto py-1 divide-y divide-slate-50 dark:divide-[#1f302b]"
            >
              {filteredOptions.length === 0 ? (
                <div className="px-3 py-4 text-center text-xs text-slate-500 dark:text-[#8fa59d]">
                  {emptyLabel}
                </div>
              ) : (
                filteredOptions.map((opt, idx) => {
                  const isSelected = opt.value === value;
                  const isHighlighted = idx === highlightIdx;
                  return (
                    <button
                      key={`${opt.value}_${idx}`}
                      type="button"
                      role="option"
                      aria-selected={isSelected}
                      disabled={opt.disabled}
                      onMouseEnter={() => setHighlightIdx(idx)}
                      onClick={() => handleSelect(opt, false)}
                      className={`w-full text-right px-3 py-2 text-xs flex items-center justify-between gap-2 transition-colors ${
                        opt.disabled
                          ? 'opacity-45 cursor-not-allowed text-slate-400'
                          : isSelected
                            ? 'bg-teal-50 dark:bg-emerald-950/60 text-teal-800 dark:text-emerald-300 font-semibold cursor-pointer'
                            : isHighlighted
                              ? 'bg-slate-100 dark:bg-[#1f302b] text-slate-900 dark:text-[#e6ede9] cursor-pointer'
                              : 'text-slate-700 dark:text-[#c7d5cf] hover:bg-slate-50 dark:hover:bg-[#192723] cursor-pointer'
                      }`}
                    >
                      <div className="min-w-0 flex-1">
                        <div className="truncate">{opt.label}</div>
                        {opt.subLabel && (
                          <div className="text-[10px] text-slate-400 dark:text-[#738a82] truncate">
                            {opt.subLabel}
                          </div>
                        )}
                      </div>
                      {isSelected && <Check className="w-3.5 h-3.5 text-teal-700 dark:text-emerald-400 shrink-0" />}
                    </button>
                  );
                })
              )}
            </div>
          </div>,
          document.body
        )}
    </>
  );
};

export interface MultiSelectDropdownProps {
  values: string[];
  onChange: (values: string[]) => void;
  options: SearchableSelectOption[];
  allLabel?: string;
  searchPlaceholder?: string;
  disabled?: boolean;
  className?: string;
  ariaLabel?: string;
}

export const MultiSelectDropdown: React.FC<MultiSelectDropdownProps> = ({
  values,
  onChange,
  options,
  allLabel = 'الكل',
  searchPlaceholder = 'ابحث...',
  disabled = false,
  className = '',
  ariaLabel,
}) => {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [rect, setRect] = useState<DropdownRect | null>(null);

  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const portalRef = useRef<HTMLDivElement | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);

  const filteredOptions = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return options;
    return options.filter((o) =>
      `${o.label} ${o.subLabel || ''} ${o.keywords || ''} ${o.value}`.toLowerCase().includes(q)
    );
  }, [options, query]);

  const updatePosition = useCallback(() => {
    setRect(computePortalRect(triggerRef.current, 220));
  }, []);

  useEffect(() => {
    if (!open) {
      setQuery('');
      return;
    }
    updatePosition();
    const timer = window.setTimeout(() => {
      const inp = searchInputRef.current;
      if (inp) {
        inp.focus();
        const len = inp.value.length;
        if (len > 0 && typeof inp.setSelectionRange === 'function') {
          inp.setSelectionRange(len, len);
        }
      }
    }, 10);
    const onScrollOrResize = () => updatePosition();
    const onPointerDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (triggerRef.current?.contains(target) || portalRef.current?.contains(target)) return;
      setOpen(false);
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpen(false);
        triggerRef.current?.focus();
      }
    };
    window.addEventListener('scroll', onScrollOrResize, true);
    window.addEventListener('resize', onScrollOrResize);
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('scroll', onScrollOrResize, true);
      window.removeEventListener('resize', onScrollOrResize);
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [open, updatePosition]);

  const toggleVal = (val: string) => {
    if (values.includes(val)) {
      onChange(values.filter((v) => v !== val));
    } else {
      onChange([...values, val]);
    }
  };

  const summaryText = useMemo(() => {
    if (values.length === 0) return allLabel;
    if (values.length === 1) {
      return options.find((o) => o.value === values[0])?.label || values[0];
    }
    return `${values.length} محدد`;
  }, [values, options, allLabel]);

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        disabled={disabled}
        aria-label={ariaLabel}
        aria-expanded={open}
        aria-haspopup="listbox"
        data-erp-control="true"
        onClick={() => !disabled && setOpen((p) => !p)}
        onKeyDown={(e) => {
          if (disabled) return;
          if (!open && e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey && e.key !== ' ') {
            e.preventDefault();
            setQuery(e.key);
            setOpen(true);
          } else if (!open && (e.key === 'ArrowDown' || e.key === ' ')) {
            e.preventDefault();
            setOpen(true);
          }
        }}
        className={`w-full flex items-center justify-between gap-2 px-3 py-2 border border-slate-300 dark:border-[#324942] bg-paper text-slate-900 dark:text-[#e6ede9] rounded-lg text-xs focus:outline-none focus:ring-1 focus:ring-teal-600 text-right ${
          disabled ? 'opacity-60 cursor-not-allowed' : 'cursor-pointer'
        } ${className}`}
      >
        <span className="truncate flex-1">{summaryText}</span>
        <ChevronDown className={`w-3.5 h-3.5 shrink-0 text-slate-400 transition-transform ${open ? 'rotate-180' : ''}`} />
      </button>

      {open &&
        rect &&
        typeof document !== 'undefined' &&
        ReactDOM.createPortal(
          <div
            ref={portalRef}
            dir="rtl"
            data-erp-dropdown="true"
            style={{
              position: 'fixed',
              top: rect.top,
              bottom: rect.bottom,
              left: rect.left,
              width: rect.width,
              zIndex: 9999,
            }}
            className="bg-paper border border-slate-200 dark:border-[#324942] rounded-xl shadow-2xl overflow-hidden flex flex-col"
          >
            <div className="p-2 border-b border-slate-200 dark:border-[#263934] bg-slate-50/80 dark:bg-[#192723] space-y-1.5">
              <div className="flex items-center gap-1.5">
                <Search className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                <input
                  ref={searchInputRef}
                  type="text"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder={searchPlaceholder}
                  className="w-full bg-transparent text-xs text-slate-900 dark:text-[#e6ede9] focus:outline-none"
                />
              </div>
              <div className="flex items-center justify-between text-[11px] pt-1 border-t border-slate-200/70 dark:border-[#263934]">
                <button
                  type="button"
                  onClick={() => onChange(options.map((o) => o.value))}
                  className="text-teal-700 dark:text-emerald-400 hover:underline font-medium cursor-pointer"
                >
                  تحديد الكل
                </button>
                <button
                  type="button"
                  onClick={() => onChange([])}
                  className="text-slate-500 dark:text-[#8fa59d] hover:underline cursor-pointer"
                >
                  إلغاء التحديد ({allLabel})
                </button>
              </div>
            </div>

            <div style={{ maxHeight: rect.maxHeight }} className="overflow-y-auto py-1">
              {filteredOptions.length === 0 ? (
                <div className="px-3 py-4 text-center text-xs text-slate-500">لا توجد نتائج</div>
              ) : (
                filteredOptions.map((opt) => {
                  const checked = values.includes(opt.value);
                  return (
                    <label
                      key={opt.value}
                      className="flex items-center gap-2 px-3 py-2 text-xs text-slate-700 dark:text-[#c7d5cf] hover:bg-slate-50 dark:hover:bg-[#192723] cursor-pointer"
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => toggleVal(opt.value)}
                        className="w-3.5 h-3.5 accent-teal-700 rounded cursor-pointer"
                      />
                      <span className="truncate flex-1">{opt.label}</span>
                      {opt.subLabel && (
                        <span className="text-[10px] text-slate-400 dark:text-[#738a82]">{opt.subLabel}</span>
                      )}
                    </label>
                  );
                })
              )}
            </div>
          </div>,
          document.body
        )}
    </>
  );
};


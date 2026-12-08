import React, { useMemo, useRef, useState } from 'react';

interface DescriptionAutocompleteInputProps {
  value: string;
  onChange: (value: string) => void;
  suggestions: string[];
  placeholder?: string;
  className?: string;
  disabled?: boolean;
}

export const DescriptionAutocompleteInput: React.FC<DescriptionAutocompleteInputProps> = ({
  value,
  onChange,
  suggestions,
  placeholder = 'البيان...',
  className = 'w-full min-w-[140px] bg-paper border border-slate-300 dark:border-[#324942] text-slate-900 dark:text-[#e6ede9] rounded px-2 py-1',
  disabled = false,
}) => {
  const [open, setOpen] = useState(false);
  const [highlightedIndex, setHighlightedIndex] = useState(0);
  const containerRef = useRef<HTMLDivElement | null>(null);

  const filtered = useMemo(() => {
    const q = value.trim().toLowerCase();
    const list = q
      ? suggestions.filter((s) => s.toLowerCase().includes(q) && s !== value)
      : suggestions;
    return list.slice(0, 12);
  }, [suggestions, value]);

  const selectItem = (item: string) => {
    onChange(item);
    setOpen(false);
    setHighlightedIndex(0);
  };

  return (
    <div ref={containerRef} className="relative">
      <input
        type="text"
        value={value}
        disabled={disabled}
        data-erp-control="true"
        aria-expanded={open && filtered.length > 0}
        aria-autocomplete="list"
        onFocus={() => {
          setOpen(true);
          setHighlightedIndex(0);
        }}
        onBlur={() => {
          setTimeout(() => setOpen(false), 120);
        }}
        onChange={(e) => {
          onChange(e.target.value);
          setOpen(true);
          setHighlightedIndex(0);
        }}
        onKeyDown={(e) => {
          if (!open || filtered.length === 0) return;
          if (e.key === 'ArrowDown') {
            e.preventDefault();
            setHighlightedIndex((prev) => (prev + 1) % filtered.length);
          } else if (e.key === 'ArrowUp') {
            e.preventDefault();
            setHighlightedIndex((prev) => (prev - 1 + filtered.length) % filtered.length);
          } else if (e.key === 'Enter') {
            const chosen = filtered[highlightedIndex];
            if (chosen) {
              e.preventDefault();
              selectItem(chosen);
            }
          } else if (e.key === 'Escape') {
            e.preventDefault();
            setOpen(false);
          }
        }}
        placeholder={placeholder}
        className={className}
      />

      {open && !disabled && filtered.length > 0 && (
        <ul
          data-erp-dropdown="true"
          role="listbox"
          className="absolute right-0 left-0 top-full mt-1 z-50 max-h-48 overflow-y-auto bg-paper border border-slate-300 dark:border-[#324942] rounded-lg shadow-lg text-xs divide-y divide-slate-100 dark:divide-[#22342f]"
        >
          {filtered.map((item, idx) => (
            <li
              key={item}
              role="option"
              aria-selected={idx === highlightedIndex}
              onMouseDown={(e) => {
                e.preventDefault();
                selectItem(item);
              }}
              onMouseEnter={() => setHighlightedIndex(idx)}
              className={`px-2.5 py-1.5 cursor-pointer truncate ${
                idx === highlightedIndex
                  ? 'bg-teal-50 dark:bg-emerald-950/60 text-teal-900 dark:text-emerald-200 font-semibold'
                  : 'text-slate-800 dark:text-[#dce5e0] hover:bg-slate-50 dark:hover:bg-[#192723]'
              }`}
            >
              {item}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
};

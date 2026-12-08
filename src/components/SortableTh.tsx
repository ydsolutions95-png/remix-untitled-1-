import React from 'react';
import { ArrowDown, ArrowUp, ArrowUpDown } from 'lucide-react';
import { SortState } from '../types/accounting';

interface SortableThProps {
  label: string;
  sortKey: string;
  sort: SortState<string> | null;
  onSort: (key: string) => void;
  className?: string;
  align?: 'right' | 'left' | 'center';
}

export const SortableTh: React.FC<SortableThProps> = ({
  label,
  sortKey,
  sort,
  onSort,
  className = '',
  align = 'right',
}) => {
  const isActive = sort?.key === sortKey;
  const justify =
    align === 'left' ? 'justify-end' : align === 'center' ? 'justify-center' : 'justify-start';

  return (
    <th className={className}>
      <button
        type="button"
        onClick={() => onSort(sortKey)}
        className={`w-full inline-flex items-center gap-1 ${justify} font-semibold hover:text-teal-700 dark:hover:text-emerald-300 cursor-pointer select-none whitespace-nowrap`}
        title="انقر لترتيب البيانات تصاعدياً أو تنازلياً"
      >
        <span>{label}</span>
        {isActive ? (
          sort.direction === 'asc' ? (
            <ArrowUp className="w-3 h-3 text-teal-700 dark:text-emerald-400 shrink-0" />
          ) : (
            <ArrowDown className="w-3 h-3 text-teal-700 dark:text-emerald-400 shrink-0" />
          )
        ) : (
          <ArrowUpDown className="w-3 h-3 opacity-40 shrink-0" />
        )}
      </button>
    </th>
  );
};

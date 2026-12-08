import React, { useEffect, useMemo, useState } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { SearchableSelect } from './SearchableSelect';

export function usePagination<T>(items: readonly T[], defaultPageSize = 25) {
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(defaultPageSize);

  const totalItems = items.length;
  const effectiveSize = pageSize <= 0 ? Math.max(1, totalItems) : pageSize;
  const totalPages = Math.max(1, Math.ceil(totalItems / effectiveSize));

  useEffect(() => {
    if (page > totalPages) {
      setPage(totalPages);
    }
  }, [page, totalPages]);

  const safePage = Math.min(page, totalPages);

  const paginatedItems = useMemo(() => {
    if (pageSize <= 0) return items as T[];
    const start = (safePage - 1) * pageSize;
    return items.slice(start, start + pageSize);
  }, [items, safePage, pageSize]);

  return {
    page: safePage,
    pageSize,
    totalItems,
    totalPages,
    paginatedItems,
    setPage,
    setPageSize: (next: number) => {
      setPageSize(next);
      setPage(1);
    },
  };
}

interface PaginationControlsProps {
  page: number;
  pageSize: number;
  totalItems: number;
  totalPages: number;
  onPageChange: (page: number) => void;
  onPageSizeChange: (size: number) => void;
}

export const PaginationControls: React.FC<PaginationControlsProps> = ({
  page,
  pageSize,
  totalItems,
  totalPages,
  onPageChange,
  onPageSizeChange,
}) => {
  if (totalItems === 0) return null;

  const startRow = pageSize <= 0 ? 1 : (page - 1) * pageSize + 1;
  const endRow = pageSize <= 0 ? totalItems : Math.min(totalItems, page * pageSize);

  return (
    <div
      className="no-print flex flex-wrap items-center justify-between gap-3 px-4 py-2.5 border-t border-slate-200 dark:border-[#263934] bg-slate-50/70 dark:bg-[#192723]/70 text-xs text-slate-600 dark:text-[#a8bcb4] tabular-nums"
      dir="rtl"
    >
      <div className="flex items-center gap-2">
        <span>
          عرض <strong className="text-slate-900 dark:text-[#e6ede9]">{startRow}</strong> -{' '}
          <strong className="text-slate-900 dark:text-[#e6ede9]">{endRow}</strong> من أصل{' '}
          <strong className="text-slate-900 dark:text-[#e6ede9]">{totalItems}</strong> سجل
        </span>
        <span className="text-slate-300 dark:text-[#324942]">|</span>
        <div className="inline-flex items-center gap-1.5">
          <span>الصفوف:</span>
          <div className="w-20">
            <SearchableSelect
              variant="compact"
              value={String(pageSize)}
              onChange={(val) => onPageSizeChange(Number(val))}
              options={[
                { value: '25', label: '25' },
                { value: '50', label: '50' },
                { value: '100', label: '100' },
                { value: '0', label: 'الكل' },
              ]}
            />
          </div>
        </div>
      </div>

      {totalPages > 1 && pageSize > 0 && (
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            disabled={page <= 1}
            onClick={() => onPageChange(Math.max(1, page - 1))}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md border border-slate-300 dark:border-[#324942] bg-paper text-slate-700 dark:text-[#c7d5cf] hover:bg-slate-100 dark:hover:bg-[#1f302b] disabled:opacity-40 cursor-pointer disabled:cursor-not-allowed"
          >
            <ChevronRight className="w-3.5 h-3.5" />
            السابق
          </button>
          <span className="px-2 font-medium text-slate-700 dark:text-[#dce5e0]">
            صفحة {page} / {totalPages}
          </span>
          <button
            type="button"
            disabled={page >= totalPages}
            onClick={() => onPageChange(Math.min(totalPages, page + 1))}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md border border-slate-300 dark:border-[#324942] bg-paper text-slate-700 dark:text-[#c7d5cf] hover:bg-slate-100 dark:hover:bg-[#1f302b] disabled:opacity-40 cursor-pointer disabled:cursor-not-allowed"
          >
            التالي
            <ChevronLeft className="w-3.5 h-3.5" />
          </button>
        </div>
      )}
    </div>
  );
};

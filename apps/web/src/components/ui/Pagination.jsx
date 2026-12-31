import React from 'react';
import { ChevronLeft, ChevronRight, ChevronsLeft, ChevronsRight } from 'lucide-react';

export const Pagination = ({
    page = 1,
    pageSize = 20,
    totalCount = 0,
    onPageChange,
    onPageSizeChange,
    pageSizeOptions = [10, 20, 50, 100],
    loading = false,
    compact = false,
    className = '',
}) => {
    const safePage = Math.max(1, Number(page) || 1);
    const safePageSize = Math.max(1, Number(pageSize) || 20);
    const safeTotal = Math.max(0, Number(totalCount) || 0);
    const totalPages = Math.max(1, Math.ceil(safeTotal / safePageSize));
    const startRecord = safeTotal === 0 ? 0 : (safePage - 1) * safePageSize + 1;
    const endRecord = Math.min(safePage * safePageSize, safeTotal);

    const handlePrevious = () => {
        if (safePage > 1 && !loading) onPageChange?.(safePage - 1);
    };

    const handleNext = () => {
        if (safePage < totalPages && !loading) onPageChange?.(safePage + 1);
    };

    const handleFirst = () => {
        if (safePage !== 1 && !loading) onPageChange?.(1);
    };

    const handleLast = () => {
        if (safePage !== totalPages && !loading) onPageChange?.(totalPages);
    };

    const getPageNumbers = () => {
        const pages = [];
        const maxVisible = 5;
        let start = Math.max(1, safePage - Math.floor(maxVisible / 2));
        const end = Math.min(totalPages, start + maxVisible - 1);
        if (end - start + 1 < maxVisible) {
            start = Math.max(1, end - maxVisible + 1);
        }
        for (let i = start; i <= end; i += 1) {
            pages.push(i);
        }
        return pages;
    };

    if (compact) {
        return (
            <div className={`flex items-center justify-between gap-2 px-3 py-2 bg-surface border-t border-border text-[11px] text-text-2 select-none shrink-0 w-full ${className}`}>
                <span className="truncate">
                    <strong className="font-semibold text-text-1">{startRecord}</strong>–
                    <strong className="font-semibold text-text-1">{endRecord}</strong> of{' '}
                    <strong className="font-semibold text-text-1">{safeTotal}</strong>
                </span>
                <div className="flex items-center gap-1 shrink-0">
                    <button
                        type="button"
                        aria-label="Previous page"
                        onClick={handlePrevious}
                        disabled={safePage <= 1 || loading}
                        className="p-1.5 rounded-lg border border-border text-text-1 hover:bg-surface-elevated disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
                    >
                        <ChevronLeft size={14} />
                    </button>
                    <span className="px-1.5 font-medium text-text-1 tabular-nums">
                        {safePage}/{totalPages}
                    </span>
                    <button
                        type="button"
                        aria-label="Next page"
                        onClick={handleNext}
                        disabled={safePage >= totalPages || loading}
                        className="p-1.5 rounded-lg border border-border text-text-1 hover:bg-surface-elevated disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
                    >
                        <ChevronRight size={14} />
                    </button>
                </div>
            </div>
        );
    }

    return (
        <div className={`flex flex-col sm:flex-row items-center justify-between gap-2.5 sm:gap-4 px-3 sm:px-6 py-2.5 sm:py-3 bg-surface border-t border-border text-xs text-text-2 select-none shrink-0 w-full overflow-hidden ${className}`}>
            {/* Record summary & Page size selector */}
            <div className="flex items-center justify-between sm:justify-start gap-3 w-full sm:w-auto text-[11px] sm:text-xs">
                <span className="truncate">
                    Showing <strong className="font-semibold text-text-1">{startRecord}</strong>–
                    <strong className="font-semibold text-text-1">{endRecord}</strong> of{' '}
                    <strong className="font-semibold text-text-1">{safeTotal}</strong>
                </span>

                {onPageSizeChange && (
                    <div className="flex items-center gap-1.5 shrink-0">
                        <span className="hidden md:inline text-text-2">Rows:</span>
                        <select
                            aria-label="Rows per page"
                            value={safePageSize}
                            onChange={(e) => onPageSizeChange(Number(e.target.value))}
                            disabled={loading}
                            className="bg-surface-elevated border border-border rounded-lg px-1.5 py-0.5 sm:px-2 sm:py-1 text-[11px] sm:text-xs text-text-1 focus:outline-none focus:ring-2 focus:ring-primary/40 cursor-pointer"
                        >
                            {pageSizeOptions.map((opt) => (
                                <option key={opt} value={opt}>
                                    {opt} / page
                                </option>
                            ))}
                        </select>
                    </div>
                )}
            </div>

            {/* Navigation buttons */}
            <div className="flex items-center justify-center gap-1 w-full sm:w-auto shrink-0">
                <button
                    type="button"
                    aria-label="First page"
                    onClick={handleFirst}
                    disabled={safePage <= 1 || loading}
                    className="hidden md:inline-flex p-1.5 rounded-lg border border-border text-text-1 hover:bg-surface-elevated disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
                    title="First page"
                >
                    <ChevronsLeft size={14} />
                </button>

                <button
                    type="button"
                    aria-label="Previous page"
                    onClick={handlePrevious}
                    disabled={safePage <= 1 || loading}
                    className="p-1.5 rounded-lg border border-border text-text-1 hover:bg-surface-elevated disabled:opacity-40 disabled:cursor-not-allowed transition-colors inline-flex items-center gap-1 px-2 text-xs font-medium"
                    title="Previous page"
                >
                    <ChevronLeft size={14} />
                    <span className="hidden sm:inline">Prev</span>
                </button>

                <span className="inline-flex sm:hidden px-2 text-[11px] font-semibold text-text-1 tabular-nums">
                    {safePage} / {totalPages}
                </span>

                <div className="hidden sm:flex items-center gap-1 mx-1">
                    {getPageNumbers().map((num) => (
                        <button
                            key={num}
                            type="button"
                            aria-label={`Page ${num}`}
                            aria-current={num === safePage ? 'page' : undefined}
                            onClick={() => onPageChange?.(num)}
                            disabled={loading}
                            className={`min-w-[28px] h-7 px-2 rounded-lg font-medium text-xs transition-colors tabular-nums ${
                                num === safePage
                                    ? 'bg-primary text-primary-foreground'
                                    : 'border border-border hover:bg-surface-elevated text-text-1'
                            }`}
                        >
                            {num}
                        </button>
                    ))}
                </div>

                <button
                    type="button"
                    aria-label="Next page"
                    onClick={handleNext}
                    disabled={safePage >= totalPages || loading}
                    className="p-1.5 rounded-lg border border-border text-text-1 hover:bg-surface-elevated disabled:opacity-40 disabled:cursor-not-allowed transition-colors inline-flex items-center gap-1 px-2 text-xs font-medium"
                    title="Next page"
                >
                    <span className="hidden sm:inline">Next</span>
                    <ChevronRight size={14} />
                </button>

                <button
                    type="button"
                    aria-label="Last page"
                    onClick={handleLast}
                    disabled={safePage >= totalPages || loading}
                    className="hidden md:inline-flex p-1.5 rounded-lg border border-border text-text-1 hover:bg-surface-elevated disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
                    title="Last page"
                >
                    <ChevronsRight size={14} />
                </button>
            </div>
        </div>
    );
};

export default Pagination;

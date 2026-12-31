import React from 'react';
import { CheckSquare, Loader2 } from 'lucide-react';

export const BulkActionToolbar = ({
    selectedCount = 0,
    onClearSelection,
    processing = false,
    processingText = 'Processing...',
    children,
    className = '',
}) => {
    if (selectedCount === 0) return null;

    return (
        <div className={`flex flex-wrap items-center justify-between gap-3 px-4 py-2.5 bg-primary/10 border border-primary/25 rounded-xl text-xs text-text-1 animate-in fade-in slide-in-from-top-2 duration-200 ${className}`}>
            <div className="flex items-center gap-2">
                <CheckSquare size={16} className="text-primary shrink-0" />
                <span className="font-semibold">
                    {selectedCount} item{selectedCount > 1 ? 's' : ''} selected
                </span>
                <button
                    type="button"
                    onClick={onClearSelection}
                    disabled={processing}
                    className="ml-1 text-primary hover:underline font-medium disabled:opacity-50"
                >
                    Clear selection
                </button>
            </div>

            <div className="flex flex-wrap items-center gap-2">
                {processing ? (
                    <div className="flex items-center gap-2 text-primary font-medium">
                        <Loader2 size={14} className="animate-spin" />
                        <span>{processingText}</span>
                    </div>
                ) : (
                    children
                )}
            </div>
        </div>
    );
};

export default BulkActionToolbar;

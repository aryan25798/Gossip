import React, { useEffect } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';
import { cn } from '../../lib/utils';

export function Dialog({
    open,
    onClose,
    title,
    description,
    children,
    className,
    maxWidthClass = 'max-w-lg',
}) {
    useEffect(() => {
        if (!open) return;
        const onKeyDown = (e) => {
            if (e.key === 'Escape') onClose?.();
        };
        document.addEventListener('keydown', onKeyDown);
        return () => document.removeEventListener('keydown', onKeyDown);
    }, [open, onClose]);

    if (!open) return null;

    const content = (
        <div
            className="fixed inset-0 z-[200] flex items-center justify-center p-4 bg-black/55 backdrop-blur-sm animate-in fade-in"
            onClick={() => onClose?.()}
            role="presentation"
        >
            <div
                role="dialog"
                aria-modal="true"
                aria-label={title || 'Dialog'}
                className={cn(
                    'w-full rounded-3xl liquid-card overflow-hidden flex flex-col max-h-[88dvh] animate-in zoom-in-95',
                    maxWidthClass,
                    className
                )}
                onClick={(e) => e.stopPropagation()}
            >
                {(title || onClose) && (
                    <div className="flex items-start justify-between gap-3 px-5 py-4 border-b border-border/50 shrink-0">
                        <div className="min-w-0">
                            {title && <h2 className="text-base font-bold text-text-1 truncate">{title}</h2>}
                            {description && <p className="text-xs text-text-2 mt-0.5">{description}</p>}
                        </div>
                        {onClose && (
                            <button
                                type="button"
                                onClick={onClose}
                                aria-label="Close dialog"
                                className="p-1.5 rounded-xl text-text-2 hover:text-text-1 hover:bg-surface-elevated transition-colors shrink-0"
                            >
                                <X className="w-4 h-4" />
                            </button>
                        )}
                    </div>
                )}
                <div className="flex-1 overflow-y-auto custom-scrollbar">{children}</div>
            </div>
        </div>
    );

    return typeof document !== 'undefined' ? createPortal(content, document.body) : content;
}

export default Dialog;

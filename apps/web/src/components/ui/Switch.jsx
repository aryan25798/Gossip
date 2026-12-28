import React from 'react';
import { cn } from '../../lib/utils';

export function Switch({ checked, onChange, disabled = false, label, description, className }) {
    return (
        <div className={cn('flex items-center justify-between gap-4', className)}>
            {(label || description) && (
                <div className="min-w-0 flex-1">
                    {label && <p className="text-sm font-semibold text-text-1">{label}</p>}
                    {description && <p className="text-xs text-text-2 mt-0.5 leading-relaxed">{description}</p>}
                </div>
            )}
            <button
                type="button"
                role="switch"
                aria-checked={Boolean(checked)}
                aria-label={label || 'Toggle'}
                disabled={disabled}
                onClick={() => onChange?.(!checked)}
                className={cn(
                    'relative inline-flex h-6 w-11 shrink-0 cursor-pointer items-center rounded-full border-2 border-transparent transition-colors duration-200 focus:outline-none focus-visible:ring-2 focus-visible:ring-primary/50 disabled:opacity-50 disabled:cursor-not-allowed',
                    checked ? 'bg-primary' : 'bg-slate-300 dark:bg-slate-700'
                )}
            >
                <span
                    className={cn(
                        'pointer-events-none inline-block h-5 w-5 rounded-full bg-white shadow-sm transform transition-transform duration-200',
                        checked ? 'translate-x-5' : 'translate-x-0'
                    )}
                />
            </button>
        </div>
    );
}

export default Switch;

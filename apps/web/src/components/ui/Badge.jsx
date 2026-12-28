import React from 'react';
import { cn } from '../../lib/utils';

const VARIANT_CLASSES = {
    default: 'bg-surface-elevated text-text-1 border border-border/60',
    primary: 'bg-primary/12 text-primary border border-primary/25',
    success: 'bg-emerald-500/12 text-emerald-700 dark:text-emerald-300 border border-emerald-500/25',
    warning: 'bg-amber-500/12 text-amber-700 dark:text-amber-300 border border-amber-500/25',
    destructive: 'bg-rose-500/12 text-rose-700 dark:text-rose-300 border border-rose-500/25',
    muted: 'bg-muted text-text-2 border border-border/40',
};

export function Badge({ children, variant = 'default', className }) {
    return (
        <span
            className={cn(
                'inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold whitespace-nowrap',
                VARIANT_CLASSES[variant] || VARIANT_CLASSES.default,
                className
            )}
        >
            {children}
        </span>
    );
}

export default Badge;

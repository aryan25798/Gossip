import React from 'react';
import { cn } from '../../lib/utils';

const TONE_MAP = {
    emerald: 'bg-primary/12 text-primary border border-primary/15',
    ocean: 'bg-secondary/12 text-secondary border border-secondary/15',
    violet: 'bg-indigo-500/12 text-indigo-600 dark:text-indigo-400 border border-indigo-500/15',
    amber: 'bg-warning/15 text-warning border border-warning/20',
    rose: 'bg-destructive/12 text-destructive border border-destructive/15',
    slate: 'bg-surface-elevated text-text-1 border border-border',
    glass: 'bg-surface-elevated text-text-1 border border-border',
};

const SIZE_MAP = {
    xs: 'w-7 h-7 rounded-lg',
    sm: 'w-9 h-9 rounded-xl',
    md: 'w-10 h-10 rounded-xl',
    lg: 'w-12 h-12 rounded-2xl',
    xl: 'w-16 h-16 rounded-2xl',
};

/**
 * Calm tonal icon container aligned with the Gossip design system.
 * Preserves the LiquidIcon export name/API for backwards compatibility.
 */
export function LiquidIcon({
    children,
    tone = 'emerald',
    size = 'md',
    interactive = true,
    className,
}) {
    return (
        <span
            className={cn(
                'inline-flex shrink-0 items-center justify-center',
                TONE_MAP[tone] || TONE_MAP.emerald,
                SIZE_MAP[size] || SIZE_MAP.md,
                interactive && 'transition-colors duration-150',
                className
            )}
        >
            <span className="flex items-center justify-center">
                {children}
            </span>
        </span>
    );
}

/**
 * Clean geometric Gossip brand mark.
 */
export function GossipLogo({ size = 40, className }) {
    const id = React.useId();
    return (
        <svg
            width={size}
            height={size}
            viewBox="0 0 64 64"
            fill="none"
            xmlns="http://www.w3.org/2000/svg"
            className={cn('shrink-0', className)}
            aria-label="Gossip"
        >
            <defs>
                <linearGradient id={`${id}-bg`} x1="8" y1="6" x2="56" y2="58" gradientUnits="userSpaceOnUse">
                    <stop offset="0%" stopColor="#0f766e" />
                    <stop offset="100%" stopColor="#0ea5a0" />
                </linearGradient>
            </defs>
            <rect x="4" y="4" width="56" height="56" rx="16" fill={`url(#${id}-bg)`} />
            <path
                d="M19 27.5C19 22.2533 23.4772 18 29 18H35C40.5228 18 45 22.2533 45 27.5C45 32.7467 40.5228 37 35 37H29.2L22.5 42.2C21.6 42.9 20.3 42.25 20.4 41.1L20.8 35.1C19.65 32.95 19 30.35 19 27.5Z"
                fill="#FFFFFF"
            />
            <circle cx="27" cy="27.5" r="2.2" fill="#0f766e" />
            <circle cx="32" cy="27.5" r="2.2" fill="#0f766e" />
            <circle cx="37" cy="27.5" r="2.2" fill="#0f766e" />
        </svg>
    );
}

export default LiquidIcon;

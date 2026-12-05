import React from 'react';
import { cn } from '../../lib/utils';

const TONE_MAP = {
    emerald: 'from-emerald-400 via-teal-500 to-cyan-600 shadow-teal-500/30',
    ocean: 'from-sky-400 via-blue-500 to-indigo-600 shadow-blue-500/30',
    violet: 'from-violet-400 via-purple-500 to-fuchsia-600 shadow-purple-500/30',
    amber: 'from-amber-400 via-orange-500 to-rose-500 shadow-orange-500/30',
    rose: 'from-rose-400 via-pink-500 to-red-600 shadow-rose-500/30',
    slate: 'from-slate-500 via-slate-600 to-slate-800 shadow-slate-600/25',
    glass: 'from-white/80 to-white/40 dark:from-white/15 dark:to-white/5 text-text-1 shadow-slate-900/10',
};

const SIZE_MAP = {
    xs: 'w-7 h-7 rounded-[10px]',
    sm: 'w-9 h-9 rounded-[12px]',
    md: 'w-11 h-11 rounded-[15px]',
    lg: 'w-14 h-14 rounded-[19px]',
    xl: 'w-20 h-20 rounded-[26px]',
};

/**
 * HyperOS / ColorOS-inspired glossy 3D squircle icon container.
 * Uses subtle top specular highlight, inner bevel, and smooth gradient depth.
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
                'relative inline-flex shrink-0 items-center justify-center overflow-hidden bg-gradient-to-br text-white shadow-lg',
                TONE_MAP[tone] || TONE_MAP.emerald,
                SIZE_MAP[size] || SIZE_MAP.md,
                interactive && 'transition-transform duration-200 hover:scale-[1.05] active:scale-[0.96]',
                className
            )}
        >
            {/* Top-left liquid specular highlight */}
            <span
                aria-hidden="true"
                className="pointer-events-none absolute inset-x-0 top-0 h-1/2 bg-gradient-to-b from-white/40 via-white/10 to-transparent"
            />
            {/* Inner subtle glass rim */}
            <span
                aria-hidden="true"
                className="pointer-events-none absolute inset-0 rounded-[inherit] ring-1 ring-inset ring-white/35 dark:ring-white/20"
            />
            <span className="relative z-10 flex items-center justify-center">
                {children}
            </span>
        </span>
    );
}

/**
 * Custom Gossip 3D Liquid Brand Mark (SVG squircle + dual chat wave).
 */
export function GossipLogo({ size = 48, className }) {
    const id = React.useId();
    return (
        <svg
            width={size}
            height={size}
            viewBox="0 0 64 64"
            fill="none"
            xmlns="http://www.w3.org/2000/svg"
            className={cn('shrink-0 drop-shadow-[0_10px_20px_rgba(14,165,160,0.32)]', className)}
            aria-label="Gossip"
        >
            <defs>
                <linearGradient id={`${id}-bg`} x1="6" y1="4" x2="58" y2="60" gradientUnits="userSpaceOnUse">
                    <stop offset="0%" stopColor="#2DD4BF" />
                    <stop offset="52%" stopColor="#0EA5A0" />
                    <stop offset="100%" stopColor="#2563EB" />
                </linearGradient>
                <linearGradient id={`${id}-sheen`} x1="32" y1="4" x2="32" y2="34" gradientUnits="userSpaceOnUse">
                    <stop offset="0%" stopColor="#FFFFFF" stopOpacity="0.48" />
                    <stop offset="100%" stopColor="#FFFFFF" stopOpacity="0" />
                </linearGradient>
            </defs>
            <rect x="4" y="4" width="56" height="56" rx="18" fill={`url(#${id}-bg)`} />
            <rect x="4.75" y="4.75" width="54.5" height="54.5" rx="17.25" stroke="#FFFFFF" strokeOpacity="0.38" strokeWidth="1.5" />
            <path d="M10 20C10 11.163 17.163 4 26 4H38C46.837 4 54 11.163 54 20V24C44 29 20 29 10 24V20Z" fill={`url(#${id}-sheen)`} />
            <path
                d="M20 26.5C20 21.8056 24.4772 18 30 18H35C41.0751 18 46 22.0294 46 27C46 31.9706 41.0751 36 35 36H29.5L22.5 41.5C21.6 42.2 20.3 41.55 20.4 40.4L20.8 34.4C20.28 32.1 20 29.4 20 26.5Z"
                fill="#FFFFFF"
                fillOpacity="0.96"
            />
            <circle cx="28" cy="27.2" r="2.1" fill="#0EA5A0" />
            <circle cx="33.5" cy="27.2" r="2.1" fill="#06B6D4" />
            <circle cx="39" cy="27.2" r="2.1" fill="#3B82F6" />
        </svg>
    );
}

export default LiquidIcon;

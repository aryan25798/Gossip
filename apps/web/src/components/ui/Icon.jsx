import React from 'react';
import { cn } from '../../lib/utils';

const SIZE_MAP = {
    xs: 14,
    sm: 16,
    md: 18,
    lg: 20,
    xl: 24,
};

/**
 * Shared icon wrapper enforcing consistent Lucide stroke width and dimensions.
 */
export function Icon({
    as: LucideComponent,
    size = 'md',
    strokeWidth = 1.8,
    className,
    ...props
}) {
    if (!LucideComponent) return null;
    const numericSize = typeof size === 'number' ? size : SIZE_MAP[size] || SIZE_MAP.md;
    return (
        <LucideComponent
            size={numericSize}
            strokeWidth={strokeWidth}
            className={cn('shrink-0', className)}
            {...props}
        />
    );
}

export default Icon;

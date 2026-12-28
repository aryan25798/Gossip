import React from 'react';
import { cn } from '../../lib/utils';

export function Tabs({ items, activeId, onChange, className }) {
    return (
        <div
            role="tablist"
            className={cn(
                'flex items-center gap-1.5 p-1 rounded-2xl bg-surface-elevated/70 border border-border/50 overflow-x-auto no-scrollbar',
                className
            )}
        >
            {items.map((item) => {
                const isActive = item.id === activeId;
                const Icon = item.icon;
                return (
                    <button
                        key={item.id}
                        type="button"
                        role="tab"
                        aria-selected={isActive}
                        onClick={() => onChange(item.id)}
                        className={cn(
                            'flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold whitespace-nowrap transition-all shrink-0',
                            isActive
                                ? 'gossip-brand-gradient text-white shadow-sm'
                                : 'text-text-2 hover:text-text-1 hover:bg-surface/60'
                        )}
                    >
                        {Icon && <Icon className="w-3.5 h-3.5 shrink-0" />}
                        <span>{item.label}</span>
                        {typeof item.badge === 'number' && item.badge > 0 && (
                            <span
                                className={cn(
                                    'px-1.5 py-0.2 rounded-full text-[10px] font-bold',
                                    isActive ? 'bg-white/25 text-white' : 'bg-rose-500 text-white'
                                )}
                            >
                                {item.badge > 99 ? '99+' : item.badge}
                            </span>
                        )}
                    </button>
                );
            })}
        </div>
    );
}

export default Tabs;

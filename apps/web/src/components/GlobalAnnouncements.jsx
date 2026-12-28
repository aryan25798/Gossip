import React, { useEffect, useState } from 'react';
import { Megaphone, AlertTriangle, Info, X } from 'lucide-react';
import { supabase } from '../supabase';
import { cn } from '../lib/utils';

const DISMISSED_KEY = 'gossip_dismissed_announcements';

function readDismissed() {
    try {
        const raw = localStorage.getItem(DISMISSED_KEY);
        const parsed = raw ? JSON.parse(raw) : [];
        return Array.isArray(parsed) ? parsed : [];
    } catch {
        return [];
    }
}

export default function GlobalAnnouncements() {
    const [announcements, setAnnouncements] = useState([]);
    const [dismissedIds, setDismissedIds] = useState(readDismissed);

    useEffect(() => {
        let active = true;
        const load = async () => {
            try {
                const { data, error } = await supabase
                    .from('announcements')
                    .select('id, title, body, priority, created_at')
                    .eq('is_active', true)
                    .order('created_at', { ascending: false })
                    .limit(3);
                if (!error && active && Array.isArray(data)) {
                    setAnnouncements(data);
                }
            } catch {
                // Silent if announcements table has no active rows or is restricted
            }
        };
        load();
        return () => {
            active = false;
        };
    }, []);

    const visible = announcements.find((a) => !dismissedIds.includes(a.id));
    if (!visible) return null;

    const handleDismiss = () => {
        const next = [...dismissedIds, visible.id].slice(-30);
        setDismissedIds(next);
        try {
            localStorage.setItem(DISMISSED_KEY, JSON.stringify(next));
        } catch {
            // ignore storage quota errors
        }
    };

    const isUrgent = visible.priority === 'urgent' || visible.priority === 'high';
    const isWarning = visible.priority === 'warning';
    const Icon = isUrgent ? Megaphone : isWarning ? AlertTriangle : Info;

    return (
        <div
            role="status"
            className={cn(
                'px-3 sm:px-4 py-2 text-xs flex items-center justify-between gap-3 border-b z-[900]',
                isUrgent
                    ? 'bg-rose-600 text-white border-rose-700'
                    : isWarning
                    ? 'bg-amber-500 text-slate-950 border-amber-600'
                    : 'bg-primary text-white border-primary/80'
            )}
        >
            <div className="flex items-center gap-2 min-w-0">
                <Icon className="w-3.5 h-3.5 shrink-0" />
                <p className="truncate font-medium">
                    {visible.title ? <strong className="mr-1.5">{visible.title}:</strong> : null}
                    <span>{visible.body}</span>
                </p>
            </div>
            <button
                type="button"
                onClick={handleDismiss}
                aria-label="Dismiss announcement"
                className="p-1 rounded-lg hover:bg-black/15 transition-colors shrink-0"
            >
                <X className="w-3.5 h-3.5" />
            </button>
        </div>
    );
}

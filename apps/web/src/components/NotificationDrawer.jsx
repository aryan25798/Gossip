import React, { useEffect } from 'react';
import { createPortal } from 'react-dom';
import { useNavigate } from 'react-router-dom';
import {
    X,
    Bell,
    MessageCircle,
    PhoneIncoming,
    PhoneMissed,
    UserPlus,
    UserCheck,
    Disc,
    CheckCheck,
    Trash2,
} from 'lucide-react';
import { formatDistanceToNow } from 'date-fns';
import { useNotification } from '../contexts/NotificationContext';
import { cn } from '../lib/utils';

function getNotificationIcon(type) {
    switch (type) {
        case 'new_message':
            return { icon: MessageCircle, color: 'text-emerald-600 dark:text-emerald-400 bg-emerald-500/12' };
        case 'incoming_call':
            return { icon: PhoneIncoming, color: 'text-sky-600 dark:text-sky-400 bg-sky-500/12' };
        case 'missed_call':
            return { icon: PhoneMissed, color: 'text-rose-600 dark:text-rose-400 bg-rose-500/12' };
        case 'friend_request':
            return { icon: UserPlus, color: 'text-amber-600 dark:text-amber-400 bg-amber-500/12' };
        case 'friend_accepted':
            return { icon: UserCheck, color: 'text-emerald-600 dark:text-emerald-400 bg-emerald-500/12' };
        case 'status':
            return { icon: Disc, color: 'text-violet-600 dark:text-violet-400 bg-violet-500/12' };
        default:
            return { icon: Bell, color: 'text-primary bg-primary/12' };
    }
}

export function NotificationDrawer({ open, onClose }) {
    const navigate = useNavigate();
    const {
        notifications,
        unreadCount,
        loading,
        markAsRead,
        markAllAsRead,
        deleteNotification,
    } = useNotification();

    useEffect(() => {
        if (!open) return;
        const onKey = (e) => {
            if (e.key === 'Escape') onClose?.();
        };
        document.addEventListener('keydown', onKey);
        return () => document.removeEventListener('keydown', onKey);
    }, [open, onClose]);

    if (!open) return null;

    const handleOpenNotification = (notif) => {
        if (!notif.is_read) {
            markAsRead?.(notif.id);
        }
        const url = notif?.data?.url;
        if (typeof url === 'string' && url.startsWith('/')) {
            navigate(url);
            onClose?.();
        } else if (notif.type === 'friend_request' || notif.type === 'friend_accepted') {
            navigate('/contacts');
            onClose?.();
        } else if (notif.type === 'missed_call' || notif.type === 'incoming_call') {
            navigate('/calls');
            onClose?.();
        } else if (notif.type === 'status') {
            navigate('/status');
            onClose?.();
        }
    };

    const content = (
        <>
            <div
                className="fixed inset-0 bg-black/45 backdrop-blur-[2px] z-[155] animate-in fade-in"
                onClick={onClose}
                role="presentation"
            />
            <aside
                role="dialog"
                aria-modal="true"
                aria-label="Notifications"
                className="fixed inset-y-0 right-0 w-full sm:w-[400px] max-w-full h-[100dvh] z-[160] flex flex-col glass border-l border-border/50 shadow-liquid-lg animate-in slide-in-from-right"
            >
                <div className="px-4 py-4 border-b border-border/50 flex items-center justify-between gap-2 shrink-0">
                    <div className="flex items-center gap-2.5 min-w-0">
                        <div className="w-9 h-9 rounded-2xl bg-primary/12 text-primary flex items-center justify-center shrink-0">
                            <Bell className="w-4 h-4" />
                        </div>
                        <div className="min-w-0">
                            <h2 className="text-base font-bold text-text-1 leading-tight">Notifications</h2>
                            <p className="text-xs text-text-2">{unreadCount > 0 ? `${unreadCount} unread` : 'All caught up'}</p>
                        </div>
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                        {unreadCount > 0 && (
                            <button
                                type="button"
                                onClick={() => markAllAsRead?.()}
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl text-xs font-semibold text-primary hover:bg-primary/10 transition-colors"
                                title="Mark all as read"
                            >
                                <CheckCheck className="w-3.5 h-3.5" />
                                <span className="hidden sm:inline">Mark read</span>
                            </button>
                        )}
                        <button
                            type="button"
                            onClick={onClose}
                            aria-label="Close notifications"
                            className="p-2 rounded-xl text-text-2 hover:text-text-1 hover:bg-surface-elevated transition-colors"
                        >
                            <X className="w-4 h-4" />
                        </button>
                    </div>
                </div>

                <div className="flex-1 overflow-y-auto custom-scrollbar p-2 space-y-1.5">
                    {loading && notifications.length === 0 ? (
                        <div className="space-y-2 p-2">
                            {[1, 2, 3, 4].map((i) => (
                                <div key={i} className="h-16 rounded-2xl bg-surface-elevated/70 animate-pulse" />
                            ))}
                        </div>
                    ) : notifications.length === 0 ? (
                        <div className="h-full flex flex-col items-center justify-center text-center p-8 text-text-2 gap-3">
                            <div className="w-14 h-14 rounded-3xl bg-surface-elevated flex items-center justify-center">
                                <Bell className="w-6 h-6 opacity-50" />
                            </div>
                            <div>
                                <p className="text-sm font-semibold text-text-1">No notifications yet</p>
                                <p className="text-xs text-text-2 mt-1">Messages, calls, and friend requests will appear here.</p>
                            </div>
                        </div>
                    ) : (
                        notifications.map((notif) => {
                            const { icon: Icon, color } = getNotificationIcon(notif.type);
                            const timeLabel = notif.created_at
                                ? (() => {
                                      const d = new Date(notif.created_at);
                                      return isNaN(d.getTime()) ? '' : `${formatDistanceToNow(d)} ago`;
                                  })()
                                : '';
                            return (
                                <div
                                    key={notif.id}
                                    onClick={() => handleOpenNotification(notif)}
                                    className={cn(
                                        'group flex items-start gap-3 p-3 rounded-2xl border cursor-pointer transition-all',
                                        notif.is_read
                                            ? 'bg-transparent border-transparent hover:bg-surface-elevated/60'
                                            : 'bg-primary/8 border-primary/20 hover:bg-primary/12'
                                    )}
                                >
                                    <div className={cn('w-9 h-9 rounded-xl flex items-center justify-center shrink-0 mt-0.5', color)}>
                                        <Icon className="w-4 h-4" />
                                    </div>
                                    <div className="flex-1 min-w-0">
                                        <div className="flex items-start justify-between gap-2">
                                            <p className="text-sm font-semibold text-text-1 truncate">{notif.title}</p>
                                            {!notif.is_read && (
                                                <span className="w-2 h-2 rounded-full bg-primary shrink-0 mt-1.5" />
                                            )}
                                        </div>
                                        <p className="text-xs text-text-2 mt-0.5 line-clamp-2">{notif.body}</p>
                                        {timeLabel && <p className="text-[11px] text-text-2/70 mt-1">{timeLabel}</p>}
                                    </div>
                                    {deleteNotification && (
                                        <button
                                            type="button"
                                            aria-label="Delete notification"
                                            onClick={(e) => {
                                                e.stopPropagation();
                                                deleteNotification(notif.id);
                                            }}
                                            className="p-1.5 rounded-lg text-text-2 hover:text-rose-500 hover:bg-rose-500/10 opacity-100 md:opacity-0 md:group-hover:opacity-100 transition-opacity shrink-0"
                                        >
                                            <Trash2 className="w-3.5 h-3.5" />
                                        </button>
                                    )}
                                </div>
                            );
                        })
                    )}
                </div>
            </aside>
        </>
    );

    return typeof document !== 'undefined' ? createPortal(content, document.body) : content;
}

export default NotificationDrawer;

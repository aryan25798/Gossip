import React, { createContext, useContext, useState, useEffect, useMemo, useCallback } from 'react';
import { useAuth } from './AuthContext';
import { notificationService } from '../services/notificationService';

const NotificationContext = createContext();

export function useNotification() {
    return useContext(NotificationContext);
}

function resolveNotificationUrl(notif) {
    if (notif?.data?.url) return notif.data.url;
    if (notif?.data?.chatId) return `/c/${notif.data.chatId}`;
    if (notif?.type === 'incoming_call' || notif?.type === 'missed_call') return '/calls';
    if (notif?.type === 'friend_request' || notif?.type === 'friend_accepted') return '/contacts';
    if (notif?.type === 'status_update') return '/status';
    return '/';
}

export function NotificationProvider({ children }) {
    const { currentUser } = useAuth();
    const userId = currentUser?.uid || currentUser?.id;

    const [unreadCount, setUnreadCount] = useState(0);
    const [notifications, setNotifications] = useState([]);
    const [page, setPage] = useState(1);
    const [pageSize, setPageSize] = useState(15);
    const [totalCount, setTotalCount] = useState(0);
    const [loading, setLoading] = useState(false);

    const pushSupported =
        typeof window !== 'undefined' &&
        'Notification' in window &&
        'serviceWorker' in navigator &&
        'PushManager' in window;

    const [permissionState, setPermissionState] = useState(() => {
        if (typeof window === 'undefined' || !('Notification' in window)) return 'unsupported';
        return Notification.permission;
    });
    const [pushSubscribed, setPushSubscribed] = useState(false);
    const [vapidConfigured, setVapidConfigured] = useState(false);

    const fetchNotifications = useCallback(async (targetPage = 1, targetPageSize = 15) => {
        if (!userId) return;
        setLoading(true);
        try {
            const res = await notificationService.getNotificationsPaginated(userId, {
                page: targetPage,
                pageSize: targetPageSize,
            });
            setNotifications(res.notifications);
            setTotalCount(res.totalCount);
            setUnreadCount(res.unreadCount);
            setPage(targetPage);
            setPageSize(targetPageSize);
        } catch (err) {
            console.error('[NotificationContext] Fetch error:', err);
        } finally {
            setLoading(false);
        }
    }, [userId]);

    useEffect(() => {
        if (!userId) {
            setNotifications([]);
            setUnreadCount(0);
            setPushSubscribed(false);
            return;
        }

        fetchNotifications(1, pageSize);

        if (pushSupported) {
            notificationService.getVapidPublicKey().then((v) => setVapidConfigured(Boolean(v?.configured)));
            navigator.serviceWorker.ready
                .then((reg) => reg.pushManager.getSubscription())
                .then((sub) => setPushSubscribed(Boolean(sub)))
                .catch(() => {});
        }

        const unsubscribe = notificationService.subscribeToNotifications(userId, (newNotif) => {
            if (!newNotif?.id) return;
            setNotifications((prev) => {
                const dedupeKey = newNotif.data?.dedupeKey;
                const duplicate = prev.some(
                    (item) => item.id === newNotif.id || (dedupeKey && item.data?.dedupeKey === dedupeKey)
                );
                if (duplicate) return prev;
                setUnreadCount((u) => u + (newNotif.is_read ? 0 : 1));
                setTotalCount((t) => t + 1);
                return [newNotif, ...prev];
            });

            if (
                typeof window !== 'undefined' &&
                'Notification' in window &&
                Notification.permission === 'granted' &&
                document.visibilityState !== 'visible'
            ) {
                const url = resolveNotificationUrl(newNotif);
                if ('serviceWorker' in navigator) {
                    navigator.serviceWorker.ready
                        .then((reg) =>
                            reg.showNotification(newNotif.title || 'Gossip', {
                                body: newNotif.body || '',
                                icon: '/nova-icon.png',
                                badge: '/nova-icon.png',
                                tag: newNotif.data?.dedupeKey || newNotif.id,
                                data: { url },
                            })
                        )
                        .catch(() => {});
                }
            }
        });

        const handleReconnectSync = () => {
            if (document.visibilityState === 'visible') {
                fetchNotifications(1, pageSize);
            }
        };
        window.addEventListener('online', handleReconnectSync);
        document.addEventListener('visibilitychange', handleReconnectSync);

        return () => {
            unsubscribe();
            window.removeEventListener('online', handleReconnectSync);
            document.removeEventListener('visibilitychange', handleReconnectSync);
        };
    }, [userId, fetchNotifications, pageSize, pushSupported]);

    const markAsRead = useCallback(async (id) => {
        if (!userId || !id) return;
        try {
            await notificationService.markAsRead(id, userId);
            setNotifications((prev) => {
                const target = prev.find((n) => n.id === id);
                if (target && !target.is_read) {
                    setUnreadCount((u) => Math.max(0, u - 1));
                }
                return prev.map((n) => (n.id === id ? { ...n, is_read: true } : n));
            });
        } catch (err) {
            console.error('[NotificationContext] markAsRead error:', err);
        }
    }, [userId]);

    const markAllAsRead = useCallback(async () => {
        if (!userId) return;
        try {
            await notificationService.markAllAsRead(userId);
            setNotifications((prev) => prev.map((n) => ({ ...n, is_read: true })));
            setUnreadCount(0);
        } catch (err) {
            console.error('[NotificationContext] markAllAsRead error:', err);
        }
    }, [userId]);

    const enablePushNotifications = useCallback(async () => {
        if (typeof window === 'undefined' || !('Notification' in window)) {
            setPermissionState('unsupported');
            return { ok: false, reason: 'Notifications are not supported in this browser.' };
        }
        const perm = await Notification.requestPermission();
        setPermissionState(perm);
        if (perm !== 'granted') {
            return { ok: false, reason: perm === 'denied' ? 'Notification permission denied in browser settings.' : 'Permission dismissed.' };
        }
        const res = await notificationService.subscribeToPush();
        setPushSubscribed(Boolean(res.subscribed));
        return { ok: res.subscribed, reason: res.reason };
    }, []);

    const disablePushNotifications = useCallback(async () => {
        const ok = await notificationService.unsubscribeFromPush();
        if (ok) setPushSubscribed(false);
        return ok;
    }, []);

    const value = useMemo(
        () => ({
            notifications,
            unreadCount,
            totalCount,
            page,
            pageSize,
            loading,
            pushSupported,
            permissionState,
            pushSubscribed,
            vapidConfigured,
            fetchNotifications,
            markAsRead,
            markAllAsRead,
            enablePushNotifications,
            disablePushNotifications,
            resolveNotificationUrl,
            requestPermission: async () => {
                const res = await enablePushNotifications();
                return res.ok ? 'granted' : permissionState;
            },
        }),
        [
            notifications,
            unreadCount,
            totalCount,
            page,
            pageSize,
            loading,
            pushSupported,
            permissionState,
            pushSubscribed,
            vapidConfigured,
            fetchNotifications,
            markAsRead,
            markAllAsRead,
            enablePushNotifications,
            disablePushNotifications,
        ]
    );

    return <NotificationContext.Provider value={value}>{children}</NotificationContext.Provider>;
}

import { supabase } from '../supabase';
import { apiRequest, isApiConfigured } from '../lib/apiClient';

export interface NotificationRow {
    id: string;
    user_id: string;
    title: string;
    body: string;
    type: string;
    data: Record<string, unknown>;
    is_read: boolean;
    created_at: string;
}

export interface PaginatedNotifications {
    notifications: NotificationRow[];
    totalCount: number;
    unreadCount: number;
    page: number;
    pageSize: number;
    totalPages: number;
}

export const notificationService = {
    getNotificationsPaginated: async (
        userId: string,
        { page = 1, pageSize = 20, unreadOnly = false }: { page?: number; pageSize?: number; unreadOnly?: boolean } = {}
    ): Promise<PaginatedNotifications> => {
        if (!userId) {
            return { notifications: [], totalCount: 0, unreadCount: 0, page, pageSize, totalPages: 1 };
        }

        if (isApiConfigured) {
            try {
                const qs = new URLSearchParams({
                    page: String(page),
                    pageSize: String(pageSize),
                    unreadOnly: String(Boolean(unreadOnly)),
                });
                const res = await apiRequest<{
                    items: NotificationRow[];
                    totalCount: number;
                    unreadCount: number;
                    page: number;
                    pageSize: number;
                    totalPages: number;
                }>(`/notifications?${qs.toString()}`);
                return {
                    notifications: res.items || [],
                    totalCount: res.totalCount || 0,
                    unreadCount: res.unreadCount || 0,
                    page: res.page || page,
                    pageSize: res.pageSize || pageSize,
                    totalPages: res.totalPages || 1,
                };
            } catch (err) {
                console.warn('[notificationService] API fetch failed, falling back to RLS query:', err);
            }
        }

        const from = (page - 1) * pageSize;
        const to = from + pageSize - 1;

        let query = supabase
            .from('notifications')
            .select('*', { count: 'exact' })
            .eq('user_id', userId);

        if (unreadOnly) {
            query = query.eq('is_read', false);
        }

        query = query.order('created_at', { ascending: false }).range(from, to);

        const { data, count, error } = await query;
        if (error) {
            console.error('[notificationService] Paginated fetch error:', error);
            return { notifications: [], totalCount: 0, unreadCount: 0, page, pageSize, totalPages: 1 };
        }

        const { count: unreadCount } = await supabase
            .from('notifications')
            .select('*', { count: 'exact', head: true })
            .eq('user_id', userId)
            .eq('is_read', false);

        return {
            notifications: (data || []) as NotificationRow[],
            totalCount: count || 0,
            unreadCount: unreadCount || 0,
            page,
            pageSize,
            totalPages: Math.max(1, Math.ceil((count || 0) / pageSize)),
        };
    },

    markAsRead: async (notificationId: string, userId: string | null = null) => {
        if (isApiConfigured) {
            await apiRequest(`/notifications/${notificationId}/read`, { method: 'PATCH' });
            return { error: null };
        }
        let query = supabase.from('notifications').update({ is_read: true }).eq('id', notificationId);
        if (userId) query = query.eq('user_id', userId);
        return query;
    },

    markAllAsRead: async (userId: string) => {
        if (!userId) return;
        if (isApiConfigured) {
            await apiRequest('/notifications/read-all', { method: 'POST' });
            return { error: null };
        }
        return supabase.from('notifications').update({ is_read: true }).eq('user_id', userId);
    },

    deleteNotification: async (notificationId: string, userId: string | null = null) => {
        if (isApiConfigured) {
            await apiRequest(`/notifications/${notificationId}`, { method: 'DELETE' });
            return { error: null };
        }
        let query = supabase.from('notifications').delete().eq('id', notificationId);
        if (userId) query = query.eq('user_id', userId);
        return query;
    },

    bulkDeleteNotifications: async (ids: string[] = [], userId: string | null = null) => {
        if (!ids.length) return;
        if (isApiConfigured) {
            await Promise.all(ids.map((id) => apiRequest(`/notifications/${id}`, { method: 'DELETE' })));
            return { error: null };
        }
        let query = supabase.from('notifications').delete().in('id', ids);
        if (userId) query = query.eq('user_id', userId);
        return query;
    },

    subscribeToNotifications: (userId: string, onNewNotification: (row: NotificationRow) => void) => {
        if (!userId) return () => {};

        const channel = supabase
            .channel(`user_notifications_${userId}`)
            .on(
                'postgres_changes',
                {
                    event: 'INSERT',
                    schema: 'public',
                    table: 'notifications',
                    filter: `user_id=eq.${userId}`,
                },
                (payload) => {
                    onNewNotification(payload.new as NotificationRow);
                }
            )
            .subscribe();

        return () => {
            supabase.removeChannel(channel);
        };
    },

    getVapidPublicKey: async (): Promise<{ configured: boolean; publicKey: string | null }> => {
        if (!isApiConfigured) return { configured: false, publicKey: null };
        try {
            return await apiRequest<{ configured: boolean; publicKey: string | null }>('/notifications/vapid-public-key');
        } catch {
            return { configured: false, publicKey: null };
        }
    },

    subscribeToPush: async (): Promise<{ subscribed: boolean; reason?: string }> => {
        if (typeof window === 'undefined' || !('serviceWorker' in navigator) || !('PushManager' in window)) {
            return { subscribed: false, reason: 'Web Push is not supported in this browser.' };
        }
        if (!isApiConfigured) {
            return { subscribed: false, reason: 'Backend API is not configured for push delivery.' };
        }

        const vapid = await notificationService.getVapidPublicKey();
        if (!vapid.configured || !vapid.publicKey) {
            return { subscribed: false, reason: 'Push server keys (VAPID) are not configured on backend.' };
        }

        const registration = await navigator.serviceWorker.ready;
        let sub = await registration.pushManager.getSubscription();
        if (!sub) {
            const padding = '='.repeat((4 - (vapid.publicKey.length % 4)) % 4);
            const base64 = (vapid.publicKey + padding).replace(/-/g, '+').replace(/_/g, '/');
            const rawData = window.atob(base64);
            const keyBytes = new Uint8Array(rawData.length);
            for (let i = 0; i < rawData.length; i += 1) {
                keyBytes[i] = rawData.charCodeAt(i);
            }
            sub = await registration.pushManager.subscribe({
                userVisibleOnly: true,
                applicationServerKey: keyBytes,
            });
        }

        const json = sub.toJSON();
        if (!json.endpoint || !json.keys?.p256dh || !json.keys?.auth) {
            return { subscribed: false, reason: 'Browser returned an incomplete push subscription.' };
        }

        await apiRequest('/notifications/subscribe', {
            method: 'POST',
            body: {
                endpoint: json.endpoint,
                keys: {
                    p256dh: json.keys.p256dh,
                    auth: json.keys.auth,
                },
            },
        });

        return { subscribed: true };
    },

    unsubscribeFromPush: async (): Promise<boolean> => {
        if (typeof window === 'undefined' || !('serviceWorker' in navigator)) return false;
        try {
            const registration = await navigator.serviceWorker.ready;
            const sub = await registration.pushManager.getSubscription();
            if (!sub) return true;
            const endpoint = sub.endpoint;
            await sub.unsubscribe();
            if (isApiConfigured && endpoint) {
                await apiRequest('/notifications/subscribe', {
                    method: 'DELETE',
                    body: { endpoint },
                });
            }
            return true;
        } catch {
            return false;
        }
    },

    dispatchNotification: async (input: {
        targetUserId: string;
        title: string;
        body: string;
        type:
            | 'new_message'
            | 'incoming_call'
            | 'missed_call'
            | 'friend_request'
            | 'friend_accepted'
            | 'group_invite'
            | 'status_update'
            | 'system';
        data?: Record<string, unknown>;
    }) => {
        if (!isApiConfigured || !input.targetUserId) return null;
        try {
            return await apiRequest('/notifications/dispatch', {
                method: 'POST',
                body: input,
            });
        } catch {
            return null;
        }
    },
};

export default notificationService;

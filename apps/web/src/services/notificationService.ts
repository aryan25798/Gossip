import { supabase } from '../supabase';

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
        let query = supabase.from('notifications').update({ is_read: true }).eq('id', notificationId);
        if (userId) query = query.eq('user_id', userId);
        return query;
    },

    markAllAsRead: async (userId: string) => {
        if (!userId) return;
        return supabase.from('notifications').update({ is_read: true }).eq('user_id', userId);
    },

    deleteNotification: async (notificationId: string, userId: string | null = null) => {
        let query = supabase.from('notifications').delete().eq('id', notificationId);
        if (userId) query = query.eq('user_id', userId);
        return query;
    },

    bulkDeleteNotifications: async (ids: string[] = [], userId: string | null = null) => {
        if (!ids.length) return;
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
};

export default notificationService;

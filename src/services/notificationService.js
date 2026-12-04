import { supabase } from '../supabase';

export const notificationService = {
    // 1. Get paginated notifications
    getNotificationsPaginated: async (userId, { page = 1, pageSize = 20, unreadOnly = false }) => {
        if (!userId) return { notifications: [], totalCount: 0, unreadCount: 0, page, pageSize, totalPages: 1 };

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

        // Also get unread count
        const { count: unreadCount } = await supabase
            .from('notifications')
            .select('*', { count: 'exact', head: true })
            .eq('user_id', userId)
            .eq('is_read', false);

        return {
            notifications: data || [],
            totalCount: count || 0,
            unreadCount: unreadCount || 0,
            page,
            pageSize,
            totalPages: Math.max(1, Math.ceil((count || 0) / pageSize))
        };
    },

    // 2. Mark notification as read (scoped by owner when provided)
    markAsRead: async (notificationId, userId = null) => {
        let query = supabase.from('notifications').update({ is_read: true }).eq('id', notificationId);
        if (userId) query = query.eq('user_id', userId);
        return query;
    },

    // 3. Mark all as read
    markAllAsRead: async (userId) => {
        if (!userId) return;
        return supabase.from('notifications').update({ is_read: true }).eq('user_id', userId);
    },

    // 4. Delete notification (scoped by owner when provided)
    deleteNotification: async (notificationId, userId = null) => {
        let query = supabase.from('notifications').delete().eq('id', notificationId);
        if (userId) query = query.eq('user_id', userId);
        return query;
    },

    // 5. Bulk delete notifications (scoped by owner when provided)
    bulkDeleteNotifications: async (ids = [], userId = null) => {
        if (!ids.length) return;
        let query = supabase.from('notifications').delete().in('id', ids);
        if (userId) query = query.eq('user_id', userId);
        return query;
    },

    // 6. Subscribe to real-time notifications
    subscribeToNotifications: (userId, onNewNotification) => {
        if (!userId) return () => {};

        const channel = supabase
            .channel(`user_notifications_${userId}`)
            .on(
                'postgres_changes',
                {
                    event: 'INSERT',
                    schema: 'public',
                    table: 'notifications',
                    filter: `user_id=eq.${userId}`
                },
                (payload) => {
                    onNewNotification(payload.new);
                }
            )
            .subscribe();

        return () => {
            supabase.removeChannel(channel);
        };
    }
};

export default notificationService;

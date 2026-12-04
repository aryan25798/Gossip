import type { SupabaseBackend } from '../plugins/supabase.js';

export function createNotificationsRepository(supabase: SupabaseBackend) {
    return {
        async listPaginated(
            userId: string,
            { page = 1, pageSize = 20, unreadOnly = false }: { page?: number; pageSize?: number; unreadOnly?: boolean }
        ) {
            const client = supabase.getAdminClient();
            const from = (page - 1) * pageSize;
            const to = from + pageSize - 1;

            let query = client
                .from('notifications')
                .select('*', { count: 'exact' })
                .eq('user_id', userId);

            if (unreadOnly) query = query.eq('is_read', false);

            const { data, count, error } = await query
                .order('created_at', { ascending: false })
                .range(from, to);

            if (error) throw error;

            const { count: unreadCount } = await client
                .from('notifications')
                .select('*', { count: 'exact', head: true })
                .eq('user_id', userId)
                .eq('is_read', false);

            const totalCount = count || 0;
            return {
                items: data || [],
                totalCount,
                unreadCount: unreadCount || 0,
                page,
                pageSize,
                totalPages: Math.max(1, Math.ceil(totalCount / pageSize)),
            };
        },

        async markRead(notificationId: string, userId: string): Promise<void> {
            const client = supabase.getAdminClient();
            const { error } = await client
                .from('notifications')
                .update({ is_read: true })
                .eq('id', notificationId)
                .eq('user_id', userId);
            if (error) throw error;
        },

        async markAllRead(userId: string): Promise<void> {
            const client = supabase.getAdminClient();
            const { error } = await client
                .from('notifications')
                .update({ is_read: true })
                .eq('user_id', userId);
            if (error) throw error;
        },

        async deleteOne(notificationId: string, userId: string): Promise<void> {
            const client = supabase.getAdminClient();
            const { error } = await client
                .from('notifications')
                .delete()
                .eq('id', notificationId)
                .eq('user_id', userId);
            if (error) throw error;
        },
    };
}

export type NotificationsRepository = ReturnType<typeof createNotificationsRepository>;

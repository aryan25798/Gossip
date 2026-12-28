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

        async isBlockedRelationship(recipientId: string, actorId: string): Promise<boolean> {
            const client = supabase.getAdminClient();
            const { data } = await client
                .from('contacts')
                .select('id')
                .or(
                    `and(user_id.eq.${recipientId},contact_user_id.eq.${actorId},status.eq.blocked),and(user_id.eq.${actorId},contact_user_id.eq.${recipientId},status.eq.blocked)`
                )
                .limit(1);
            return Boolean(data && data.length > 0);
        },

        async createNotification(input: {
            userId: string;
            title: string;
            body: string;
            type: string;
            data?: Record<string, unknown>;
        }) {
            const client = supabase.getAdminClient();
            const dedupeKey = input.data?.dedupeKey;
            if (typeof dedupeKey === 'string' && dedupeKey.length > 0) {
                const { data: recentRows } = await client
                    .from('notifications')
                    .select('id, data')
                    .eq('user_id', input.userId)
                    .order('created_at', { ascending: false })
                    .limit(25);
                const existing = (recentRows || []).find(
                    (row) =>
                        typeof row.data === 'object' &&
                        row.data !== null &&
                        (row.data as Record<string, unknown>).dedupeKey === dedupeKey
                );
                if (existing) {
                    return { created: false, id: String(existing.id) };
                }
            }

            const { data, error } = await client
                .from('notifications')
                .insert({
                    user_id: input.userId,
                    title: input.title,
                    body: input.body,
                    type: input.type,
                    data: input.data || {},
                    is_read: false,
                })
                .select('id')
                .single();
            if (error) throw error;
            return { created: true, id: String(data.id) };
        },

        async savePushSubscription(input: {
            userId: string;
            endpoint: string;
            p256dhKey: string;
            authKey: string;
        }) {
            const client = supabase.getAdminClient();
            await client
                .from('push_subscriptions')
                .delete()
                .eq('user_id', input.userId)
                .eq('endpoint', input.endpoint);

            const { data, error } = await client
                .from('push_subscriptions')
                .insert({
                    user_id: input.userId,
                    endpoint: input.endpoint,
                    p256dh_key: input.p256dhKey,
                    auth_key: input.authKey,
                })
                .select('id, endpoint')
                .single();
            if (error) throw error;
            return data;
        },

        async deletePushSubscription(userId: string, endpoint: string): Promise<void> {
            const client = supabase.getAdminClient();
            const { error } = await client
                .from('push_subscriptions')
                .delete()
                .eq('user_id', userId)
                .eq('endpoint', endpoint);
            if (error) throw error;
        },

        async deletePushSubscriptionById(id: string): Promise<void> {
            const client = supabase.getAdminClient();
            await client.from('push_subscriptions').delete().eq('id', id);
        },

        async listPushSubscriptionsForUsers(userIds: string[]) {
            if (userIds.length === 0) return [];
            const client = supabase.getAdminClient();
            const { data, error } = await client
                .from('push_subscriptions')
                .select('id, user_id, endpoint, p256dh_key, auth_key')
                .in('user_id', userIds);
            if (error) throw error;
            return data || [];
        },
    };
}

export type NotificationsRepository = ReturnType<typeof createNotificationsRepository>;

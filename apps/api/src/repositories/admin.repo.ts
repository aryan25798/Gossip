import type { SupabaseBackend } from '../plugins/supabase.js';
import { escapeIlike } from './users.repo.js';

export function createAdminRepository(supabase: SupabaseBackend) {
    return {
        async getTelemetryStats(rangeDays = 30) {
            const client = supabase.getAdminClient();
            const yesterday = new Date(Date.now() - 86_400_000).toISOString();
            const pastDate = new Date(Date.now() - rangeDays * 86_400_000).toISOString();

            const [
                totalUsers,
                activeUsers24h,
                newUsersInRange,
                totalChats,
                totalMessages,
                totalCalls,
                pendingReports,
                deletionRequested,
            ] = await Promise.all([
                client.from('users').select('*', { count: 'exact', head: true }),
                client.from('users').select('*', { count: 'exact', head: true }).gte('last_seen_at', yesterday),
                client.from('users').select('*', { count: 'exact', head: true }).gte('created_at', pastDate),
                client.from('conversations').select('*', { count: 'exact', head: true }),
                client.from('messages').select('*', { count: 'exact', head: true }),
                client.from('calls').select('*', { count: 'exact', head: true }),
                client.from('message_reports').select('*', { count: 'exact', head: true }).eq('status', 'pending'),
                client.from('users').select('*', { count: 'exact', head: true }).eq('deletion_requested', true),
            ]);

            return {
                totalUsers: totalUsers.count || 0,
                activeUsers24h: activeUsers24h.count || 0,
                newUsersInRange: newUsersInRange.count || 0,
                totalChats: totalChats.count || 0,
                totalMessages: totalMessages.count || 0,
                totalCalls: totalCalls.count || 0,
                pendingReports: pendingReports.count || 0,
                deletionRequested: deletionRequested.count || 0,
            };
        },

        async listLocations() {
            const client = supabase.getAdminClient();
            const { data, error } = await client
                .from('user_locations')
                .select('user_id, latitude, longitude, is_online, platform, user_agent, updated_at, users(id, display_name, avatar_url, email, role)')
                .order('updated_at', { ascending: false });

            if (error) throw error;
            return (data || []).map((row) => {
                const u = row.users as unknown as Record<string, unknown> | null;
                return {
                    uid: row.user_id,
                    userId: row.user_id,
                    lat: row.latitude,
                    lng: row.longitude,
                    isOnline: Boolean(row.is_online),
                    platform: row.platform,
                    updatedAt: row.updated_at,
                    displayName: (u?.display_name as string) || 'User',
                    photoURL: (u?.avatar_url as string | null) || null,
                    email: (u?.email as string) || '',
                    role: (u?.role as string) || 'user',
                };
            });
        },

        async listUsers({ page = 1, pageSize = 25, search = '' }: { page?: number; pageSize?: number; search?: string }) {
            const client = supabase.getAdminClient();
            const from = (page - 1) * pageSize;
            const to = from + pageSize - 1;

            let query = client
                .from('users')
                .select(
                    'id, email, display_name, phone_number, avatar_url, role, is_banned, deletion_requested, last_seen_at, created_at',
                    { count: 'exact' }
                );

            if (search.trim()) {
                const term = `%${escapeIlike(search.trim().toLowerCase())}%`;
                query = query.or(`searchable_name.ilike.${term},email.ilike.${term}`);
            }

            const { data, count, error } = await query
                .order('created_at', { ascending: false })
                .range(from, to);

            if (error) throw error;
            const totalCount = count || 0;
            return {
                items: data || [],
                totalCount,
                page,
                pageSize,
                totalPages: Math.max(1, Math.ceil(totalCount / pageSize)),
            };
        },

        async findTargetUser(userId: string) {
            const client = supabase.getAdminClient();
            const { data, error } = await client
                .from('users')
                .select('id, email, role, is_banned')
                .eq('id', userId)
                .maybeSingle();
            if (error) throw error;
            return data;
        },

        async setUserBanned(userId: string, isBanned: boolean): Promise<void> {
            const client = supabase.getAdminClient();
            const { error } = await client
                .from('users')
                .update({ is_banned: isBanned, updated_at: new Date().toISOString() })
                .eq('id', userId);
            if (error) throw error;
        },

        async listChats({ page = 1, pageSize = 25, search = '' }: { page?: number; pageSize?: number; search?: string }) {
            const client = supabase.getAdminClient();
            const from = (page - 1) * pageSize;
            const to = from + pageSize - 1;

            let query = client
                .from('conversations')
                .select(
                    'id, title, type, last_message_text, last_message_at, created_at, conversation_participants(user_id, role, users(id, display_name, avatar_url, email))',
                    { count: 'exact' }
                );

            if (search.trim()) {
                query = query.ilike('title', `%${escapeIlike(search.trim())}%`);
            }

            const { data, count, error } = await query
                .order('last_message_at', { ascending: false })
                .range(from, to);

            if (error) throw error;
            const totalCount = count || 0;
            return {
                items: data || [],
                totalCount,
                page,
                pageSize,
                totalPages: Math.max(1, Math.ceil(totalCount / pageSize)),
            };
        },

        async getChatMessages(chatId: string, { page = 1, pageSize = 50 }: { page?: number; pageSize?: number }) {
            const client = supabase.getAdminClient();
            const from = (page - 1) * pageSize;
            const to = from + pageSize - 1;

            const [convRes, partRes, msgRes] = await Promise.all([
                client.from('conversations').select('*').eq('id', chatId).maybeSingle(),
                client.from('conversation_participants').select('user_id, role, users(id, display_name, avatar_url, email)').eq('conversation_id', chatId),
                client
                    .from('messages')
                    .select('*, users(display_name, avatar_url, email)', { count: 'exact' })
                    .eq('conversation_id', chatId)
                    .order('created_at', { ascending: false })
                    .range(from, to),
            ]);

            if (convRes.error) throw convRes.error;
            if (msgRes.error) throw msgRes.error;

            return {
                conversation: convRes.data,
                participants: partRes.data || [],
                messages: (msgRes.data || []).reverse(),
                totalCount: msgRes.count || 0,
            };
        },

        async hardDeleteMessage(messageId: string): Promise<void> {
            const client = supabase.getAdminClient();
            const { error } = await client.from('messages').delete().eq('id', messageId);
            if (error) throw error;
        },

        async listReports({
            page = 1,
            pageSize = 20,
            status,
            category,
            priority,
        }: {
            page?: number;
            pageSize?: number;
            status?: string;
            category?: string;
            priority?: string;
        }) {
            const client = supabase.getAdminClient();
            const from = (page - 1) * pageSize;
            const to = from + pageSize - 1;

            let query = client.from('message_reports').select('*', { count: 'exact' });
            if (status && status !== 'all') query = query.eq('status', status);
            if (category && category !== 'all') query = query.eq('category', category);
            if (priority && priority !== 'all') query = query.eq('priority', priority);

            const { data, count, error } = await query
                .order('created_at', { ascending: false })
                .range(from, to);

            if (error) throw error;
            const totalCount = count || 0;
            return {
                items: data || [],
                totalCount,
                page,
                pageSize,
                totalPages: Math.max(1, Math.ceil(totalCount / pageSize)),
            };
        },

        async updateReport(reportId: string, updates: { status?: string; admin_notes?: string }) {
            const client = supabase.getAdminClient();
            const { data, error } = await client
                .from('message_reports')
                .update({ ...updates, updated_at: new Date().toISOString() })
                .eq('id', reportId)
                .select('*')
                .maybeSingle();
            if (error) throw error;
            return data;
        },

        async eraseUserAccount(targetUserId: string, executingAdminId: string, adminEmail: string) {
            const client = supabase.getAdminClient();
            const { data, error } = await client.rpc('erase_user_account', {
                target_user_id: targetUserId,
                executing_admin_id: executingAdminId,
                admin_email: adminEmail,
            });
            if (error) throw error;
            return data;
        },

        async logAuditAction(entry: {
            adminId: string;
            adminEmail: string;
            action: string;
            targetType: string;
            targetId: string;
            details?: Record<string, unknown>;
        }) {
            const client = supabase.getAdminClient();
            await client.from('admin_audit_logs').insert({
                admin_id: entry.adminId,
                admin_email: entry.adminEmail,
                action: entry.action,
                target_type: entry.targetType,
                target_id: entry.targetId,
                details: entry.details || {},
            });
        },

        async listAuditLogs({ page = 1, pageSize = 25, action }: { page?: number; pageSize?: number; action?: string }) {
            const client = supabase.getAdminClient();
            const from = (page - 1) * pageSize;
            const to = from + pageSize - 1;

            let query = client.from('admin_audit_logs').select('*', { count: 'exact' });
            if (action && action !== 'all') query = query.eq('action', action);

            const { data, count, error } = await query
                .order('created_at', { ascending: false })
                .range(from, to);

            if (error) throw error;
            const totalCount = count || 0;
            return {
                items: data || [],
                totalCount,
                page,
                pageSize,
                totalPages: Math.max(1, Math.ceil(totalCount / pageSize)),
            };
        },
    };
}

export type AdminRepository = ReturnType<typeof createAdminRepository>;

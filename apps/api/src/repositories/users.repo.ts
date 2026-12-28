import type { UserPreferences } from '@gossip/shared';
import type { SupabaseBackend } from '../plugins/supabase.js';
import type { UserAuthLookup } from '../middleware/auth.js';

export const DEFAULT_USER_PREFERENCES: UserPreferences = {
    showLastSeen: 'everyone',
    showOnlineStatus: true,
    readReceipts: true,
    aiSmartReplies: true,
    aiTone: 'natural',
    enterToSend: true,
    notifyMessages: true,
    notifyCalls: true,
    notifyFriendRequests: true,
    notifyStatus: true,
    notificationSound: true,
};

function isMissingSchemaError(err: unknown): boolean {
    const code = (err as { code?: string })?.code || '';
    const msg = String((err as { message?: string })?.message || '');
    return (
        code === '42703' ||
        code === '42P01' ||
        code === 'PGRST204' ||
        code === 'PGRST205' ||
        /does not exist|could not find the table|could not find the .* column/i.test(msg)
    );
}

export interface PublicUserRecord {
    id: string;
    uid: string;
    email: string;
    displayName: string;
    photoURL: string | null;
    aboutStatus: string;
    lastSeen: string | null;
    role: string;
    isBanned: boolean;
}

export function escapeIlike(input: string): string {
    return input.replace(/[\\%_(),.]/g, (ch) => `\\${ch}`);
}

export function createUsersRepository(supabase: SupabaseBackend) {
    return {
        async findAuthUserById(userId: string): Promise<UserAuthLookup | null> {
            const client = supabase.getAdminClient();
            const { data, error } = await client
                .from('users')
                .select('id, email, display_name, avatar_url, role, is_banned')
                .eq('id', userId)
                .maybeSingle();

            if (error) throw error;
            return data as UserAuthLookup | null;
        },

        async findById(userId: string): Promise<PublicUserRecord | null> {
            const client = supabase.getAdminClient();
            const { data, error } = await client
                .from('users')
                .select('id, email, display_name, avatar_url, about_status, role, is_banned, last_seen_at')
                .eq('id', userId)
                .maybeSingle();

            if (error) throw error;
            if (!data) return null;

            return {
                id: data.id,
                uid: data.id,
                email: data.email || '',
                displayName: data.display_name || 'User',
                photoURL: data.avatar_url || null,
                aboutStatus: data.about_status || 'Hey there! I am using NovaChat.',
                lastSeen: data.last_seen_at || null,
                role: data.role || 'user',
                isBanned: Boolean(data.is_banned),
            };
        },

        async searchUsers(rawQuery: string, excludeUserId: string, limit = 20): Promise<PublicUserRecord[]> {
            const cleaned = rawQuery.trim().toLowerCase();
            if (!cleaned) return [];

            const pattern = `%${escapeIlike(cleaned)}%`;
            const client = supabase.getAdminClient();
            const { data, error } = await client
                .from('users')
                .select('id, email, display_name, avatar_url, about_status, role, is_banned, last_seen_at')
                .or(`searchable_name.ilike.${pattern},email.ilike.${pattern}`)
                .neq('id', excludeUserId)
                .eq('is_banned', false)
                .limit(limit);

            if (error) throw error;
            return (data || []).map((u) => ({
                id: u.id,
                uid: u.id,
                email: u.email || '',
                displayName: u.display_name || 'User',
                photoURL: u.avatar_url || null,
                aboutStatus: u.about_status || '',
                lastSeen: u.last_seen_at || null,
                role: u.role || 'user',
                isBanned: Boolean(u.is_banned),
            }));
        },

        async updateProfile(
            userId: string,
            updates: { displayName?: string; aboutStatus?: string; avatarUrl?: string | null }
        ): Promise<PublicUserRecord | null> {
            const client = supabase.getAdminClient();
            const patch: Record<string, unknown> = {
                updated_at: new Date().toISOString(),
            };

            if (updates.displayName !== undefined) {
                patch.display_name = updates.displayName.trim();
                patch.searchable_name = updates.displayName.trim().toLowerCase();
            }
            if (updates.aboutStatus !== undefined) {
                patch.about_status = updates.aboutStatus.trim();
            }
            if (updates.avatarUrl !== undefined) {
                patch.avatar_url = updates.avatarUrl;
            }

            const { error } = await client.from('users').update(patch).eq('id', userId);
            if (error) throw error;
            return this.findById(userId);
        },

        async upsertLocation(
            userId: string,
            payload: { latitude: number; longitude: number; platform?: string; userAgent?: string }
        ): Promise<void> {
            const client = supabase.getAdminClient();
            const { error } = await client.from('user_locations').upsert({
                user_id: userId,
                latitude: payload.latitude,
                longitude: payload.longitude,
                is_online: true,
                platform: payload.platform || null,
                user_agent: payload.userAgent || null,
                updated_at: new Date().toISOString(),
            });
            if (error) throw error;
        },

        async markOnlineState(userId: string, isOnline: boolean): Promise<void> {
            const client = supabase.getAdminClient();
            const now = new Date().toISOString();
            await client.from('users').update({ last_seen_at: now }).eq('id', userId);
            await client.from('user_locations').update({ is_online: isOnline, updated_at: now }).eq('user_id', userId);
        },

        async listAcceptedFriendIds(userId: string): Promise<string[]> {
            const client = supabase.getAdminClient();
            const { data, error } = await client
                .from('contacts')
                .select('user_id, contact_user_id')
                .or(`user_id.eq.${userId},contact_user_id.eq.${userId}`)
                .eq('status', 'accepted');

            if (error) throw error;
            const ids = new Set<string>();
            for (const row of data || []) {
                const other = row.user_id === userId ? row.contact_user_id : row.user_id;
                if (other && other !== userId) ids.add(other);
            }
            return Array.from(ids);
        },

        async listBlockedUsers(userId: string): Promise<Array<{ id: string; displayName: string; email: string; photoURL: string | null }>> {
            const client = supabase.getAdminClient();
            const { data, error } = await client
                .from('contacts')
                .select('contact_user_id')
                .eq('user_id', userId)
                .eq('status', 'blocked');
            if (error || !data || data.length === 0) return [];
            const ids = data.map((r) => String(r.contact_user_id));
            const { data: usersData } = await client
                .from('users')
                .select('id, display_name, email, avatar_url')
                .in('id', ids);
            return (usersData || []).map((u) => ({
                id: String(u.id),
                displayName: String(u.display_name || 'User'),
                email: String(u.email || ''),
                photoURL: (u.avatar_url as string | null) || null,
            }));
        },

        async unblockUser(userId: string, targetUserId: string): Promise<void> {
            const client = supabase.getAdminClient();
            const { error } = await client
                .from('contacts')
                .delete()
                .eq('user_id', userId)
                .eq('contact_user_id', targetUserId)
                .eq('status', 'blocked');
            if (error) throw error;
        },

        async getPreferences(userId: string): Promise<UserPreferences> {
            const client = supabase.getAdminClient();
            const { data, error } = await client
                .from('user_preferences')
                .select('*')
                .eq('user_id', userId)
                .maybeSingle();
            if (error) {
                if (isMissingSchemaError(error)) return { ...DEFAULT_USER_PREFERENCES };
                throw error;
            }
            if (!data) return { ...DEFAULT_USER_PREFERENCES };
            return {
                showLastSeen:
                    data.show_last_seen === 'friends' || data.show_last_seen === 'nobody'
                        ? data.show_last_seen
                        : 'everyone',
                showOnlineStatus: data.show_online_status !== false,
                readReceipts: data.read_receipts !== false,
                aiSmartReplies: data.ai_smart_replies !== false,
                aiTone: String(data.ai_tone || 'natural'),
                enterToSend: data.enter_to_send !== false,
                notifyMessages: data.notify_messages !== false,
                notifyCalls: data.notify_calls !== false,
                notifyFriendRequests: data.notify_friend_requests !== false,
                notifyStatus: data.notify_status !== false,
                notificationSound: data.notification_sound !== false,
            };
        },

        async updatePreferences(userId: string, patch: Partial<UserPreferences>): Promise<{ preferences: UserPreferences; persisted: boolean }> {
            const current = await this.getPreferences(userId);
            const next: UserPreferences = { ...current, ...patch };
            const client = supabase.getAdminClient();
            const { error } = await client.from('user_preferences').upsert({
                user_id: userId,
                show_last_seen: next.showLastSeen,
                show_online_status: next.showOnlineStatus,
                read_receipts: next.readReceipts,
                ai_smart_replies: next.aiSmartReplies,
                ai_tone: next.aiTone,
                enter_to_send: next.enterToSend,
                notify_messages: next.notifyMessages,
                notify_calls: next.notifyCalls,
                notify_friend_requests: next.notifyFriendRequests,
                notify_status: next.notifyStatus,
                notification_sound: next.notificationSound,
                updated_at: new Date().toISOString(),
            });
            if (error) {
                if (isMissingSchemaError(error)) return { preferences: next, persisted: false };
                throw error;
            }
            return { preferences: next, persisted: true };
        },

        async exportUserData(userId: string) {
            const client = supabase.getAdminClient();
            const [profile, preferences, contactsRes, messagesRes] = await Promise.all([
                this.findById(userId),
                this.getPreferences(userId),
                client.from('contacts').select('user_id, contact_user_id, status, created_at').or(`user_id.eq.${userId},contact_user_id.eq.${userId}`),
                client.from('messages').select('id, conversation_id, content, message_type, media_url, created_at, is_edited').eq('sender_id', userId).order('created_at', { ascending: false }).limit(500),
            ]);
            return {
                exportedAt: new Date().toISOString(),
                profile,
                preferences,
                contacts: contactsRes.data || [],
                ownMessages: messagesRes.data || [],
            };
        },

        async requestAccountDeletion(userId: string, reason?: string) {
            const client = supabase.getAdminClient();
            const now = new Date().toISOString();
            const { error } = await client
                .from('users')
                .update({ deletion_requested: true, updated_at: now })
                .eq('id', userId);
            if (error) throw error;
            try {
                await client.from('admin_audit_logs').insert({
                    admin_id: userId,
                    action: 'user_deletion_requested',
                    target_id: userId,
                    details: { reason: reason || 'User requested self-service account deletion', requestedAt: now },
                });
            } catch {
                // Audit log failure must not block user deletion request
            }
            return { requested: true, requestedAt: now };
        },
    };
}

export type UsersRepository = ReturnType<typeof createUsersRepository>;

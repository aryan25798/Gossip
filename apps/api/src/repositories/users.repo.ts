import type { SupabaseBackend } from '../plugins/supabase.js';
import type { UserAuthLookup } from '../middleware/auth.js';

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
    };
}

export type UsersRepository = ReturnType<typeof createUsersRepository>;

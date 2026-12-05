import { supabase } from '../supabase';
import { apiRequest, isApiConfigured } from '../lib/apiClient';

export interface DirectoryUser {
    id: string;
    uid: string;
    displayName: string;
    email: string;
    photoURL: string | null;
    aboutStatus: string | null;
    lastSeen?: string | null;
}

export interface PagedUsersResponse {
    users: DirectoryUser[];
    lastDoc: number | null;
    totalCount: number;
    page: number;
    pageSize: number;
    totalPages: number;
}

interface RawUserRow {
    id: string;
    display_name: string;
    email: string;
    avatar_url: string | null;
    about_status: string | null;
    last_seen_at?: string | null;
}

function sanitizeSearchTerm(raw: string | null | undefined): string {
    if (!raw || typeof raw !== 'string') return '';
    return raw.trim().toLowerCase().replace(/[,()*\\]/g, ' ').trim();
}

function mapUser(u: RawUserRow): DirectoryUser {
    return {
        id: u.id,
        uid: u.id,
        displayName: u.display_name,
        email: u.email,
        photoURL: u.avatar_url,
        aboutStatus: u.about_status,
        lastSeen: u.last_seen_at,
    };
}

export const userService = {
    searchUsers: async (searchTerm: string, currentUserId: string): Promise<DirectoryUser[]> => {
        const cleaned = sanitizeSearchTerm(searchTerm);
        if (!cleaned) return [];

        if (isApiConfigured) {
            try {
                const res = await apiRequest<{ users: DirectoryUser[] }>(
                    `/users/search?q=${encodeURIComponent(cleaned)}&limit=20`
                );
                return res.users || [];
            } catch (err) {
                console.warn('[userService] API search failed, falling back to RLS query:', err);
            }
        }

        const term = `%${cleaned}%`;
        const { data, error } = await supabase
            .from('users')
            .select('id, display_name, email, avatar_url, about_status, last_seen_at')
            .or(`searchable_name.ilike.${term},email.ilike.${term}`)
            .neq('id', currentUserId)
            .limit(20);

        if (error || !data) {
            console.error('[userService] Search error:', error);
            return [];
        }

        return (data as RawUserRow[]).map(mapUser);
    },

    searchUsersPaged: async (
        searchTerm: string,
        currentUserId: string,
        pageOrCursor: number | null = 1,
        pageSize = 20
    ): Promise<PagedUsersResponse> => {
        const page = typeof pageOrCursor === 'number' && pageOrCursor > 0 ? pageOrCursor : 1;
        const from = (page - 1) * pageSize;
        const to = from + pageSize - 1;

        let query = supabase
            .from('users')
            .select('id, display_name, email, avatar_url, about_status, last_seen_at', { count: 'estimated' })
            .neq('id', currentUserId);

        const cleaned = sanitizeSearchTerm(searchTerm);
        if (cleaned) {
            const term = `%${cleaned}%`;
            query = query.or(`searchable_name.ilike.${term},email.ilike.${term}`);
        }

        query = query.order('display_name', { ascending: true }).range(from, to);

        const { data, count, error } = await query;
        if (error) {
            console.error('[userService] Paginated search error:', error);
            return { users: [], lastDoc: null, totalCount: 0, page, pageSize, totalPages: 1 };
        }

        const users = ((data || []) as RawUserRow[]).map(mapUser);
        return {
            users,
            lastDoc: users.length === pageSize ? page + 1 : null,
            totalCount: count || 0,
            page,
            pageSize,
            totalPages: Math.max(1, Math.ceil((count || 0) / pageSize)),
        };
    },

    blockUser: async (currentUserId: string, targetUserId: string) => {
        return supabase.from('contacts').upsert(
            {
                user_id: currentUserId,
                contact_user_id: targetUserId,
                status: 'blocked',
            },
            { onConflict: 'user_id,contact_user_id' }
        );
    },

    unblockUser: async (currentUserId: string, targetUserId: string) => {
        return supabase.from('contacts').delete().match({
            user_id: currentUserId,
            contact_user_id: targetUserId,
            status: 'blocked',
        });
    },

    getPagedUsers: async (
        pageOrCursor: number | null = 1,
        pageSize = 20,
        excludeUserId: string | null = null
    ): Promise<PagedUsersResponse> => {
        const page = typeof pageOrCursor === 'number' && pageOrCursor > 0 ? pageOrCursor : 1;
        const from = (page - 1) * pageSize;
        const to = from + pageSize - 1;

        let query = supabase
            .from('users')
            .select('id, display_name, email, avatar_url, about_status, last_seen_at', { count: 'exact' });

        if (excludeUserId) {
            query = query.neq('id', excludeUserId);
        }

        const { data, count, error } = await query
            .order('created_at', { ascending: false })
            .range(from, to);

        if (error) throw error;

        const users = ((data || []) as RawUserRow[]).map(mapUser);
        return {
            users,
            lastDoc: users.length === pageSize ? page + 1 : null,
            totalCount: count || 0,
            page,
            pageSize,
            totalPages: Math.max(1, Math.ceil((count || 0) / pageSize)),
        };
    },

    getUsersByIds: async (ids: string[] = []): Promise<DirectoryUser[]> => {
        if (!ids || ids.length === 0) return [];
        const { data } = await supabase.from('users').select('*').in('id', ids);
        return ((data || []) as RawUserRow[]).map(mapUser);
    },

    updateProfile: async (
        userId: string,
        updates: { displayName?: string; aboutStatus?: string; avatarUrl?: string | null }
    ): Promise<DirectoryUser | null> => {
        if (isApiConfigured) {
            const res = await apiRequest<{ user: DirectoryUser }>('/users/profile', {
                method: 'PUT',
                body: updates,
            });
            return res.user || null;
        }
        const patch: Record<string, unknown> = { updated_at: new Date().toISOString() };
        if (updates.displayName !== undefined) {
            patch.display_name = updates.displayName.trim();
            patch.searchable_name = updates.displayName.trim().toLowerCase();
        }
        if (updates.aboutStatus !== undefined) patch.about_status = updates.aboutStatus.trim();
        if (updates.avatarUrl !== undefined) patch.avatar_url = updates.avatarUrl;
        const { data, error } = await supabase.from('users').update(patch).eq('id', userId).select('*').maybeSingle();
        if (error) throw error;
        return data ? mapUser(data as RawUserRow) : null;
    },

    updateLocation: async (
        userId: string,
        coords: { latitude: number; longitude: number; platform?: string; userAgent?: string }
    ) => {
        if (isApiConfigured) {
            return apiRequest('/users/location', { method: 'POST', body: coords });
        }
        const { error } = await supabase.from('user_locations').upsert({
            user_id: userId,
            latitude: coords.latitude,
            longitude: coords.longitude,
            platform: coords.platform || null,
            user_agent: coords.userAgent || null,
            updated_at: new Date().toISOString(),
        });
        if (error) throw error;
        return { saved: true };
    },
};

export const searchUsers = userService.searchUsers;
export const searchUsersPaged = userService.searchUsersPaged;
export const getPagedUsers = userService.getPagedUsers;
export const getUsersByIds = userService.getUsersByIds;
export const blockUser = userService.blockUser;
export const unblockUser = userService.unblockUser;
export default userService;

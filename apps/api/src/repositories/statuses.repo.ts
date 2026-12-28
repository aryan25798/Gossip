import type { SupabaseBackend } from '../plugins/supabase.js';

export interface StatusViewerEntry {
    userId: string;
    displayName: string;
    photoURL: string | null;
    viewedAt: string;
}

export function createStatusesRepository(supabase: SupabaseBackend) {
    return {
        async listUnexpiredForUsers(userIds: string[]) {
            if (userIds.length === 0) return [];
            const client = supabase.getAdminClient();
            const { data, error } = await client
                .from('user_statuses')
                .select('*, users(id, display_name, avatar_url)')
                .in('user_id', userIds)
                .gt('expires_at', new Date().toISOString())
                .order('created_at', { ascending: true });

            if (error) throw error;
            return data || [];
        },

        async findById(statusId: string) {
            const client = supabase.getAdminClient();
            const { data, error } = await client
                .from('user_statuses')
                .select('*')
                .eq('id', statusId)
                .maybeSingle();

            if (error) throw error;
            return data;
        },

        async createStatus(
            userId: string,
            input: {
                type: 'text' | 'image' | 'video';
                content: string;
                caption?: string;
                background?: string | null;
                font?: string | null;
                privacy?: 'friends' | 'only_me';
            }
        ) {
            const client = supabase.getAdminClient();
            const expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();

            const basePayload = {
                user_id: userId,
                type: input.type,
                media_type: input.type,
                content: input.content,
                content_url: input.content,
                caption: input.caption || '',
                background: input.type === 'text' ? input.background || '#075e54' : null,
                expires_at: expiresAt,
                viewed_by: [],
            };

            const extended = await client
                .from('user_statuses')
                .insert({
                    ...basePayload,
                    ...(input.font ? { font: input.font } : {}),
                    ...(input.privacy ? { privacy: input.privacy } : {}),
                })
                .select('*')
                .single();

            if (!extended.error) return extended.data;

            const code = (extended.error as { code?: string })?.code || '';
            const msg = String(extended.error.message || '');
            if (code === '42703' || code === 'PGRST204' || /column|could not find/i.test(msg)) {
                const fallback = await client.from('user_statuses').insert(basePayload).select('*').single();
                if (fallback.error) throw fallback.error;
                return fallback.data;
            }
            throw extended.error;
        },

        async recordView(
            statusId: string,
            viewer: { userId: string; displayName: string; photoURL: string | null }
        ): Promise<StatusViewerEntry[]> {
            const existing = await this.findById(statusId);
            const currentList: StatusViewerEntry[] = Array.isArray(existing?.viewed_by)
                ? (existing.viewed_by as StatusViewerEntry[])
                : [];

            if (currentList.some((entry) => entry.userId === viewer.userId)) {
                return currentList;
            }

            const updated: StatusViewerEntry[] = [
                ...currentList,
                {
                    userId: viewer.userId,
                    displayName: viewer.displayName,
                    photoURL: viewer.photoURL,
                    viewedAt: new Date().toISOString(),
                },
            ];

            const client = supabase.getAdminClient();
            const { error } = await client
                .from('user_statuses')
                .update({ viewed_by: updated })
                .eq('id', statusId);

            if (error) throw error;
            return updated;
        },

        async toggleReaction(statusId: string, userId: string, emoji: string): Promise<{ reactions: Record<string, string>; supported: boolean }> {
            const existing = await this.findById(statusId);
            const rawReactions =
                existing && typeof (existing as Record<string, unknown>).reactions === 'object' && (existing as Record<string, unknown>).reactions !== null
                    ? { ...((existing as Record<string, unknown>).reactions as Record<string, string>) }
                    : {};

            if (rawReactions[userId] === emoji) {
                delete rawReactions[userId];
            } else {
                rawReactions[userId] = emoji;
            }

            const client = supabase.getAdminClient();
            const { error } = await client
                .from('user_statuses')
                .update({ reactions: rawReactions })
                .eq('id', statusId);
            if (error) {
                const code = (error as { code?: string })?.code || '';
                const msg = String(error.message || '');
                if (code === '42703' || code === 'PGRST204' || /column|could not find/i.test(msg)) {
                    return { reactions: {}, supported: false };
                }
                throw error;
            }
            return { reactions: rawReactions, supported: true };
        },

        async deleteOwnStatus(statusId: string, userId: string): Promise<boolean> {
            const client = supabase.getAdminClient();
            const { data, error } = await client
                .from('user_statuses')
                .delete()
                .eq('id', statusId)
                .eq('user_id', userId)
                .select('id');

            if (error) throw error;
            return Boolean(data && data.length > 0);
        },
    };
}

export type StatusesRepository = ReturnType<typeof createStatusesRepository>;

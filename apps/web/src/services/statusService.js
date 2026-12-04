import { supabase } from '../supabase';
import { apiRequest, isApiConfigured } from '../lib/apiClient';
import { uploadManager } from './uploadManager';
import { v4 as uuidv4 } from 'uuid';

export const postStatus = async (user, type, content, caption = "", background = "") => {
    try {
        const userId = user.uid || user.id;
        let contentUrl = content;

        if (type !== 'text' && content instanceof File) {
            uploadManager.validateFile(content);
            const ext = content.name.split('.').pop() || 'jpg';
            const filePath = `status/${userId}/${Date.now()}_${uuidv4()}.${ext}`;

            const { error } = await supabase.storage
                .from('novachat-media')
                .upload(filePath, content, {
                    cacheControl: '3600',
                    upsert: false
                });

            if (error) throw error;

            const { data: publicData } = supabase.storage
                .from('novachat-media')
                .getPublicUrl(filePath);

            contentUrl = publicData.publicUrl;
        }

        if (isApiConfigured) {
            await apiRequest('/statuses', {
                method: 'POST',
                body: {
                    type,
                    content: contentUrl,
                    caption: caption || '',
                    background: type === 'text' ? (background || '#075e54') : null,
                },
            });
            return;
        }

        const expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();

        const { error: insertError } = await supabase
            .from('user_statuses')
            .insert({
                user_id: userId,
                type,
                media_type: type,
                content: contentUrl,
                content_url: contentUrl,
                caption: caption || '',
                background: type === 'text' ? background : null,
                expires_at: expiresAt
            });

        if (insertError) throw insertError;
    } catch (err) {
        console.error("[statusService] postStatus error:", err);
        throw err;
    }
};

export const deleteStatus = async (statusId, userId = null) => {
    if (!statusId) return false;
    if (isApiConfigured) {
        await apiRequest(`/statuses/${statusId}`, { method: 'DELETE' });
        return true;
    }
    let query = supabase.from('user_statuses').delete().eq('id', statusId);
    if (userId) query = query.eq('user_id', userId);
    const { error } = await query;
    if (error) throw error;
    return true;
};

export const subscribeToMyStatus = (userId, callback) => {
    if (!userId) return () => {};

    const loadMyStatus = async () => {
        try {
            const { data } = await supabase
                .from('user_statuses')
                .select('*')
                .eq('user_id', userId)
                .gt('expires_at', new Date().toISOString())
                .order('created_at', { ascending: true });

            if (!data || data.length === 0) {
                callback(null);
                return;
            }

            const formatted = {
                userId,
                userName: 'My status',
                items: data.map(r => ({
                    id: r.id,
                    type: r.type,
                    url: r.content,
                    content: r.content,
                    caption: r.caption,
                    background: r.background,
                    timestamp: r.created_at
                }))
            };
            callback(formatted);
        } catch (err) {
            console.error("[statusService] loadMyStatus error:", err);
            callback(null);
        }
    };

    loadMyStatus();

    const channel = supabase
        .channel(`my_status_${userId}`)
        .on('postgres_changes', { event: '*', schema: 'public', table: 'user_statuses', filter: `user_id=eq.${userId}` }, () => {
            loadMyStatus();
        })
        .subscribe();

    return () => {
        supabase.removeChannel(channel);
    };
};

export const subscribeToRecentUpdates = (userId, callback) => {
    if (!userId) return () => {};

    const loadRecent = async () => {
        try {
            let rows = null;
            if (isApiConfigured) {
                const res = await apiRequest('/statuses');
                rows = (res?.statuses || []).filter((r) => r.user_id !== userId);
            } else {
                // Postgres RLS policy automatically restricts selectable statuses to accepted friends and unexpired only
                const { data } = await supabase
                    .from('user_statuses')
                    .select('*, users(id, display_name, avatar_url)')
                    .neq('user_id', userId)
                    .gt('expires_at', new Date().toISOString())
                    .order('created_at', { ascending: true });
                rows = data;
            }

            if (!rows || rows.length === 0) {
                callback({ recent: [], viewed: [] });
                return;
            }

            const userGroups = new Map();
            rows.forEach(r => {
                const u = r.users;
                if (!userGroups.has(r.user_id)) {
                    userGroups.set(r.user_id, {
                        userId: r.user_id,
                        userName: u?.display_name || 'Friend',
                        userPhoto: u?.avatar_url || `https://api.dicebear.com/7.x/avataaars/svg?seed=${r.user_id}`,
                        items: []
                    });
                }
                userGroups.get(r.user_id).items.push({
                    id: r.id,
                    type: r.type,
                    url: r.content,
                    content: r.content,
                    caption: r.caption,
                    background: r.background,
                    timestamp: r.created_at
                });
            });

            callback({ recent: Array.from(userGroups.values()), viewed: [] });
        } catch (err) {
            console.error("[statusService] loadRecent error:", err);
            callback({ recent: [], viewed: [] });
        }
    };

    loadRecent();

    const channel = supabase
        .channel(`all_statuses`)
        .on('postgres_changes', { event: '*', schema: 'public', table: 'user_statuses' }, () => {
            loadRecent();
        })
        .subscribe();

    return () => {
        supabase.removeChannel(channel);
    };
};

export const subscribeToStatusFeed = (_userId, _onSignal) => {
    return () => {};
};

export const syncStatuses = async () => {
    return { updates: [] };
};

export const markStatusAsViewed = async (_statusId, _viewerId) => {
    // No-op / Supabase placeholder
    return true;
};

export const replyToStatus = async (_status, _currentUser, _text) => {
    // Send standard direct message to status owner
    return true;
};

import { supabase } from '../supabase';
import { apiRequest, isApiConfigured } from '../lib/apiClient';
import { uploadManager } from './uploadManager';
import { chatService } from './chatService';
import { v4 as uuidv4 } from 'uuid';

export const postStatus = async (user, type, content, caption = '', background = '', options = {}) => {
    try {
        const userId = user.uid || user.id;
        let contentUrl = content;
        const font = options?.font || null;
        const privacy = options?.privacy || 'friends';

        if (type !== 'text' && content instanceof File) {
            uploadManager.validateFile(content);
            const ext = content.name.split('.').pop() || 'jpg';
            const filePath = `status/${userId}/${Date.now()}_${uuidv4()}.${ext}`;

            const { error } = await supabase.storage
                .from('novachat-media')
                .upload(filePath, content, {
                    cacheControl: '3600',
                    upsert: false,
                });

            if (error) throw error;

            const { data: publicData } = supabase.storage
                .from('novachat-media')
                .getPublicUrl(filePath);

            contentUrl = publicData.publicUrl;
        }

        if (isApiConfigured) {
            const res = await apiRequest('/statuses', {
                method: 'POST',
                body: {
                    type,
                    content: contentUrl,
                    caption: caption || '',
                    background: type === 'text' ? (background || '#075e54') : null,
                    font,
                    privacy,
                },
            });
            return res?.status || true;
        }

        const expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();

        const { data: inserted, error: insertError } = await supabase
            .from('user_statuses')
            .insert({
                user_id: userId,
                type,
                media_type: type,
                content: contentUrl,
                content_url: contentUrl,
                caption: caption || '',
                background: type === 'text' ? background : null,
                expires_at: expiresAt,
                viewed_by: [],
            })
            .select('*')
            .single();

        if (insertError) throw insertError;
        return inserted;
    } catch (err) {
        console.error('[statusService] postStatus error:', err);
        throw err;
    }
};

export const reactToStatus = async (statusId, emoji) => {
    if (!statusId || !emoji || !isApiConfigured) return null;
    try {
        const res = await apiRequest(`/statuses/${statusId}/reactions`, {
            method: 'POST',
            body: { emoji },
        });
        return res?.reactions || null;
    } catch (err) {
        console.warn('[statusService] reactToStatus warning:', err);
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

export const fetchStatusFeed = async (currentUser) => {
    const userId = currentUser?.uid || currentUser?.id;
    if (!userId) {
        return { myStatus: null, friendGroups: [], viewedIds: new Set() };
    }

    let rows = [];
    if (isApiConfigured) {
        const res = await apiRequest('/statuses');
        rows = res?.statuses || [];
    } else {
        const { data, error } = await supabase
            .from('user_statuses')
            .select('*, users(id, display_name, avatar_url)')
            .gt('expires_at', new Date().toISOString())
            .order('created_at', { ascending: true });
        if (error) throw error;
        rows = data || [];
    }

    const myItems = [];
    const friendGroupMap = new Map();
    const viewedIds = new Set();

    for (const r of rows) {
        const item = {
            id: r.id,
            type: r.type || r.media_type || 'text',
            content: r.content || r.content_url,
            url: r.content || r.content_url,
            caption: r.caption || '',
            background: r.background || '#111827',
            font: r.font || null,
            privacy: r.privacy || 'friends',
            reactions: Array.isArray(r.reactions) ? r.reactions : [],
            timestamp: r.created_at ? new Date(r.created_at).getTime() : Date.now(),
            viewedBy: Array.isArray(r.viewed_by) ? r.viewed_by : [],
        };

        if (r.user_id === userId) {
            myItems.push(item);
        } else {
            const hasViewed =
                Boolean(r.viewerHasViewed) ||
                (Array.isArray(r.viewed_by) && r.viewed_by.some((v) => v.userId === userId));
            if (hasViewed) {
                viewedIds.add(r.id);
            }

            const u = r.users;
            if (!friendGroupMap.has(r.user_id)) {
                friendGroupMap.set(r.user_id, {
                    id: r.user_id,
                    user: {
                        uid: r.user_id,
                        displayName: u?.display_name || 'Friend',
                        photoURL: u?.avatar_url || null,
                    },
                    statuses: [],
                });
            }
            friendGroupMap.get(r.user_id).statuses.push(item);
        }
    }

    const myStatus =
        myItems.length > 0
            ? {
                  id: userId,
                  user: {
                      uid: userId,
                      displayName: currentUser?.displayName || 'My Status',
                      photoURL: currentUser?.photoURL || null,
                  },
                  statuses: myItems,
              }
            : null;

    return {
        myStatus,
        friendGroups: Array.from(friendGroupMap.values()),
        viewedIds,
    };
};

export const markStatusAsViewed = async (statusIdOrGroupId, maybeStatusId = null) => {
    const statusId = maybeStatusId || statusIdOrGroupId;
    if (!statusId || !isApiConfigured) return false;
    try {
        await apiRequest(`/statuses/${statusId}/view`, { method: 'POST' });
        return true;
    } catch (err) {
        console.warn('[statusService] markStatusAsViewed warning:', err);
        return false;
    }
};

export const replyToStatus = async (currentUser, targetUser, status, text) => {
    const senderId = currentUser?.uid || currentUser?.id;
    const targetId = targetUser?.uid || targetUser?.id;
    if (!senderId || !targetId || !text?.trim()) return false;

    const chatId = await chatService.createDirectChat(senderId, targetId);
    if (!chatId) return false;

    const rawPreview =
        status?.type === 'text'
            ? (status?.content || 'Status update')
            : status?.caption || (status?.type === 'video' ? 'Status Video' : 'Status Photo');
    const statusPreview = String(rawPreview).slice(0, 180);

    const replyContext = {
        id: null,
        senderId: targetId,
        senderName: `${targetUser?.displayName || 'Friend'} • Status`.slice(0, 120),
        text: statusPreview,
        type: status?.type || 'text',
        isStatusReply: true,
    };

    const sent = await chatService.sendMessage(chatId, currentUser, text.trim(), replyContext);
    return Boolean(sent);
};

export const subscribeToMyStatus = (userId, callback) => {
    if (!userId) return () => {};
    const loadMy = async () => {
        try {
            const { myStatus } = await fetchStatusFeed({ uid: userId });
            callback(myStatus);
        } catch {
            callback(null);
        }
    };
    loadMy();
    const channel = supabase
        .channel(`my_status_${userId}`)
        .on('postgres_changes', { event: '*', schema: 'public', table: 'user_statuses', filter: `user_id=eq.${userId}` }, loadMy)
        .subscribe();
    return () => supabase.removeChannel(channel);
};

export const subscribeToRecentUpdates = (userId, callback) => {
    if (!userId) return () => {};
    const load = async () => {
        try {
            const { friendGroups } = await fetchStatusFeed({ uid: userId });
            callback({ recent: friendGroups, viewed: [] });
        } catch {
            callback({ recent: [], viewed: [] });
        }
    };
    load();
    const channel = supabase
        .channel(`all_statuses_${userId}`)
        .on('postgres_changes', { event: '*', schema: 'public', table: 'user_statuses' }, load)
        .subscribe();
    return () => supabase.removeChannel(channel);
};

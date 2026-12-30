import { supabase } from "../supabase";
import { apiRequest, isApiConfigured } from "../lib/apiClient";
import { v4 as uuidv4 } from "uuid";
import { uploadManager } from "./uploadManager";

const activeChatChannels = new Map();
const activeTypingChannels = new Map();

function upsertOrderedMessage(list, incoming) {
    if (!incoming) return list;
    const idx = list.findIndex(
        (m) => m.id === incoming.id || (m.clientMessageId && m.clientMessageId === incoming.clientMessageId)
    );
    if (idx !== -1) {
        const next = [...list];
        next[idx] = {
            ...next[idx],
            ...incoming,
            senderName: incoming.senderName || next[idx].senderName || '',
            senderPhoto: incoming.senderPhoto !== undefined && incoming.senderPhoto !== null
                ? incoming.senderPhoto
                : (next[idx].senderPhoto ?? null),
        };
        return next;
    }
    return [...list, incoming].sort((a, b) => {
        const tA = new Date(a.timestamp || 0).getTime();
        const tB = new Date(b.timestamp || 0).getTime();
        return tA !== tB ? tA - tB : String(a.id || '').localeCompare(String(b.id || ''));
    });
}

function hasMessagesDiff(nextList, prevList) {
    if (nextList.length !== prevList.length) return true;
    for (let i = 0; i < nextList.length; i += 1) {
        const a = nextList[i];
        const b = prevList[i];
        if (
            a.id !== b?.id ||
            a.status !== b?.status ||
            a.text !== b?.text ||
            a.senderName !== b?.senderName ||
            a.senderPhoto !== b?.senderPhoto ||
            a.isEdited !== b?.isEdited ||
            a.isSoftDeleted !== b?.isSoftDeleted ||
            JSON.stringify(a.reactions || {}) !== JSON.stringify(b?.reactions || {})
        ) {
            return true;
        }
    }
    return false;
}

export const chatService = {
    // 1. Subscribe to real-time messages for a conversation (single canonical Postgres + Realtime pipeline)
    subscribeToMessages: (chatId, currentUserId, callback) => {
        if (!chatId) return () => {};

        let messagesList = [];
        let isCancelled = false;
        let isConnected = false;
        let disconnectPollInterval = null;

        const syncMessages = async () => {
            if (isCancelled) return;
            try {
                const { data, error } = await supabase
                    .from('messages')
                    .select('*, users!messages_sender_id_fkey(id, display_name, avatar_url)')
                    .eq('conversation_id', chatId)
                    .order('created_at', { ascending: false })
                    .limit(50);

                if (isCancelled || error || !data) return;

                const fetched = [...data]
                    .reverse()
                    .map((r) => formatMessage(r, currentUserId))
                    .filter((m) => m && !m.isDeletedForMe);

                if (hasMessagesDiff(fetched, messagesList)) {
                    messagesList = fetched;
                    callback(messagesList);
                }

                if (fetched.some((m) => m.senderId !== currentUserId && m.status !== 'read')) {
                    chatService.markMessagesAsRead(chatId, currentUserId);
                }
            } catch (err) {
                console.warn("[chatService] syncMessages failed:", err);
            }
        };

        const startDisconnectPolling = () => {
            if (disconnectPollInterval || isCancelled) return;
            disconnectPollInterval = setInterval(() => {
                if (!isConnected && !isCancelled) {
                    syncMessages();
                }
            }, 5000);
        };

        const stopDisconnectPolling = () => {
            if (disconnectPollInterval) {
                clearInterval(disconnectPollInterval);
                disconnectPollInterval = null;
            }
        };

        const handleVisibilityChange = () => {
            if (typeof document !== 'undefined' && document.visibilityState === 'visible' && !isCancelled) {
                syncMessages();
            }
        };

        const handleOnline = () => {
            if (!isCancelled) {
                syncMessages();
            }
        };

        if (typeof document !== 'undefined') {
            document.addEventListener('visibilitychange', handleVisibilityChange);
        }
        if (typeof window !== 'undefined') {
            window.addEventListener('online', handleOnline);
        }

        syncMessages();

        const channel = supabase
            .channel(`chat_${chatId}`)
            .on(
                'postgres_changes',
                {
                    event: 'INSERT',
                    schema: 'public',
                    table: 'messages',
                    filter: `conversation_id=eq.${chatId}`
                },
                (payload) => {
                    const newMsg = formatMessage(payload.new, currentUserId);
                    if (!newMsg || newMsg.isDeletedForMe) return;

                    if (newMsg.senderId !== currentUserId) {
                        chatService.markMessagesAsRead(chatId, currentUserId);
                    }

                    const next = upsertOrderedMessage(messagesList, newMsg);
                    if (hasMessagesDiff(next, messagesList)) {
                        messagesList = next;
                        callback(messagesList);
                    }
                }
            )
            .on(
                'postgres_changes',
                {
                    event: 'UPDATE',
                    schema: 'public',
                    table: 'messages',
                    filter: `conversation_id=eq.${chatId}`
                },
                (payload) => {
                    const updated = formatMessage(payload.new, currentUserId);
                    if (!updated) return;
                    if (updated.isDeletedForMe) {
                        messagesList = messagesList.filter((m) => m.id !== updated.id);
                    } else {
                        messagesList = upsertOrderedMessage(messagesList, updated);
                    }
                    callback(messagesList);
                }
            )
            .on(
                'postgres_changes',
                {
                    event: 'DELETE',
                    schema: 'public',
                    table: 'messages',
                    filter: `conversation_id=eq.${chatId}`
                },
                (payload) => {
                    messagesList = messagesList.filter((m) => m.id !== payload.old.id);
                    callback(messagesList);
                }
            )
            .on(
                'broadcast',
                { event: 'new_message' },
                ({ payload }) => {
                    const newMsg = formatMessage(payload, currentUserId);
                    if (!newMsg || newMsg.isDeletedForMe) return;

                    if (newMsg.senderId !== currentUserId) {
                        chatService.markMessagesAsRead(chatId, currentUserId);
                    }

                    const next = upsertOrderedMessage(messagesList, newMsg);
                    if (hasMessagesDiff(next, messagesList)) {
                        messagesList = next;
                        callback(messagesList);
                    }
                }
            )
            .on(
                'broadcast',
                { event: 'message_deleted' },
                ({ payload }) => {
                    if (!payload?.id) return;
                    messagesList = messagesList.filter((m) => m.id !== payload.id && m.clientMessageId !== payload.id);
                    callback(messagesList);
                }
            )
            .on(
                'broadcast',
                { event: 'reaction_updated' },
                ({ payload }) => {
                    if (!payload?.messageId) return;
                    messagesList = messagesList.map((m) => {
                        if (m.id === payload.messageId || m.clientMessageId === payload.messageId) {
                            return { ...m, reactions: payload.reactions };
                        }
                        return m;
                    });
                    callback(messagesList);
                }
            )
            .subscribe((status) => {
                if (status === 'SUBSCRIBED') {
                    isConnected = true;
                    activeChatChannels.set(chatId, channel);
                    stopDisconnectPolling();
                    syncMessages();
                } else if (status === 'CLOSED' || status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
                    isConnected = false;
                    startDisconnectPolling();
                }
            });

        return () => {
            isCancelled = true;
            if (activeChatChannels.get(chatId) === channel) {
                activeChatChannels.delete(chatId);
            }
            stopDisconnectPolling();
            if (typeof document !== 'undefined') {
                document.removeEventListener('visibilitychange', handleVisibilityChange);
            }
            if (typeof window !== 'undefined') {
                window.removeEventListener('online', handleOnline);
            }
            supabase.removeChannel(channel);
        };
    },

    // 2. Send text message with idempotency key and reply context
    sendMessage: async (chatId, arg2, arg3, replyTo = null, clientMessageId = null, _metadata = {}) => {
        if (!chatId) return null;
        const text = typeof arg2 === 'string' ? arg2 : (typeof arg3 === 'string' ? arg3 : '');
        const currentUser = (arg2 && typeof arg2 === 'object') ? arg2 : (arg3 && typeof arg3 === 'object' ? arg3 : {});
        const trimmed = (text || '').trim();
        if (!trimmed) return null;

        const senderId = currentUser.id || currentUser.uid;
        const stableId = clientMessageId || uuidv4();

        const replyPayload = replyTo ? {
            id: replyTo.id || null,
            senderId: replyTo.senderId,
            senderName: replyTo.senderName || 'User',
            text: replyTo.text || replyTo.content || '[Attachment]',
            type: replyTo.type || 'text',
            ...(replyTo.isStatusReply ? { isStatusReply: true } : {})
        } : null;

        if (isApiConfigured) {
            const res = await apiRequest(`/chats/${chatId}/messages`, {
                method: 'POST',
                body: {
                    clientMessageId: stableId,
                    content: trimmed,
                    messageType: 'text',
                    replyTo: replyPayload
                }
            });
            return formatMessage(res.message, senderId);
        }

        const { data, error } = await supabase.from('messages').insert({
            conversation_id: chatId,
            sender_id: senderId,
            client_message_id: stableId,
            content: trimmed,
            message_type: 'text',
            status: 'sent',
            reply_to_id: replyPayload?.id || null,
            reply_to: replyPayload,
            is_deleted: false,
            reactions: {}
        }).select().maybeSingle();

        if (error) {
            console.error('[chatService] Send message error:', error);
            throw error;
        }

        await supabase.from('conversations').update({
            last_message_text: trimmed,
            last_message_at: new Date().toISOString()
        }).eq('id', chatId);

        await chatService.incrementUnreadForOthers(chatId, senderId);

        const formatted = formatMessage(data, senderId);

        try {
            const broadcastChan = activeChatChannels.get(chatId);
            if (broadcastChan?.state === 'joined') {
                broadcastChan.send({
                    type: 'broadcast',
                    event: 'new_message',
                    payload: formatted
                }).catch(() => {});
            }
        } catch {
            // Realtime postgres_changes delivers the message reliably
        }

        return formatted;
    },

    // 3. Send media message (Supports chunked TUS upload & fallback)
    sendMediaMessage: async (chatId, currentUser, mediaPayload) => {
        if (!chatId) return null;
        const senderId = currentUser.id || currentUser.uid;
        const stableId = uuidv4();

        let fileUrl = mediaPayload.url || mediaPayload.publicUrl;
        let fileName = mediaPayload.fileName || mediaPayload.name || 'File';
        let fileSize = mediaPayload.fileSize || mediaPayload.size || 0;
        let mimeType = mediaPayload.fileType || mediaPayload.mimeType || mediaPayload.type || 'application/octet-stream';
        const caption = mediaPayload.caption || '';

        if (mediaPayload instanceof File) {
            const ext = mediaPayload.name.split('.').pop();
            const objectPath = `chat_media/${chatId}/${uuidv4()}.${ext}`;
            const uploadRes = await uploadManager.uploadResumable({
                file: mediaPayload,
                objectPath
            });
            fileUrl = uploadRes.publicUrl;
            fileName = uploadRes.fileName;
            fileSize = uploadRes.size;
            mimeType = uploadRes.mimeType;
        }

        const messageType = mimeType.startsWith('image/') ? 'image'
            : mimeType.startsWith('video/') ? 'video'
            : mimeType.startsWith('audio/') ? 'audio' : 'file';

        if (isApiConfigured) {
            const res = await apiRequest(`/chats/${chatId}/messages`, {
                method: 'POST',
                body: {
                    clientMessageId: stableId,
                    content: caption || fileName,
                    messageType,
                    mediaUrl: fileUrl,
                    fileName,
                    fileSize,
                    mimeType
                }
            });
            return formatMessage(res.message, senderId);
        }

        const { data, error } = await supabase.from('messages').insert({
            conversation_id: chatId,
            sender_id: senderId,
            client_message_id: stableId,
            content: caption || fileName,
            message_type: messageType,
            media_url: fileUrl,
            media_metadata: {
                fileName,
                fileSize,
                mimeType,
                width: mediaPayload.width || null,
                height: mediaPayload.height || null
            },
            status: 'sent',
            is_deleted: false,
            reactions: {}
        }).select().maybeSingle();

        if (error) {
            console.error('[chatService] sendMediaMessage error:', error);
            throw error;
        }

        await supabase.from('conversations').update({
            last_message_text: caption ? `📷 ${caption}` : `[${messageType.toUpperCase()}] ${fileName}`,
            last_message_at: new Date().toISOString()
        }).eq('id', chatId);

        await chatService.incrementUnreadForOthers(chatId, senderId);

        const formatted = formatMessage(data, senderId);

        try {
            const broadcastChan = activeChatChannels.get(chatId);
            if (broadcastChan?.state === 'joined') {
                broadcastChan.send({
                    type: 'broadcast',
                    event: 'new_message',
                    payload: formatted
                }).catch(() => {});
            }
        } catch (e) {
            console.debug('[chatService] broadcast media error:', e);
        }

        return formatted;
    },

    // 4. Edit message (sender-only)
    editMessage: async (chatId, messageId, newText, currentUserId) => {
        if (!messageId || !newText?.trim()) return false;
        try {
            if (isApiConfigured && chatId) {
                await apiRequest(`/chats/${chatId}/messages/${messageId}`, {
                    method: 'PATCH',
                    body: { content: newText.trim() }
                });
                return true;
            }

            const { data, error } = await supabase
                .from('messages')
                .update({
                    content: newText.trim(),
                    is_edited: true,
                    edited_at: new Date().toISOString()
                })
                .match({ id: messageId, sender_id: currentUserId })
                .select('id')
                .maybeSingle();

            if (error) throw error;
            if (!data) throw new Error('You do not have permission to edit this message.');
            return true;
        } catch (e) {
            console.error('[chatService] Edit message error:', e);
            throw e;
        }
    },

    // 5. Delete message (Delete for me vs Delete for everyone)
    deleteMessage: async (chatId, messageId, mode = 'everyone', currentUserId = null) => {
        if (!messageId || !currentUserId) return false;
        try {
            if (isApiConfigured && chatId) {
                await apiRequest(`/chats/${chatId}/messages/${messageId}?mode=${encodeURIComponent(mode)}`, {
                    method: 'DELETE'
                });
                return true;
            }

            if (mode === 'everyone') {
                const { data, error } = await supabase
                    .from('messages')
                    .update({
                        is_deleted: true,
                        content: 'This message was deleted'
                    })
                    .match({ id: messageId, sender_id: currentUserId })
                    .select('id')
                    .maybeSingle();
                if (error) throw error;
                if (!data) throw new Error('You can only delete your own messages for everyone.');
            } else {
                const { data: msg } = await supabase
                    .from('messages')
                    .select('deleted_for')
                    .eq('id', messageId)
                    .maybeSingle();

                const currentDeleted = msg?.deleted_for || [];
                if (currentUserId && !currentDeleted.includes(currentUserId)) {
                    await supabase
                        .from('messages')
                        .update({
                            deleted_for: [...currentDeleted, currentUserId]
                        })
                        .eq('id', messageId);
                }
            }
            return true;
        } catch (e) {
            console.error('[chatService] deleteMessage error:', e);
            throw e;
        }
    },

    // 5b. Forward message to another conversation
    forwardMessage: async (sourceChatId, messageObj, targetChatId, currentUser) => {
        const senderId = currentUser?.id || currentUser?.uid;
        const messageId = typeof messageObj === 'string' ? messageObj : messageObj?.id;
        if (!targetChatId || !messageId || !senderId) return null;

        if (isApiConfigured && sourceChatId) {
            const res = await apiRequest(`/chats/${sourceChatId}/messages/forward`, {
                method: 'POST',
                body: { messageId, targetChatId }
            });
            return formatMessage(res.message, senderId);
        }

        let sourceMsg = typeof messageObj === 'object' ? messageObj : null;
        if (!sourceMsg) {
            const { data } = await supabase.from('messages').select('*').eq('id', messageId).maybeSingle();
            sourceMsg = data ? formatMessage(data, senderId) : null;
        }
        if (!sourceMsg || sourceMsg.isSoftDeleted) {
            throw new Error('Cannot forward an unavailable message.');
        }

        if (sourceMsg.mediaUrl) {
            return chatService.sendMediaMessage(targetChatId, currentUser, {
                url: sourceMsg.mediaUrl,
                fileName: sourceMsg.fileName,
                fileSize: sourceMsg.fileSize,
                fileType: sourceMsg.fileType,
                caption: sourceMsg.text
            });
        }
        return chatService.sendMessage(targetChatId, currentUser, sourceMsg.text);
    },

    // 6. Add or toggle reaction on a message
    addReaction: async (chatId, messageId, emoji, userId) => {
        if (!messageId || !emoji || !userId) return false;
        try {
            let nextReactions = null;

            if (isApiConfigured && chatId) {
                const res = await apiRequest(`/chats/${chatId}/messages/${messageId}/reactions`, {
                    method: 'POST',
                    body: { emoji }
                });
                nextReactions = res.reactions;
            } else {
                const { data: msg, error: fetchErr } = await supabase
                    .from('messages')
                    .select('reactions')
                    .eq('id', messageId)
                    .maybeSingle();

                if (fetchErr || !msg) return false;

                nextReactions = { ...(msg.reactions || {}) };
                if (nextReactions[userId] === emoji) {
                    delete nextReactions[userId];
                } else {
                    nextReactions[userId] = emoji;
                }

                const { error: updateErr } = await supabase
                    .from('messages')
                    .update({ reactions: nextReactions })
                    .eq('id', messageId);

                if (updateErr) throw updateErr;
            }

            const chan = activeChatChannels.get(chatId);
            if (chan?.state === 'joined' && nextReactions) {
                chan.send({
                    type: 'broadcast',
                    event: 'reaction_updated',
                    payload: { messageId, reactions: nextReactions }
                }).catch(() => {});
            }

            return true;
        } catch (e) {
            console.error('[chatService] addReaction error:', e);
            return false;
        }
    },

    // 7. Mark messages as delivered for recipient
    markMessagesAsDelivered: async (chatId, recipientUserId) => {
        if (!chatId || !recipientUserId) return;
        try {
            if (isApiConfigured) {
                await apiRequest(`/chats/${chatId}/delivered`, { method: 'POST' });
                return;
            }

            await supabase
                .from('messages')
                .update({
                    status: 'delivered',
                    delivered_at: new Date().toISOString()
                })
                .eq('conversation_id', chatId)
                .neq('sender_id', recipientUserId)
                .eq('status', 'sent');
        } catch (e) {
            console.debug('[chatService] markMessagesAsDelivered error:', e);
        }
    },

    // 8. Mark messages as read for reader
    markMessagesAsRead: async (chatId, readerUserId) => {
        if (!chatId || !readerUserId) return;
        try {
            if (isApiConfigured) {
                await apiRequest(`/chats/${chatId}/read`, { method: 'POST' });
                return;
            }

            await supabase
                .from('messages')
                .update({
                    status: 'read',
                    read_at: new Date().toISOString()
                })
                .eq('conversation_id', chatId)
                .neq('sender_id', readerUserId)
                .neq('status', 'read');

            await supabase
                .from('conversation_participants')
                .update({ unread_count: 0 })
                .match({ conversation_id: chatId, user_id: readerUserId });
        } catch (e) {
            console.debug('[chatService] markMessagesAsRead error:', e);
        }
    },

    // 9. Increment unread count for other participants
    incrementUnreadForOthers: async (chatId, senderId) => {
        try {
            const { data: members } = await supabase
                .from('conversation_participants')
                .select('id, user_id, unread_count')
                .eq('conversation_id', chatId)
                .neq('user_id', senderId);

            if (members && members.length > 0) {
                for (const m of members) {
                    await supabase
                        .from('conversation_participants')
                        .update({ unread_count: (m.unread_count || 0) + 1, is_archived: false })
                        .eq('id', m.id);
                }
            }
        } catch (e) {
            console.debug('[chatService] incrementUnread error:', e);
        }
    },

    // 10. Typing status via Supabase Realtime Broadcast (reuses subscribed channel cleanly)
    setTypingStatus: (chatId, userId, isTyping) => {
        if (!chatId || !userId) return;
        const joinedChannel = activeTypingChannels.get(chatId);
        const channel = joinedChannel || supabase.channel(`typing_${chatId}`);
        const payload = {
            type: 'broadcast',
            event: 'typing',
            payload: { userId, isTyping }
        };
        if (joinedChannel?.state === 'joined' && typeof joinedChannel.send === 'function') {
            joinedChannel.send(payload).catch(() => {});
        } else if (typeof channel.httpSend === 'function') {
            channel.httpSend(payload).catch(() => {});
        }
    },

    subscribeToTyping: (chatId, currentUserIdOrCallback, maybeCallback) => {
        if (!chatId) return () => {};
        const callback = typeof currentUserIdOrCallback === 'function' ? currentUserIdOrCallback : maybeCallback;
        const currentUserId = typeof currentUserIdOrCallback === 'string' ? currentUserIdOrCallback : null;
        if (typeof callback !== 'function') return () => {};

        const activeTypers = new Map(); // userId -> timeoutId
        const emit = () => {
            const mapObj = {};
            for (const uid of activeTypers.keys()) {
                mapObj[uid] = true;
            }
            callback(mapObj);
        };

        const channel = supabase
            .channel(`typing_${chatId}`)
            .on('broadcast', { event: 'typing' }, ({ payload }) => {
                const uid = payload?.userId;
                if (!uid || (currentUserId && uid === currentUserId)) return;

                if (activeTypers.has(uid)) {
                    clearTimeout(activeTypers.get(uid));
                    activeTypers.delete(uid);
                }

                if (payload.isTyping) {
                    const timer = setTimeout(() => {
                        activeTypers.delete(uid);
                        emit();
                    }, 5000);
                    activeTypers.set(uid, timer);
                }
                emit();
            })
            .subscribe();

        activeTypingChannels.set(chatId, channel);

        return () => {
            for (const timer of activeTypers.values()) {
                clearTimeout(timer);
            }
            activeTypers.clear();
            if (activeTypingChannels.get(chatId) === channel) {
                activeTypingChannels.delete(chatId);
            }
            supabase.removeChannel(channel);
        };
    },

    // 11. Fetch user conversations
    getUserChats: async (userId) => {
        if (!userId) return [];

        if (isApiConfigured) {
            try {
                const res = await apiRequest('/chats');
                if (Array.isArray(res?.conversations)) {
                    return res.conversations;
                }
            } catch (err) {
                console.warn('[chatService] API getUserChats fallback to Supabase:', err);
            }
        }

        const { data: participations, error: partErr } = await supabase
            .from('conversation_participants')
            .select('conversation_id, role, unread_count, is_pinned, is_muted, is_archived, conversations(*)')
            .eq('user_id', userId);

        if (partErr || !participations) return [];

        const chats = [];
        for (const p of participations) {
            const conv = p.conversations;
            if (!conv || p.is_archived) continue;

            const hasMessages = Boolean(conv.last_message_text || conv.last_message_at);
            if (conv.type === 'direct' && !hasMessages) {
                continue;
            }

            const { data: members } = await supabase
                .from('conversation_participants')
                .select('user_id, role, users(id, display_name, avatar_url, about_status, last_seen_at)')
                .eq('conversation_id', conv.id);

            const otherUser = members?.find((m) => m.user_id !== userId)?.users;
            const participantInfo = {};
            const chatRole = {};
            if (members) {
                members.forEach((m) => {
                    chatRole[m.user_id] = m.role || 'member';
                    if (m.users) {
                        participantInfo[m.user_id] = {
                            displayName: m.users.display_name,
                            photoURL: m.users.avatar_url,
                            aboutStatus: m.users.about_status
                        };
                    }
                });
            }

            const isSelf = conv.type === 'direct' && (!otherUser || members?.every((m) => m.user_id === userId));
            const selfUser = members?.find((m) => m.user_id === userId)?.users;
            const resolvedName = conv.type === 'direct'
                ? (isSelf ? 'You (Message yourself)' : (otherUser?.display_name || 'User'))
                : (conv.title || 'Group');
            const resolvedPhoto = conv.type === 'direct'
                ? (isSelf ? selfUser?.avatar_url : otherUser?.avatar_url)
                : conv.avatar_url;

            chats.push({
                id: conv.id,
                name: resolvedName,
                chatName: resolvedName,
                displayName: resolvedName,
                photoURL: resolvedPhoto,
                lastMessage: conv.last_message_text,
                lastMessageTimestamp: conv.last_message_at,
                unreadCount: p.unread_count || 0,
                isPinned: p.is_pinned || false,
                isMuted: p.is_muted || false,
                isArchived: p.is_archived || false,
                type: conv.type,
                chatRole,
                currentUserRole: p.role || 'member',
                participants: members?.map((m) => m.user_id) || [],
                participantDetails: members?.map((m) => m.users) || [],
                participantInfo
            });
        }

        return chats.sort((a, b) => {
            if (a.isPinned && !b.isPinned) return -1;
            if (!a.isPinned && b.isPinned) return 1;
            return new Date(b.lastMessageTimestamp || 0) - new Date(a.lastMessageTimestamp || 0);
        });
    },

    // 12. Create Direct Chat (idempotent lookup via PostgreSQL atomic RPC or Backend API)
    createDirectChat: async (currentUserId, targetUserId) => {
        if (!currentUserId || !targetUserId) return null;

        if (isApiConfigured) {
            try {
                const res = await apiRequest('/chats/direct', {
                    method: 'POST',
                    body: { targetUserId }
                });
                if (res?.chatId) return res.chatId;
            } catch (err) {
                console.warn('[chatService] API createDirectChat fallback:', err);
            }
        }

        try {
            const { data, error } = await supabase.rpc('get_or_create_direct_chat', {
                p_user_1: currentUserId,
                p_user_2: targetUserId
            });
            if (!error && data) {
                return data;
            }
            if (error) {
                console.warn('[chatService] RPC get_or_create_direct_chat error:', error);
            }
        } catch (rpcErr) {
            console.warn('[chatService] RPC invocation failed, fallback to client query:', rpcErr);
        }

        const { data: userChats } = await supabase
            .from('conversation_participants')
            .select('conversation_id, conversations!inner(type)')
            .eq('user_id', currentUserId)
            .eq('conversations.type', 'direct');

        if (userChats && userChats.length > 0) {
            for (const uc of userChats) {
                const { data: match } = await supabase
                    .from('conversation_participants')
                    .select('user_id')
                    .eq('conversation_id', uc.conversation_id)
                    .eq('user_id', targetUserId);
                if (match && match.length > 0) {
                    return uc.conversation_id;
                }
            }
        }

        const { data: conv, error: convErr } = await supabase
            .from('conversations')
            .insert({ type: 'direct', created_by: currentUserId })
            .select()
            .maybeSingle();

        if (convErr) throw convErr;

        const allUserIds = Array.from(new Set([currentUserId, targetUserId].filter(Boolean)));
        const { error: pErr } = await supabase.from('conversation_participants').insert(
            allUserIds.map((uid) => ({ conversation_id: conv.id, user_id: uid, role: 'member' }))
        );
        if (pErr) throw pErr;

        return conv.id;
    },

    // 13. Create Group Chat
    createGroupChat: async (title, memberIds, currentUserId) => {
        if (isApiConfigured) {
            try {
                const res = await apiRequest('/chats/group', {
                    method: 'POST',
                    body: { title, memberIds }
                });
                if (res?.chatId) return res.chatId;
            } catch (err) {
                console.warn('[chatService] API createGroupChat fallback:', err);
            }
        }

        const { data: conv, error: convErr } = await supabase
            .from('conversations')
            .insert({ type: 'group', title, created_by: currentUserId })
            .select()
            .maybeSingle();

        if (convErr) throw convErr;

        const allMemberIds = Array.from(new Set([currentUserId, ...memberIds]));
        const participants = allMemberIds.map((id) => ({
            conversation_id: conv.id,
            user_id: id,
            role: id === currentUserId ? 'owner' : 'member'
        }));

        await supabase.from('conversation_participants').insert(participants);
        return conv.id;
    },

    // 14. Reset unread count
    resetChatUnreadCount: async (chatId, userId) => {
        try {
            if (isApiConfigured) {
                await apiRequest(`/chats/${chatId}/read`, { method: 'POST' });
                return;
            }
            await supabase
                .from('conversation_participants')
                .update({ unread_count: 0 })
                .match({ conversation_id: chatId, user_id: userId });
        } catch (e) {
            console.error('[chatService] Error resetting unread count:', e);
        }
    },

    // 15. Cursor-based pagination (load older messages)
    loadOlderMessages: async (chatId, oldestTimestamp, limit = 30, currentUserId = null) => {
        try {
            if (isApiConfigured) {
                const qs = new URLSearchParams({ limit: String(limit) });
                if (oldestTimestamp) qs.set('cursor', oldestTimestamp);
                const res = await apiRequest(`/chats/${chatId}/messages?${qs.toString()}`);
                return (res?.messages || [])
                    .map((r) => formatMessage(r, currentUserId))
                    .filter((m) => m && !m.isDeletedForMe);
            }

            let query = supabase
                .from('messages')
                .select('*, users!messages_sender_id_fkey(id, display_name, avatar_url)')
                .eq('conversation_id', chatId)
                .order('created_at', { ascending: false })
                .limit(limit);

            if (oldestTimestamp) {
                query = query.lt('created_at', oldestTimestamp);
            }

            const { data, error } = await query;
            if (error || !data) return [];
            return data
                .reverse()
                .map((r) => formatMessage(r, currentUserId))
                .filter((m) => m && !m.isDeletedForMe);
        } catch (e) {
            console.error('[chatService] Error loading older messages:', e);
            return [];
        }
    },

    fetchMessagesCursor: async (chatId, { before = null, limit = 30, currentUserId = null } = {}) => {
        try {
            let query = supabase
                .from('messages')
                .select('*, users!messages_sender_id_fkey(id, display_name, avatar_url)')
                .eq('conversation_id', chatId)
                .order('created_at', { ascending: false })
                .limit(limit);

            if (before) {
                query = query.lt('created_at', before);
            }

            const { data, error } = await query;
            if (error || !data) return { messages: [], nextCursor: null, hasMore: false };

            const hasMore = data.length === limit;
            const nextCursor = data.length > 0 ? data[data.length - 1].created_at : null;
            const messages = data
                .reverse()
                .map((r) => formatMessage(r, currentUserId))
                .filter((m) => m && !m.isDeletedForMe);

            return { messages, nextCursor, hasMore };
        } catch (e) {
            console.error('[chatService] Error in fetchMessagesCursor:', e);
            return { messages: [], nextCursor: null, hasMore: false };
        }
    },

    // 16. Search messages
    searchMessages: async (chatId, term) => {
        if (!term?.trim()) return [];
        try {
            const { data, error } = await supabase
                .from('messages')
                .select('*')
                .eq('conversation_id', chatId)
                .ilike('content', `%${term.trim()}%`)
                .order('created_at', { ascending: true })
                .limit(30);

            if (error || !data) return [];
            return data.map((r) => formatMessage(r));
        } catch (e) {
            console.error('[chatService] Error searching messages:', e);
            return [];
        }
    },

    // 17. Pin / Mute / Clear / Hide Conversation
    togglePinChat: async (chatId, userId, isPinned) => {
        try {
            if (isApiConfigured) {
                await apiRequest(`/chats/${chatId}/pin`, { method: 'PATCH', body: { enabled: !isPinned } });
                return !isPinned;
            }
            await supabase
                .from('conversation_participants')
                .update({ is_pinned: !isPinned })
                .match({ conversation_id: chatId, user_id: userId });
            return !isPinned;
        } catch (e) {
            console.error('[chatService] togglePinChat error:', e);
            return isPinned;
        }
    },

    toggleMuteChat: async (chatId, userId, isMuted) => {
        try {
            if (isApiConfigured) {
                await apiRequest(`/chats/${chatId}/mute`, { method: 'PATCH', body: { enabled: !isMuted } });
                return !isMuted;
            }
            await supabase
                .from('conversation_participants')
                .update({ is_muted: !isMuted })
                .match({ conversation_id: chatId, user_id: userId });
            return !isMuted;
        } catch (e) {
            console.error('[chatService] toggleMuteChat error:', e);
            return isMuted;
        }
    },

    clearChat: async (chatId, userId = null) => {
        try {
            if (isApiConfigured) {
                await apiRequest(`/chats/${chatId}/history`, { method: 'DELETE' });
                return;
            }

            if (userId) {
                const { data: msgs } = await supabase
                    .from('messages')
                    .select('id, deleted_for')
                    .eq('conversation_id', chatId);

                for (const row of msgs || []) {
                    const currentDeleted = Array.isArray(row.deleted_for) ? row.deleted_for : [];
                    if (!currentDeleted.includes(userId)) {
                        await supabase
                            .from('messages')
                            .update({ deleted_for: [...currentDeleted, userId] })
                            .eq('id', row.id);
                    }
                }

                await supabase
                    .from('conversation_participants')
                    .update({ unread_count: 0 })
                    .match({ conversation_id: chatId, user_id: userId });
            } else {
                await supabase.from('messages').delete().eq('conversation_id', chatId);
            }
        } catch (e) {
            console.error('[chatService] clearChat error:', e);
        }
    },

    hideChat: async (chatId, userId) => {
        try {
            if (isApiConfigured) {
                await apiRequest(`/chats/${chatId}/archive`, { method: 'PATCH', body: { enabled: true } });
                return true;
            }
            await supabase
                .from('conversation_participants')
                .update({ is_archived: true })
                .match({ conversation_id: chatId, user_id: userId });
            return true;
        } catch (e) {
            console.error('[chatService] hideChat error:', e);
            return false;
        }
    },

    reportMessage: async ({
        reporterId,
        reportedUserId,
        messageId,
        conversationId,
        reason,
        category = 'spam',
        priority = 'normal'
    }) => {
        try {
            const { data, error } = await supabase.from('message_reports').insert({
                reporter_id: reporterId,
                reported_user_id: reportedUserId,
                message_id: messageId,
                conversation_id: conversationId,
                reason,
                category,
                priority,
                status: 'pending'
            }).select().maybeSingle();

            if (error) throw error;
            if (messageId) {
                await supabase.from('messages').update({ status: 'flagged' }).eq('id', messageId);
            }
            return data;
        } catch (e) {
            console.error('[chatService] Error reporting message:', e);
            throw e;
        }
    }
};

export function formatMessage(row, currentUserId = null) {
    if (!row) return null;
    if (row.isFormatted) return row;

    const isDeletedForMe =
        currentUserId &&
        Array.isArray(row.deleted_for || row.deletedFor) &&
        (row.deleted_for || row.deletedFor).includes(currentUserId);
    const mime = row.media_metadata?.mimeType || row.fileType || '';
    const msgType = row.message_type || row.type || 'text';
    const isImage = msgType === 'image' || mime.startsWith('image/');
    const isVideo = msgType === 'video' || mime.startsWith('video/');
    const isAudio = msgType === 'audio' || mime.startsWith('audio/');
    const media = row.media_url || row.mediaUrl || row.fileUrl;
    const textContent = row.content !== undefined ? row.content : (row.text !== undefined ? row.text : '');

    const joinedUser = row.users || null;
    const resolvedSenderName =
        joinedUser?.display_name ||
        (row.sender_name && row.sender_name !== 'User' ? row.sender_name : '') ||
        (row.senderName && row.senderName !== 'User' ? row.senderName : '') ||
        '';
    const resolvedSenderPhoto = joinedUser?.avatar_url ?? row.sender_photo ?? row.senderPhoto ?? null;

    return {
        id: row.id,
        clientMessageId: row.client_message_id || row.clientMessageId,
        conversationId: row.conversation_id || row.conversationId,
        senderId: row.sender_id || row.senderId,
        senderName: resolvedSenderName,
        senderPhoto: resolvedSenderPhoto,
        text: textContent,
        content: textContent,
        type: msgType,
        mediaUrl: media,
        fileUrl: media,
        imageUrl: isImage ? media : null,
        videoUrl: isVideo ? media : null,
        audioUrl: isAudio ? media : null,
        fileName: row.media_metadata?.fileName || row.fileName || (media ? media.split('/').pop() : 'Attachment'),
        fileSize: row.media_metadata?.fileSize || row.fileSize || null,
        fileType: row.media_metadata?.mimeType || row.fileType || null,
        width: row.media_metadata?.width || row.width || null,
        height: row.media_metadata?.height || row.height || null,
        mediaMetadata: row.media_metadata || row.mediaMetadata,
        status: row.status || 'sent',
        replyTo: row.reply_to || row.replyTo || null,
        reactions: row.reactions || {},
        isSoftDeleted: !!(row.is_deleted || row.isSoftDeleted),
        isPinned: Boolean(row.is_pinned || row.isPinned),
        pinnedAt: row.pinned_at || row.pinnedAt || null,
        pinnedBy: row.pinned_by || row.pinnedBy || null,
        isStarred: Boolean(row.isStarred),
        deletedFor: row.deleted_for || row.deletedFor || [],
        isDeletedForMe,
        isEdited: !!(row.is_edited || row.isEdited),
        editedAt: row.edited_at || row.editedAt,
        timestamp: row.created_at || row.timestamp || new Date().toISOString(),
        isFormatted: true
    };
}

export const subscribeToMessages = chatService.subscribeToMessages;
export const sendMessage = chatService.sendMessage;
export const sendMediaMessage = chatService.sendMediaMessage;
export const editMessage = chatService.editMessage;
export const deleteMessage = chatService.deleteMessage;
export const addReaction = chatService.addReaction;
export const forwardMessage = chatService.forwardMessage;
export const setTypingStatus = chatService.setTypingStatus;
export const subscribeToTyping = chatService.subscribeToTyping;
export const createDirectChat = chatService.createDirectChat;
export const createGroupChat = chatService.createGroupChat;
export const getUserChats = chatService.getUserChats;
export const resetChatUnreadCount = chatService.resetChatUnreadCount;
export const loadOlderMessages = chatService.loadOlderMessages;
export const fetchMessagesCursor = chatService.fetchMessagesCursor;
export const reportMessage = chatService.reportMessage;
export const searchMessages = chatService.searchMessages;
export const clearChat = chatService.clearChat;
export const hideChat = chatService.hideChat;
export const togglePinChat = chatService.togglePinChat;
export const toggleMuteChat = chatService.toggleMuteChat;
export const markMessagesAsDelivered = chatService.markMessagesAsDelivered;
export const markMessagesAsRead = chatService.markMessagesAsRead;

export async function searchGlobalMessages(query, limit = 25, type = 'all') {
    if ((!query || !query.trim()) && (!type || type === 'all')) return [];
    if (!isApiConfigured) return [];
    try {
        const qs = new URLSearchParams({
            q: (query || '').trim(),
            limit: String(limit),
            ...(type && type !== 'all' ? { type } : {}),
        });
        const res = await apiRequest(`/chats/search?${qs.toString()}`);
        return (res.messages || []).map((m) => formatMessage(m));
    } catch {
        return [];
    }
}

export async function setDisappearingTtl(chatId, ttlSeconds) {
    if (!chatId) return { supported: false, ttlSeconds: 0 };
    if (isApiConfigured) {
        return apiRequest(`/chats/${chatId}/disappearing`, {
            method: 'PATCH',
            body: { ttlSeconds },
        });
    }
    const { error } = await supabase
        .from('conversations')
        .update({ disappearing_ttl_seconds: ttlSeconds })
        .eq('id', chatId);
    if (error) return { supported: false, ttlSeconds: 0 };
    return { supported: true, ttlSeconds };
}

export async function createPoll(chatId, { question, options, allowMultiple = false }) {
    if (!chatId) throw new Error('Chat ID is required');
    if (isApiConfigured) {
        return apiRequest(`/chats/${chatId}/polls`, {
            method: 'POST',
            body: { question, options, allowMultiple },
        });
    }
    throw new Error('Polls require the Gossip API backend.');
}

export async function getPollByMessageId(messageId, viewerUserId) {
    if (!messageId) return null;
    const { data: pollRow, error } = await supabase
        .from('polls')
        .select('*')
        .eq('message_id', messageId)
        .maybeSingle();
    if (error || !pollRow) return null;

    const { data: voteRows } = await supabase
        .from('poll_votes')
        .select('option_id, user_id')
        .eq('poll_id', pollRow.id);

    const votes = voteRows || [];
    const options = (Array.isArray(pollRow.options) ? pollRow.options : []).map((opt) => ({
        id: opt.id,
        text: opt.text,
        voteCount: votes.filter((v) => v.option_id === opt.id).length,
    }));
    return {
        id: pollRow.id,
        conversationId: pollRow.conversation_id,
        messageId: pollRow.message_id,
        createdBy: pollRow.created_by,
        question: pollRow.question,
        options,
        allowMultiple: Boolean(pollRow.allow_multiple),
        isClosed: Boolean(pollRow.is_closed),
        totalVotes: votes.length,
        myVotes: votes.filter((v) => v.user_id === viewerUserId).map((v) => v.option_id),
        createdAt: pollRow.created_at,
    };
}

export async function votePoll(chatId, pollId, optionId, viewerUserId) {
    if (isApiConfigured && chatId && pollId) {
        const res = await apiRequest(`/chats/${chatId}/polls/${pollId}/vote`, {
            method: 'POST',
            body: { optionId },
        });
        return res.poll;
    }
    if (!pollId || !viewerUserId) return null;
    const { data: existing } = await supabase
        .from('poll_votes')
        .select('option_id')
        .eq('poll_id', pollId)
        .eq('user_id', viewerUserId);
    const hasOption = (existing || []).some((v) => v.option_id === optionId);
    if (hasOption) {
        await supabase.from('poll_votes').delete().eq('poll_id', pollId).eq('user_id', viewerUserId).eq('option_id', optionId);
    } else {
        await supabase.from('poll_votes').insert({ poll_id: pollId, option_id: optionId, user_id: viewerUserId });
    }
    return null;
}

export async function closePoll(chatId, pollId) {
    if (isApiConfigured && chatId && pollId) {
        const res = await apiRequest(`/chats/${chatId}/polls/${pollId}/close`, {
            method: 'POST',
        });
        return res.poll;
    }
    return null;
}

export async function listArchivedChats() {
    if (!isApiConfigured) return [];
    try {
        const res = await apiRequest('/chats?archived=true');
        return (res.conversations || []).filter((c) => c.isArchived);
    } catch {
        return [];
    }
}

export async function pinMessage(chatId, messageId, pinned) {
    if (!isApiConfigured || !chatId || !messageId) return { supported: false, pinned: false };
    return apiRequest(`/chats/${chatId}/messages/${messageId}/pin`, {
        method: 'PATCH',
        body: { pinned },
    });
}

export async function listPinnedMessages(chatId, viewerUserId) {
    if (!isApiConfigured || !chatId) return [];
    try {
        const res = await apiRequest(`/chats/${chatId}/pinned`);
        return (res.messages || []).map((m) => formatMessage(m, viewerUserId));
    } catch {
        return [];
    }
}

export async function starMessage(chatId, messageId) {
    if (!isApiConfigured || !chatId || !messageId) return { supported: false, starred: false };
    return apiRequest(`/chats/${chatId}/messages/${messageId}/star`, {
        method: 'POST',
    });
}

export async function unstarMessage(chatId, messageId) {
    if (!isApiConfigured || !chatId || !messageId) return { supported: false, starred: false };
    return apiRequest(`/chats/${chatId}/messages/${messageId}/star`, {
        method: 'DELETE',
    });
}

export async function listStarredMessages(chatId, viewerUserId) {
    if (!isApiConfigured) return [];
    try {
        const path = chatId ? `/chats/${chatId}/starred` : '/chats/starred';
        const res = await apiRequest(path);
        return (res.messages || []).map((m) => ({ ...formatMessage(m, viewerUserId), isStarred: true }));
    } catch {
        return [];
    }
}

export async function submitChatReport(chatId, payload) {
    if (!isApiConfigured || !chatId) {
        return chatService.reportMessage(payload);
    }
    return apiRequest(`/chats/${chatId}/reports`, {
        method: 'POST',
        body: payload,
    });
}

export async function setGroupAiEnabled(chatId, enabled) {
    if (!isApiConfigured || !chatId) {
        return { supported: false, aiEnabled: false };
    }
    return apiRequest(`/chats/${chatId}/ai`, {
        method: 'PATCH',
        body: { enabled: Boolean(enabled) },
    });
}

export async function invokeGroupAiMention(chatId, { prompt, provider, postToGroup = false }) {
    if (!isApiConfigured || !chatId) {
        throw new Error('Gossip AI requires the backend API.');
    }
    return apiRequest(`/chats/${chatId}/ai-mention`, {
        method: 'POST',
        body: { prompt, provider, postToGroup },
    });
}

export const createGeminiChat = async () => null;

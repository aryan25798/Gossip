import { v4 as uuidv4 } from 'uuid';
import type { ChatSummary, MessageItem, ParticipantRole, ParticipantSummary, PollOption, PollSummary } from '@gossip/shared';
import type { SupabaseBackend } from '../plugins/supabase.js';

interface RawMediaMetadata {
    fileName?: string;
    fileSize?: number;
    mimeType?: string;
    width?: number | null;
    height?: number | null;
}

function mapRawMessage(m: Record<string, unknown>, senderName?: string, senderPhoto?: string | null): MessageItem {
    const meta = (m.media_metadata as RawMediaMetadata | null) || null;
    const isSoftDeleted = Boolean(m.is_deleted);
    const joinedUser = (m.users as { display_name?: string; avatar_url?: string | null } | null) || null;
    return {
        id: String(m.id),
        clientMessageId: m.client_message_id ? String(m.client_message_id) : undefined,
        conversationId: String(m.conversation_id),
        senderId: String(m.sender_id),
        senderName: senderName || joinedUser?.display_name || undefined,
        senderPhoto: senderPhoto !== undefined ? senderPhoto : (joinedUser?.avatar_url ?? null),
        text: isSoftDeleted ? 'This message was deleted' : String(m.content || ''),
        content: isSoftDeleted ? '' : String(m.content || ''),
        type: (m.message_type as MessageItem['type']) || 'text',
        mediaUrl: (m.media_url as string | null) || null,
        fileUrl: (m.media_url as string | null) || null,
        fileName: meta?.fileName,
        fileSize: meta?.fileSize ?? null,
        fileType: meta?.mimeType ?? null,
        status: (m.status as MessageItem['status']) || 'sent',
        reactions: (m.reactions as Record<string, string>) || {},
        replyTo: (m.reply_to as MessageItem['replyTo']) || null,
        isEdited: Boolean(m.is_edited),
        isDeleted: isSoftDeleted,
        isSoftDeleted,
        isPinned: Boolean(m.is_pinned),
        pinnedAt: (m.pinned_at as string | null) || null,
        pinnedBy: (m.pinned_by as string | null) || null,
        deletedFor: Array.isArray(m.deleted_for) ? (m.deleted_for as string[]) : [],
        expiresAt: (m.expires_at as string | null) || null,
        timestamp: String(m.created_at || new Date().toISOString()),
    };
}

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

function escapeIlikePattern(input: string): string {
    return input.replace(/[\\%_(),.]/g, (ch) => `\\${ch}`);
}

export function createChatsRepository(supabase: SupabaseBackend) {
    return {
        async findConversationById(
            conversationId: string
        ): Promise<{ id: string; type: string; title: string | null; disappearingTtlSeconds?: number; aiEnabled?: boolean } | null> {
            const client = supabase.getAdminClient();
            const { data, error } = await client
                .from('conversations')
                .select('id, type, title, disappearing_ttl_seconds, ai_enabled')
                .eq('id', conversationId)
                .maybeSingle();

            if (error) {
                if (isMissingSchemaError(error)) {
                    const fallback = await client
                        .from('conversations')
                        .select('id, type, title')
                        .eq('id', conversationId)
                        .maybeSingle();
                    if (fallback.error) throw fallback.error;
                    return fallback.data
                        ? {
                              ...(fallback.data as { id: string; type: string; title: string | null }),
                              disappearingTtlSeconds: 0,
                              aiEnabled: false,
                          }
                        : null;
                }
                throw error;
            }
            if (!data) return null;
            const row = data as {
                id: string;
                type: string;
                title: string | null;
                disappearing_ttl_seconds?: number;
                ai_enabled?: boolean;
            };
            return {
                id: row.id,
                type: row.type,
                title: row.title,
                disappearingTtlSeconds: Number(row.disappearing_ttl_seconds || 0),
                aiEnabled: Boolean(row.ai_enabled),
            };
        },

        async getParticipantRole(conversationId: string, userId: string): Promise<ParticipantRole | null> {
            const client = supabase.getAdminClient();
            const { data, error } = await client
                .from('conversation_participants')
                .select('role')
                .eq('conversation_id', conversationId)
                .eq('user_id', userId)
                .maybeSingle();

            if (error) throw error;
            if (!data) return null;
            const role = data.role;
            if (role === 'owner' || role === 'admin') return role;
            return 'member';
        },

        async getConversationParticipantIds(conversationId: string): Promise<string[]> {
            const client = supabase.getAdminClient();
            const { data, error } = await client
                .from('conversation_participants')
                .select('user_id')
                .eq('conversation_id', conversationId);

            if (error) throw error;
            return (data || []).map((row) => String(row.user_id));
        },

        async listUserChats(userId: string, options: { includeArchived?: boolean } = {}): Promise<ChatSummary[]> {
            const client = supabase.getAdminClient();
            const { data: participations, error } = await client
                .from('conversation_participants')
                .select('conversation_id, role, unread_count, is_pinned, is_muted, is_archived, conversations(*)')
                .eq('user_id', userId);

            if (error) throw error;
            if (!participations || participations.length === 0) return [];

            const filteredParts = participations.filter((p) => {
                const conv = p.conversations as unknown as Record<string, unknown> | null;
                if (!conv) return false;
                if (!options.includeArchived && p.is_archived) return false;
                return true;
            });
            if (filteredParts.length === 0) return [];

            const convIds = filteredParts.map((p) => String((p.conversations as unknown as Record<string, unknown>).id));

            // Single batched query eliminates N+1 per-conversation member lookups
            const { data: allMembers } = await client
                .from('conversation_participants')
                .select('conversation_id, user_id, role, users(id, display_name, avatar_url, about_status, last_seen_at)')
                .in('conversation_id', convIds);

            const membersByConv = new Map<string, Array<Record<string, unknown>>>();
            for (const m of allMembers || []) {
                const cid = String(m.conversation_id);
                const list = membersByConv.get(cid) || [];
                list.push(m as unknown as Record<string, unknown>);
                membersByConv.set(cid, list);
            }

            const chats: ChatSummary[] = [];

            for (const p of filteredParts) {
                const conv = p.conversations as unknown as Record<string, unknown>;
                const convId = String(conv.id);
                const convType = (conv.type as ChatSummary['type']) || 'direct';
                const members = membersByConv.get(convId) || [];

                const participantInfo: Record<string, ParticipantSummary> = {};
                const chatRole: Record<string, ParticipantRole> = {};
                const participantDetails: Array<Record<string, unknown>> = [];

                let otherUser: Record<string, unknown> | null = null;
                let selfUser: Record<string, unknown> | null = null;

                for (const m of members) {
                    const mUserId = String(m.user_id);
                    const mRole: ParticipantRole =
                        m.role === 'owner' || m.role === 'admin' ? m.role : 'member';
                    chatRole[mUserId] = mRole;
                    const u = m.users as unknown as Record<string, unknown> | null;
                    if (u) {
                        participantDetails.push(u);
                        participantInfo[mUserId] = {
                            displayName: String(u.display_name || 'User'),
                            photoURL: (u.avatar_url as string | null) || null,
                            aboutStatus: (u.about_status as string | null) || null,
                            role: mRole,
                        };
                        if (mUserId === userId) selfUser = u;
                        else if (!otherUser) otherUser = u;
                    }
                }

                const isSelf = convType === 'direct' && (!otherUser || members.every((m) => String(m.user_id) === userId));
                const resolvedName =
                    convType === 'direct'
                        ? isSelf
                            ? 'You (Message yourself)'
                            : String(otherUser?.display_name || 'User')
                        : String(conv.title || 'Group');
                const resolvedPhoto =
                    convType === 'direct'
                        ? ((isSelf ? selfUser?.avatar_url : otherUser?.avatar_url) as string | null) || null
                        : ((conv.avatar_url as string | null) || null);

                chats.push({
                    id: convId,
                    type: convType,
                    name: resolvedName,
                    chatName: resolvedName,
                    displayName: resolvedName,
                    title: (conv.title as string | null) || null,
                    photoURL: resolvedPhoto,
                    lastMessage: (conv.last_message_text as string | null) || null,
                    lastMessageTimestamp: (conv.last_message_at as string | null) || null,
                    unreadCount: Number(p.unread_count || 0),
                    isPinned: Boolean(p.is_pinned),
                    isMuted: Boolean(p.is_muted),
                    isArchived: Boolean(p.is_archived),
                    disappearingTtlSeconds: Number(conv.disappearing_ttl_seconds || 0),
                    aiEnabled: Boolean(conv.ai_enabled),
                    currentUserRole:
                        p.role === 'owner' || p.role === 'admin' ? p.role : 'member',
                    chatRole,
                    participants: members.map((m) => String(m.user_id)),
                    participantDetails,
                    participantInfo,
                });
            }

            return chats.sort((a, b) => {
                if (a.isPinned && !b.isPinned) return -1;
                if (!a.isPinned && b.isPinned) return 1;
                return (
                    new Date(b.lastMessageTimestamp || 0).getTime() -
                    new Date(a.lastMessageTimestamp || 0).getTime()
                );
            });
        },

        async findOrCreateDirectChat(userId: string, targetUserId: string): Promise<{ chatId: string; created: boolean }> {
            const client = supabase.getAdminClient();

            const { data: myParts } = await client
                .from('conversation_participants')
                .select('conversation_id, conversations!inner(id, type)')
                .eq('user_id', userId)
                .eq('conversations.type', 'direct');

            if (myParts?.length) {
                for (const p of myParts) {
                    const { data: partRows } = await client
                        .from('conversation_participants')
                        .select('user_id')
                        .eq('conversation_id', p.conversation_id);

                    const memberSet = new Set((partRows || []).map((r) => String(r.user_id)));
                    const isMatch =
                        userId === targetUserId
                            ? memberSet.size === 1 && memberSet.has(userId)
                            : memberSet.has(userId) && memberSet.has(targetUserId);

                    if (isMatch) {
                        const existingId = String(p.conversation_id);
                        await client
                            .from('conversation_participants')
                            .update({ is_archived: false })
                            .eq('conversation_id', existingId)
                            .eq('user_id', userId);
                        return { chatId: existingId, created: false };
                    }
                }
            }

            const convId = uuidv4();
            const { error: convErr } = await client.from('conversations').insert({
                id: convId,
                type: 'direct',
                created_by: userId,
            });
            if (convErr) throw convErr;

            const partRows =
                userId === targetUserId
                    ? [{ conversation_id: convId, user_id: userId, role: 'owner' }]
                    : [
                          { conversation_id: convId, user_id: userId, role: 'member' },
                          { conversation_id: convId, user_id: targetUserId, role: 'member' },
                      ];

            const { error: partErr } = await client.from('conversation_participants').insert(partRows);
            if (partErr) throw partErr;

            return { chatId: convId, created: true };
        },

        async createGroupChat(
            userId: string,
            input: { title: string; description?: string; avatarUrl?: string | null; memberIds?: string[] }
        ): Promise<{ chatId: string; title: string }> {
            const client = supabase.getAdminClient();
            const convId = uuidv4();
            const cleanTitle = input.title.trim();

            const { error: convErr } = await client.from('conversations').insert({
                id: convId,
                type: 'group',
                title: cleanTitle,
                description: input.description?.trim() || null,
                avatar_url: input.avatarUrl || null,
                created_by: userId,
            });
            if (convErr) throw convErr;

            const uniqueMembers = Array.from(new Set((input.memberIds || []).filter((id) => id && id !== userId)));
            const rows = [
                { conversation_id: convId, user_id: userId, role: 'owner' },
                ...uniqueMembers.map((memberId) => ({
                    conversation_id: convId,
                    user_id: memberId,
                    role: 'member',
                })),
            ];

            const { error: partErr } = await client.from('conversation_participants').insert(rows);
            if (partErr) throw partErr;

            return { chatId: convId, title: cleanTitle };
        },

        async listMessages(
            conversationId: string,
            { limit = 30, cursor, viewerUserId }: { limit?: number; cursor?: string; viewerUserId?: string }
        ): Promise<{ messages: MessageItem[]; nextCursor: string | null }> {
            const client = supabase.getAdminClient();
            const safeLimit = Math.min(Math.max(limit, 1), 100);

            let query = client
                .from('messages')
                .select('*, users!messages_sender_id_fkey(display_name, avatar_url)')
                .eq('conversation_id', conversationId)
                .order('created_at', { ascending: false })
                .limit(safeLimit);

            if (cursor) {
                query = query.lt('created_at', cursor);
            }

            const { data, error } = await query;
            if (error) throw error;

            const nowMs = Date.now();
            const rows = (data || []).reverse();
            const messages = rows
                .map((m) => mapRawMessage(m as Record<string, unknown>))
                .filter((m) => !viewerUserId || !m.deletedFor?.includes(viewerUserId))
                .filter((m) => !m.expiresAt || new Date(m.expiresAt).getTime() > nowMs);

            const nextCursor = rows.length === safeLimit && rows[0]?.created_at
                ? String(rows[0].created_at)
                : null;
            return { messages, nextCursor };
        },

        async findMessageById(conversationId: string, messageId: string): Promise<MessageItem | null> {
            const client = supabase.getAdminClient();
            const { data, error } = await client
                .from('messages')
                .select('*, users!messages_sender_id_fkey(display_name, avatar_url)')
                .eq('conversation_id', conversationId)
                .eq('id', messageId)
                .maybeSingle();

            if (error) throw error;
            return data ? mapRawMessage(data as Record<string, unknown>) : null;
        },

        async createMessage(input: {
            conversationId: string;
            senderId: string;
            clientMessageId?: string;
            content?: string | null;
            messageType?: MessageItem['type'];
            mediaUrl?: string | null;
            fileName?: string | null;
            fileSize?: number | null;
            mimeType?: string | null;
            replyTo?: MessageItem['replyTo'];
            replyToId?: string | null;
        }): Promise<{ message: MessageItem; deduplicated: boolean }> {
            const client = supabase.getAdminClient();
            const clientMessageId = input.clientMessageId || uuidv4();
            const msgType = input.messageType || 'text';
            const cleanContent = input.content?.trim() || null;

            const { data: existing } = await client
                .from('messages')
                .select('*, users!messages_sender_id_fkey(display_name, avatar_url)')
                .eq('conversation_id', input.conversationId)
                .eq('client_message_id', clientMessageId)
                .maybeSingle();

            if (existing) {
                return {
                    message: mapRawMessage(existing as Record<string, unknown>),
                    deduplicated: true,
                };
            }

            const mediaMetadata =
                input.fileName || input.fileSize || input.mimeType
                    ? {
                          fileName: input.fileName || undefined,
                          fileSize: input.fileSize ?? undefined,
                          mimeType: input.mimeType || undefined,
                      }
                    : null;

            let expiresAt: string | null = null;
            if (msgType !== 'system') {
                try {
                    const { data: convMeta } = await client
                        .from('conversations')
                        .select('disappearing_ttl_seconds')
                        .eq('id', input.conversationId)
                        .maybeSingle();
                    const ttl = Number((convMeta as { disappearing_ttl_seconds?: number } | null)?.disappearing_ttl_seconds || 0);
                    if (ttl > 0) {
                        expiresAt = new Date(Date.now() + ttl * 1000).toISOString();
                    }
                } catch {
                    // Ignore missing column before migration 0006
                }
            }

            const basePayload: Record<string, unknown> = {
                conversation_id: input.conversationId,
                sender_id: input.senderId,
                client_message_id: clientMessageId,
                content: cleanContent,
                message_type: msgType,
                media_url: input.mediaUrl || null,
                media_metadata: mediaMetadata,
                reply_to_id: input.replyToId || input.replyTo?.id || null,
                reply_to: input.replyTo || null,
                status: 'sent',
                is_deleted: false,
                reactions: {},
            };

            let { data, error } = await client
                .from('messages')
                .insert(expiresAt ? { ...basePayload, expires_at: expiresAt } : basePayload)
                .select('*, users!messages_sender_id_fkey(display_name, avatar_url)')
                .single();

            if (error && expiresAt && isMissingSchemaError(error)) {
                const retry = await client
                    .from('messages')
                    .insert(basePayload)
                    .select('*, users!messages_sender_id_fkey(display_name, avatar_url)')
                    .single();
                data = retry.data;
                error = retry.error;
            }

            if (error) throw error;

            const preview = cleanContent || (msgType !== 'text' ? `[${msgType.toUpperCase()}]` : '');
            const timestamp = String(data.created_at || new Date().toISOString());

            await client
                .from('conversations')
                .update({
                    last_message_text: preview,
                    last_message_at: timestamp,
                    updated_at: timestamp,
                })
                .eq('id', input.conversationId);

            // Unarchive and increment unread_count for all other participants
            const { data: others } = await client
                .from('conversation_participants')
                .select('id, unread_count')
                .eq('conversation_id', input.conversationId)
                .neq('user_id', input.senderId);

            for (const other of others || []) {
                await client
                    .from('conversation_participants')
                    .update({
                        unread_count: Number(other.unread_count || 0) + 1,
                        is_archived: false,
                    })
                    .eq('id', other.id);
            }

            return {
                message: mapRawMessage(data as Record<string, unknown>),
                deduplicated: false,
            };
        },

        async editMessage(conversationId: string, messageId: string, content: string): Promise<MessageItem> {
            const client = supabase.getAdminClient();
            const now = new Date().toISOString();
            const { data, error } = await client
                .from('messages')
                .update({
                    content: content.trim(),
                    is_edited: true,
                    edited_at: now,
                    updated_at: now,
                })
                .eq('conversation_id', conversationId)
                .eq('id', messageId)
                .select('*, users!messages_sender_id_fkey(display_name, avatar_url)')
                .single();

            if (error) throw error;
            return mapRawMessage(data as Record<string, unknown>);
        },

        async softDeleteForEveryone(conversationId: string, messageId: string): Promise<MessageItem> {
            const client = supabase.getAdminClient();
            const now = new Date().toISOString();
            const { data, error } = await client
                .from('messages')
                .update({
                    is_deleted: true,
                    content: 'This message was deleted',
                    media_url: null,
                    updated_at: now,
                })
                .eq('conversation_id', conversationId)
                .eq('id', messageId)
                .select('*, users!messages_sender_id_fkey(display_name, avatar_url)')
                .single();

            if (error) throw error;
            return mapRawMessage(data as Record<string, unknown>);
        },

        async deleteForUser(conversationId: string, messageId: string, userId: string): Promise<MessageItem> {
            const client = supabase.getAdminClient();
            const { data: current, error: fetchErr } = await client
                .from('messages')
                .select('deleted_for')
                .eq('conversation_id', conversationId)
                .eq('id', messageId)
                .single();

            if (fetchErr) throw fetchErr;
            const list = Array.isArray(current.deleted_for) ? [...current.deleted_for] : [];
            if (!list.includes(userId)) {
                list.push(userId);
            }

            const { data, error } = await client
                .from('messages')
                .update({ deleted_for: list, updated_at: new Date().toISOString() })
                .eq('conversation_id', conversationId)
                .eq('id', messageId)
                .select('*, users!messages_sender_id_fkey(display_name, avatar_url)')
                .single();

            if (error) throw error;
            return mapRawMessage(data as Record<string, unknown>);
        },

        async toggleReaction(conversationId: string, messageId: string, userId: string, emoji: string): Promise<Record<string, string>> {
            const client = supabase.getAdminClient();
            const { data: row, error: fetchErr } = await client
                .from('messages')
                .select('reactions')
                .eq('conversation_id', conversationId)
                .eq('id', messageId)
                .single();

            if (fetchErr) throw fetchErr;

            const nextReactions: Record<string, string> = { ...((row.reactions as Record<string, string>) || {}) };
            if (nextReactions[userId] === emoji) {
                delete nextReactions[userId];
            } else {
                nextReactions[userId] = emoji;
            }

            const { error: updateErr } = await client
                .from('messages')
                .update({ reactions: nextReactions, updated_at: new Date().toISOString() })
                .eq('conversation_id', conversationId)
                .eq('id', messageId);

            if (updateErr) throw updateErr;
            return nextReactions;
        },

        async markDelivered(conversationId: string, recipientUserId: string): Promise<number> {
            const client = supabase.getAdminClient();
            const now = new Date().toISOString();
            const { data, error } = await client
                .from('messages')
                .update({ status: 'delivered', delivered_at: now })
                .eq('conversation_id', conversationId)
                .neq('sender_id', recipientUserId)
                .eq('status', 'sent')
                .select('id');

            if (error) throw error;
            return data?.length || 0;
        },

        async markRead(conversationId: string, readerUserId: string): Promise<number> {
            const client = supabase.getAdminClient();
            const now = new Date().toISOString();
            const { data, error } = await client
                .from('messages')
                .update({ status: 'read', read_at: now })
                .eq('conversation_id', conversationId)
                .neq('sender_id', readerUserId)
                .neq('status', 'read')
                .select('id');

            if (error) throw error;

            await client
                .from('conversation_participants')
                .update({ unread_count: 0 })
                .eq('conversation_id', conversationId)
                .eq('user_id', readerUserId);

            return data?.length || 0;
        },

        async clearHistoryForUser(conversationId: string, userId: string): Promise<number> {
            const client = supabase.getAdminClient();
            const { data: rows, error } = await client
                .from('messages')
                .select('id, deleted_for')
                .eq('conversation_id', conversationId);

            if (error) throw error;
            let cleared = 0;
            const now = new Date().toISOString();

            for (const row of rows || []) {
                const list = Array.isArray(row.deleted_for) ? [...row.deleted_for] : [];
                if (!list.includes(userId)) {
                    list.push(userId);
                    await client
                        .from('messages')
                        .update({ deleted_for: list, updated_at: now })
                        .eq('id', row.id);
                    cleared += 1;
                }
            }

            await client
                .from('conversation_participants')
                .update({ unread_count: 0 })
                .eq('conversation_id', conversationId)
                .eq('user_id', userId);

            return cleared;
        },

        async setPinState(conversationId: string, userId: string, isPinned: boolean): Promise<void> {
            const client = supabase.getAdminClient();
            const { error } = await client
                .from('conversation_participants')
                .update({ is_pinned: isPinned })
                .eq('conversation_id', conversationId)
                .eq('user_id', userId);
            if (error) throw error;
        },

        async setMuteState(conversationId: string, userId: string, isMuted: boolean): Promise<void> {
            const client = supabase.getAdminClient();
            const { error } = await client
                .from('conversation_participants')
                .update({ is_muted: isMuted })
                .eq('conversation_id', conversationId)
                .eq('user_id', userId);
            if (error) throw error;
        },

        async setArchiveState(conversationId: string, userId: string, isArchived: boolean): Promise<void> {
            const client = supabase.getAdminClient();
            const { error } = await client
                .from('conversation_participants')
                .update({ is_archived: isArchived })
                .eq('conversation_id', conversationId)
                .eq('user_id', userId);
            if (error) throw error;
        },

        async addGroupMembers(conversationId: string, memberIds: string[]): Promise<number> {
            const client = supabase.getAdminClient();
            const existing = new Set(await this.getConversationParticipantIds(conversationId));
            const newIds = Array.from(new Set(memberIds)).filter((id) => id && !existing.has(id));
            if (newIds.length === 0) return 0;

            const { error } = await client.from('conversation_participants').insert(
                newIds.map((userId) => ({
                    conversation_id: conversationId,
                    user_id: userId,
                    role: 'member',
                }))
            );
            if (error) throw error;
            return newIds.length;
        },

        async removeGroupParticipant(conversationId: string, targetUserId: string): Promise<void> {
            const client = supabase.getAdminClient();
            const { error } = await client
                .from('conversation_participants')
                .delete()
                .eq('conversation_id', conversationId)
                .eq('user_id', targetUserId);
            if (error) throw error;
        },

        async updateParticipantRole(conversationId: string, targetUserId: string, role: 'admin' | 'member'): Promise<void> {
            const client = supabase.getAdminClient();
            const { error } = await client
                .from('conversation_participants')
                .update({ role })
                .eq('conversation_id', conversationId)
                .eq('user_id', targetUserId);
            if (error) throw error;
        },

        async getUnmutedRecipientIds(conversationId: string, excludeUserId: string): Promise<string[]> {
            const client = supabase.getAdminClient();
            const { data, error } = await client
                .from('conversation_participants')
                .select('user_id, is_muted')
                .eq('conversation_id', conversationId);
            if (error || !data) return [];
            return data
                .filter((row) => String(row.user_id) !== excludeUserId && !row.is_muted)
                .map((row) => String(row.user_id));
        },

        async isBlockedPair(userA: string, userB: string): Promise<boolean> {
            if (!userA || !userB || userA === userB) return false;
            const client = supabase.getAdminClient();
            const { data } = await client
                .from('contacts')
                .select('id')
                .or(
                    `and(user_id.eq.${userA},contact_user_id.eq.${userB},status.eq.blocked),and(user_id.eq.${userB},contact_user_id.eq.${userA},status.eq.blocked)`
                )
                .limit(1);
            return Boolean(data && data.length > 0);
        },

        async searchMessages(
            conversationId: string,
            viewerUserId: string,
            rawQuery: string,
            limit = 30,
            messageType?: string
        ): Promise<MessageItem[]> {
            const cleaned = rawQuery.trim();
            if (!cleaned && (!messageType || messageType === 'all')) return [];
            const client = supabase.getAdminClient();
            let query = client
                .from('messages')
                .select('*, users!messages_sender_id_fkey(id, display_name, avatar_url)')
                .eq('conversation_id', conversationId)
                .eq('is_deleted', false);
            if (messageType && messageType !== 'all') {
                query = query.eq('message_type', messageType);
            }
            if (cleaned) {
                const pattern = `%${escapeIlikePattern(cleaned)}%`;
                query = query.ilike('content', pattern);
            }
            const { data, error } = await query
                .order('created_at', { ascending: false })
                .limit(limit);
            if (error) throw error;
            return (data || [])
                .map((row) => mapRawMessage(row as Record<string, unknown>))
                .filter((msg) => !(msg.deletedFor || []).includes(viewerUserId));
        },

        async searchGlobalMessages(
            userId: string,
            rawQuery: string,
            limit = 25,
            messageType?: string
        ): Promise<Array<MessageItem & { conversationTitle?: string }>> {
            const cleaned = rawQuery.trim();
            if (!cleaned && (!messageType || messageType === 'all')) return [];
            const client = supabase.getAdminClient();
            const { data: myParts } = await client
                .from('conversation_participants')
                .select('conversation_id, conversations(id, type, title)')
                .eq('user_id', userId);
            if (!myParts || myParts.length === 0) return [];

            const convIds = myParts.map((p) => String(p.conversation_id));
            const titleMap = new Map<string, string>();
            for (const p of myParts) {
                const c = p.conversations as unknown as { id?: string; title?: string | null; type?: string } | null;
                if (c?.title) titleMap.set(String(p.conversation_id), c.title);
            }

            let query = client
                .from('messages')
                .select('*, users!messages_sender_id_fkey(id, display_name, avatar_url)')
                .in('conversation_id', convIds)
                .eq('is_deleted', false);
            if (messageType && messageType !== 'all') {
                query = query.eq('message_type', messageType);
            }
            if (cleaned) {
                const pattern = `%${escapeIlikePattern(cleaned)}%`;
                query = query.ilike('content', pattern);
            }
            const { data, error } = await query
                .order('created_at', { ascending: false })
                .limit(limit);
            if (error) throw error;
            return (data || [])
                .map((row) => {
                    const msg = mapRawMessage(row as Record<string, unknown>);
                    return { ...msg, conversationTitle: titleMap.get(msg.conversationId) || undefined };
                })
                .filter((msg) => !(msg.deletedFor || []).includes(userId));
        },

        async setMessagePinned(conversationId: string, messageId: string, userId: string, pinned: boolean): Promise<{ supported: boolean; pinned: boolean }> {
            const client = supabase.getAdminClient();
            const { error } = await client
                .from('messages')
                .update({
                    is_pinned: pinned,
                    pinned_at: pinned ? new Date().toISOString() : null,
                    pinned_by: pinned ? userId : null,
                })
                .eq('id', messageId)
                .eq('conversation_id', conversationId);
            if (error) {
                if (isMissingSchemaError(error)) return { supported: false, pinned: false };
                throw error;
            }
            return { supported: true, pinned };
        },

        async listPinnedMessages(conversationId: string, viewerUserId: string): Promise<MessageItem[]> {
            const client = supabase.getAdminClient();
            const { data, error } = await client
                .from('messages')
                .select('*, users!messages_sender_id_fkey(id, display_name, avatar_url)')
                .eq('conversation_id', conversationId)
                .eq('is_pinned', true)
                .eq('is_deleted', false)
                .order('pinned_at', { ascending: false })
                .limit(20);
            if (error) {
                if (isMissingSchemaError(error)) return [];
                throw error;
            }
            return (data || [])
                .map((row) => mapRawMessage(row as Record<string, unknown>))
                .filter((msg) => !(msg.deletedFor || []).includes(viewerUserId));
        },

        async starMessage(userId: string, conversationId: string, messageId: string): Promise<{ supported: boolean; starred: boolean }> {
            const client = supabase.getAdminClient();
            const { error } = await client
                .from('starred_messages')
                .upsert(
                    { user_id: userId, conversation_id: conversationId, message_id: messageId },
                    { onConflict: 'user_id,message_id' }
                );
            if (error) {
                if (isMissingSchemaError(error)) return { supported: false, starred: false };
                throw error;
            }
            return { supported: true, starred: true };
        },

        async unstarMessage(userId: string, messageId: string): Promise<{ supported: boolean; starred: boolean }> {
            const client = supabase.getAdminClient();
            const { error } = await client
                .from('starred_messages')
                .delete()
                .eq('user_id', userId)
                .eq('message_id', messageId);
            if (error) {
                if (isMissingSchemaError(error)) return { supported: false, starred: false };
                throw error;
            }
            return { supported: true, starred: false };
        },

        async listStarredMessages(userId: string, conversationId?: string): Promise<MessageItem[]> {
            const client = supabase.getAdminClient();
            let query = client
                .from('starred_messages')
                .select('message_id, conversation_id, created_at, messages(*, users!messages_sender_id_fkey(id, display_name, avatar_url))')
                .eq('user_id', userId)
                .order('created_at', { ascending: false })
                .limit(100);
            if (conversationId) {
                query = query.eq('conversation_id', conversationId);
            }
            const { data, error } = await query;
            if (error) {
                if (isMissingSchemaError(error)) return [];
                throw error;
            }
            const out: MessageItem[] = [];
            for (const row of data || []) {
                const rawMsg = row.messages as unknown as Record<string, unknown> | null;
                if (rawMsg) {
                    const mapped = mapRawMessage(rawMsg);
                    if (!mapped.isSoftDeleted && !(mapped.deletedFor || []).includes(userId)) {
                        out.push({ ...mapped, isStarred: true });
                    }
                }
            }
            return out;
        },

        async setDisappearingTtl(conversationId: string, ttlSeconds: number): Promise<{ supported: boolean; ttlSeconds: number }> {
            const client = supabase.getAdminClient();
            const { error } = await client
                .from('conversations')
                .update({ disappearing_ttl_seconds: ttlSeconds })
                .eq('id', conversationId);
            if (error) {
                if (isMissingSchemaError(error)) return { supported: false, ttlSeconds: 0 };
                throw error;
            }
            return { supported: true, ttlSeconds };
        },

        async setGroupAiEnabled(conversationId: string, enabled: boolean): Promise<{ supported: boolean; aiEnabled: boolean }> {
            const client = supabase.getAdminClient();
            const { error } = await client
                .from('conversations')
                .update({ ai_enabled: enabled })
                .eq('id', conversationId);
            if (error) {
                if (isMissingSchemaError(error)) return { supported: false, aiEnabled: false };
                throw error;
            }
            return { supported: true, aiEnabled: enabled };
        },

        async reapExpiredMessages(): Promise<number> {
            const client = supabase.getAdminClient();
            const { data, error } = await client
                .from('messages')
                .delete()
                .lte('expires_at', new Date().toISOString())
                .select('id');
            if (error) {
                if (isMissingSchemaError(error)) return 0;
                throw error;
            }
            return (data || []).length;
        },

        async buildPollSummary(pollRow: Record<string, unknown>, viewerUserId: string): Promise<PollSummary> {
            const client = supabase.getAdminClient();
            const pollId = String(pollRow.id);
            const { data: voteRows } = await client
                .from('poll_votes')
                .select('option_id, user_id')
                .eq('poll_id', pollId);

            const votes = (voteRows || []) as Array<{ option_id: string; user_id: string }>;
            const rawOptions = Array.isArray(pollRow.options)
                ? (pollRow.options as Array<{ id: string; text: string }>)
                : [];

            const options: PollOption[] = rawOptions.map((opt) => {
                const matching = votes.filter((v) => v.option_id === opt.id);
                return {
                    id: String(opt.id),
                    text: String(opt.text),
                    voteCount: matching.length,
                };
            });

            const myVotes = votes.filter((v) => v.user_id === viewerUserId).map((v) => String(v.option_id));
            return {
                id: pollId,
                conversationId: String(pollRow.conversation_id),
                messageId: String(pollRow.message_id),
                createdBy: String(pollRow.created_by),
                question: String(pollRow.question),
                options,
                allowMultiple: Boolean(pollRow.allow_multiple),
                isClosed: Boolean(pollRow.is_closed),
                totalVotes: votes.length,
                myVotes,
                createdAt: String(pollRow.created_at || new Date().toISOString()),
            };
        },

        async createPoll(input: {
            conversationId: string;
            createdBy: string;
            question: string;
            options: string[];
            allowMultiple: boolean;
        }): Promise<{ message: MessageItem; poll: PollSummary }> {
            const client = supabase.getAdminClient();
            const cleanQuestion = input.question.trim();
            const optionObjects = input.options.map((text, idx) => ({
                id: `opt_${idx + 1}`,
                text: text.trim(),
            }));

            const { message } = await this.createMessage({
                conversationId: input.conversationId,
                senderId: input.createdBy,
                content: cleanQuestion,
                messageType: 'poll',
            });

            const { data: pollRow, error } = await client
                .from('polls')
                .insert({
                    conversation_id: input.conversationId,
                    message_id: message.id,
                    created_by: input.createdBy,
                    question: cleanQuestion,
                    options: optionObjects,
                    allow_multiple: input.allowMultiple,
                    is_closed: false,
                })
                .select('*')
                .single();

            if (error) throw error;
            const poll = await this.buildPollSummary(pollRow as Record<string, unknown>, input.createdBy);
            return { message: { ...message, poll }, poll };
        },

        async listPolls(conversationId: string, viewerUserId: string): Promise<PollSummary[]> {
            const client = supabase.getAdminClient();
            const { data, error } = await client
                .from('polls')
                .select('*')
                .eq('conversation_id', conversationId)
                .order('created_at', { ascending: false })
                .limit(50);
            if (error) {
                if (isMissingSchemaError(error)) return [];
                throw error;
            }
            const out: PollSummary[] = [];
            for (const row of data || []) {
                out.push(await this.buildPollSummary(row as Record<string, unknown>, viewerUserId));
            }
            return out;
        },

        async findPollById(conversationId: string, pollId: string): Promise<Record<string, unknown> | null> {
            const client = supabase.getAdminClient();
            const { data, error } = await client
                .from('polls')
                .select('*')
                .eq('id', pollId)
                .eq('conversation_id', conversationId)
                .maybeSingle();
            if (error) throw error;
            return (data as Record<string, unknown> | null);
        },

        async togglePollVote(pollRow: Record<string, unknown>, userId: string, optionId: string): Promise<PollSummary> {
            const client = supabase.getAdminClient();
            const pollId = String(pollRow.id);
            const allowMultiple = Boolean(pollRow.allow_multiple);

            const { data: existingVotes } = await client
                .from('poll_votes')
                .select('option_id, user_id')
                .eq('poll_id', pollId)
                .eq('user_id', userId);

            const userVoteOptions = new Set(((existingVotes || []) as Array<{ option_id: string }>).map((v) => v.option_id));

            if (userVoteOptions.has(optionId)) {
                await client
                    .from('poll_votes')
                    .delete()
                    .eq('poll_id', pollId)
                    .eq('user_id', userId)
                    .eq('option_id', optionId);
            } else {
                if (!allowMultiple && userVoteOptions.size > 0) {
                    await client
                        .from('poll_votes')
                        .delete()
                        .eq('poll_id', pollId)
                        .eq('user_id', userId);
                }
                const { error } = await client.from('poll_votes').insert({
                    poll_id: pollId,
                    option_id: optionId,
                    user_id: userId,
                });
                if (error) throw error;
            }

            return this.buildPollSummary(pollRow, userId);
        },

        async closePoll(pollRow: Record<string, unknown>, viewerUserId: string): Promise<PollSummary> {
            const client = supabase.getAdminClient();
            const pollId = String(pollRow.id);
            const { data, error } = await client
                .from('polls')
                .update({ is_closed: true })
                .eq('id', pollId)
                .select('*')
                .single();
            if (error) throw error;
            return this.buildPollSummary(data as Record<string, unknown>, viewerUserId);
        },

        async createMessageReport(input: {
            reporterId: string;
            reportedUserId: string;
            conversationId: string;
            messageId?: string | null;
            reason: string;
            category?: string;
        }): Promise<{ id: string }> {
            const client = supabase.getAdminClient();
            const { data, error } = await client
                .from('message_reports')
                .insert({
                    reporter_id: input.reporterId,
                    reported_user_id: input.reportedUserId,
                    conversation_id: input.conversationId,
                    message_id: input.messageId || null,
                    reason: input.reason.trim(),
                    category: input.category || 'inappropriate',
                    priority: 'normal',
                    status: 'open',
                })
                .select('id')
                .single();
            if (error) throw error;
            return { id: String(data.id) };
        },
    };
}

export type ChatsRepository = ReturnType<typeof createChatsRepository>;

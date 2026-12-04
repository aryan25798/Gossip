import { v4 as uuidv4 } from 'uuid';
import type { ChatSummary, MessageItem, ParticipantRole, ParticipantSummary } from '@gossip/shared';
import type { SupabaseBackend } from '../plugins/supabase.js';

export function createChatsRepository(supabase: SupabaseBackend) {
    return {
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

        async listUserChats(userId: string): Promise<ChatSummary[]> {
            const client = supabase.getAdminClient();
            const { data: participations, error } = await client
                .from('conversation_participants')
                .select('conversation_id, role, unread_count, is_pinned, is_muted, is_archived, conversations(*)')
                .eq('user_id', userId);

            if (error) throw error;
            if (!participations) return [];

            const chats: ChatSummary[] = [];

            for (const p of participations) {
                const conv = p.conversations as unknown as Record<string, unknown> | null;
                if (!conv || p.is_archived) continue;

                const convId = String(conv.id);
                const convType = (conv.type as ChatSummary['type']) || 'direct';

                const { data: members } = await client
                    .from('conversation_participants')
                    .select('user_id, role, users(id, display_name, avatar_url, about_status, last_seen_at)')
                    .eq('conversation_id', convId);

                const participantInfo: Record<string, ParticipantSummary> = {};
                const chatRole: Record<string, ParticipantRole> = {};
                const participantDetails: Array<Record<string, unknown>> = [];

                let otherUser: Record<string, unknown> | null = null;
                let selfUser: Record<string, unknown> | null = null;

                for (const m of members || []) {
                    const mRole: ParticipantRole =
                        m.role === 'owner' || m.role === 'admin' ? m.role : 'member';
                    chatRole[m.user_id] = mRole;
                    const u = m.users as unknown as Record<string, unknown> | null;
                    if (u) {
                        participantDetails.push(u);
                        participantInfo[m.user_id] = {
                            displayName: String(u.display_name || 'User'),
                            photoURL: (u.avatar_url as string | null) || null,
                            aboutStatus: (u.about_status as string | null) || null,
                            role: mRole,
                        };
                        if (m.user_id === userId) selfUser = u;
                        else if (!otherUser) otherUser = u;
                    }
                }

                const isSelf = convType === 'direct' && (!otherUser || (members || []).every((m) => m.user_id === userId));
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
                    currentUserRole:
                        p.role === 'owner' || p.role === 'admin' ? p.role : 'member',
                    chatRole,
                    participants: (members || []).map((m) => String(m.user_id)),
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
                const candidateIds = myParts.map((p) => p.conversation_id);
                const { data: shared } = await client
                    .from('conversation_participants')
                    .select('conversation_id')
                    .in('conversation_id', candidateIds)
                    .eq('user_id', targetUserId);

                if (shared?.length) {
                    const existingId = String(shared[0].conversation_id);
                    await client
                        .from('conversation_participants')
                        .update({ is_archived: false })
                        .eq('conversation_id', existingId)
                        .eq('user_id', userId);
                    return { chatId: existingId, created: false };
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
                    ? [{ conversation_id: convId, user_id: userId, role: 'member' }]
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
            { limit = 30, cursor }: { limit?: number; cursor?: string }
        ): Promise<{ messages: MessageItem[]; nextCursor: string | null }> {
            const client = supabase.getAdminClient();
            const safeLimit = Math.min(Math.max(limit, 1), 100);

            let query = client
                .from('messages')
                .select('*, users(display_name, avatar_url)')
                .eq('conversation_id', conversationId)
                .order('created_at', { ascending: false })
                .limit(safeLimit);

            if (cursor) {
                query = query.lt('created_at', cursor);
            }

            const { data, error } = await query;
            if (error) throw error;

            const rows = (data || []).reverse();
            const messages: MessageItem[] = rows.map((m) => {
                const sender = m.users as unknown as { display_name?: string } | null;
                return {
                    id: String(m.id),
                    clientMessageId: m.client_message_id || undefined,
                    conversationId: String(m.conversation_id),
                    senderId: String(m.sender_id),
                    senderName: sender?.display_name || 'User',
                    text: m.is_deleted ? 'This message was deleted' : (m.content || ''),
                    content: m.is_deleted ? '' : (m.content || ''),
                    type: (m.message_type as MessageItem['type']) || 'text',
                    mediaUrl: m.media_url || null,
                    fileUrl: m.media_url || null,
                    fileName: m.file_name || undefined,
                    fileSize: m.file_size || null,
                    fileType: m.mime_type || null,
                    status: (m.status as MessageItem['status']) || 'sent',
                    reactions: (m.reactions as Record<string, string>) || {},
                    replyTo: (m.reply_to as MessageItem['replyTo']) || null,
                    isEdited: Boolean(m.is_edited),
                    isDeleted: Boolean(m.is_deleted),
                    isSoftDeleted: Boolean(m.is_deleted),
                    timestamp: String(m.created_at),
                };
            });

            const nextCursor = rows.length === safeLimit ? messages[0]?.timestamp || null : null;
            return { messages, nextCursor };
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
        }): Promise<MessageItem> {
            const client = supabase.getAdminClient();
            const clientMessageId = input.clientMessageId || uuidv4();
            const msgType = input.messageType || 'text';
            const cleanContent = input.content?.trim() || null;

            const { data, error } = await client
                .from('messages')
                .insert({
                    conversation_id: input.conversationId,
                    sender_id: input.senderId,
                    client_message_id: clientMessageId,
                    content: cleanContent,
                    message_type: msgType,
                    media_url: input.mediaUrl || null,
                    file_name: input.fileName || null,
                    file_size: input.fileSize || null,
                    mime_type: input.mimeType || null,
                    reply_to: input.replyTo || null,
                    status: 'sent',
                    is_deleted: false,
                    reactions: {},
                })
                .select('*')
                .single();

            if (error) throw error;

            const preview = cleanContent || (msgType !== 'text' ? `[${msgType}]` : '');
            await client
                .from('conversations')
                .update({
                    last_message_text: preview,
                    last_message_at: data.created_at || new Date().toISOString(),
                })
                .eq('id', input.conversationId);

            return {
                id: String(data.id),
                clientMessageId: data.client_message_id || clientMessageId,
                conversationId: String(data.conversation_id),
                senderId: String(data.sender_id),
                text: data.content || '',
                content: data.content || '',
                type: (data.message_type as MessageItem['type']) || 'text',
                mediaUrl: data.media_url || null,
                fileUrl: data.media_url || null,
                fileName: data.file_name || undefined,
                fileSize: data.file_size || null,
                fileType: data.mime_type || null,
                status: 'sent',
                reactions: (data.reactions as Record<string, string>) || {},
                replyTo: (data.reply_to as MessageItem['replyTo']) || null,
                timestamp: String(data.created_at),
            };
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
    };
}

export type ChatsRepository = ReturnType<typeof createChatsRepository>;

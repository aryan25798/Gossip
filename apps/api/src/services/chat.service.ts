import { BadRequestError, ForbiddenError } from '../plugins/errorHandler.js';
import type { ChatsRepository } from '../repositories/chats.repo.js';
import type { MessageItem } from '@gossip/shared';

export function createChatService(chatsRepo: ChatsRepository) {
    return {
        async listUserChats(userId: string) {
            return chatsRepo.listUserChats(userId);
        },

        async openDirectChat(userId: string, targetUserId: string) {
            if (!targetUserId) {
                throw new BadRequestError('Target user ID is required');
            }
            return chatsRepo.findOrCreateDirectChat(userId, targetUserId);
        },

        async createGroup(
            userId: string,
            input: { title: string; description?: string; avatarUrl?: string | null; memberIds?: string[] }
        ) {
            if (!input.title || !input.title.trim()) {
                throw new BadRequestError('Group title is required');
            }
            return chatsRepo.createGroupChat(userId, input);
        },

        async getMessages(conversationId: string, userId: string, options: { limit?: number; cursor?: string }) {
            const role = await chatsRepo.getParticipantRole(conversationId, userId);
            if (!role) {
                throw new ForbiddenError('Not a member of this conversation', 'NOT_CHAT_MEMBER');
            }
            return chatsRepo.listMessages(conversationId, options);
        },

        async sendMessage(input: {
            conversationId: string;
            userId: string;
            clientMessageId?: string;
            content?: string | null;
            messageType?: MessageItem['type'];
            mediaUrl?: string | null;
            fileName?: string | null;
            fileSize?: number | null;
            mimeType?: string | null;
            replyTo?: MessageItem['replyTo'];
        }) {
            const role = await chatsRepo.getParticipantRole(input.conversationId, input.userId);
            if (!role) {
                throw new ForbiddenError('Not a member of this conversation', 'NOT_CHAT_MEMBER');
            }

            if (!input.content?.trim() && !input.mediaUrl) {
                throw new BadRequestError('Message must contain text content or mediaUrl', 'EMPTY_MESSAGE');
            }

            const participantIds = await chatsRepo.getConversationParticipantIds(input.conversationId);
            const message = await chatsRepo.createMessage({
                conversationId: input.conversationId,
                senderId: input.userId,
                clientMessageId: input.clientMessageId,
                content: input.content,
                messageType: input.messageType,
                mediaUrl: input.mediaUrl,
                fileName: input.fileName,
                fileSize: input.fileSize,
                mimeType: input.mimeType,
                replyTo: input.replyTo,
            });

            return { message, participantIds };
        },

        async toggleMute(conversationId: string, userId: string, isMuted: boolean) {
            const role = await chatsRepo.getParticipantRole(conversationId, userId);
            if (!role) {
                throw new ForbiddenError('Not a member of this conversation', 'NOT_CHAT_MEMBER');
            }
            await chatsRepo.setMuteState(conversationId, userId, isMuted);
            return { conversationId, isMuted };
        },

        async archiveChat(conversationId: string, userId: string, isArchived: boolean) {
            const role = await chatsRepo.getParticipantRole(conversationId, userId);
            if (!role) {
                throw new ForbiddenError('Not a member of this conversation', 'NOT_CHAT_MEMBER');
            }
            await chatsRepo.setArchiveState(conversationId, userId, isArchived);
            return { conversationId, isArchived };
        },
    };
}

export type ChatService = ReturnType<typeof createChatService>;

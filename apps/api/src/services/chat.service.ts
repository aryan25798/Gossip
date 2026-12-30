import type { AiProviderPreference, MessageItem } from '@gossip/shared';
import { BadRequestError, ForbiddenError, NotFoundError, ServiceUnavailableError } from '../plugins/errorHandler.js';
import type { ChatsRepository } from '../repositories/chats.repo.js';
import type { PushService } from './push.service.js';
import type { AiService } from './ai.service.js';

export function createChatService(chatsRepo: ChatsRepository, pushService?: PushService, aiService?: AiService) {
    async function assertMember(conversationId: string, userId: string) {
        const role = await chatsRepo.getParticipantRole(conversationId, userId);
        if (!role) {
            throw new ForbiddenError('Not a member of this conversation', 'NOT_CHAT_MEMBER');
        }
        return role;
    }

    async function assertGroupAdmin(conversationId: string, userId: string) {
        const conv = await chatsRepo.findConversationById(conversationId);
        if (!conv) {
            throw new NotFoundError('Conversation not found', 'CHAT_NOT_FOUND');
        }
        if (conv.type !== 'group') {
            throw new BadRequestError('Participant management is only valid for group chats', 'NOT_A_GROUP');
        }
        const role = await assertMember(conversationId, userId);
        if (role !== 'admin' && role !== 'owner') {
            throw new ForbiddenError('Group admin or owner privileges required', 'GROUP_ADMIN_REQUIRED');
        }
        return role;
    }

    return {
        async listUserChats(userId: string, options: { includeArchived?: boolean } = {}) {
            return chatsRepo.listUserChats(userId, options);
        },

        async openDirectChat(userId: string, targetUserId: string) {
            if (!targetUserId) {
                throw new BadRequestError('Target user ID is required');
            }
            if (userId !== targetUserId) {
                const blocked = await chatsRepo.isBlockedPair(userId, targetUserId);
                if (blocked) {
                    throw new ForbiddenError('Cannot start a conversation with a blocked user', 'USER_BLOCKED');
                }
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
            await assertMember(conversationId, userId);
            return chatsRepo.listMessages(conversationId, { ...options, viewerUserId: userId });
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
            replyToId?: string | null;
        }) {
            await assertMember(input.conversationId, input.userId);

            if (!input.content?.trim() && !input.mediaUrl) {
                throw new BadRequestError('Message must contain text content or mediaUrl', 'EMPTY_MESSAGE');
            }

            const participantIds = await chatsRepo.getConversationParticipantIds(input.conversationId);
            const conv = await chatsRepo.findConversationById(input.conversationId);
            if (conv?.type === 'direct') {
                const otherId = participantIds.find((uid) => uid !== input.userId);
                if (otherId) {
                    const blocked = await chatsRepo.isBlockedPair(input.userId, otherId);
                    if (blocked) {
                        throw new ForbiddenError('Cannot send messages to a blocked user', 'USER_BLOCKED');
                    }
                }
            }

            const { message, deduplicated } = await chatsRepo.createMessage({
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
                replyToId: input.replyToId,
            });

            if (!deduplicated && pushService) {
                const recipients = await chatsRepo.getUnmutedRecipientIds(input.conversationId, input.userId);
                if (recipients.length > 0) {
                    const senderLabel = message.senderName || 'New message';
                    const preview =
                        message.text?.trim() ||
                        (message.type === 'image'
                            ? 'Sent a photo'
                            : message.type === 'video'
                            ? 'Sent a video'
                            : message.type === 'audio'
                            ? 'Sent an audio message'
                            : 'Sent an attachment');
                    void pushService
                        .notifyUsers({
                            recipientIds: recipients,
                            actorId: input.userId,
                            title: senderLabel,
                            body: preview.slice(0, 140),
                            type: 'new_message',
                            data: {
                                url: `/c/${input.conversationId}`,
                                chatId: input.conversationId,
                                messageId: message.id,
                                dedupeKey: `msg:${message.id}`,
                            },
                        })
                        .catch((err) => {
                            console.warn('[ChatService] Push dispatch failed:', err instanceof Error ? err.message : err);
                        });
                }
            }

            return { message, deduplicated, participantIds };
        },

        async editMessage(conversationId: string, messageId: string, userId: string, newContent: string) {
            await assertMember(conversationId, userId);
            const trimmed = newContent.trim();
            if (!trimmed) {
                throw new BadRequestError('Edited content cannot be empty', 'EMPTY_MESSAGE');
            }

            const existing = await chatsRepo.findMessageById(conversationId, messageId);
            if (!existing) {
                throw new NotFoundError('Message not found', 'MESSAGE_NOT_FOUND');
            }
            if (existing.senderId !== userId) {
                throw new ForbiddenError('Only the original sender can edit this message', 'NOT_MESSAGE_OWNER');
            }
            if (existing.isSoftDeleted || existing.isDeleted) {
                throw new BadRequestError('Deleted messages cannot be edited', 'MESSAGE_DELETED');
            }

            const message = await chatsRepo.editMessage(conversationId, messageId, trimmed);
            const participantIds = await chatsRepo.getConversationParticipantIds(conversationId);
            return { message, participantIds };
        },

        async deleteMessage(
            conversationId: string,
            messageId: string,
            userId: string,
            mode: 'everyone' | 'me'
        ) {
            await assertMember(conversationId, userId);

            const existing = await chatsRepo.findMessageById(conversationId, messageId);
            if (!existing) {
                throw new NotFoundError('Message not found', 'MESSAGE_NOT_FOUND');
            }

            if (mode === 'everyone') {
                if (existing.senderId !== userId) {
                    throw new ForbiddenError(
                        'Only the original sender can delete this message for everyone',
                        'NOT_MESSAGE_OWNER'
                    );
                }
                const message = await chatsRepo.softDeleteForEveryone(conversationId, messageId);
                const participantIds = await chatsRepo.getConversationParticipantIds(conversationId);
                return { message, mode, participantIds };
            }

            const message = await chatsRepo.deleteForUser(conversationId, messageId, userId);
            return { message, mode, participantIds: [userId] };
        },

        async toggleReaction(conversationId: string, messageId: string, userId: string, emoji: string) {
            await assertMember(conversationId, userId);
            const cleanEmoji = emoji.trim();
            if (!cleanEmoji || cleanEmoji.length > 16) {
                throw new BadRequestError('Valid reaction emoji is required', 'INVALID_REACTION');
            }

            const existing = await chatsRepo.findMessageById(conversationId, messageId);
            if (!existing || existing.isSoftDeleted) {
                throw new NotFoundError('Message not found or deleted', 'MESSAGE_NOT_FOUND');
            }

            const reactions = await chatsRepo.toggleReaction(conversationId, messageId, userId, cleanEmoji);
            const participantIds = await chatsRepo.getConversationParticipantIds(conversationId);
            return { messageId, reactions, participantIds };
        },

        async forwardMessage(
            sourceConversationId: string,
            messageId: string,
            targetConversationId: string,
            userId: string
        ) {
            await assertMember(sourceConversationId, userId);
            await assertMember(targetConversationId, userId);

            const sourceMessage = await chatsRepo.findMessageById(sourceConversationId, messageId);
            if (!sourceMessage || sourceMessage.isSoftDeleted || sourceMessage.deletedFor?.includes(userId)) {
                throw new NotFoundError('Source message not found or unavailable', 'MESSAGE_NOT_FOUND');
            }

            const { message } = await chatsRepo.createMessage({
                conversationId: targetConversationId,
                senderId: userId,
                content: sourceMessage.content || sourceMessage.text || null,
                messageType: sourceMessage.type,
                mediaUrl: sourceMessage.mediaUrl || sourceMessage.fileUrl || null,
                fileName: sourceMessage.fileName || null,
                fileSize: sourceMessage.fileSize || null,
                mimeType: sourceMessage.fileType || null,
            });

            const participantIds = await chatsRepo.getConversationParticipantIds(targetConversationId);
            return { message, participantIds };
        },

        async markDelivered(conversationId: string, userId: string) {
            await assertMember(conversationId, userId);
            const updatedCount = await chatsRepo.markDelivered(conversationId, userId);
            return { conversationId, updatedCount };
        },

        async markRead(conversationId: string, userId: string) {
            await assertMember(conversationId, userId);
            const updatedCount = await chatsRepo.markRead(conversationId, userId);
            return { conversationId, updatedCount };
        },

        async togglePin(conversationId: string, userId: string, isPinned: boolean) {
            await assertMember(conversationId, userId);
            await chatsRepo.setPinState(conversationId, userId, isPinned);
            return { conversationId, isPinned };
        },

        async toggleMute(conversationId: string, userId: string, isMuted: boolean) {
            await assertMember(conversationId, userId);
            await chatsRepo.setMuteState(conversationId, userId, isMuted);
            return { conversationId, isMuted };
        },

        async archiveChat(conversationId: string, userId: string, isArchived: boolean) {
            await assertMember(conversationId, userId);
            await chatsRepo.setArchiveState(conversationId, userId, isArchived);
            return { conversationId, isArchived };
        },

        async clearHistory(conversationId: string, userId: string) {
            await assertMember(conversationId, userId);
            const clearedCount = await chatsRepo.clearHistoryForUser(conversationId, userId);
            return { conversationId, clearedCount };
        },

        async addGroupMembers(conversationId: string, actorUserId: string, memberIds: string[]) {
            await assertGroupAdmin(conversationId, actorUserId);
            const addedCount = await chatsRepo.addGroupMembers(conversationId, memberIds);
            return { conversationId, addedCount };
        },

        async removeGroupMember(conversationId: string, actorUserId: string, targetUserId: string) {
            const actorRole = await assertGroupAdmin(conversationId, actorUserId);
            if (actorUserId === targetUserId) {
                throw new BadRequestError('Use leave group endpoint to exit yourself', 'USE_LEAVE_ENDPOINT');
            }
            const targetRole = await chatsRepo.getParticipantRole(conversationId, targetUserId);
            if (!targetRole) {
                throw new NotFoundError('Target user is not a member of this group', 'NOT_CHAT_MEMBER');
            }
            if (targetRole === 'owner' && actorRole !== 'owner') {
                throw new ForbiddenError('Cannot remove the group owner', 'CANNOT_REMOVE_OWNER');
            }
            await chatsRepo.removeGroupParticipant(conversationId, targetUserId);
            return { conversationId, removedUserId: targetUserId };
        },

        async updateGroupMemberRole(
            conversationId: string,
            actorUserId: string,
            targetUserId: string,
            role: 'admin' | 'member'
        ) {
            await assertGroupAdmin(conversationId, actorUserId);
            const targetRole = await chatsRepo.getParticipantRole(conversationId, targetUserId);
            if (!targetRole) {
                throw new NotFoundError('Target user is not a member of this group', 'NOT_CHAT_MEMBER');
            }
            if (targetRole === 'owner') {
                throw new ForbiddenError('Group owner role cannot be modified', 'CANNOT_MODIFY_OWNER');
            }
            await chatsRepo.updateParticipantRole(conversationId, targetUserId, role);
            return { conversationId, userId: targetUserId, role };
        },

        async leaveGroup(conversationId: string, userId: string) {
            const conv = await chatsRepo.findConversationById(conversationId);
            if (!conv) {
                throw new NotFoundError('Conversation not found', 'CHAT_NOT_FOUND');
            }
            if (conv.type !== 'group') {
                throw new BadRequestError('Only group conversations can be exited', 'NOT_A_GROUP');
            }
            await assertMember(conversationId, userId);
            await chatsRepo.removeGroupParticipant(conversationId, userId);
            return { conversationId, left: true };
        },

        async searchMessages(conversationId: string, userId: string, query: string, limit = 30, type?: string) {
            await assertMember(conversationId, userId);
            const messages = await chatsRepo.searchMessages(conversationId, userId, query, limit, type);
            return { messages };
        },

        async searchGlobalMessages(userId: string, query: string, limit = 25, type?: string) {
            const messages = await chatsRepo.searchGlobalMessages(userId, query, limit, type);
            return { messages };
        },

        async pinMessage(conversationId: string, messageId: string, userId: string, pinned: boolean) {
            await assertMember(conversationId, userId);
            return chatsRepo.setMessagePinned(conversationId, messageId, userId, pinned);
        },

        async listPinnedMessages(conversationId: string, userId: string) {
            await assertMember(conversationId, userId);
            const messages = await chatsRepo.listPinnedMessages(conversationId, userId);
            return { messages };
        },

        async starMessage(conversationId: string, messageId: string, userId: string) {
            await assertMember(conversationId, userId);
            return chatsRepo.starMessage(userId, conversationId, messageId);
        },

        async unstarMessage(conversationId: string, messageId: string, userId: string) {
            await assertMember(conversationId, userId);
            return chatsRepo.unstarMessage(userId, messageId);
        },

        async listStarredMessages(userId: string, conversationId?: string) {
            if (conversationId) await assertMember(conversationId, userId);
            const messages = await chatsRepo.listStarredMessages(userId, conversationId);
            return { messages };
        },

        async setDisappearingTtl(conversationId: string, userId: string, ttlSeconds: number) {
            const allowed = new Set([0, 86400, 604800, 2592000]);
            if (!allowed.has(ttlSeconds)) {
                throw new BadRequestError('Unsupported disappearing messages duration', 'INVALID_TTL');
            }
            const conv = await chatsRepo.findConversationById(conversationId);
            if (!conv) {
                throw new NotFoundError('Conversation not found', 'CHAT_NOT_FOUND');
            }
            const role = await assertMember(conversationId, userId);
            if (conv.type === 'group' && role !== 'admin' && role !== 'owner') {
                throw new ForbiddenError('Only group admins or owners can change disappearing messages', 'GROUP_ADMIN_REQUIRED');
            }

            const result = await chatsRepo.setDisappearingTtl(conversationId, ttlSeconds);
            if (result.supported) {
                const label =
                    ttlSeconds === 0
                        ? 'turned off disappearing messages'
                        : ttlSeconds === 86400
                        ? 'set disappearing messages to 24 hours'
                        : ttlSeconds === 604800
                        ? 'set disappearing messages to 7 days'
                        : 'set disappearing messages to 30 days';
                await chatsRepo.createMessage({
                    conversationId,
                    senderId: userId,
                    content: `You ${label}.`,
                    messageType: 'system',
                });
            }
            return result;
        },

        async createPoll(
            conversationId: string,
            userId: string,
            input: { question: string; options: string[]; allowMultiple?: boolean }
        ) {
            await assertMember(conversationId, userId);
            const question = input.question.trim();
            const cleanOptions = Array.from(new Set(input.options.map((o) => o.trim()).filter(Boolean)));
            if (!question) {
                throw new BadRequestError('Poll question is required', 'INVALID_POLL');
            }
            if (cleanOptions.length < 2 || cleanOptions.length > 6) {
                throw new BadRequestError('Polls must have between 2 and 6 unique options', 'INVALID_POLL_OPTIONS');
            }
            return chatsRepo.createPoll({
                conversationId,
                createdBy: userId,
                question,
                options: cleanOptions,
                allowMultiple: Boolean(input.allowMultiple),
            });
        },

        async listPolls(conversationId: string, userId: string) {
            await assertMember(conversationId, userId);
            const polls = await chatsRepo.listPolls(conversationId, userId);
            return { polls };
        },

        async votePoll(conversationId: string, pollId: string, userId: string, optionId: string) {
            await assertMember(conversationId, userId);
            const pollRow = await chatsRepo.findPollById(conversationId, pollId);
            if (!pollRow) {
                throw new NotFoundError('Poll not found', 'POLL_NOT_FOUND');
            }
            if (pollRow.is_closed) {
                throw new BadRequestError('This poll is closed', 'POLL_CLOSED');
            }
            const rawOptions = Array.isArray(pollRow.options) ? (pollRow.options as Array<{ id: string }>) : [];
            if (!rawOptions.some((o) => o.id === optionId)) {
                throw new BadRequestError('Invalid poll option', 'INVALID_OPTION');
            }
            const poll = await chatsRepo.togglePollVote(pollRow, userId, optionId);
            return { poll };
        },

        async closePoll(conversationId: string, pollId: string, userId: string) {
            const role = await assertMember(conversationId, userId);
            const pollRow = await chatsRepo.findPollById(conversationId, pollId);
            if (!pollRow) {
                throw new NotFoundError('Poll not found', 'POLL_NOT_FOUND');
            }
            const isCreator = String(pollRow.created_by) === userId;
            if (!isCreator && role !== 'admin' && role !== 'owner') {
                throw new ForbiddenError('Only the poll creator or a group admin can close this poll', 'POLL_CLOSE_FORBIDDEN');
            }
            const poll = await chatsRepo.closePoll(pollRow, userId);
            return { poll };
        },

        async setGroupAiEnabled(conversationId: string, userId: string, enabled: boolean) {
            await assertGroupAdmin(conversationId, userId);
            const result = await chatsRepo.setGroupAiEnabled(conversationId, enabled);
            if (result.supported) {
                await chatsRepo.createMessage({
                    conversationId,
                    senderId: userId,
                    content: enabled
                        ? 'Gossip AI was enabled for this group. Members can explicitly invoke @Gossip AI.'
                        : 'Gossip AI was disabled for this group.',
                    messageType: 'system',
                });
            }
            return result;
        },

        async handleGroupAiMention(
            conversationId: string,
            userId: string,
            input: { prompt: string; provider?: AiProviderPreference; postToGroup?: boolean }
        ) {
            const conv = await chatsRepo.findConversationById(conversationId);
            if (!conv) {
                throw new NotFoundError('Conversation not found', 'CHAT_NOT_FOUND');
            }
            await assertMember(conversationId, userId);
            if (conv.type !== 'group') {
                throw new BadRequestError('@Gossip AI mentions are only supported in group chats', 'NOT_A_GROUP');
            }
            if (!conv.aiEnabled) {
                throw new ForbiddenError('Gossip AI is not enabled in this group', 'GROUP_AI_DISABLED');
            }
            if (!aiService) {
                throw new ServiceUnavailableError('AI service is unavailable', 'AI_UNCONFIGURED');
            }

            const trimmedPrompt = input.prompt.trim();
            if (!trimmedPrompt) {
                throw new BadRequestError('Mention prompt cannot be empty', 'EMPTY_PROMPT');
            }

            const { messages } = await chatsRepo.listMessages(conversationId, { limit: 20, viewerUserId: userId });
            const contextMessages = messages
                .filter((m) => !m.isSoftDeleted && m.type !== 'system' && m.text)
                .map((m) => ({
                    senderName: m.senderName || 'Participant',
                    senderId: m.senderId,
                    text: m.text,
                }));

            const res = await aiService.assist({
                mode: 'explain',
                text: trimmedPrompt,
                messages: contextMessages,
                userId,
                provider: input.provider,
                isGroupContext: true,
            });

            let postedMessage: MessageItem | null = null;
            if (input.postToGroup) {
                const created = await chatsRepo.createMessage({
                    conversationId,
                    senderId: userId,
                    content: `[Gossip AI] ${res.result}`,
                    messageType: 'text',
                });
                postedMessage = created.message;
            }

            return {
                reply: res.result,
                provider: res.provider,
                model: res.model,
                fallbackUsed: res.fallbackUsed,
                postedMessage,
            };
        },

        async reapExpiredMessages() {
            return chatsRepo.reapExpiredMessages();
        },

        async reportMessage(
            conversationId: string,
            userId: string,
            input: { reportedUserId: string; messageId?: string | null; reason: string; category?: string }
        ) {
            await assertMember(conversationId, userId);
            if (!input.reason?.trim()) {
                throw new BadRequestError('Report reason is required', 'EMPTY_REASON');
            }
            return chatsRepo.createMessageReport({
                reporterId: userId,
                reportedUserId: input.reportedUserId,
                conversationId,
                messageId: input.messageId,
                reason: input.reason,
                category: input.category,
            });
        },
    };
}

export type ChatService = ReturnType<typeof createChatService>;

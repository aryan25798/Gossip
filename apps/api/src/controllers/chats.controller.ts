import type { FastifyReply, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { sendSuccess } from '../plugins/errorHandler.js';
import type { ChatService } from '../services/chat.service.js';

const DirectChatSchema = z.object({
    targetUserId: z.string().uuid(),
});

const CreateGroupSchema = z.object({
    title: z.string().trim().min(1).max(100),
    description: z.string().trim().max(500).optional(),
    avatarUrl: z.string().url().nullable().optional(),
    memberIds: z.array(z.string().uuid()).max(250).optional().default([]),
});

const ChatParamsSchema = z.object({
    chatId: z.string().uuid(),
});

const MessageParamsSchema = z.object({
    chatId: z.string().uuid(),
    messageId: z.string().uuid(),
});

const MemberParamsSchema = z.object({
    chatId: z.string().uuid(),
    memberId: z.string().uuid(),
});

const MessagesQuerySchema = z.object({
    limit: z.coerce.number().int().min(1).max(100).optional().default(30),
    cursor: z.string().optional(),
});

const ReplyToSchema = z
    .object({
        id: z.string().uuid().nullable().optional(),
        senderId: z.string().uuid(),
        senderName: z.string().max(120).optional(),
        text: z.string().max(1000).optional(),
        type: z.string().max(40).optional(),
        isStatusReply: z.boolean().optional(),
    })
    .nullable()
    .optional();

const SendMessageSchema = z.object({
    clientMessageId: z.string().max(120).optional(),
    content: z.string().max(8000).nullable().optional(),
    messageType: z.enum(['text', 'image', 'video', 'audio', 'document', 'file', 'system']).optional().default('text'),
    mediaUrl: z.string().url().max(2000).nullable().optional(),
    fileName: z.string().max(255).nullable().optional(),
    fileSize: z.number().int().nonnegative().nullable().optional(),
    mimeType: z.string().max(120).nullable().optional(),
    replyTo: ReplyToSchema,
    replyToId: z.string().uuid().nullable().optional(),
});

const EditMessageSchema = z.object({
    content: z.string().trim().min(1).max(8000),
});

const DeleteMessageQuerySchema = z.object({
    mode: z.enum(['everyone', 'me']).optional().default('everyone'),
});

const ReactionSchema = z.object({
    emoji: z.string().trim().min(1).max(16),
});

const ForwardMessageSchema = z.object({
    messageId: z.string().uuid(),
    targetChatId: z.string().uuid(),
});

const BooleanToggleSchema = z.object({
    enabled: z.boolean(),
});

const AddMembersSchema = z.object({
    memberIds: z.array(z.string().uuid()).min(1).max(100),
});

const UpdateMemberRoleSchema = z.object({
    role: z.enum(['admin', 'member']),
});

const SearchQuerySchema = z.object({
    q: z.string().max(200).optional().default(''),
    limit: z.coerce.number().int().min(1).max(50).optional().default(30),
    type: z.enum(['all', 'text', 'image', 'video', 'audio', 'file', 'document', 'poll']).optional().default('all'),
});

const PollParamSchema = z.object({
    chatId: z.string().uuid(),
    pollId: z.string().uuid(),
});

const DisappearingSchema = z.object({
    ttlSeconds: z.union([z.literal(0), z.literal(86400), z.literal(604800), z.literal(2592000)]),
});

const GroupAiMentionSchema = z.object({
    prompt: z.string().trim().min(1).max(2000),
    provider: z.enum(['auto', 'openai', 'gemini']).optional(),
    postToGroup: z.boolean().optional().default(false),
});

const CreatePollSchema = z.object({
    question: z.string().trim().min(1).max(240),
    options: z.array(z.string().trim().min(1).max(100)).min(2).max(6),
    allowMultiple: z.boolean().optional().default(false),
});

const VotePollSchema = z.object({
    optionId: z.string().trim().min(1).max(40),
});

const PinMessageSchema = z.object({
    pinned: z.boolean(),
});

const ReportMessageSchema = z.object({
    reportedUserId: z.string().uuid(),
    messageId: z.string().uuid().nullable().optional(),
    reason: z.string().trim().min(2).max(1000),
    category: z.string().max(40).optional().default('inappropriate'),
});

const ListChatsQuerySchema = z.object({
    archived: z.coerce.boolean().optional().default(false),
});

export function createChatsController(chatService: ChatService) {
    return {
        async listChats(request: FastifyRequest, reply: FastifyReply) {
            const { archived } = ListChatsQuerySchema.parse(request.query || {});
            const conversations = await chatService.listUserChats(request.user!.id, { includeArchived: archived });
            return sendSuccess(reply, { conversations });
        },

        async openDirect(request: FastifyRequest, reply: FastifyReply) {
            const { targetUserId } = DirectChatSchema.parse(request.body);
            const result = await chatService.openDirectChat(request.user!.id, targetUserId);
            return sendSuccess(reply, result, result.created ? 201 : 200);
        },

        async createGroup(request: FastifyRequest, reply: FastifyReply) {
            const body = CreateGroupSchema.parse(request.body);
            const result = await chatService.createGroup(request.user!.id, body);
            return sendSuccess(reply, result, 201);
        },

        async listMessages(request: FastifyRequest, reply: FastifyReply) {
            const { chatId } = ChatParamsSchema.parse(request.params);
            const { limit, cursor } = MessagesQuerySchema.parse(request.query);
            const result = await chatService.getMessages(chatId, request.user!.id, { limit, cursor });
            return sendSuccess(reply, result);
        },

        async sendMessage(request: FastifyRequest, reply: FastifyReply) {
            const { chatId } = ChatParamsSchema.parse(request.params);
            const body = SendMessageSchema.parse(request.body);
            const { message, deduplicated } = await chatService.sendMessage({
                conversationId: chatId,
                userId: request.user!.id,
                ...body,
            });
            return sendSuccess(reply, { message, deduplicated }, deduplicated ? 200 : 201);
        },

        async editMessage(request: FastifyRequest, reply: FastifyReply) {
            const { chatId, messageId } = MessageParamsSchema.parse(request.params);
            const { content } = EditMessageSchema.parse(request.body);
            const { message } = await chatService.editMessage(chatId, messageId, request.user!.id, content);
            return sendSuccess(reply, { message });
        },

        async deleteMessage(request: FastifyRequest, reply: FastifyReply) {
            const { chatId, messageId } = MessageParamsSchema.parse(request.params);
            const { mode } = DeleteMessageQuerySchema.parse(request.query);
            const { message } = await chatService.deleteMessage(chatId, messageId, request.user!.id, mode);
            return sendSuccess(reply, { message, mode });
        },

        async toggleReaction(request: FastifyRequest, reply: FastifyReply) {
            const { chatId, messageId } = MessageParamsSchema.parse(request.params);
            const { emoji } = ReactionSchema.parse(request.body);
            const res = await chatService.toggleReaction(chatId, messageId, request.user!.id, emoji);
            return sendSuccess(reply, { messageId: res.messageId, reactions: res.reactions });
        },

        async forwardMessage(request: FastifyRequest, reply: FastifyReply) {
            const { chatId } = ChatParamsSchema.parse(request.params);
            const { messageId, targetChatId } = ForwardMessageSchema.parse(request.body);
            const { message } = await chatService.forwardMessage(chatId, messageId, targetChatId, request.user!.id);
            return sendSuccess(reply, { message }, 201);
        },

        async markDelivered(request: FastifyRequest, reply: FastifyReply) {
            const { chatId } = ChatParamsSchema.parse(request.params);
            const res = await chatService.markDelivered(chatId, request.user!.id);
            return sendSuccess(reply, res);
        },

        async markRead(request: FastifyRequest, reply: FastifyReply) {
            const { chatId } = ChatParamsSchema.parse(request.params);
            const res = await chatService.markRead(chatId, request.user!.id);
            return sendSuccess(reply, res);
        },

        async setPin(request: FastifyRequest, reply: FastifyReply) {
            const { chatId } = ChatParamsSchema.parse(request.params);
            const { enabled } = BooleanToggleSchema.parse(request.body);
            const res = await chatService.togglePin(chatId, request.user!.id, enabled);
            return sendSuccess(reply, res);
        },

        async setMute(request: FastifyRequest, reply: FastifyReply) {
            const { chatId } = ChatParamsSchema.parse(request.params);
            const { enabled } = BooleanToggleSchema.parse(request.body);
            const res = await chatService.toggleMute(chatId, request.user!.id, enabled);
            return sendSuccess(reply, res);
        },

        async setArchive(request: FastifyRequest, reply: FastifyReply) {
            const { chatId } = ChatParamsSchema.parse(request.params);
            const { enabled } = BooleanToggleSchema.parse(request.body);
            const res = await chatService.archiveChat(chatId, request.user!.id, enabled);
            return sendSuccess(reply, res);
        },

        async clearHistory(request: FastifyRequest, reply: FastifyReply) {
            const { chatId } = ChatParamsSchema.parse(request.params);
            const res = await chatService.clearHistory(chatId, request.user!.id);
            return sendSuccess(reply, res);
        },

        async addGroupMembers(request: FastifyRequest, reply: FastifyReply) {
            const { chatId } = ChatParamsSchema.parse(request.params);
            const { memberIds } = AddMembersSchema.parse(request.body);
            const res = await chatService.addGroupMembers(chatId, request.user!.id, memberIds);
            return sendSuccess(reply, res, 201);
        },

        async removeGroupMember(request: FastifyRequest, reply: FastifyReply) {
            const { chatId, memberId } = MemberParamsSchema.parse(request.params);
            const res = await chatService.removeGroupMember(chatId, request.user!.id, memberId);
            return sendSuccess(reply, res);
        },

        async updateGroupMemberRole(request: FastifyRequest, reply: FastifyReply) {
            const { chatId, memberId } = MemberParamsSchema.parse(request.params);
            const { role } = UpdateMemberRoleSchema.parse(request.body);
            const res = await chatService.updateGroupMemberRole(chatId, request.user!.id, memberId, role);
            return sendSuccess(reply, res);
        },

        async leaveGroup(request: FastifyRequest, reply: FastifyReply) {
            const { chatId } = ChatParamsSchema.parse(request.params);
            const res = await chatService.leaveGroup(chatId, request.user!.id);
            return sendSuccess(reply, res);
        },

        async searchConversationMessages(request: FastifyRequest, reply: FastifyReply) {
            const { chatId } = ChatParamsSchema.parse(request.params);
            const { q, limit, type } = SearchQuerySchema.parse(request.query);
            const res = await chatService.searchMessages(chatId, request.user!.id, q, limit, type);
            return sendSuccess(reply, res);
        },

        async searchGlobalMessages(request: FastifyRequest, reply: FastifyReply) {
            const { q, limit, type } = SearchQuerySchema.parse(request.query);
            const res = await chatService.searchGlobalMessages(request.user!.id, q, limit, type);
            return sendSuccess(reply, res);
        },

        async setDisappearing(request: FastifyRequest, reply: FastifyReply) {
            const { chatId } = ChatParamsSchema.parse(request.params);
            const { ttlSeconds } = DisappearingSchema.parse(request.body);
            const res = await chatService.setDisappearingTtl(chatId, request.user!.id, ttlSeconds);
            return sendSuccess(reply, res);
        },

        async setGroupAi(request: FastifyRequest, reply: FastifyReply) {
            const { chatId } = ChatParamsSchema.parse(request.params);
            const { enabled } = BooleanToggleSchema.parse(request.body);
            const res = await chatService.setGroupAiEnabled(chatId, request.user!.id, enabled);
            return sendSuccess(reply, res);
        },

        async aiMention(request: FastifyRequest, reply: FastifyReply) {
            const { chatId } = ChatParamsSchema.parse(request.params);
            const body = GroupAiMentionSchema.parse(request.body);
            const res = await chatService.handleGroupAiMention(chatId, request.user!.id, body);
            return sendSuccess(reply, res, body.postToGroup ? 201 : 200);
        },

        async listPolls(request: FastifyRequest, reply: FastifyReply) {
            const { chatId } = ChatParamsSchema.parse(request.params);
            const res = await chatService.listPolls(chatId, request.user!.id);
            return sendSuccess(reply, res);
        },

        async createPoll(request: FastifyRequest, reply: FastifyReply) {
            const { chatId } = ChatParamsSchema.parse(request.params);
            const body = CreatePollSchema.parse(request.body);
            const res = await chatService.createPoll(chatId, request.user!.id, body);
            return sendSuccess(reply, res, 201);
        },

        async votePoll(request: FastifyRequest, reply: FastifyReply) {
            const { chatId, pollId } = PollParamSchema.parse(request.params);
            const { optionId } = VotePollSchema.parse(request.body);
            const res = await chatService.votePoll(chatId, pollId, request.user!.id, optionId);
            return sendSuccess(reply, res);
        },

        async closePoll(request: FastifyRequest, reply: FastifyReply) {
            const { chatId, pollId } = PollParamSchema.parse(request.params);
            const res = await chatService.closePoll(chatId, pollId, request.user!.id);
            return sendSuccess(reply, res);
        },

        async pinMessage(request: FastifyRequest, reply: FastifyReply) {
            const { chatId, messageId } = MessageParamsSchema.parse(request.params);
            const { pinned } = PinMessageSchema.parse(request.body);
            const res = await chatService.pinMessage(chatId, messageId, request.user!.id, pinned);
            return sendSuccess(reply, res);
        },

        async listPinnedMessages(request: FastifyRequest, reply: FastifyReply) {
            const { chatId } = ChatParamsSchema.parse(request.params);
            const res = await chatService.listPinnedMessages(chatId, request.user!.id);
            return sendSuccess(reply, res);
        },

        async starMessage(request: FastifyRequest, reply: FastifyReply) {
            const { chatId, messageId } = MessageParamsSchema.parse(request.params);
            const res = await chatService.starMessage(chatId, messageId, request.user!.id);
            return sendSuccess(reply, res);
        },

        async unstarMessage(request: FastifyRequest, reply: FastifyReply) {
            const { chatId, messageId } = MessageParamsSchema.parse(request.params);
            const res = await chatService.unstarMessage(chatId, messageId, request.user!.id);
            return sendSuccess(reply, res);
        },

        async listStarredMessages(request: FastifyRequest, reply: FastifyReply) {
            const params = request.params as { chatId?: string } | undefined;
            const chatId = params?.chatId ? ChatParamsSchema.parse(params).chatId : undefined;
            const res = await chatService.listStarredMessages(request.user!.id, chatId);
            return sendSuccess(reply, res);
        },

        async reportMessage(request: FastifyRequest, reply: FastifyReply) {
            const { chatId } = ChatParamsSchema.parse(request.params);
            const body = ReportMessageSchema.parse(request.body);
            const res = await chatService.reportMessage(chatId, request.user!.id, body);
            return sendSuccess(reply, res, 201);
        },
    };
}

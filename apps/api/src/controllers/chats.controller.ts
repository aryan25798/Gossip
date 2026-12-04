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

const MessagesQuerySchema = z.object({
    limit: z.coerce.number().int().min(1).max(100).optional().default(30),
    cursor: z.string().optional(),
});

const SendMessageSchema = z.object({
    clientMessageId: z.string().max(120).optional(),
    content: z.string().max(8000).nullable().optional(),
    messageType: z.enum(['text', 'image', 'video', 'audio', 'document', 'file', 'system']).optional().default('text'),
    mediaUrl: z.string().url().max(2000).nullable().optional(),
    fileName: z.string().max(255).nullable().optional(),
    fileSize: z.number().int().nonnegative().nullable().optional(),
    mimeType: z.string().max(120).nullable().optional(),
});

const BooleanToggleSchema = z.object({
    enabled: z.boolean(),
});

export function createChatsController(chatService: ChatService) {
    return {
        async listChats(request: FastifyRequest, reply: FastifyReply) {
            const conversations = await chatService.listUserChats(request.user!.id);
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
            const { message } = await chatService.sendMessage({
                conversationId: chatId,
                userId: request.user!.id,
                ...body,
            });
            return sendSuccess(reply, { message }, 201);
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
    };
}

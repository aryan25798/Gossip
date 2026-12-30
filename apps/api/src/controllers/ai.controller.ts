import type { FastifyReply, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { ForbiddenError, sendSuccess } from '../plugins/errorHandler.js';
import type { AiService } from '../services/ai.service.js';
import type { ChatsRepository } from '../repositories/chats.repo.js';

const AiMessageSchema = z.object({
    senderName: z.string().max(120).optional(),
    senderId: z.string().max(120).optional(),
    text: z.string().trim().min(1).max(2000),
});

const SummarizeSchema = z.object({
    conversationId: z.string().uuid().optional(),
    messages: z.array(AiMessageSchema).min(1).max(100).optional(),
});

const SmartRepliesSchema = z.object({
    conversationId: z.string().uuid().optional(),
    messages: z.array(AiMessageSchema).max(20).optional(),
});

const ChatPromptSchema = z.object({
    prompt: z.string().trim().min(1).max(4000),
    history: z.array(AiMessageSchema).max(30).optional().default([]),
});

const AssistSchema = z.object({
    mode: z.enum(['rewrite', 'tone', 'translate', 'explain', 'action_items', 'draft_reply']),
    text: z.string().max(4000).optional(),
    tone: z.string().max(40).optional(),
    targetLanguage: z.string().max(40).optional(),
    conversationId: z.string().uuid().optional(),
    messages: z.array(AiMessageSchema).max(50).optional(),
});

const TranscribeSchema = z.object({
    audioUrl: z.string().url().max(2000),
    conversationId: z.string().uuid().optional(),
});

export function createAiController(
    aiService: AiService,
    chatsRepo?: ChatsRepository,
    options: { supabaseUrl?: string } = {}
) {
    async function resolveMessages(
        userId: string,
        conversationId?: string,
        supplied?: Array<{ senderName?: string; senderId?: string; text: string }>,
        limit = 40
    ) {
        if (conversationId && chatsRepo) {
            const role = await chatsRepo.getParticipantRole(conversationId, userId);
            if (!role) {
                throw new ForbiddenError('You are not a member of this conversation', 'NOT_A_MEMBER');
            }
            if (!supplied || supplied.length === 0) {
                const { messages } = await chatsRepo.listMessages(conversationId, { limit, viewerUserId: userId });
                return messages
                    .filter((m) => !m.isSoftDeleted && m.text)
                    .map((m) => ({
                        senderName: m.senderName || 'Participant',
                        senderId: m.senderId,
                        text: m.text,
                    }));
            }
        }
        return supplied || [];
    }

    return {
        async status(_request: FastifyRequest, reply: FastifyReply) {
            return sendSuccess(reply, aiService.getStatus());
        },

        async summarize(request: FastifyRequest, reply: FastifyReply) {
            const body = SummarizeSchema.parse(request.body);
            const messages = await resolveMessages(request.user!.id, body.conversationId, body.messages, 50);
            const result = await aiService.summarizeChat(messages);
            return sendSuccess(reply, result);
        },

        async smartReplies(request: FastifyRequest, reply: FastifyReply) {
            const body = SmartRepliesSchema.parse(request.body);
            const messages = await resolveMessages(request.user!.id, body.conversationId, body.messages, 10);
            const result = await aiService.getSmartReplies(messages);
            return sendSuccess(reply, result);
        },

        async chat(request: FastifyRequest, reply: FastifyReply) {
            const body = ChatPromptSchema.parse(request.body);
            const result = await aiService.chat(body.prompt, body.history);
            return sendSuccess(reply, result);
        },

        async assist(request: FastifyRequest, reply: FastifyReply) {
            const body = AssistSchema.parse(request.body);
            const messages = body.conversationId
                ? await resolveMessages(request.user!.id, body.conversationId, body.messages, 30)
                : body.messages;
            const result = await aiService.assist({
                mode: body.mode,
                text: body.text,
                tone: body.tone,
                targetLanguage: body.targetLanguage,
                messages,
            });
            return sendSuccess(reply, result);
        },

        async transcribe(request: FastifyRequest, reply: FastifyReply) {
            const body = TranscribeSchema.parse(request.body);
            if (body.conversationId && chatsRepo) {
                const role = await chatsRepo.getParticipantRole(body.conversationId, request.user!.id);
                if (!role) {
                    throw new ForbiddenError('You are not a member of this conversation', 'NOT_A_MEMBER');
                }
            }
            let allowedHost: string | undefined;
            if (options.supabaseUrl) {
                try {
                    allowedHost = new URL(options.supabaseUrl).host;
                } catch {
                    allowedHost = undefined;
                }
            }
            const result = await aiService.transcribeAudio({
                audioUrl: body.audioUrl,
                allowedHost,
            });
            return sendSuccess(reply, result);
        },
    };
}

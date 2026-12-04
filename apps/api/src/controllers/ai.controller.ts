import type { FastifyReply, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { sendSuccess } from '../plugins/errorHandler.js';
import type { AiService } from '../services/ai.service.js';

const AiMessageSchema = z.object({
    senderName: z.string().max(120).optional(),
    senderId: z.string().max(120).optional(),
    text: z.string().trim().min(1).max(2000),
});

const SummarizeSchema = z.object({
    messages: z.array(AiMessageSchema).min(1).max(100),
});

const SmartRepliesSchema = z.object({
    messages: z.array(AiMessageSchema).max(20),
});

const ChatPromptSchema = z.object({
    prompt: z.string().trim().min(1).max(4000),
    history: z.array(AiMessageSchema).max(30).optional().default([]),
});

export function createAiController(aiService: AiService) {
    return {
        async status(_request: FastifyRequest, reply: FastifyReply) {
            return sendSuccess(reply, aiService.getStatus());
        },

        async summarize(request: FastifyRequest, reply: FastifyReply) {
            const body = SummarizeSchema.parse(request.body);
            const result = await aiService.summarizeChat(body.messages);
            return sendSuccess(reply, result);
        },

        async smartReplies(request: FastifyRequest, reply: FastifyReply) {
            const body = SmartRepliesSchema.parse(request.body);
            const result = await aiService.getSmartReplies(body.messages);
            return sendSuccess(reply, result);
        },

        async chat(request: FastifyRequest, reply: FastifyReply) {
            const body = ChatPromptSchema.parse(request.body);
            const result = await aiService.chat(body.prompt, body.history);
            return sendSuccess(reply, result);
        },
    };
}

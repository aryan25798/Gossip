import type { FastifyReply, FastifyRequest } from 'fastify';
import { v4 as uuidv4 } from 'uuid';
import { z } from 'zod';
import { ForbiddenError, sendSuccess } from '../plugins/errorHandler.js';
import type { AiService } from '../services/ai.service.js';
import type { ChatsRepository } from '../repositories/chats.repo.js';

const ProviderPrefSchema = z.enum(['auto', 'openai', 'gemini']).optional();
const ProviderParamSchema = z.object({ provider: z.enum(['openai', 'gemini']) });
const ConvParamSchema = z.object({ id: z.string().uuid() });
const MsgParamSchema = z.object({ messageId: z.string().uuid() });

const AiMessageSchema = z.object({
    senderName: z.string().max(120).optional(),
    senderId: z.string().max(120).optional(),
    text: z.string().trim().min(1).max(2000),
});

const SummarizeSchema = z.object({
    conversationId: z.string().uuid().optional(),
    messages: z.array(AiMessageSchema).min(1).max(100).optional(),
    provider: ProviderPrefSchema,
    model: z.string().max(80).optional(),
});

const SmartRepliesSchema = z.object({
    conversationId: z.string().uuid().optional(),
    messages: z.array(AiMessageSchema).max(20).optional(),
    provider: ProviderPrefSchema,
    model: z.string().max(80).optional(),
});

const ChatPromptSchema = z.object({
    prompt: z.string().trim().min(1).max(4000),
    history: z.array(AiMessageSchema).max(30).optional().default([]),
    provider: ProviderPrefSchema,
    model: z.string().max(80).optional(),
});

const AssistSchema = z.object({
    mode: z.enum(['rewrite', 'tone', 'translate', 'explain', 'action_items', 'draft_reply']),
    text: z.string().max(4000).optional(),
    tone: z.string().max(40).optional(),
    targetLanguage: z.string().max(40).optional(),
    conversationId: z.string().uuid().optional(),
    messages: z.array(AiMessageSchema).max(50).optional(),
    provider: ProviderPrefSchema,
    model: z.string().max(80).optional(),
});

const TranscribeSchema = z.object({
    audioUrl: z.string().url().max(2000),
    conversationId: z.string().uuid().optional(),
    provider: ProviderPrefSchema,
});

const ImageGenSchema = z.object({
    prompt: z.string().trim().min(2).max(1000),
    provider: ProviderPrefSchema,
});

const VisionSchema = z.object({
    imageUrl: z.string().url().max(2000),
    prompt: z.string().max(1000).optional(),
    conversationId: z.string().uuid().optional(),
    provider: ProviderPrefSchema,
    model: z.string().max(80).optional(),
});

const CreateConvSchema = z.object({
    title: z.string().trim().min(1).max(120).optional(),
    preferredProvider: ProviderPrefSchema,
    preferredModel: z.string().max(80).nullable().optional(),
});

const FeedbackSchema = z.object({
    feedback: z.enum(['up', 'down']).nullable(),
});

const SaveCredentialSchema = z.object({
    apiKey: z.string().trim().min(10).max(300),
    isEnabled: z.boolean().optional().default(true),
});

const TestCredentialSchema = z.object({
    apiKey: z.string().trim().max(300).optional(),
    model: z.string().max(80).optional(),
});

const UpsertMemorySchema = z.object({
    key: z.string().trim().min(1).max(60),
    value: z.string().trim().min(1).max(400),
    enabled: z.boolean().optional().default(true),
});

function writeSseEvent(reply: FastifyReply, event: Record<string, unknown>) {
    reply.raw.write(`data: ${JSON.stringify(event)}\n\n`);
}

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
        async status(request: FastifyRequest, reply: FastifyReply) {
            return sendSuccess(reply, await aiService.getStatus(request.user?.id));
        },

        async summarize(request: FastifyRequest, reply: FastifyReply) {
            const body = SummarizeSchema.parse(request.body);
            const messages = await resolveMessages(request.user!.id, body.conversationId, body.messages, 50);
            const result = await aiService.summarizeChat(messages, {
                userId: request.user!.id,
                provider: body.provider,
                model: body.model,
            });
            return sendSuccess(reply, result);
        },

        async smartReplies(request: FastifyRequest, reply: FastifyReply) {
            const body = SmartRepliesSchema.parse(request.body);
            const messages = await resolveMessages(request.user!.id, body.conversationId, body.messages, 10);
            const result = await aiService.getSmartReplies(messages, {
                userId: request.user!.id,
                provider: body.provider,
                model: body.model,
            });
            return sendSuccess(reply, result);
        },

        async chat(request: FastifyRequest, reply: FastifyReply) {
            const body = ChatPromptSchema.parse(request.body);
            const result = await aiService.chat(body.prompt, body.history, {
                userId: request.user!.id,
                provider: body.provider,
                model: body.model,
            });
            return sendSuccess(reply, result);
        },

        async streamChat(request: FastifyRequest, reply: FastifyReply) {
            const body = ChatPromptSchema.parse(request.body);
            const requestId = uuidv4();
            const abort = new AbortController();
            request.raw.on('close', () => abort.abort());

            reply.raw.writeHead(200, {
                'Content-Type': 'text/event-stream; charset=utf-8',
                'Cache-Control': 'no-cache, no-transform',
                Connection: 'keep-alive',
                ...(request.headers.origin ? { 'Access-Control-Allow-Origin': String(request.headers.origin) } : {}),
            });

            writeSseEvent(reply, {
                type: 'request_started',
                requestId,
                provider: body.provider && body.provider !== 'auto' ? body.provider : 'openai',
                model: body.model || '',
            });

            try {
                const res = await aiService.streamChat(
                    {
                        userId: request.user!.id,
                        prompt: body.prompt,
                        history: body.history,
                        provider: body.provider,
                        model: body.model,
                        signal: abort.signal,
                    },
                    (ev) => {
                        if (!abort.signal.aborted) writeSseEvent(reply, ev);
                    }
                );
                if (!abort.signal.aborted) {
                    writeSseEvent(reply, {
                        type: 'completed',
                        content: res.text,
                        provider: res.provider,
                        model: res.model,
                        fallbackUsed: res.fallbackUsed,
                    });
                }
            } catch (err) {
                if (abort.signal.aborted) {
                    writeSseEvent(reply, { type: 'cancelled' });
                } else {
                    const code = (err as { code?: string })?.code || 'AI_UPSTREAM_ERROR';
                    const message = err instanceof Error ? err.message : 'Streaming failed.';
                    writeSseEvent(reply, { type: 'failed', code, message });
                }
            } finally {
                reply.raw.end();
            }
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
                userId: request.user!.id,
                provider: body.provider,
                model: body.model,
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
                userId: request.user!.id,
                provider: body.provider,
            });
            return sendSuccess(reply, result);
        },

        async generateImage(request: FastifyRequest, reply: FastifyReply) {
            const body = ImageGenSchema.parse(request.body);
            const result = await aiService.generateImage({
                prompt: body.prompt,
                userId: request.user!.id,
                provider: body.provider,
            });
            return sendSuccess(reply, result);
        },

        async vision(request: FastifyRequest, reply: FastifyReply) {
            const body = VisionSchema.parse(request.body);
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
            const result = await aiService.analyzeImage({
                imageUrl: body.imageUrl,
                prompt: body.prompt,
                allowedHost,
                userId: request.user!.id,
                provider: body.provider,
                model: body.model,
            });
            return sendSuccess(reply, result);
        },

        // --- Persistent AI Conversations ---
        async listConversations(request: FastifyRequest, reply: FastifyReply) {
            const conversations = await aiService.listConversations(request.user!.id);
            return sendSuccess(reply, { conversations });
        },

        async createConversation(request: FastifyRequest, reply: FastifyReply) {
            const body = CreateConvSchema.parse(request.body || {});
            const conversation = await aiService.createConversation(request.user!.id, body);
            return sendSuccess(reply, { conversation }, 201);
        },

        async getConversation(request: FastifyRequest, reply: FastifyReply) {
            const { id } = ConvParamSchema.parse(request.params);
            const messages = await aiService.getConversationMessages(request.user!.id, id);
            return sendSuccess(reply, { id, messages });
        },

        async deleteConversation(request: FastifyRequest, reply: FastifyReply) {
            const { id } = ConvParamSchema.parse(request.params);
            await aiService.deleteConversation(request.user!.id, id);
            return sendSuccess(reply, { deleted: true, id });
        },

        async streamConversationMessage(request: FastifyRequest, reply: FastifyReply) {
            const { id } = ConvParamSchema.parse(request.params);
            const body = ChatPromptSchema.parse(request.body);
            const requestId = uuidv4();
            const abort = new AbortController();
            request.raw.on('close', () => abort.abort());

            reply.raw.writeHead(200, {
                'Content-Type': 'text/event-stream; charset=utf-8',
                'Cache-Control': 'no-cache, no-transform',
                Connection: 'keep-alive',
                ...(request.headers.origin ? { 'Access-Control-Allow-Origin': String(request.headers.origin) } : {}),
            });

            writeSseEvent(reply, {
                type: 'request_started',
                requestId,
                provider: body.provider && body.provider !== 'auto' ? body.provider : 'openai',
                model: body.model || '',
            });

            try {
                const existing = await aiService.getConversationMessages(request.user!.id, id);
                const history = existing
                    .filter((m) => m.role === 'user' || m.role === 'assistant')
                    .slice(-16)
                    .map((m) => ({
                        senderName: m.role === 'assistant' ? 'Gossip AI' : 'User',
                        text: m.content,
                    }));

                await aiService.appendMessage({
                    conversationId: id,
                    userId: request.user!.id,
                    role: 'user',
                    content: body.prompt,
                });

                const res = await aiService.streamChat(
                    {
                        userId: request.user!.id,
                        prompt: body.prompt,
                        history: history.length ? history : body.history,
                        provider: body.provider,
                        model: body.model,
                        signal: abort.signal,
                    },
                    (ev) => {
                        if (!abort.signal.aborted) writeSseEvent(reply, ev);
                    }
                );

                const saved = await aiService.appendMessage({
                    conversationId: id,
                    userId: request.user!.id,
                    role: 'assistant',
                    content: res.text,
                    provider: res.provider,
                    model: res.model,
                    usage: res.usage ? { ...res.usage } : null,
                });

                if (!abort.signal.aborted) {
                    writeSseEvent(reply, {
                        type: 'completed',
                        content: res.text,
                        provider: res.provider,
                        model: res.model,
                        fallbackUsed: res.fallbackUsed,
                        messageId: saved?.id,
                    });
                }
            } catch (err) {
                if (abort.signal.aborted) {
                    writeSseEvent(reply, { type: 'cancelled' });
                } else {
                    const code = (err as { code?: string })?.code || 'AI_UPSTREAM_ERROR';
                    const message = err instanceof Error ? err.message : 'Streaming failed.';
                    writeSseEvent(reply, { type: 'failed', code, message });
                }
            } finally {
                reply.raw.end();
            }
        },

        async setFeedback(request: FastifyRequest, reply: FastifyReply) {
            const { messageId } = MsgParamSchema.parse(request.params);
            const { feedback } = FeedbackSchema.parse(request.body);
            await aiService.setMessageFeedback(request.user!.id, messageId, feedback);
            return sendSuccess(reply, { messageId, feedback });
        },

        // --- BYOK Credentials ---
        async listCredentials(request: FastifyRequest, reply: FastifyReply) {
            const credentials = await aiService.listUserCredentials(request.user!.id);
            return sendSuccess(reply, { credentials });
        },

        async saveCredential(request: FastifyRequest, reply: FastifyReply) {
            const { provider } = ProviderParamSchema.parse(request.params);
            const { apiKey, isEnabled } = SaveCredentialSchema.parse(request.body);
            const summary = await aiService.saveUserCredential(request.user!.id, provider, apiKey, isEnabled);
            return sendSuccess(reply, { credential: summary });
        },

        async deleteCredential(request: FastifyRequest, reply: FastifyReply) {
            const { provider } = ProviderParamSchema.parse(request.params);
            await aiService.deleteUserCredential(request.user!.id, provider);
            return sendSuccess(reply, { deleted: true, provider });
        },

        async testCredential(request: FastifyRequest, reply: FastifyReply) {
            const { provider } = ProviderParamSchema.parse(request.params);
            const { apiKey, model } = TestCredentialSchema.parse(request.body || {});
            const result = await aiService.testUserCredential(request.user!.id, provider, apiKey, model);
            return sendSuccess(reply, result);
        },

        // --- User AI Memory ---
        async listMemory(request: FastifyRequest, reply: FastifyReply) {
            const items = await aiService.listMemory(request.user!.id);
            return sendSuccess(reply, { items });
        },

        async upsertMemory(request: FastifyRequest, reply: FastifyReply) {
            const { key, value, enabled } = UpsertMemorySchema.parse(request.body);
            const item = await aiService.upsertMemory(request.user!.id, key, value, enabled);
            return sendSuccess(reply, { item });
        },

        async clearMemory(request: FastifyRequest, reply: FastifyReply) {
            await aiService.clearMemory(request.user!.id);
            return sendSuccess(reply, { cleared: true });
        },
    };
}

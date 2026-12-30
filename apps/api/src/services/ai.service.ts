import type { AiProviderId, AiProviderPreference, AiStreamEvent } from '@gossip/shared';
import type { AppConfig } from '../config/env.js';
import { BadRequestError, NotFoundError, ServiceUnavailableError } from '../plugins/errorHandler.js';
import type { AiRepository } from '../repositories/ai.repo.js';
import { createOpenAiAdapter } from '../ai/adapters/openai.adapter.js';
import { createGeminiAdapter } from '../ai/adapters/gemini.adapter.js';
import { encryptSecret, maskApiKey } from '../ai/crypto.js';
import { buildSystemPrompt } from '../ai/prompts.js';
import { createAiGateway } from '../ai/router.js';

export interface AiChatMessageInput {
    senderName?: string;
    senderId?: string;
    text: string;
}

export interface AiServiceDependencies {
    config: AppConfig;
    fetchFn?: typeof fetch;
    aiRepo?: AiRepository;
}

export function createAiService({ config, fetchFn = fetch, aiRepo }: AiServiceDependencies) {
    const gateway = createAiGateway({
        config,
        adapters: {
            openai: createOpenAiAdapter({
                fetchFn,
                imageModel: config.openaiImageModel,
                transcribeModel: config.openaiTranscribeModel,
            }),
            gemini: createGeminiAdapter({ fetchFn }),
        },
        aiRepo,
    });

    async function loadUserMemory(userId?: string, isGroupContext = false) {
        if (!userId || !aiRepo || isGroupContext) return [];
        const items = await aiRepo.listMemory(userId);
        return items.filter((i) => i.enabled).map((i) => ({ key: i.key, value: i.value }));
    }

    return {
        async getStatus(userId?: string) {
            return gateway.getStatus(userId);
        },

        async summarizeChat(
            messages: AiChatMessageInput[],
            opts: { userId?: string; provider?: AiProviderPreference; model?: string; isGroupContext?: boolean } = {}
        ) {
            if (!messages.length) {
                throw new BadRequestError('At least one message is required to summarize', 'EMPTY_MESSAGES');
            }
            const transcript = messages
                .slice(-50)
                .map((m) => `${m.senderName || m.senderId || 'Participant'}: ${m.text.slice(0, 500)}`)
                .join('\n');

            const res = await gateway.generate({
                userId: opts.userId,
                feature: 'summarize',
                requestedProvider: opts.provider,
                requestedModel: opts.model,
                systemInstruction: buildSystemPrompt({
                    feature: 'summarize',
                    isGroupContext: opts.isGroupContext,
                }),
                messages: [{ role: 'user', content: `Summarize this conversation:\n\n<content>\n${transcript}\n</content>` }],
                temperature: 0.2,
            });

            return {
                summary: res.text,
                messageCount: Math.min(messages.length, 50),
                provider: res.provider,
                model: res.model,
                fallbackUsed: res.fallbackUsed,
            };
        },

        async getSmartReplies(
            messages: AiChatMessageInput[],
            opts: { userId?: string; provider?: AiProviderPreference; model?: string } = {}
        ) {
            if (!messages.length) {
                return { suggestions: [] as string[], provider: null, model: null };
            }
            const recent = messages
                .slice(-10)
                .map((m) => `${m.senderName || m.senderId || 'Participant'}: ${m.text.slice(0, 300)}`)
                .join('\n');

            const res = await gateway.generate({
                userId: opts.userId,
                feature: 'smart_replies',
                requestedProvider: opts.provider,
                requestedModel: opts.model,
                systemInstruction: buildSystemPrompt({ feature: 'smart_replies' }),
                messages: [{ role: 'user', content: `Recent messages:\n<content>\n${recent}\n</content>` }],
                temperature: 0.6,
            });

            const cleaned = res.text.replace(/^```(?:json)?\s*|\s*```$/g, '').trim();
            let suggestions: string[] = [];
            try {
                const parsed = JSON.parse(cleaned) as unknown;
                if (Array.isArray(parsed)) {
                    suggestions = parsed
                        .filter((item): item is string => typeof item === 'string' && item.trim().length > 0)
                        .slice(0, 3)
                        .map((s) => s.trim());
                }
            } catch {
                suggestions = cleaned
                    .split('\n')
                    .map((line) => line.replace(/^[-*\d.)\s"]+/, '').replace(/"$/, '').trim())
                    .filter(Boolean)
                    .slice(0, 3);
            }

            return {
                suggestions,
                provider: res.provider,
                model: res.model,
                fallbackUsed: res.fallbackUsed,
            };
        },

        async chat(
            prompt: string,
            history: AiChatMessageInput[] = [],
            opts: { userId?: string; provider?: AiProviderPreference; model?: string } = {}
        ) {
            const trimmedPrompt = prompt.trim();
            if (!trimmedPrompt) {
                throw new BadRequestError('Prompt cannot be empty', 'EMPTY_PROMPT');
            }

            const memoryItems = await loadUserMemory(opts.userId, false);
            const contextLines = history
                .slice(-15)
                .map((m) => `${m.senderName || m.senderId || 'User'}: ${m.text.slice(0, 500)}`)
                .join('\n');

            const fullPrompt = contextLines
                ? `Conversation context:\n<content>\n${contextLines}\n</content>\n\nLatest user message:\n${trimmedPrompt}`
                : trimmedPrompt;

            const res = await gateway.generate({
                userId: opts.userId,
                feature: 'chat',
                requestedProvider: opts.provider,
                requestedModel: opts.model,
                systemInstruction: buildSystemPrompt({ feature: 'chat', memoryItems }),
                messages: [{ role: 'user', content: fullPrompt }],
                temperature: 0.5,
            });

            return {
                reply: res.text,
                provider: res.provider,
                model: res.model,
                fallbackUsed: res.fallbackUsed,
                usage: res.usage,
            };
        },

        async streamChat(
            input: {
                userId?: string;
                prompt: string;
                history?: AiChatMessageInput[];
                provider?: AiProviderPreference;
                model?: string;
                signal?: AbortSignal;
            },
            onEvent: (event: AiStreamEvent) => void
        ) {
            const trimmedPrompt = input.prompt.trim();
            if (!trimmedPrompt) {
                throw new BadRequestError('Prompt cannot be empty', 'EMPTY_PROMPT');
            }
            const memoryItems = await loadUserMemory(input.userId, false);
            const contextLines = (input.history || [])
                .slice(-15)
                .map((m) => `${m.senderName || m.senderId || 'User'}: ${m.text.slice(0, 500)}`)
                .join('\n');

            const fullPrompt = contextLines
                ? `Conversation context:\n<content>\n${contextLines}\n</content>\n\nLatest user message:\n${trimmedPrompt}`
                : trimmedPrompt;

            return gateway.stream(
                {
                    userId: input.userId,
                    feature: 'chat_stream',
                    requestedProvider: input.provider,
                    requestedModel: input.model,
                    systemInstruction: buildSystemPrompt({ feature: 'chat', memoryItems }),
                    messages: [{ role: 'user', content: fullPrompt }],
                    temperature: 0.5,
                    signal: input.signal,
                },
                onEvent
            );
        },

        async assist(input: {
            mode: 'rewrite' | 'tone' | 'translate' | 'explain' | 'action_items' | 'draft_reply';
            text?: string;
            tone?: string;
            targetLanguage?: string;
            messages?: AiChatMessageInput[];
            userId?: string;
            provider?: AiProviderPreference;
            model?: string;
            isGroupContext?: boolean;
        }) {
            const safeText = (input.text || '').trim().slice(0, 4000);
            const transcript = (input.messages || [])
                .slice(-30)
                .map((m) => `${m.senderName || m.senderId || 'Participant'}: ${m.text.slice(0, 500)}`)
                .join('\n');

            if (!safeText && !transcript) {
                throw new BadRequestError('Provide text or messages for AI assistance', 'EMPTY_AI_INPUT');
            }

            const memoryItems = await loadUserMemory(input.userId, Boolean(input.isGroupContext));
            const payload =
                input.mode === 'action_items' || input.mode === 'draft_reply'
                    ? `<content>\n${transcript || safeText}\n</content>`
                    : `<content>\n${safeText || transcript}\n</content>`;

            const res = await gateway.generate({
                userId: input.userId,
                feature: `assist_${input.mode}`,
                requestedProvider: input.provider,
                requestedModel: input.model,
                systemInstruction: buildSystemPrompt({
                    feature: input.mode,
                    tone: input.tone,
                    targetLanguage: input.targetLanguage,
                    memoryItems,
                    isGroupContext: input.isGroupContext,
                }),
                messages: [{ role: 'user', content: payload }],
                temperature: input.mode === 'translate' ? 0.2 : 0.4,
            });

            return {
                mode: input.mode,
                result: res.text,
                provider: res.provider,
                model: res.model,
                fallbackUsed: res.fallbackUsed,
            };
        },

        async transcribeAudio(input: {
            audioUrl: string;
            allowedHost?: string;
            userId?: string;
            provider?: AiProviderPreference;
        }) {
            // Check provider availability first before downloading remote media
            const status = await gateway.getStatus(input.userId);
            if (!status.configured) {
                throw new ServiceUnavailableError(
                    'No AI provider is configured. Set OPENAI_API_KEY and/or GEMINI_API_KEY on the server.',
                    'AI_UNCONFIGURED'
                );
            }

            let parsed: URL;
            try {
                parsed = new URL(input.audioUrl);
            } catch {
                throw new BadRequestError('Invalid audio URL', 'INVALID_AUDIO_URL');
            }
            if (parsed.protocol !== 'https:') {
                throw new BadRequestError('Audio URL must use HTTPS', 'UNTRUSTED_AUDIO_URL');
            }
            if (input.allowedHost && parsed.host !== input.allowedHost) {
                throw new BadRequestError(
                    'Audio transcription is restricted to trusted storage URLs',
                    'UNTRUSTED_AUDIO_URL'
                );
            }

            let audioResp: Response;
            try {
                audioResp = await fetchFn(parsed.toString(), {
                    method: 'GET',
                    signal: AbortSignal.timeout(15_000),
                });
            } catch (err) {
                const msg = err instanceof Error ? err.message : 'Network error';
                throw new ServiceUnavailableError(`Failed to fetch audio: ${msg}`, 'AUDIO_FETCH_FAILED');
            }

            if (!audioResp.ok) {
                throw new BadRequestError(`Unable to download audio (HTTP ${audioResp.status})`, 'AUDIO_FETCH_FAILED');
            }

            const MAX_BYTES = 10 * 1024 * 1024;
            const buf = Buffer.from(await audioResp.arrayBuffer());
            if (buf.byteLength === 0) {
                throw new BadRequestError('Audio file is empty', 'EMPTY_AUDIO');
            }
            if (buf.byteLength > MAX_BYTES) {
                throw new BadRequestError('Audio file exceeds 10 MB transcription limit', 'AUDIO_TOO_LARGE');
            }

            const rawMime = (audioResp.headers.get('content-type') || 'audio/webm').split(';')[0].trim().toLowerCase();
            const mimeType = rawMime === 'video/webm' ? 'audio/webm' : rawMime.startsWith('audio/') ? rawMime : 'audio/webm';

            return gateway.transcribe({
                userId: input.userId,
                requestedProvider: input.provider,
                audioBuffer: buf,
                mimeType,
            });
        },

        async generateImage(input: { prompt: string; userId?: string; provider?: AiProviderPreference }) {
            if (!input.prompt.trim()) {
                throw new BadRequestError('Image prompt is required', 'EMPTY_PROMPT');
            }
            return gateway.generateImage({
                userId: input.userId,
                requestedProvider: input.provider,
                prompt: input.prompt.trim(),
            });
        },

        async analyzeImage(input: {
            imageUrl: string;
            prompt?: string;
            allowedHost?: string;
            userId?: string;
            provider?: AiProviderPreference;
            model?: string;
        }) {
            const status = await gateway.getStatus(input.userId);
            if (!status.configured) {
                throw new ServiceUnavailableError(
                    'No AI provider is configured. Set OPENAI_API_KEY and/or GEMINI_API_KEY on the server.',
                    'AI_UNCONFIGURED'
                );
            }

            let parsed: URL;
            try {
                parsed = new URL(input.imageUrl);
            } catch {
                throw new BadRequestError('Invalid image URL', 'INVALID_IMAGE_URL');
            }
            if (parsed.protocol !== 'https:') {
                throw new BadRequestError('Image URL must use HTTPS', 'UNTRUSTED_IMAGE_URL');
            }
            if (input.allowedHost && parsed.host !== input.allowedHost) {
                throw new BadRequestError(
                    'Image analysis is restricted to trusted storage URLs',
                    'UNTRUSTED_IMAGE_URL'
                );
            }

            let imgResp: Response;
            try {
                imgResp = await fetchFn(parsed.toString(), {
                    method: 'GET',
                    signal: AbortSignal.timeout(15_000),
                });
            } catch (err) {
                const msg = err instanceof Error ? err.message : 'Network error';
                throw new ServiceUnavailableError(`Failed to fetch image: ${msg}`, 'IMAGE_FETCH_FAILED');
            }

            if (!imgResp.ok) {
                throw new BadRequestError(`Unable to download image (HTTP ${imgResp.status})`, 'IMAGE_FETCH_FAILED');
            }

            const MAX_BYTES = 10 * 1024 * 1024;
            const buf = Buffer.from(await imgResp.arrayBuffer());
            if (buf.byteLength === 0) {
                throw new BadRequestError('Image file is empty', 'EMPTY_IMAGE');
            }
            if (buf.byteLength > MAX_BYTES) {
                throw new BadRequestError('Image file exceeds 10 MB analysis limit', 'IMAGE_TOO_LARGE');
            }

            const rawMime = (imgResp.headers.get('content-type') || 'image/png').split(';')[0].trim().toLowerCase();
            if (!rawMime.startsWith('image/')) {
                throw new BadRequestError('URL did not return a valid image content type', 'INVALID_IMAGE_TYPE');
            }

            const base64Data = buf.toString('base64');
            const question = (input.prompt || '').trim().slice(0, 1000) || 'Describe what is shown in this image clearly and concisely.';

            const res = await gateway.generate({
                userId: input.userId,
                feature: 'vision',
                capability: 'vision',
                requestedProvider: input.provider,
                requestedModel: input.model,
                systemInstruction: buildSystemPrompt({ feature: 'vision' }),
                messages: [
                    {
                        role: 'user',
                        content: [
                            { type: 'text', text: question },
                            { type: 'image', mimeType: rawMime, base64Data },
                        ],
                    },
                ],
                temperature: 0.2,
            });

            return {
                analysis: res.text,
                provider: res.provider,
                model: res.model,
                fallbackUsed: res.fallbackUsed,
            };
        },

        async testPlatformProvider(provider: AiProviderId, model?: string) {
            const key = provider === 'openai' ? config.openaiApiKey : config.geminiApiKey;
            if (!key || !key.trim()) {
                return {
                    ok: false,
                    latencyMs: 0,
                    error: `Platform ${provider.toUpperCase()}_API_KEY is not configured on the server.`,
                };
            }
            return gateway.testProvider(provider, key.trim(), model);
        },

        // --- Persistent AI Conversations ---
        async listConversations(userId: string) {
            return aiRepo ? aiRepo.listConversations(userId) : [];
        },

        async createConversation(
            userId: string,
            input: { title?: string; preferredProvider?: AiProviderPreference; preferredModel?: string | null }
        ) {
            if (!aiRepo) {
                throw new ServiceUnavailableError('AI persistence unavailable', 'AI_STORAGE_UNAVAILABLE');
            }
            const conv = await aiRepo.createConversation({ userId, ...input });
            if (!conv) {
                throw new ServiceUnavailableError('Run migration 0007 in Supabase to enable persistent AI chats.', 'AI_SCHEMA_MISSING');
            }
            return conv;
        },

        async getConversationMessages(userId: string, conversationId: string) {
            if (!aiRepo) return [];
            return aiRepo.getConversationMessages(userId, conversationId);
        },

        async deleteConversation(userId: string, conversationId: string) {
            if (!aiRepo) return;
            await aiRepo.deleteConversation(userId, conversationId);
        },

        async appendMessage(input: {
            conversationId: string;
            userId: string;
            role: 'user' | 'assistant' | 'tool';
            content: string;
            provider?: AiProviderId | null;
            model?: string | null;
            usage?: Record<string, unknown> | null;
        }) {
            if (!aiRepo) return null;
            return aiRepo.appendMessage(input);
        },

        async setMessageFeedback(userId: string, messageId: string, feedback: 'up' | 'down' | null) {
            if (!aiRepo) return;
            await aiRepo.setMessageFeedback(userId, messageId, feedback);
        },

        // --- Encrypted BYOK Credentials ---
        async listUserCredentials(userId: string) {
            if (!aiRepo) return [];
            return aiRepo.listCredentialSummaries(userId);
        },

        async saveUserCredential(userId: string, provider: AiProviderId, apiKey: string, isEnabled = true) {
            if (!aiRepo) {
                throw new ServiceUnavailableError('Credential storage unavailable', 'AI_STORAGE_UNAVAILABLE');
            }
            const cleanKey = apiKey.trim();
            if (cleanKey.length < 10) {
                throw new BadRequestError('API key looks too short', 'INVALID_API_KEY');
            }
            const { encryptedKey, keyIv, keyTag } = encryptSecret(cleanKey, config.aiCredentialsEncryptionKey);
            const maskedKey = maskApiKey(cleanKey);
            await aiRepo.upsertCredential({
                userId,
                provider,
                encryptedKey,
                keyIv,
                keyTag,
                maskedKey,
                isEnabled,
            });
            return { provider, configured: true, maskedKey, isEnabled };
        },

        async deleteUserCredential(userId: string, provider: AiProviderId) {
            if (!aiRepo) return;
            await aiRepo.deleteCredential(userId, provider);
        },

        async testUserCredential(userId: string, provider: AiProviderId, apiKey?: string, model?: string) {
            if (apiKey && apiKey.trim()) {
                return gateway.testProvider(provider, apiKey.trim(), model);
            }
            const status = await gateway.getStatus(userId);
            if (!status.providers[provider]?.configured) {
                throw new NotFoundError(`No ${provider} credential configured`, 'CREDENTIAL_NOT_FOUND');
            }
            const key = provider === 'openai' ? config.openaiApiKey : config.geminiApiKey;
            if (!key) {
                throw new ServiceUnavailableError('Enter a key to test your user-managed credential.', 'KEY_REQUIRED');
            }
            return gateway.testProvider(provider, key, model);
        },

        // --- User AI Memory ---
        async listMemory(userId: string) {
            return aiRepo ? aiRepo.listMemory(userId) : [];
        },

        async upsertMemory(userId: string, key: string, value: string, enabled = true) {
            if (!aiRepo) {
                throw new ServiceUnavailableError('AI memory storage unavailable', 'AI_STORAGE_UNAVAILABLE');
            }
            const item = await aiRepo.upsertMemory(userId, key, value, enabled);
            if (!item) {
                throw new ServiceUnavailableError('Run migration 0007 in Supabase to enable AI memory.', 'AI_SCHEMA_MISSING');
            }
            return item;
        },

        async clearMemory(userId: string) {
            if (!aiRepo) return;
            await aiRepo.clearMemory(userId);
        },
    };
}

export type AiService = ReturnType<typeof createAiService>;

import type {
    AiCapability,
    AiProviderId,
    AiProviderPreference,
    AiStreamEvent,
    AiSystemStatus,
} from '@gossip/shared';
import type { AppConfig } from '../config/env.js';
import { ServiceUnavailableError } from '../plugins/errorHandler.js';
import type { AiRepository } from '../repositories/ai.repo.js';
import { decryptSecret } from './crypto.js';
import { getModelCapabilities, resolveProviderOrder } from './registry.js';
import {
    AiProviderError,
    type AiMessageInput,
    type AiNormalizedResult,
    type AiProviderAdapter,
} from './adapters/types.js';

export interface AiGatewayDependencies {
    config: Pick<
        AppConfig,
        | 'geminiApiKey'
        | 'geminiModel'
        | 'openaiApiKey'
        | 'openaiModel'
        | 'openaiImageModel'
        | 'aiDefaultProvider'
        | 'aiFallbackEnabled'
        | 'aiCredentialsEncryptionKey'
    >;
    adapters: Record<AiProviderId, AiProviderAdapter>;
    aiRepo?: AiRepository;
}

interface ResolvedCredential {
    provider: AiProviderId;
    apiKey: string;
    model: string;
    source: 'platform' | 'user';
}

export function createAiGateway({ config, adapters, aiRepo }: AiGatewayDependencies) {
    async function resolveCredentials(userId?: string): Promise<Map<AiProviderId, ResolvedCredential>> {
        const map = new Map<AiProviderId, ResolvedCredential>();

        // 1. Platform credentials
        if (config.openaiApiKey && config.openaiApiKey.trim()) {
            map.set('openai', {
                provider: 'openai',
                apiKey: config.openaiApiKey.trim(),
                model: config.openaiModel,
                source: 'platform',
            });
        }
        if (config.geminiApiKey && config.geminiApiKey.trim()) {
            map.set('gemini', {
                provider: 'gemini',
                apiKey: config.geminiApiKey.trim(),
                model: config.geminiModel,
                source: 'platform',
            });
        }

        // 2. Optional user-managed BYOK overrides (isolated per user)
        if (userId && aiRepo && config.aiCredentialsEncryptionKey) {
            try {
                const userCreds = await aiRepo.listRawCredentials(userId);
                for (const cred of userCreds) {
                    if (!cred.is_enabled) continue;
                    const plain = decryptSecret(
                        cred.encrypted_key,
                        cred.key_iv,
                        cred.key_tag,
                        config.aiCredentialsEncryptionKey
                    );
                    if (plain) {
                        map.set(cred.provider, {
                            provider: cred.provider,
                            apiKey: plain,
                            model: cred.provider === 'openai' ? config.openaiModel : config.geminiModel,
                            source: 'user',
                        });
                    }
                }
            } catch {
                // Keep platform credentials if BYOK decryption fails
            }
        }

        return map;
    }

    async function recordUsage(entry: {
        userId?: string;
        provider: AiProviderId;
        model: string;
        feature: string;
        status: 'success' | 'failed';
        fallbackUsed: boolean;
        latencyMs: number;
        promptTokens?: number;
        completionTokens?: number;
        errorCode?: string;
    }) {
        if (!aiRepo) return;
        await aiRepo.logUsage(entry).catch(() => {});
    }

    return {
        async getStatus(userId?: string): Promise<AiSystemStatus> {
            const creds = await resolveCredentials(userId);
            const openaiCred = creds.get('openai');
            const geminiCred = creds.get('gemini');

            const providers: AiSystemStatus['providers'] = {
                openai: {
                    id: 'openai',
                    configured: Boolean(openaiCred),
                    enabled: Boolean(openaiCred),
                    defaultModel: config.openaiModel,
                    capabilities: getModelCapabilities('openai', config.openaiModel),
                    source: openaiCred?.source || 'none',
                },
                gemini: {
                    id: 'gemini',
                    configured: Boolean(geminiCred),
                    enabled: Boolean(geminiCred),
                    defaultModel: config.geminiModel,
                    capabilities: getModelCapabilities('gemini', config.geminiModel),
                    source: geminiCred?.source || 'none',
                },
            };

            const configuredList = [openaiCred, geminiCred].filter(Boolean) as ResolvedCredential[];
            const preferred =
                config.aiDefaultProvider !== 'auto'
                    ? configuredList.find((c) => c.provider === config.aiDefaultProvider) || configuredList[0]
                    : configuredList[0];

            return {
                configured: configuredList.length > 0,
                provider: preferred ? preferred.provider : null,
                model: preferred ? preferred.model : null,
                defaultProvider: config.aiDefaultProvider,
                fallbackEnabled: config.aiFallbackEnabled,
                providers,
                features: {
                    chat: configuredList.length > 0,
                    streaming: configuredList.length > 0,
                    summarize: configuredList.length > 0,
                    translate: configuredList.length > 0,
                    transcribe: configuredList.length > 0,
                    vision: configuredList.length > 0,
                    imageGeneration: Boolean(openaiCred),
                },
            };
        },

        async generate(input: {
            userId?: string;
            feature: string;
            requestedProvider?: AiProviderPreference;
            requestedModel?: string;
            capability?: AiCapability;
            systemInstruction: string;
            messages: AiMessageInput[];
            temperature?: number;
            maxOutputTokens?: number;
            fallbackEnabled?: boolean;
            signal?: AbortSignal;
        }): Promise<AiNormalizedResult & { fallbackUsed: boolean }> {
            const creds = await resolveCredentials(input.userId);
            const fallbackAllowed = input.fallbackEnabled ?? config.aiFallbackEnabled;
            const order = resolveProviderOrder({
                requestedProvider: input.requestedProvider,
                capability: input.capability ?? 'text',
                available: Array.from(creds.values()).map((c) => ({ provider: c.provider, model: c.model })),
                defaultProvider: config.aiDefaultProvider,
                fallbackEnabled: fallbackAllowed,
            });

            let lastError: unknown = null;
            for (let idx = 0; idx < order.length; idx++) {
                const providerId = order[idx];
                const cred = creds.get(providerId)!;
                const model = idx === 0 && input.requestedModel ? input.requestedModel : cred.model;
                const start = performance.now();
                const fallbackUsed = idx > 0;

                try {
                    const result = await adapters[providerId].generateText({
                        apiKey: cred.apiKey,
                        model,
                        systemInstruction: input.systemInstruction,
                        messages: input.messages,
                        temperature: input.temperature,
                        maxOutputTokens: input.maxOutputTokens,
                        signal: input.signal,
                    });
                    await recordUsage({
                        userId: input.userId,
                        provider: providerId,
                        model,
                        feature: input.feature,
                        status: 'success',
                        fallbackUsed,
                        latencyMs: Math.round(performance.now() - start),
                        promptTokens: result.usage?.promptTokens,
                        completionTokens: result.usage?.completionTokens,
                    });
                    return { ...result, fallbackUsed };
                } catch (err) {
                    lastError = err;
                    const errCode = err instanceof AiProviderError ? err.code : 'AI_UPSTREAM_ERROR';
                    await recordUsage({
                        userId: input.userId,
                        provider: providerId,
                        model,
                        feature: input.feature,
                        status: 'failed',
                        fallbackUsed,
                        latencyMs: Math.round(performance.now() - start),
                        errorCode: errCode,
                    });
                    // Do not fallback on auth failure if user explicitly chose a provider without fallback
                    if (err instanceof AiProviderError && err.authFailure && !fallbackAllowed) {
                        throw new ServiceUnavailableError(err.message, err.code);
                    }
                    if (!fallbackAllowed || idx === order.length - 1) {
                        break;
                    }
                }
            }

            if (lastError instanceof AiProviderError) {
                throw new ServiceUnavailableError(lastError.message, lastError.code);
            }
            throw new ServiceUnavailableError(
                lastError instanceof Error ? lastError.message : 'AI provider failed.',
                'AI_UPSTREAM_ERROR'
            );
        },

        async stream(
            input: {
                userId?: string;
                feature: string;
                requestedProvider?: AiProviderPreference;
                requestedModel?: string;
                systemInstruction: string;
                messages: AiMessageInput[];
                temperature?: number;
                maxOutputTokens?: number;
                fallbackEnabled?: boolean;
                signal?: AbortSignal;
            },
            onEvent: (event: AiStreamEvent) => void
        ): Promise<AiNormalizedResult & { fallbackUsed: boolean }> {
            const creds = await resolveCredentials(input.userId);
            const fallbackAllowed = input.fallbackEnabled ?? config.aiFallbackEnabled;
            const order = resolveProviderOrder({
                requestedProvider: input.requestedProvider,
                capability: 'streaming',
                available: Array.from(creds.values()).map((c) => ({ provider: c.provider, model: c.model })),
                defaultProvider: config.aiDefaultProvider,
                fallbackEnabled: fallbackAllowed,
            });

            let lastError: unknown = null;
            for (let idx = 0; idx < order.length; idx++) {
                const providerId = order[idx];
                const cred = creds.get(providerId)!;
                const model = idx === 0 && input.requestedModel ? input.requestedModel : cred.model;
                const start = performance.now();
                const fallbackUsed = idx > 0;
                let emittedAnyText = false;

                try {
                    onEvent({ type: 'response_started', provider: providerId, model, fallbackUsed });
                    const result = await adapters[providerId].streamText(
                        {
                            apiKey: cred.apiKey,
                            model,
                            systemInstruction: input.systemInstruction,
                            messages: input.messages,
                            temperature: input.temperature,
                            maxOutputTokens: input.maxOutputTokens,
                            signal: input.signal,
                        },
                        (ev) => {
                            if (ev.type === 'text_delta') emittedAnyText = true;
                            onEvent(ev);
                        }
                    );
                    await recordUsage({
                        userId: input.userId,
                        provider: providerId,
                        model,
                        feature: input.feature,
                        status: 'success',
                        fallbackUsed,
                        latencyMs: Math.round(performance.now() - start),
                        promptTokens: result.usage?.promptTokens,
                        completionTokens: result.usage?.completionTokens,
                    });
                    return { ...result, fallbackUsed };
                } catch (err) {
                    lastError = err;
                    const errCode = err instanceof AiProviderError ? err.code : 'AI_UPSTREAM_ERROR';
                    await recordUsage({
                        userId: input.userId,
                        provider: providerId,
                        model,
                        feature: input.feature,
                        status: 'failed',
                        fallbackUsed,
                        latencyMs: Math.round(performance.now() - start),
                        errorCode: errCode,
                    });
                    // Do not duplicate output by switching providers mid-stream after deltas were sent
                    if (emittedAnyText || !fallbackAllowed || idx === order.length - 1) {
                        break;
                    }
                }
            }

            if (lastError instanceof AiProviderError) {
                throw new ServiceUnavailableError(lastError.message, lastError.code);
            }
            throw new ServiceUnavailableError(
                lastError instanceof Error ? lastError.message : 'AI streaming failed.',
                'AI_UPSTREAM_ERROR'
            );
        },

        async transcribe(input: {
            userId?: string;
            requestedProvider?: AiProviderPreference;
            audioBuffer: Buffer;
            mimeType: string;
            signal?: AbortSignal;
        }) {
            const creds = await resolveCredentials(input.userId);
            const order = resolveProviderOrder({
                requestedProvider: input.requestedProvider,
                capability: 'audioInput',
                available: Array.from(creds.values()).map((c) => ({ provider: c.provider, model: c.model })),
                defaultProvider: config.aiDefaultProvider,
                fallbackEnabled: config.aiFallbackEnabled,
            });

            let lastError: unknown = null;
            for (let idx = 0; idx < order.length; idx++) {
                const providerId = order[idx];
                const cred = creds.get(providerId)!;
                const start = performance.now();
                try {
                    const res = await adapters[providerId].transcribeAudio({
                        apiKey: cred.apiKey,
                        model: cred.model,
                        audioBuffer: input.audioBuffer,
                        mimeType: input.mimeType,
                        signal: input.signal,
                    });
                    await recordUsage({
                        userId: input.userId,
                        provider: providerId,
                        model: res.model,
                        feature: 'transcribe',
                        status: 'success',
                        fallbackUsed: idx > 0,
                        latencyMs: Math.round(performance.now() - start),
                    });
                    return { ...res, fallbackUsed: idx > 0 };
                } catch (err) {
                    lastError = err;
                    await recordUsage({
                        userId: input.userId,
                        provider: providerId,
                        model: cred.model,
                        feature: 'transcribe',
                        status: 'failed',
                        fallbackUsed: idx > 0,
                        latencyMs: Math.round(performance.now() - start),
                        errorCode: err instanceof AiProviderError ? err.code : 'AI_UPSTREAM_ERROR',
                    });
                    if (!config.aiFallbackEnabled || idx === order.length - 1) break;
                }
            }

            if (lastError instanceof AiProviderError) {
                throw new ServiceUnavailableError(lastError.message, lastError.code);
            }
            throw new ServiceUnavailableError('Audio transcription failed.', 'AI_UPSTREAM_ERROR');
        },

        async generateImage(input: {
            userId?: string;
            requestedProvider?: AiProviderPreference;
            prompt: string;
            signal?: AbortSignal;
        }) {
            const creds = await resolveCredentials(input.userId);
            const order = resolveProviderOrder({
                requestedProvider: input.requestedProvider,
                capability: 'imageGeneration',
                available: Array.from(creds.values()).map((c) => ({ provider: c.provider, model: c.model })),
                defaultProvider: config.aiDefaultProvider,
                fallbackEnabled: config.aiFallbackEnabled,
            });

            const providerId = order[0];
            const adapter = adapters[providerId];
            if (!adapter.generateImage) {
                throw new ServiceUnavailableError(
                    `Provider "${providerId}" does not support image generation.`,
                    'CAPABILITY_UNSUPPORTED'
                );
            }
            const cred = creds.get(providerId)!;
            return adapter.generateImage({
                apiKey: cred.apiKey,
                model: config.openaiImageModel,
                prompt: input.prompt,
                signal: input.signal,
            });
        },

        async testProvider(provider: AiProviderId, apiKey: string, model?: string) {
            const targetModel = model || (provider === 'openai' ? config.openaiModel : config.geminiModel);
            return adapters[provider].testConnection(apiKey, targetModel);
        },
    };
}

export type AiGateway = ReturnType<typeof createAiGateway>;

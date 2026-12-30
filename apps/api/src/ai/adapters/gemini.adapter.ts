import type { AiStreamEvent, AiUsageInfo } from '@gossip/shared';
import {
    AiProviderError,
    type AiContentPart,
    type AiGenerateRequest,
    type AiMessageInput,
    type AiNormalizedResult,
    type AiProviderAdapter,
} from './types.js';

function mapGeminiError(status: number, bodyMessage?: string): AiProviderError {
    if (status === 401 || status === 403) {
        return new AiProviderError(
            bodyMessage || 'Gemini API key is invalid or unauthorized.',
            { status: 503, code: 'AI_AUTH_FAILED', retryable: false, authFailure: true }
        );
    }
    if (status === 429) {
        return new AiProviderError(
            bodyMessage || 'Gemini API quota exceeded.',
            { status: 503, code: 'AI_QUOTA_EXCEEDED', retryable: true }
        );
    }
    return new AiProviderError(
        bodyMessage || `Gemini API returned status ${status}.`,
        { status: 503, code: 'AI_UPSTREAM_ERROR', retryable: status >= 500 }
    );
}

function toGeminiParts(content: string | AiContentPart[]) {
    if (typeof content === 'string') return [{ text: content }];
    return content.map((part) => {
        if (part.type === 'image' && part.base64Data) {
            return {
                inline_data: {
                    mime_type: part.mimeType || 'image/png',
                    data: part.base64Data,
                },
            };
        }
        return { text: part.text || '' };
    });
}

function toGeminiContents(messages: AiMessageInput[]) {
    return messages.map((m) => ({
        role: m.role === 'assistant' ? 'model' : 'user',
        parts: toGeminiParts(m.content),
    }));
}

interface GeminiResponseJson {
    candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
    usageMetadata?: {
        promptTokenCount?: number;
        candidatesTokenCount?: number;
        totalTokenCount?: number;
    };
    error?: { message?: string };
}

export function createGeminiAdapter(
    options: { fetchFn?: typeof fetch } = {}
): AiProviderAdapter {
    const fetchFn = options.fetchFn ?? fetch;

    return {
        id: 'gemini',

        async generateText(req: AiGenerateRequest): Promise<AiNormalizedResult> {
            const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
                req.model
            )}:generateContent`;

            let response: Response;
            try {
                response = await fetchFn(endpoint, {
                    method: 'POST',
                    headers: {
                        'Content-Type': 'application/json',
                        'x-goog-api-key': req.apiKey,
                    },
                    body: JSON.stringify({
                        system_instruction: req.systemInstruction
                            ? { parts: [{ text: req.systemInstruction }] }
                            : undefined,
                        contents: toGeminiContents(req.messages),
                        generationConfig: {
                            temperature: req.temperature ?? 0.4,
                            maxOutputTokens: req.maxOutputTokens ?? 1024,
                        },
                    }),
                    signal: req.signal ?? AbortSignal.timeout(25_000),
                });
            } catch (err) {
                throw new AiProviderError(
                    `Failed to reach Gemini API: ${err instanceof Error ? err.message : 'Network failure'}`,
                    { status: 503, code: 'AI_UPSTREAM_UNREACHABLE', retryable: true }
                );
            }

            const data = (await response.json().catch(() => ({}))) as GeminiResponseJson;
            if (!response.ok) {
                throw mapGeminiError(response.status, data?.error?.message);
            }

            const text = (data.candidates?.[0]?.content?.parts || [])
                .map((p) => p.text || '')
                .join('')
                .trim();

            if (!text) {
                throw new AiProviderError('Gemini API returned an empty response.', {
                    status: 503,
                    code: 'AI_EMPTY_RESPONSE',
                    retryable: true,
                });
            }

            const usage: AiUsageInfo | undefined = data.usageMetadata
                ? {
                      promptTokens: data.usageMetadata.promptTokenCount,
                      completionTokens: data.usageMetadata.candidatesTokenCount,
                      totalTokens: data.usageMetadata.totalTokenCount,
                  }
                : undefined;

            return { provider: 'gemini', model: req.model, text, usage };
        },

        async streamText(
            req: AiGenerateRequest,
            onEvent: (event: AiStreamEvent) => void
        ): Promise<AiNormalizedResult> {
            const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
                req.model
            )}:streamGenerateContent?alt=sse`;

            let response: Response;
            try {
                response = await fetchFn(endpoint, {
                    method: 'POST',
                    headers: {
                        'Content-Type': 'application/json',
                        'x-goog-api-key': req.apiKey,
                    },
                    body: JSON.stringify({
                        system_instruction: req.systemInstruction
                            ? { parts: [{ text: req.systemInstruction }] }
                            : undefined,
                        contents: toGeminiContents(req.messages),
                        generationConfig: {
                            temperature: req.temperature ?? 0.4,
                            maxOutputTokens: req.maxOutputTokens ?? 1024,
                        },
                    }),
                    signal: req.signal ?? AbortSignal.timeout(45_000),
                });
            } catch (err) {
                throw new AiProviderError(
                    `Failed to reach Gemini API: ${err instanceof Error ? err.message : 'Network failure'}`,
                    { status: 503, code: 'AI_UPSTREAM_UNREACHABLE', retryable: true }
                );
            }

            if (!response.ok) {
                const errBody = (await response.json().catch(() => ({}))) as GeminiResponseJson;
                throw mapGeminiError(response.status, errBody?.error?.message);
            }

            if (!response.body) {
                const fallback = await this.generateText(req);
                onEvent({ type: 'text_delta', delta: fallback.text });
                return fallback;
            }

            const reader = response.body.getReader();
            const decoder = new TextDecoder();
            let buffer = '';
            let fullText = '';
            let usage: AiUsageInfo | undefined;

            while (true) {
                const { done, value } = await reader.read();
                if (done) break;
                buffer += decoder.decode(value, { stream: true });
                const lines = buffer.split(/\r?\n/);
                buffer = lines.pop() || '';

                for (const line of lines) {
                    const trimmed = line.trim();
                    if (!trimmed.startsWith('data:')) continue;
                    const payload = trimmed.slice(5).trim();
                    if (!payload || payload === '[DONE]') continue;
                    try {
                        const chunk = JSON.parse(payload) as GeminiResponseJson;
                        const delta = (chunk.candidates?.[0]?.content?.parts || [])
                            .map((p) => p.text || '')
                            .join('');
                        if (delta) {
                            fullText += delta;
                            onEvent({ type: 'text_delta', delta });
                        }
                        if (chunk.usageMetadata) {
                            usage = {
                                promptTokens: chunk.usageMetadata.promptTokenCount,
                                completionTokens: chunk.usageMetadata.candidatesTokenCount,
                                totalTokens: chunk.usageMetadata.totalTokenCount,
                            };
                            onEvent({ type: 'usage', ...usage });
                        }
                    } catch {
                        // Ignore malformed SSE lines
                    }
                }
            }

            return { provider: 'gemini', model: req.model, text: fullText.trim(), usage };
        },

        async transcribeAudio(req) {
            const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
                req.model
            )}:generateContent`;

            let response: Response;
            try {
                response = await fetchFn(endpoint, {
                    method: 'POST',
                    headers: {
                        'Content-Type': 'application/json',
                        'x-goog-api-key': req.apiKey,
                    },
                    body: JSON.stringify({
                        contents: [
                            {
                                role: 'user',
                                parts: [
                                    {
                                        text: 'Transcribe the spoken words accurately in the original language. Return only the clean transcript text without commentary.',
                                    },
                                    {
                                        inline_data: {
                                            mime_type: req.mimeType,
                                            data: req.audioBuffer.toString('base64'),
                                        },
                                    },
                                ],
                            },
                        ],
                        generationConfig: {
                            temperature: 0.1,
                            maxOutputTokens: 1024,
                        },
                    }),
                    signal: req.signal ?? AbortSignal.timeout(30_000),
                });
            } catch (err) {
                throw new AiProviderError(
                    `Failed to reach Gemini API: ${err instanceof Error ? err.message : 'Network failure'}`,
                    { status: 503, code: 'AI_UPSTREAM_UNREACHABLE', retryable: true }
                );
            }

            const data = (await response.json().catch(() => ({}))) as GeminiResponseJson;
            if (!response.ok) {
                throw mapGeminiError(response.status, data?.error?.message);
            }

            const transcript = (data.candidates?.[0]?.content?.parts || [])
                .map((p) => p.text || '')
                .join('')
                .trim();

            return { transcript, provider: 'gemini', model: req.model };
        },

        async testConnection(apiKey: string, model: string) {
            const start = performance.now();
            try {
                await this.generateText({
                    apiKey,
                    model,
                    systemInstruction: 'Reply with OK.',
                    messages: [{ role: 'user', content: 'ping' }],
                    maxOutputTokens: 5,
                    temperature: 0,
                });
                return { ok: true, latencyMs: Math.round(performance.now() - start) };
            } catch (err) {
                return {
                    ok: false,
                    latencyMs: Math.round(performance.now() - start),
                    error: err instanceof Error ? err.message : 'Connection failed',
                };
            }
        },
    };
}

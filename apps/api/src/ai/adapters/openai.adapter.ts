import type { AiStreamEvent, AiUsageInfo } from '@gossip/shared';
import {
    AiProviderError,
    type AiContentPart,
    type AiGenerateRequest,
    type AiMessageInput,
    type AiNormalizedResult,
    type AiProviderAdapter,
} from './types.js';

function mapOpenAiError(status: number, bodyMessage?: string): AiProviderError {
    if (status === 401 || status === 403) {
        return new AiProviderError(
            bodyMessage || 'OpenAI API key is invalid or unauthorized.',
            { status: 503, code: 'AI_AUTH_FAILED', retryable: false, authFailure: true }
        );
    }
    if (status === 429) {
        return new AiProviderError(
            bodyMessage || 'OpenAI rate limit or quota exceeded.',
            { status: 503, code: 'AI_QUOTA_EXCEEDED', retryable: true }
        );
    }
    return new AiProviderError(
        bodyMessage || `OpenAI API returned status ${status}.`,
        { status: 503, code: 'AI_UPSTREAM_ERROR', retryable: status >= 500 }
    );
}

function toOpenAiContent(content: string | AiContentPart[]) {
    if (typeof content === 'string') return content;
    return content.map((part) => {
        if (part.type === 'image' && part.base64Data) {
            return {
                type: 'image_url',
                image_url: {
                    url: `data:${part.mimeType || 'image/png'};base64,${part.base64Data}`,
                },
            };
        }
        return { type: 'text', text: part.text || '' };
    });
}

function toOpenAiMessages(systemInstruction: string, messages: AiMessageInput[]) {
    const out: Array<Record<string, unknown>> = [];
    if (systemInstruction.trim()) {
        out.push({ role: 'system', content: systemInstruction });
    }
    for (const m of messages) {
        out.push({ role: m.role, content: toOpenAiContent(m.content) });
    }
    return out;
}

export function createOpenAiAdapter(
    options: { fetchFn?: typeof fetch; imageModel?: string; transcribeModel?: string } = {}
): AiProviderAdapter {
    const fetchFn = options.fetchFn ?? fetch;
    const defaultImageModel = options.imageModel || 'gpt-image-1';
    const defaultTranscribeModel = options.transcribeModel || 'gpt-4o-mini-transcribe';

    return {
        id: 'openai',

        async generateText(req: AiGenerateRequest): Promise<AiNormalizedResult> {
            let response: Response;
            try {
                response = await fetchFn('https://api.openai.com/v1/chat/completions', {
                    method: 'POST',
                    headers: {
                        'Content-Type': 'application/json',
                        Authorization: `Bearer ${req.apiKey}`,
                    },
                    body: JSON.stringify({
                        model: req.model,
                        messages: toOpenAiMessages(req.systemInstruction, req.messages),
                        temperature: req.temperature ?? 0.4,
                        max_tokens: req.maxOutputTokens ?? 1024,
                    }),
                    signal: req.signal ?? AbortSignal.timeout(25_000),
                });
            } catch (err) {
                throw new AiProviderError(
                    `Failed to reach OpenAI API: ${err instanceof Error ? err.message : 'Network failure'}`,
                    { status: 503, code: 'AI_UPSTREAM_UNREACHABLE', retryable: true }
                );
            }

            const data = (await response.json().catch(() => ({}))) as {
                choices?: Array<{ message?: { content?: string } }>;
                usage?: { prompt_tokens?: number; completion_tokens?: number; total_tokens?: number };
                error?: { message?: string };
            };

            if (!response.ok) {
                throw mapOpenAiError(response.status, data?.error?.message);
            }

            const text = (data.choices?.[0]?.message?.content || '').trim();
            if (!text) {
                throw new AiProviderError('OpenAI returned an empty response.', {
                    status: 503,
                    code: 'AI_EMPTY_RESPONSE',
                    retryable: true,
                });
            }

            const usage: AiUsageInfo | undefined = data.usage
                ? {
                      promptTokens: data.usage.prompt_tokens,
                      completionTokens: data.usage.completion_tokens,
                      totalTokens: data.usage.total_tokens,
                  }
                : undefined;

            return { provider: 'openai', model: req.model, text, usage };
        },

        async streamText(
            req: AiGenerateRequest,
            onEvent: (event: AiStreamEvent) => void
        ): Promise<AiNormalizedResult> {
            let response: Response;
            try {
                response = await fetchFn('https://api.openai.com/v1/chat/completions', {
                    method: 'POST',
                    headers: {
                        'Content-Type': 'application/json',
                        Authorization: `Bearer ${req.apiKey}`,
                    },
                    body: JSON.stringify({
                        model: req.model,
                        messages: toOpenAiMessages(req.systemInstruction, req.messages),
                        temperature: req.temperature ?? 0.4,
                        max_tokens: req.maxOutputTokens ?? 1024,
                        stream: true,
                        stream_options: { include_usage: true },
                    }),
                    signal: req.signal ?? AbortSignal.timeout(45_000),
                });
            } catch (err) {
                throw new AiProviderError(
                    `Failed to reach OpenAI API: ${err instanceof Error ? err.message : 'Network failure'}`,
                    { status: 503, code: 'AI_UPSTREAM_UNREACHABLE', retryable: true }
                );
            }

            if (!response.ok) {
                const errBody = (await response.json().catch(() => ({}))) as { error?: { message?: string } };
                throw mapOpenAiError(response.status, errBody?.error?.message);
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
                        const chunk = JSON.parse(payload) as {
                            choices?: Array<{ delta?: { content?: string } }>;
                            usage?: { prompt_tokens?: number; completion_tokens?: number; total_tokens?: number };
                        };
                        const delta = chunk.choices?.[0]?.delta?.content;
                        if (delta) {
                            fullText += delta;
                            onEvent({ type: 'text_delta', delta });
                        }
                        if (chunk.usage) {
                            usage = {
                                promptTokens: chunk.usage.prompt_tokens,
                                completionTokens: chunk.usage.completion_tokens,
                                totalTokens: chunk.usage.total_tokens,
                            };
                            onEvent({ type: 'usage', ...usage });
                        }
                    } catch {
                        // Ignore partial/non-JSON SSE lines
                    }
                }
            }

            return { provider: 'openai', model: req.model, text: fullText.trim(), usage };
        },

        async transcribeAudio(req) {
            const form = new FormData();
            const ext = req.mimeType.includes('mp4') ? 'm4a' : req.mimeType.includes('ogg') ? 'ogg' : req.mimeType.includes('wav') ? 'wav' : 'webm';
            form.append('file', new Blob([new Uint8Array(req.audioBuffer)], { type: req.mimeType }), `voice.${ext}`);
            form.append('model', defaultTranscribeModel);

            let response: Response;
            try {
                response = await fetchFn('https://api.openai.com/v1/audio/transcriptions', {
                    method: 'POST',
                    headers: { Authorization: `Bearer ${req.apiKey}` },
                    body: form,
                    signal: req.signal ?? AbortSignal.timeout(30_000),
                });
            } catch (err) {
                throw new AiProviderError(
                    `Failed to reach OpenAI transcription API: ${err instanceof Error ? err.message : 'Network failure'}`,
                    { status: 503, code: 'AI_UPSTREAM_UNREACHABLE', retryable: true }
                );
            }

            const data = (await response.json().catch(() => ({}))) as { text?: string; error?: { message?: string } };
            if (!response.ok) {
                throw mapOpenAiError(response.status, data?.error?.message);
            }

            return {
                transcript: (data.text || '').trim(),
                provider: 'openai',
                model: defaultTranscribeModel,
            };
        },

        async generateImage(req) {
            const imgModel = req.model || defaultImageModel;
            let response: Response;
            try {
                response = await fetchFn('https://api.openai.com/v1/images/generations', {
                    method: 'POST',
                    headers: {
                        'Content-Type': 'application/json',
                        Authorization: `Bearer ${req.apiKey}`,
                    },
                    body: JSON.stringify({
                        model: imgModel,
                        prompt: req.prompt,
                        size: req.size || '1024x1024',
                    }),
                    signal: req.signal ?? AbortSignal.timeout(45_000),
                });
            } catch (err) {
                throw new AiProviderError(
                    `Failed to reach OpenAI image API: ${err instanceof Error ? err.message : 'Network failure'}`,
                    { status: 503, code: 'AI_UPSTREAM_UNREACHABLE', retryable: true }
                );
            }

            const data = (await response.json().catch(() => ({}))) as {
                data?: Array<{ b64_json?: string; url?: string; revised_prompt?: string }>;
                error?: { message?: string };
            };
            if (!response.ok) {
                throw mapOpenAiError(response.status, data?.error?.message);
            }
            const first = data.data?.[0];
            if (!first) {
                throw new AiProviderError('OpenAI returned no image output.', {
                    status: 503,
                    code: 'AI_EMPTY_RESPONSE',
                    retryable: false,
                });
            }
            return {
                provider: 'openai',
                model: imgModel,
                b64Json: first.b64_json,
                url: first.url,
                revisedPrompt: first.revised_prompt,
            };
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

import type { AppConfig } from '../config/env.js';
import { BadRequestError, ServiceUnavailableError } from '../plugins/errorHandler.js';

export interface AiChatMessageInput {
    senderName?: string;
    senderId?: string;
    text: string;
}

export interface GeminiDependencies {
    config: Pick<AppConfig, 'geminiApiKey' | 'geminiModel'>;
    fetchFn?: typeof fetch;
}

interface GeminiApiResponse {
    candidates?: Array<{
        content?: {
            parts?: Array<{ text?: string }>;
        };
    }>;
    error?: {
        code?: number;
        message?: string;
        status?: string;
    };
}

export function createAiService({ config, fetchFn = fetch }: GeminiDependencies) {
    function assertConfigured(): string {
        if (!config.geminiApiKey || !config.geminiApiKey.trim()) {
            throw new ServiceUnavailableError(
                'Gemini AI is not configured on the server. Set GEMINI_API_KEY in backend environment variables.',
                'AI_UNCONFIGURED'
            );
        }
        return config.geminiApiKey.trim();
    }

    async function callGemini(systemInstruction: string, userPrompt: string, temperature = 0.4): Promise<string> {
        const apiKey = assertConfigured();
        const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
            config.geminiModel
        )}:generateContent?key=${encodeURIComponent(apiKey)}`;

        let response: Response;
        try {
            response = await fetchFn(endpoint, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    system_instruction: {
                        parts: [{ text: systemInstruction }],
                    },
                    contents: [
                        {
                            role: 'user',
                            parts: [{ text: userPrompt }],
                        },
                    ],
                    generationConfig: {
                        temperature,
                        maxOutputTokens: 1024,
                    },
                }),
                signal: AbortSignal.timeout(20_000),
            });
        } catch (err) {
            const msg = err instanceof Error ? err.message : 'Network failure';
            throw new ServiceUnavailableError(`Failed to reach Gemini API: ${msg}`, 'AI_UPSTREAM_UNREACHABLE');
        }

        const data = (await response.json().catch(() => ({}))) as GeminiApiResponse;
        if (!response.ok) {
            if (response.status === 429) {
                throw new ServiceUnavailableError('Gemini API free-tier quota exceeded. Please try again shortly.', 'AI_QUOTA_EXCEEDED');
            }
            if (response.status === 401 || response.status === 403) {
                throw new ServiceUnavailableError('Gemini API key is invalid or unauthorized.', 'AI_AUTH_FAILED');
            }
            throw new ServiceUnavailableError(
                data?.error?.message || `Gemini API returned status ${response.status}`,
                'AI_UPSTREAM_ERROR'
            );
        }

        const text = data.candidates?.[0]?.content?.parts?.map((p) => p.text || '').join('').trim();
        if (!text) {
            throw new ServiceUnavailableError('Gemini API returned an empty response', 'AI_EMPTY_RESPONSE');
        }
        return text;
    }

    return {
        getStatus() {
            return {
                configured: Boolean(config.geminiApiKey && config.geminiApiKey.trim()),
                provider: 'gemini' as const,
                model: config.geminiModel,
            };
        },

        async summarizeChat(messages: AiChatMessageInput[]) {
            if (!messages.length) {
                throw new BadRequestError('At least one message is required to summarize', 'EMPTY_MESSAGES');
            }
            const transcript = messages
                .slice(-50)
                .map((m) => `${m.senderName || m.senderId || 'Participant'}: ${m.text.slice(0, 500)}`)
                .join('\n');

            const summary = await callGemini(
                'You summarize chat transcripts concisely in 3-5 bullet points. Stay factual to the provided messages only.',
                `Summarize this conversation:\n\n${transcript}`,
                0.2
            );

            return {
                summary,
                messageCount: Math.min(messages.length, 50),
                model: config.geminiModel,
            };
        },

        async getSmartReplies(messages: AiChatMessageInput[]) {
            if (!messages.length) {
                return { suggestions: [] as string[], model: config.geminiModel };
            }
            assertConfigured();

            const recent = messages
                .slice(-10)
                .map((m) => `${m.senderName || m.senderId || 'Participant'}: ${m.text.slice(0, 300)}`)
                .join('\n');

            const raw = await callGemini(
                'Generate 3 short, natural chat reply options under 60 characters each. Respond strictly as a JSON array of 3 strings.',
                `Recent messages:\n${recent}`,
                0.6
            );

            const cleaned = raw.replace(/^```(?:json)?\s*|\s*```$/g, '').trim();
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

            return { suggestions, model: config.geminiModel };
        },

        async chat(prompt: string, history: AiChatMessageInput[] = []) {
            const trimmedPrompt = prompt.trim();
            if (!trimmedPrompt) {
                throw new BadRequestError('Prompt cannot be empty', 'EMPTY_PROMPT');
            }

            const contextLines = history
                .slice(-15)
                .map((m) => `${m.senderName || m.senderId || 'User'}: ${m.text.slice(0, 500)}`)
                .join('\n');

            const fullPrompt = contextLines
                ? `Conversation context:\n${contextLines}\n\nLatest user message:\n${trimmedPrompt}`
                : trimmedPrompt;

            const reply = await callGemini(
                'You are Nova AI inside Gossip. Be helpful, accurate, and concise.',
                fullPrompt,
                0.5
            );

            return {
                reply,
                model: config.geminiModel,
            };
        },
    };
}

export type AiService = ReturnType<typeof createAiService>;

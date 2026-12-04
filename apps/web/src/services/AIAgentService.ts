import { apiRequest, ApiClientError, isApiConfigured } from '../lib/apiClient';

export interface AiStatus {
    configured: boolean;
    provider: 'gemini';
    model?: string;
    reason?: string;
}

export class AiUnconfiguredError extends Error {
    public readonly code = 'AI_UNCONFIGURED';

    constructor(message = 'Gemini AI is not configured on the backend server.') {
        super(message);
        this.name = 'AiUnconfiguredError';
    }
}

interface InputMessageLike {
    text?: string;
    content?: string;
    senderName?: string;
    senderId?: string;
}

function normalizeMessages(messages: InputMessageLike[]) {
    return messages
        .map((m) => ({
            senderName: m.senderName,
            senderId: m.senderId,
            text: (m.text || m.content || '').trim(),
        }))
        .filter((m) => m.text.length > 0);
}

let cachedAiStatus: { configured: boolean; checkedAt: number } | null = null;
const AI_STATUS_TTL_MS = 5 * 60 * 1000;

export async function getAiStatus(): Promise<AiStatus> {
    if (!isApiConfigured) {
        return {
            configured: false,
            provider: 'gemini',
            reason: 'Backend API endpoint (VITE_API_BASE_URL) is not configured.',
        };
    }

    try {
        const status = await apiRequest<AiStatus>('/ai/status');
        cachedAiStatus = { configured: Boolean(status?.configured), checkedAt: Date.now() };
        return status;
    } catch (err) {
        if (err instanceof ApiClientError && (err.status === 401 || err.status === 503)) {
            cachedAiStatus = { configured: false, checkedAt: Date.now() };
            return {
                configured: false,
                provider: 'gemini',
                reason: err.message,
            };
        }
        return {
            configured: false,
            provider: 'gemini',
            reason: 'Backend API server is unreachable.',
        };
    }
}

export async function summarizeChat(messages: InputMessageLike[]): Promise<string> {
    const normalized = normalizeMessages(messages);
    if (normalized.length === 0) {
        return 'No text messages available to summarize.';
    }

    if (!isApiConfigured) {
        throw new AiUnconfiguredError('Gemini AI requires the backend API server (VITE_API_BASE_URL).');
    }

    try {
        const res = await apiRequest<{ summary: string }>('/ai/summarize', {
            method: 'POST',
            body: { messages: normalized },
        });
        return res.summary;
    } catch (err) {
        if (err instanceof ApiClientError && (err.code === 'AI_UNCONFIGURED' || err.status === 503)) {
            throw new AiUnconfiguredError(err.message);
        }
        throw err;
    }
}

export async function getSmartReplies(messages: InputMessageLike[]): Promise<string[]> {
    const normalized = normalizeMessages(messages);
    if (normalized.length === 0 || !isApiConfigured) {
        return [];
    }

    try {
        if (!cachedAiStatus || Date.now() - cachedAiStatus.checkedAt > AI_STATUS_TTL_MS) {
            await getAiStatus();
        }
        if (!cachedAiStatus?.configured) {
            return [];
        }

        const res = await apiRequest<{ suggestions: string[] }>('/ai/smart-replies', {
            method: 'POST',
            body: { messages: normalized },
        });
        return Array.isArray(res.suggestions) ? res.suggestions : [];
    } catch {
        // When AI is unconfigured or quota-limited, keep smart-reply suggestions empty instead of showing fake replies
        return [];
    }
}

export async function callAIAgent(prompt: string, history: InputMessageLike[] = []): Promise<string> {
    if (!isApiConfigured) {
        throw new AiUnconfiguredError('Gemini AI requires the backend API server (VITE_API_BASE_URL).');
    }

    try {
        const res = await apiRequest<{ reply: string }>('/ai/chat', {
            method: 'POST',
            body: {
                prompt: prompt.trim(),
                history: normalizeMessages(history),
            },
        });
        return res.reply;
    } catch (err) {
        if (err instanceof ApiClientError && (err.code === 'AI_UNCONFIGURED' || err.status === 503)) {
            throw new AiUnconfiguredError(err.message);
        }
        throw err;
    }
}

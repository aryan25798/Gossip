import { apiRequest, ApiClientError, isApiConfigured } from '../lib/apiClient';

export type AiAssistMode = 'rewrite' | 'tone' | 'translate' | 'explain' | 'action_items' | 'draft_reply';

export interface AiStatus {
    configured: boolean;
    provider: 'gemini';
    model?: string;
    reason?: string;
}

export class AiUnconfiguredError extends Error {
    public readonly code = 'AI_UNCONFIGURED';

    constructor(message = 'Gossip AI is currently unavailable.') {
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
            reason: 'AI features are currently offline.',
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
                reason: 'AI assistant is temporarily unavailable.',
            };
        }
        return {
            configured: false,
            provider: 'gemini',
            reason: 'Unable to reach AI assistant right now.',
        };
    }
}

export async function summarizeChat(messages: InputMessageLike[]): Promise<string> {
    const normalized = normalizeMessages(messages);
    if (normalized.length === 0) {
        return 'No text messages available to summarize.';
    }

    if (!isApiConfigured) {
        throw new AiUnconfiguredError('AI assistant is currently unavailable.');
    }

    try {
        const res = await apiRequest<{ summary: string }>('/ai/summarize', {
            method: 'POST',
            body: { messages: normalized },
        });
        return res.summary;
    } catch (err) {
        if (err instanceof ApiClientError && (err.code === 'AI_UNCONFIGURED' || err.status === 503)) {
            throw new AiUnconfiguredError('AI assistant is currently unavailable.');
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
        return [];
    }
}

export async function callAIAgent(prompt: string, history: InputMessageLike[] = []): Promise<string> {
    if (!isApiConfigured) {
        throw new AiUnconfiguredError('AI assistant is currently unavailable.');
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
            throw new AiUnconfiguredError('AI assistant is currently unavailable.');
        }
        throw err;
    }
}

export interface AiAssistParams {
    mode: AiAssistMode;
    text?: string;
    tone?: string;
    targetLanguage?: string;
    conversationId?: string;
    messages?: InputMessageLike[];
}

export async function assistWithAi(params: AiAssistParams): Promise<string> {
    if (!isApiConfigured) {
        throw new AiUnconfiguredError('AI assistant is currently unavailable.');
    }

    try {
        const res = await apiRequest<{ result: string }>('/ai/assist', {
            method: 'POST',
            body: {
                mode: params.mode,
                text: params.text?.trim() || undefined,
                tone: params.tone || undefined,
                targetLanguage: params.targetLanguage || undefined,
                conversationId: params.conversationId || undefined,
                messages: params.messages ? normalizeMessages(params.messages) : undefined,
            },
        });
        return res.result;
    } catch (err) {
        if (err instanceof ApiClientError && (err.code === 'AI_UNCONFIGURED' || err.status === 503)) {
            throw new AiUnconfiguredError('AI assistant is currently unavailable.');
        }
        throw err;
    }
}

export async function transcribeAudio(audioUrl: string, conversationId?: string): Promise<string> {
    if (!audioUrl) {
        throw new Error('Audio URL is required.');
    }
    if (!isApiConfigured) {
        throw new AiUnconfiguredError('Voice transcription requires the Gossip backend API.');
    }

    try {
        const res = await apiRequest<{ transcript: string }>('/ai/transcribe', {
            method: 'POST',
            body: {
                audioUrl,
                conversationId: conversationId || undefined,
            },
        });
        return res.transcript || '';
    } catch (err) {
        if (err instanceof ApiClientError && (err.code === 'AI_UNCONFIGURED' || err.status === 503)) {
            throw new AiUnconfiguredError('Voice transcription is currently unavailable.');
        }
        throw err;
    }
}

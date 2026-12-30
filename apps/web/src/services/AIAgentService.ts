import { apiRequest, ApiClientError, isApiConfigured } from '../lib/apiClient';
import { supabase } from '../supabase';

export type AiProviderId = 'openai' | 'gemini';
export type AiProviderPreference = 'auto' | AiProviderId;
export type AiAssistMode = 'rewrite' | 'tone' | 'translate' | 'explain' | 'action_items' | 'draft_reply';

export interface AiProviderStatus {
    id: AiProviderId;
    configured: boolean;
    enabled: boolean;
    defaultModel: string;
    source: 'platform' | 'user' | 'none';
}

export interface AiStatus {
    configured: boolean;
    provider: AiProviderId | null;
    model?: string | null;
    defaultProvider?: AiProviderPreference;
    fallbackEnabled?: boolean;
    providers?: Partial<Record<AiProviderId, AiProviderStatus>>;
    features?: Record<string, boolean>;
    reason?: string;
}

export interface AiStreamEvent {
    type: 'request_started' | 'response_started' | 'text_delta' | 'usage' | 'completed' | 'failed' | 'cancelled';
    delta?: string;
    content?: string;
    provider?: AiProviderId;
    model?: string;
    fallbackUsed?: boolean;
    code?: string;
    message?: string;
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
            provider: null,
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
                provider: null,
                reason: 'AI assistant is temporarily unavailable.',
            };
        }
        return {
            configured: false,
            provider: null,
            reason: 'Unable to reach AI assistant right now.',
        };
    }
}

export async function summarizeChat(
    messages: InputMessageLike[],
    opts: { provider?: AiProviderPreference; model?: string } = {}
): Promise<string> {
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
            body: { messages: normalized, provider: opts.provider, model: opts.model },
        });
        return res.summary;
    } catch (err) {
        if (err instanceof ApiClientError && (err.code === 'AI_UNCONFIGURED' || err.status === 503)) {
            throw new AiUnconfiguredError('AI assistant is currently unavailable.');
        }
        throw err;
    }
}

export async function getSmartReplies(
    messages: InputMessageLike[],
    opts: { provider?: AiProviderPreference } = {}
): Promise<string[]> {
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
            body: { messages: normalized, provider: opts.provider },
        });
        return Array.isArray(res.suggestions) ? res.suggestions : [];
    } catch {
        return [];
    }
}

export async function callAIAgent(
    prompt: string,
    history: InputMessageLike[] = [],
    opts: { provider?: AiProviderPreference; model?: string } = {}
): Promise<string> {
    if (!isApiConfigured) {
        throw new AiUnconfiguredError('AI assistant is currently unavailable.');
    }

    try {
        const res = await apiRequest<{ reply: string }>('/ai/chat', {
            method: 'POST',
            body: {
                prompt: prompt.trim(),
                history: normalizeMessages(history),
                provider: opts.provider,
                model: opts.model,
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

export async function streamAiChat(
    params: {
        prompt: string;
        history?: InputMessageLike[];
        provider?: AiProviderPreference;
        model?: string;
        signal?: AbortSignal;
    },
    onEvent: (event: AiStreamEvent) => void
): Promise<void> {
    if (!isApiConfigured) {
        throw new AiUnconfiguredError('AI assistant is currently unavailable.');
    }

    const baseUrl = String(import.meta.env.VITE_API_BASE_URL || '').replace(/\/+$/, '');
    const { data: { session } } = await supabase.auth.getSession();
    const token = session?.access_token;

    const response = await fetch(`${baseUrl}/api/v1/ai/chat/stream`, {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json',
            ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({
            prompt: params.prompt.trim(),
            history: normalizeMessages(params.history || []),
            provider: params.provider,
            model: params.model,
        }),
        signal: params.signal,
    });

    if (!response.ok || !response.body) {
        throw new Error(`AI streaming failed (HTTP ${response.status})`);
    }

    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';

    while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split(/\r?\n/);
        buffer = lines.pop() || '';
        for (const line of lines) {
            const trimmed = line.trim();
            if (!trimmed.startsWith('data:')) continue;
            try {
                const event = JSON.parse(trimmed.slice(5).trim()) as AiStreamEvent;
                onEvent(event);
            } catch {
                // Ignore partial frames
            }
        }
    }
}

export interface AiAssistParams {
    mode: AiAssistMode;
    text?: string;
    tone?: string;
    targetLanguage?: string;
    conversationId?: string;
    messages?: InputMessageLike[];
    provider?: AiProviderPreference;
    model?: string;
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
                provider: params.provider,
                model: params.model,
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

export async function transcribeAudio(
    audioUrl: string,
    conversationId?: string,
    provider?: AiProviderPreference
): Promise<string> {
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
                provider,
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

export interface AiConversationSummary {
    id: string;
    title: string;
    preferredProvider: AiProviderPreference;
    preferredModel: string | null;
    createdAt: string;
    updatedAt: string;
}

export interface AiMessageRecord {
    id: string;
    conversationId: string;
    role: 'user' | 'assistant' | 'tool';
    content: string;
    provider?: AiProviderId | null;
    model?: string | null;
    feedback?: 'up' | 'down' | null;
    createdAt: string;
}

export interface AiMemoryItem {
    id: string;
    key: string;
    value: string;
    enabled: boolean;
    updatedAt: string;
}

export interface UserAiCredentialSummary {
    provider: AiProviderId;
    configured: boolean;
    maskedKey: string | null;
    isEnabled: boolean;
    updatedAt: string | null;
}

export async function listAiConversations(): Promise<AiConversationSummary[]> {
    if (!isApiConfigured) return [];
    const res = await apiRequest<{ conversations: AiConversationSummary[] }>('/ai/conversations');
    return res.conversations || [];
}

export async function createAiConversation(input: {
    title?: string;
    preferredProvider?: AiProviderPreference;
    preferredModel?: string | null;
}): Promise<AiConversationSummary> {
    const res = await apiRequest<{ conversation: AiConversationSummary }>('/ai/conversations', {
        method: 'POST',
        body: input,
    });
    return res.conversation;
}

export async function getAiConversationMessages(id: string): Promise<AiMessageRecord[]> {
    if (!isApiConfigured || !id) return [];
    const res = await apiRequest<{ messages: AiMessageRecord[] }>(`/ai/conversations/${id}`);
    return res.messages || [];
}

export async function deleteAiConversation(id: string): Promise<void> {
    if (!isApiConfigured || !id) return;
    await apiRequest(`/ai/conversations/${id}`, { method: 'DELETE' });
}

export async function setAiMessageFeedback(messageId: string, feedback: 'up' | 'down' | null): Promise<void> {
    if (!isApiConfigured || !messageId) return;
    await apiRequest(`/ai/messages/${messageId}/feedback`, {
        method: 'PATCH',
        body: { feedback },
    });
}

export async function streamAiConversationMessage(
    conversationId: string,
    params: {
        prompt: string;
        history?: InputMessageLike[];
        provider?: AiProviderPreference;
        model?: string;
        signal?: AbortSignal;
    },
    onEvent: (event: AiStreamEvent & { messageId?: string }) => void
): Promise<void> {
    if (!isApiConfigured) {
        throw new AiUnconfiguredError('AI assistant is currently unavailable.');
    }

    const baseUrl = String(import.meta.env.VITE_API_BASE_URL || '').replace(/\/+$/, '');
    const { data: { session } } = await supabase.auth.getSession();
    const token = session?.access_token;

    const response = await fetch(`${baseUrl}/api/v1/ai/conversations/${conversationId}/messages/stream`, {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json',
            ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({
            prompt: params.prompt.trim(),
            history: normalizeMessages(params.history || []),
            provider: params.provider,
            model: params.model,
        }),
        signal: params.signal,
    });

    if (!response.ok || !response.body) {
        throw new Error(`AI streaming failed (HTTP ${response.status})`);
    }

    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';

    while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split(/\r?\n/);
        buffer = lines.pop() || '';
        for (const line of lines) {
            const trimmed = line.trim();
            if (!trimmed.startsWith('data:')) continue;
            try {
                const event = JSON.parse(trimmed.slice(5).trim()) as AiStreamEvent & { messageId?: string };
                onEvent(event);
            } catch {
                // Ignore partial frames
            }
        }
    }
}

export async function listAiCredentials(): Promise<UserAiCredentialSummary[]> {
    if (!isApiConfigured) return [];
    const res = await apiRequest<{ credentials: UserAiCredentialSummary[] }>('/ai/credentials');
    return res.credentials || [];
}

export async function saveAiCredential(provider: AiProviderId, apiKey: string, isEnabled = true) {
    return apiRequest<{ credential: UserAiCredentialSummary }>(`/ai/credentials/${provider}`, {
        method: 'PUT',
        body: { apiKey, isEnabled },
    });
}

export async function deleteAiCredential(provider: AiProviderId): Promise<void> {
    await apiRequest(`/ai/credentials/${provider}`, { method: 'DELETE' });
}

export async function testAiCredential(provider: AiProviderId, apiKey?: string, model?: string) {
    return apiRequest<{ ok: boolean; latencyMs: number; error?: string }>(`/ai/credentials/${provider}/test`, {
        method: 'POST',
        body: { apiKey, model },
    });
}

export async function listAiMemory(): Promise<AiMemoryItem[]> {
    if (!isApiConfigured) return [];
    const res = await apiRequest<{ items: AiMemoryItem[] }>('/ai/memory');
    return res.items || [];
}

export async function upsertAiMemory(key: string, value: string, enabled = true) {
    return apiRequest<{ item: AiMemoryItem }>('/ai/memory', {
        method: 'PUT',
        body: { key, value, enabled },
    });
}

export async function clearAiMemory(): Promise<void> {
    await apiRequest('/ai/memory', { method: 'DELETE' });
}

export async function analyzeImageWithAi(params: {
    imageUrl: string;
    prompt?: string;
    conversationId?: string;
    provider?: AiProviderPreference;
}): Promise<{ analysis: string; provider: AiProviderId; model: string; fallbackUsed?: boolean }> {
    if (!params.imageUrl) {
        throw new Error('Image URL is required.');
    }
    if (!isApiConfigured) {
        throw new AiUnconfiguredError('Image analysis requires the Gossip backend API.');
    }
    try {
        return await apiRequest<{ analysis: string; provider: AiProviderId; model: string; fallbackUsed?: boolean }>(
            '/ai/vision',
            {
                method: 'POST',
                body: {
                    imageUrl: params.imageUrl,
                    prompt: params.prompt?.trim() || undefined,
                    conversationId: params.conversationId || undefined,
                    provider: params.provider,
                },
            }
        );
    } catch (err) {
        if (err instanceof ApiClientError && (err.code === 'AI_UNCONFIGURED' || err.status === 503)) {
            throw new AiUnconfiguredError('Image analysis is currently unavailable.');
        }
        throw err;
    }
}

export async function generateImageWithAi(params: {
    prompt: string;
    provider?: AiProviderPreference;
}): Promise<{ provider: AiProviderId; model: string; b64Json?: string; url?: string; revisedPrompt?: string }> {
    if (!params.prompt.trim()) {
        throw new Error('Image prompt is required.');
    }
    if (!isApiConfigured) {
        throw new AiUnconfiguredError('Image generation requires the Gossip backend API.');
    }
    try {
        return await apiRequest<{
            provider: AiProviderId;
            model: string;
            b64Json?: string;
            url?: string;
            revisedPrompt?: string;
        }>('/ai/image', {
            method: 'POST',
            body: {
                prompt: params.prompt.trim(),
                provider: params.provider,
            },
        });
    } catch (err) {
        if (err instanceof ApiClientError && (err.code === 'AI_UNCONFIGURED' || err.status === 503)) {
            throw new AiUnconfiguredError('Image generation is currently unavailable.');
        }
        throw err;
    }
}

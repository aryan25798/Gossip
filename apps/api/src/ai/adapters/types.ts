import type { AiProviderId, AiStreamEvent, AiToolCall, AiUsageInfo } from '@gossip/shared';

export interface AiContentPart {
    type: 'text' | 'image';
    text?: string;
    mimeType?: string;
    base64Data?: string;
}

export interface AiMessageInput {
    role: 'user' | 'assistant' | 'system';
    content: string | AiContentPart[];
}

export interface AiGenerateRequest {
    apiKey: string;
    model: string;
    systemInstruction: string;
    messages: AiMessageInput[];
    temperature?: number;
    maxOutputTokens?: number;
    signal?: AbortSignal;
}

export interface AiNormalizedResult {
    provider: AiProviderId;
    model: string;
    text: string;
    toolCalls?: AiToolCall[];
    usage?: AiUsageInfo;
}

export class AiProviderError extends Error {
    public readonly status: number;
    public readonly code: string;
    public readonly retryable: boolean;
    public readonly authFailure: boolean;

    constructor(
        message: string,
        opts: { status?: number; code: string; retryable?: boolean; authFailure?: boolean }
    ) {
        super(message);
        this.name = 'AiProviderError';
        this.status = opts.status ?? 503;
        this.code = opts.code;
        this.retryable = Boolean(opts.retryable);
        this.authFailure = Boolean(opts.authFailure);
    }
}

export interface AiProviderAdapter {
    readonly id: AiProviderId;
    generateText(req: AiGenerateRequest): Promise<AiNormalizedResult>;
    streamText(
        req: AiGenerateRequest,
        onEvent: (event: AiStreamEvent) => void
    ): Promise<AiNormalizedResult>;
    transcribeAudio(req: {
        apiKey: string;
        model: string;
        audioBuffer: Buffer;
        mimeType: string;
        signal?: AbortSignal;
    }): Promise<{ transcript: string; provider: AiProviderId; model: string }>;
    generateImage?(req: {
        apiKey: string;
        model: string;
        prompt: string;
        size?: '1024x1024';
        signal?: AbortSignal;
    }): Promise<{
        provider: AiProviderId;
        model: string;
        b64Json?: string;
        url?: string;
        revisedPrompt?: string;
    }>;
    testConnection(
        apiKey: string,
        model: string
    ): Promise<{ ok: boolean; latencyMs: number; error?: string }>;
}

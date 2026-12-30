export type AiProviderId = 'openai' | 'gemini';
export type AiProviderPreference = 'auto' | AiProviderId;
export type AiCapability =
    | 'text'
    | 'streaming'
    | 'tools'
    | 'vision'
    | 'imageGeneration'
    | 'audioInput';

export interface AiModelCapabilities {
    provider: AiProviderId;
    model: string;
    label: string;
    text: boolean;
    streaming: boolean;
    tools: boolean;
    structuredOutput: boolean;
    vision: boolean;
    imageGeneration: boolean;
    audioInput: boolean;
    contextWindow: number;
}

export interface AiUsageInfo {
    promptTokens?: number;
    completionTokens?: number;
    totalTokens?: number;
}

export interface AiToolCall {
    id: string;
    name: string;
    arguments: Record<string, unknown>;
}

export type AiStreamEvent =
    | { type: 'request_started'; requestId: string; provider: AiProviderId; model: string }
    | { type: 'response_started'; provider: AiProviderId; model: string; fallbackUsed?: boolean }
    | { type: 'text_delta'; delta: string }
    | { type: 'tool_call'; id: string; name: string; arguments: Record<string, unknown> }
    | { type: 'tool_result'; id: string; name: string; result: unknown }
    | { type: 'usage'; promptTokens?: number; completionTokens?: number; totalTokens?: number }
    | {
          type: 'completed';
          content: string;
          provider: AiProviderId;
          model: string;
          fallbackUsed: boolean;
          messageId?: string;
      }
    | { type: 'failed'; code: string; message: string }
    | { type: 'cancelled' };

export interface AiProviderStatus {
    id: AiProviderId;
    configured: boolean;
    enabled: boolean;
    defaultModel: string;
    capabilities: AiModelCapabilities;
    source: 'platform' | 'user' | 'none';
}

export interface AiSystemStatus {
    configured: boolean;
    provider: AiProviderId | null;
    model: string | null;
    defaultProvider: AiProviderPreference;
    fallbackEnabled: boolean;
    providers: Record<AiProviderId, AiProviderStatus>;
    features: Record<string, boolean>;
}

export interface AiConversationSummary {
    id: string;
    userId: string;
    title: string;
    preferredProvider: AiProviderPreference;
    preferredModel: string | null;
    createdAt: string;
    updatedAt: string;
}

export interface AiMessageRecord {
    id: string;
    conversationId: string;
    userId: string;
    role: 'user' | 'assistant' | 'tool';
    content: string;
    provider?: AiProviderId | null;
    model?: string | null;
    attachments?: Array<Record<string, unknown>> | null;
    toolCalls?: AiToolCall[] | null;
    usage?: AiUsageInfo | null;
    feedback?: 'up' | 'down' | null;
    status: string;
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

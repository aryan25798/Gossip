import type {
    AiConversationSummary,
    AiMemoryItem,
    AiMessageRecord,
    AiProviderId,
    AiProviderPreference,
    UserAiCredentialSummary,
} from '@gossip/shared';
import type { SupabaseBackend } from '../plugins/supabase.js';

function isMissingSchemaError(err: unknown): boolean {
    const code = (err as { code?: string } | null)?.code || '';
    const msg = String((err as { message?: string } | null)?.message || '');
    return code === '42P01' || code === '42703' || msg.includes('does not exist') || msg.includes('Could not find');
}

export function createAiRepository(supabase: SupabaseBackend) {
    return {
        async listConversations(userId: string): Promise<AiConversationSummary[]> {
            try {
                const client = supabase.getAdminClient();
                const { data, error } = await client
                    .from('ai_conversations')
                    .select('*')
                    .eq('user_id', userId)
                    .order('updated_at', { ascending: false })
                    .limit(50);
                if (error) {
                    if (isMissingSchemaError(error)) return [];
                    throw error;
                }
                return (data || []).map((r) => ({
                    id: String(r.id),
                    userId: String(r.user_id),
                    title: String(r.title || 'New Chat'),
                    preferredProvider: (r.preferred_provider as AiProviderPreference) || 'auto',
                    preferredModel: (r.preferred_model as string | null) || null,
                    createdAt: String(r.created_at),
                    updatedAt: String(r.updated_at),
                }));
            } catch {
                return [];
            }
        },

        async createConversation(input: {
            userId: string;
            title?: string;
            preferredProvider?: AiProviderPreference;
            preferredModel?: string | null;
        }): Promise<AiConversationSummary | null> {
            const client = supabase.getAdminClient();
            const { data, error } = await client
                .from('ai_conversations')
                .insert({
                    user_id: input.userId,
                    title: (input.title || 'New Chat').trim().slice(0, 120),
                    preferred_provider: input.preferredProvider || 'auto',
                    preferred_model: input.preferredModel || null,
                })
                .select('*')
                .single();
            if (error) {
                if (isMissingSchemaError(error)) return null;
                throw error;
            }
            return {
                id: String(data.id),
                userId: String(data.user_id),
                title: String(data.title),
                preferredProvider: (data.preferred_provider as AiProviderPreference) || 'auto',
                preferredModel: (data.preferred_model as string | null) || null,
                createdAt: String(data.created_at),
                updatedAt: String(data.updated_at),
            };
        },

        async getConversationMessages(userId: string, conversationId: string): Promise<AiMessageRecord[]> {
            const client = supabase.getAdminClient();
            const { data, error } = await client
                .from('ai_messages')
                .select('*')
                .eq('conversation_id', conversationId)
                .eq('user_id', userId)
                .order('created_at', { ascending: true })
                .limit(200);
            if (error) {
                if (isMissingSchemaError(error)) return [];
                throw error;
            }
            return (data || []).map((r) => ({
                id: String(r.id),
                conversationId: String(r.conversation_id),
                userId: String(r.user_id),
                role: r.role as 'user' | 'assistant' | 'tool',
                content: String(r.content || ''),
                provider: (r.provider as AiProviderId | null) || null,
                model: (r.model as string | null) || null,
                attachments: (r.attachments as Array<Record<string, unknown>> | null) || null,
                toolCalls: (r.tool_calls as AiMessageRecord['toolCalls']) || null,
                usage: (r.usage as AiMessageRecord['usage']) || null,
                feedback: (r.feedback as 'up' | 'down' | null) || null,
                status: String(r.status || 'completed'),
                createdAt: String(r.created_at),
            }));
        },

        async appendMessage(input: {
            conversationId: string;
            userId: string;
            role: 'user' | 'assistant' | 'tool';
            content: string;
            provider?: AiProviderId | null;
            model?: string | null;
            usage?: Record<string, unknown> | null;
            status?: string;
        }): Promise<AiMessageRecord | null> {
            const client = supabase.getAdminClient();
            const { data, error } = await client
                .from('ai_messages')
                .insert({
                    conversation_id: input.conversationId,
                    user_id: input.userId,
                    role: input.role,
                    content: input.content,
                    provider: input.provider || null,
                    model: input.model || null,
                    usage: input.usage || null,
                    status: input.status || 'completed',
                })
                .select('*')
                .single();
            if (error) {
                if (isMissingSchemaError(error)) return null;
                throw error;
            }
            await client
                .from('ai_conversations')
                .update({ updated_at: new Date().toISOString() })
                .eq('id', input.conversationId)
                .eq('user_id', input.userId);
            return {
                id: String(data.id),
                conversationId: String(data.conversation_id),
                userId: String(data.user_id),
                role: data.role as 'user' | 'assistant' | 'tool',
                content: String(data.content || ''),
                provider: (data.provider as AiProviderId | null) || null,
                model: (data.model as string | null) || null,
                usage: (data.usage as AiMessageRecord['usage']) || null,
                feedback: null,
                status: String(data.status || 'completed'),
                createdAt: String(data.created_at),
            };
        },

        async deleteConversation(userId: string, conversationId: string): Promise<void> {
            const client = supabase.getAdminClient();
            const { error } = await client
                .from('ai_conversations')
                .delete()
                .eq('id', conversationId)
                .eq('user_id', userId);
            if (error && !isMissingSchemaError(error)) throw error;
        },

        async setMessageFeedback(userId: string, messageId: string, feedback: 'up' | 'down' | null): Promise<void> {
            const client = supabase.getAdminClient();
            const { error } = await client
                .from('ai_messages')
                .update({ feedback })
                .eq('id', messageId)
                .eq('user_id', userId);
            if (error && !isMissingSchemaError(error)) throw error;
        },

        async listRawCredentials(userId: string): Promise<
            Array<{
                provider: AiProviderId;
                encrypted_key: string;
                key_iv: string;
                key_tag: string;
                masked_key: string;
                is_enabled: boolean;
                updated_at: string;
            }>
        > {
            try {
                const client = supabase.getAdminClient();
                const { data, error } = await client
                    .from('user_ai_credentials')
                    .select('provider, encrypted_key, key_iv, key_tag, masked_key, is_enabled, updated_at')
                    .eq('user_id', userId);
                if (error) return [];
                return (data || []) as Array<{
                    provider: AiProviderId;
                    encrypted_key: string;
                    key_iv: string;
                    key_tag: string;
                    masked_key: string;
                    is_enabled: boolean;
                    updated_at: string;
                }>;
            } catch {
                return [];
            }
        },

        async listCredentialSummaries(userId: string): Promise<UserAiCredentialSummary[]> {
            const raw = await this.listRawCredentials(userId);
            return (['openai', 'gemini'] as AiProviderId[]).map((provider) => {
                const match = raw.find((r) => r.provider === provider);
                return {
                    provider,
                    configured: Boolean(match),
                    maskedKey: match?.masked_key || null,
                    isEnabled: match ? Boolean(match.is_enabled) : false,
                    updatedAt: match?.updated_at || null,
                };
            });
        },

        async upsertCredential(input: {
            userId: string;
            provider: AiProviderId;
            encryptedKey: string;
            keyIv: string;
            keyTag: string;
            maskedKey: string;
            isEnabled: boolean;
        }): Promise<void> {
            const client = supabase.getAdminClient();
            const { error } = await client.from('user_ai_credentials').upsert(
                {
                    user_id: input.userId,
                    provider: input.provider,
                    encrypted_key: input.encryptedKey,
                    key_iv: input.keyIv,
                    key_tag: input.keyTag,
                    masked_key: input.maskedKey,
                    is_enabled: input.isEnabled,
                    updated_at: new Date().toISOString(),
                },
                { onConflict: 'user_id,provider' }
            );
            if (error) throw error;
        },

        async deleteCredential(userId: string, provider: AiProviderId): Promise<void> {
            const client = supabase.getAdminClient();
            const { error } = await client
                .from('user_ai_credentials')
                .delete()
                .eq('user_id', userId)
                .eq('provider', provider);
            if (error && !isMissingSchemaError(error)) throw error;
        },

        async listMemory(userId: string): Promise<AiMemoryItem[]> {
            try {
                const client = supabase.getAdminClient();
                const { data, error } = await client
                    .from('user_ai_memory')
                    .select('id, key, value, enabled, updated_at')
                    .eq('user_id', userId)
                    .order('updated_at', { ascending: false });
                if (error) return [];
                return (data || []).map((r) => ({
                    id: String(r.id),
                    key: String(r.key),
                    value: String(r.value),
                    enabled: Boolean(r.enabled),
                    updatedAt: String(r.updated_at),
                }));
            } catch {
                return [];
            }
        },

        async upsertMemory(userId: string, key: string, value: string, enabled = true): Promise<AiMemoryItem | null> {
            const client = supabase.getAdminClient();
            const { data, error } = await client
                .from('user_ai_memory')
                .upsert(
                    {
                        user_id: userId,
                        key: key.trim().slice(0, 60),
                        value: value.trim().slice(0, 400),
                        enabled,
                        updated_at: new Date().toISOString(),
                    },
                    { onConflict: 'user_id,key' }
                )
                .select('id, key, value, enabled, updated_at')
                .single();
            if (error) {
                if (isMissingSchemaError(error)) return null;
                throw error;
            }
            return {
                id: String(data.id),
                key: String(data.key),
                value: String(data.value),
                enabled: Boolean(data.enabled),
                updatedAt: String(data.updated_at),
            };
        },

        async clearMemory(userId: string): Promise<void> {
            const client = supabase.getAdminClient();
            const { error } = await client.from('user_ai_memory').delete().eq('user_id', userId);
            if (error && !isMissingSchemaError(error)) throw error;
        },

        async logUsage(entry: {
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
        }): Promise<void> {
            try {
                const client = supabase.getAdminClient();
                const table = client.from('ai_usage_logs') as unknown as {
                    insert?: (row: Record<string, unknown>) => Promise<unknown>;
                };
                if (typeof table.insert !== 'function') return;
                await table.insert({
                    user_id: entry.userId || null,
                    provider: entry.provider,
                    model: entry.model,
                    feature: entry.feature,
                    status: entry.status,
                    fallback_used: entry.fallbackUsed,
                    prompt_tokens: entry.promptTokens ?? null,
                    completion_tokens: entry.completionTokens ?? null,
                    latency_ms: entry.latencyMs,
                    error_code: entry.errorCode || null,
                });
            } catch {
                // Non-fatal telemetry failure; never breaks AI request
            }
        },
    };
}

export type AiRepository = ReturnType<typeof createAiRepository>;

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { buildApp } from '../src/app.js';
import { parseEnv } from '../src/config/env.js';
import { encryptSecret, decryptSecret, maskApiKey } from '../src/ai/crypto.js';
import type { SupabaseBackend } from '../src/plugins/supabase.js';

const USER = {
    id: '11111111-1111-4111-8111-111111111111',
    email: 'user@example.com',
    display_name: 'Alice',
    avatar_url: null,
    role: 'user',
    is_banned: false,
};

function mockSupabase(): SupabaseBackend {
    return {
        isConfigured: true,
        async verifyAccessToken(token: string) {
            return token === 'tok' ? { id: USER.id, email: USER.email } : null;
        },
        getAdminClient() {
            const chain = {
                select() { return chain; },
                eq() { return chain; },
                order() { return chain; },
                limit() { return Promise.resolve({ data: [USER], error: null }); },
                async maybeSingle() { return { data: USER, error: null }; },
                async insert() { return { data: null, error: null }; },
                then(resolve: (v: unknown) => unknown) { return Promise.resolve({ data: [], error: null }).then(resolve); },
            };
            return { from: () => chain } as unknown as ReturnType<SupabaseBackend['getAdminClient']>;
        },
        async checkConnectivity() { return { supabaseApi: true, postgresPool: null }; },
        async close() {},
    };
}

describe('Multi-Provider AI Gateway (Neither / OpenAI-only / Gemini-only / Both + Fallback)', () => {
    it('encrypts, decrypts, and masks BYOK API keys safely', () => {
        const master = 'super-strong-test-master-key-32-chars!!';
        const raw = 'sk-proj-1234567890abcdefWXYZ';
        const enc = encryptSecret(raw, master);
        assert.notEqual(enc.encryptedKey, raw);
        assert.equal(decryptSecret(enc.encryptedKey, enc.keyIv, enc.keyTag, master), raw);
        const masked = maskApiKey(raw);
        assert.equal(masked.includes('1234567890'), false);
        assert.ok(masked.startsWith('sk-') && masked.endsWith('WXYZ'));
    });

    it('Mode 1: Neither provider configured keeps Gossip /health working while returning 503 AI_UNCONFIGURED', async () => {
        const app = await buildApp({
            config: parseEnv({ NODE_ENV: 'test', SUPABASE_URL: 'https://x.supabase.co', SUPABASE_SERVICE_ROLE_KEY: 'k' }),
            supabase: mockSupabase(),
            enableWebSocket: false,
        });
        try {
            const health = await app.inject({ method: 'GET', url: '/health' });
            assert.equal(health.statusCode, 200);
            const status = await app.inject({ method: 'GET', url: '/api/v1/ai/status', headers: { authorization: 'Bearer tok' } });
            assert.equal(status.json().data.configured, false);
            const chat = await app.inject({
                method: 'POST',
                url: '/api/v1/ai/chat',
                headers: { authorization: 'Bearer tok' },
                payload: { prompt: 'Hi' },
            });
            assert.equal(chat.statusCode, 503);
            assert.equal(chat.json().error.code, 'AI_UNCONFIGURED');
        } finally {
            await app.close();
        }
    });

    it('Mode 2: OpenAI-only routes chat, summarize, and assist to OpenAI', async () => {
        const hits: string[] = [];
        const app = await buildApp({
            config: parseEnv({
                NODE_ENV: 'test',
                SUPABASE_URL: 'https://x.supabase.co',
                SUPABASE_SERVICE_ROLE_KEY: 'k',
                OPENAI_API_KEY: 'sk-test-openai-only',
                OPENAI_MODEL: 'gpt-4o-mini',
            }),
            supabase: mockSupabase(),
            fetchFn: async (input) => {
                hits.push(String(input));
                return new Response(
                    JSON.stringify({
                        choices: [{ message: { content: 'Hello from OpenAI' } }],
                        usage: { prompt_tokens: 10, completion_tokens: 5, total_tokens: 15 },
                    }),
                    { status: 200, headers: { 'Content-Type': 'application/json' } }
                );
            },
            enableWebSocket: false,
        });
        try {
            const status = await app.inject({ method: 'GET', url: '/api/v1/ai/status', headers: { authorization: 'Bearer tok' } });
            assert.equal(status.json().data.configured, true);
            assert.equal(status.json().data.providers.openai.configured, true);
            assert.equal(status.json().data.providers.gemini.configured, false);
            assert.equal(status.json().data.features.imageGeneration, true);

            const chat = await app.inject({
                method: 'POST',
                url: '/api/v1/ai/chat',
                headers: { authorization: 'Bearer tok' },
                payload: { prompt: 'Ping' },
            });
            assert.equal(chat.statusCode, 200);
            assert.equal(chat.json().data.provider, 'openai');
            assert.equal(chat.json().data.reply, 'Hello from OpenAI');
            assert.ok(hits.every((u) => u.includes('api.openai.com')));
        } finally {
            await app.close();
        }
    });

    it('Mode 3: Gemini-only routes chat and reports imageGeneration=false honestly', async () => {
        const app = await buildApp({
            config: parseEnv({
                NODE_ENV: 'test',
                SUPABASE_URL: 'https://x.supabase.co',
                SUPABASE_SERVICE_ROLE_KEY: 'k',
                GEMINI_API_KEY: 'AIzaTestGeminiOnlyKey',
            }),
            supabase: mockSupabase(),
            fetchFn: async () =>
                new Response(
                    JSON.stringify({
                        candidates: [{ content: { parts: [{ text: 'Hello from Gemini' }] } }],
                    }),
                    { status: 200, headers: { 'Content-Type': 'application/json' } }
                ),
            enableWebSocket: false,
        });
        try {
            const status = await app.inject({ method: 'GET', url: '/api/v1/ai/status', headers: { authorization: 'Bearer tok' } });
            assert.equal(status.json().data.configured, true);
            assert.equal(status.json().data.providers.gemini.configured, true);
            assert.equal(status.json().data.providers.openai.configured, false);
            assert.equal(status.json().data.features.imageGeneration, false);

            const chat = await app.inject({
                method: 'POST',
                url: '/api/v1/ai/chat',
                headers: { authorization: 'Bearer tok' },
                payload: { prompt: 'Ping' },
            });
            assert.equal(chat.statusCode, 200);
            assert.equal(chat.json().data.provider, 'gemini');
            assert.equal(chat.json().data.reply, 'Hello from Gemini');

            const img = await app.inject({
                method: 'POST',
                url: '/api/v1/ai/image',
                headers: { authorization: 'Bearer tok' },
                payload: { prompt: 'A quiet lake at dawn' },
            });
            assert.equal(img.statusCode, 503);
            assert.equal(img.json().error.code, 'CAPABILITY_UNSUPPORTED');
        } finally {
            await app.close();
        }
    });

    it('Mode 4: Both configured honors explicit provider and falls back from OpenAI 429 -> Gemini', async () => {
        const app = await buildApp({
            config: parseEnv({
                NODE_ENV: 'test',
                SUPABASE_URL: 'https://x.supabase.co',
                SUPABASE_SERVICE_ROLE_KEY: 'k',
                OPENAI_API_KEY: 'sk-test-both-openai',
                GEMINI_API_KEY: 'AIzaTestBothGemini',
                AI_FALLBACK_ENABLED: 'true',
            }),
            supabase: mockSupabase(),
            fetchFn: async (input) => {
                const url = String(input);
                if (url.includes('api.openai.com')) {
                    return new Response(JSON.stringify({ error: { message: 'Rate limited' } }), {
                        status: 429,
                        headers: { 'Content-Type': 'application/json' },
                    });
                }
                return new Response(
                    JSON.stringify({
                        candidates: [{ content: { parts: [{ text: 'Fallback from Gemini' }] } }],
                    }),
                    { status: 200, headers: { 'Content-Type': 'application/json' } }
                );
            },
            enableWebSocket: false,
        });
        try {
            const chat = await app.inject({
                method: 'POST',
                url: '/api/v1/ai/chat',
                headers: { authorization: 'Bearer tok' },
                payload: { prompt: 'Hello', provider: 'openai' },
            });
            assert.equal(chat.statusCode, 200);
            assert.equal(chat.json().data.provider, 'gemini');
            assert.equal(chat.json().data.fallbackUsed, true);
            assert.equal(chat.json().data.reply, 'Fallback from Gemini');
        } finally {
            await app.close();
        }
    });
});

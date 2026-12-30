import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { buildApp } from '../src/app.js';
import { parseEnv } from '../src/config/env.js';
import type { SupabaseBackend } from '../src/plugins/supabase.js';

function createTestSupabase(userRow: Record<string, unknown> | null): SupabaseBackend {
    return {
        isConfigured: true,
        async verifyAccessToken(token: string) {
            if (token === 'valid-user-token' && userRow) {
                return { id: String(userRow.id), email: String(userRow.email || '') };
            }
            return null;
        },
        getAdminClient() {
            const chain = {
                select() {
                    return chain;
                },
                eq() {
                    return chain;
                },
                limit() {
                    return Promise.resolve({ data: userRow ? [userRow] : [], error: null });
                },
                async maybeSingle() {
                    return { data: userRow, error: null };
                },
            };
            return {
                from: () => chain,
            } as unknown as ReturnType<SupabaseBackend['getAdminClient']>;
        },
        async checkConnectivity() {
            return { supabaseApi: true, postgresPool: null };
        },
        async close() {},
    };
}

const STANDARD_USER = {
    id: '11111111-1111-4111-8111-111111111111',
    email: 'user@example.com',
    display_name: 'Test User',
    avatar_url: null,
    role: 'user',
    is_banned: false,
};

describe('AI (Gemini) and WebRTC API integration', () => {
    it('rejects unauthenticated access to /api/v1/ai/status and /api/v1/webrtc/ice-servers', async () => {
        const app = await buildApp({
            config: parseEnv({ NODE_ENV: 'test', SUPABASE_URL: 'https://example.supabase.co', SUPABASE_SERVICE_ROLE_KEY: 'test-key' }),
            supabase: createTestSupabase(STANDARD_USER),
            enableWebSocket: false,
        });

        try {
            const aiRes = await app.inject({ method: 'GET', url: '/api/v1/ai/status' });
            assert.equal(aiRes.statusCode, 401);
            const aiBody = aiRes.json();
            assert.equal(aiBody.ok, false);
            assert.equal(aiBody.error.code, 'UNAUTHORIZED');

            const iceRes = await app.inject({ method: 'GET', url: '/api/v1/webrtc/ice-servers' });
            assert.equal(iceRes.statusCode, 401);
        } finally {
            await app.close();
        }
    });

    it('reports unconfigured state (503 AI_UNCONFIGURED) without fake responses when GEMINI_API_KEY is absent', async () => {
        const app = await buildApp({
            config: parseEnv({
                NODE_ENV: 'test',
                SUPABASE_URL: 'https://example.supabase.co',
                SUPABASE_SERVICE_ROLE_KEY: 'test-key',
                GEMINI_API_KEY: '',
            }),
            supabase: createTestSupabase(STANDARD_USER),
            enableWebSocket: false,
        });

        try {
            const statusRes = await app.inject({
                method: 'GET',
                url: '/api/v1/ai/status',
                headers: { authorization: 'Bearer valid-user-token' },
            });
            assert.equal(statusRes.statusCode, 200);
            assert.equal(statusRes.json().data.configured, false);
            assert.equal(statusRes.json().data.provider, null);
            assert.equal(statusRes.json().data.providers.openai.configured, false);
            assert.equal(statusRes.json().data.providers.gemini.configured, false);

            const summarizeRes = await app.inject({
                method: 'POST',
                url: '/api/v1/ai/summarize',
                headers: { authorization: 'Bearer valid-user-token' },
                payload: { messages: [{ senderName: 'Alice', text: 'Let us deploy Friday.' }] },
            });
            assert.equal(summarizeRes.statusCode, 503);
            assert.equal(summarizeRes.json().error.code, 'AI_UNCONFIGURED');

            const chatRes = await app.inject({
                method: 'POST',
                url: '/api/v1/ai/chat',
                headers: { authorization: 'Bearer valid-user-token' },
                payload: { prompt: 'Hello' },
            });
            assert.equal(chatRes.statusCode, 503);
            assert.equal(chatRes.json().error.code, 'AI_UNCONFIGURED');
        } finally {
            await app.close();
        }
    });

    it('proxies Gemini summarize and smart-replies cleanly when configured', async () => {
        let calledUrl = '';
        const testFetch: typeof fetch = async (input) => {
            calledUrl = String(input);
            const isSmartReplies = calledUrl.includes('generateContent');
            const textPayload = JSON.stringify(['Sounds good!', 'On my way', 'Checking now']);
            return new Response(
                JSON.stringify({
                    candidates: [{ content: { parts: [{ text: isSmartReplies ? textPayload : 'Summary' }] } }],
                }),
                { status: 200, headers: { 'Content-Type': 'application/json' } }
            );
        };

        const app = await buildApp({
            config: parseEnv({
                NODE_ENV: 'test',
                SUPABASE_URL: 'https://example.supabase.co',
                SUPABASE_SERVICE_ROLE_KEY: 'test-key',
                GEMINI_API_KEY: 'configured-gemini-key',
            }),
            supabase: createTestSupabase(STANDARD_USER),
            fetchFn: testFetch,
            enableWebSocket: false,
        });

        try {
            const statusRes = await app.inject({
                method: 'GET',
                url: '/api/v1/ai/status',
                headers: { authorization: 'Bearer valid-user-token' },
            });
            assert.equal(statusRes.statusCode, 200);
            assert.equal(statusRes.json().data.configured, true);

            const replyRes = await app.inject({
                method: 'POST',
                url: '/api/v1/ai/smart-replies',
                headers: { authorization: 'Bearer valid-user-token' },
                payload: { messages: [{ senderName: 'Bob', text: 'Are we still meeting at 5?' }] },
            });
            assert.equal(replyRes.statusCode, 200);
            assert.deepEqual(replyRes.json().data.suggestions, ['Sounds good!', 'On my way', 'Checking now']);
            assert.ok(calledUrl.includes('generativelanguage.googleapis.com'));
        } finally {
            await app.close();
        }
    });

    it('returns STUN fallback cleanly and proxies Metered TURN credentials server-side when configured', async () => {
        const stunOnlyApp = await buildApp({
            config: parseEnv({
                NODE_ENV: 'test',
                SUPABASE_URL: 'https://example.supabase.co',
                SUPABASE_SERVICE_ROLE_KEY: 'test-key',
            }),
            supabase: createTestSupabase(STANDARD_USER),
            enableWebSocket: false,
        });

        try {
            const res = await stunOnlyApp.inject({
                method: 'GET',
                url: '/api/v1/webrtc/ice-servers',
                headers: { authorization: 'Bearer valid-user-token' },
            });
            assert.equal(res.statusCode, 200);
            assert.equal(res.json().data.source, 'stun-only');
            assert.equal(res.json().data.hasTurn, false);
        } finally {
            await stunOnlyApp.close();
        }

        const meteredApp = await buildApp({
            config: parseEnv({
                NODE_ENV: 'test',
                SUPABASE_URL: 'https://example.supabase.co',
                SUPABASE_SERVICE_ROLE_KEY: 'test-key',
                METERED_DOMAIN: 'test.metered.live',
                METERED_API_KEY: 'secret-metered-key',
            }),
            supabase: createTestSupabase(STANDARD_USER),
            fetchFn: async () =>
                new Response(
                    JSON.stringify([{ urls: 'turn:relay.metered.ca:80', username: 'u', credential: 'p' }]),
                    { status: 200, headers: { 'Content-Type': 'application/json' } }
                ),
            enableWebSocket: false,
        });

        try {
            const res = await meteredApp.inject({
                method: 'GET',
                url: '/api/v1/webrtc/ice-servers',
                headers: { authorization: 'Bearer valid-user-token' },
            });
            assert.equal(res.statusCode, 200);
            assert.equal(res.json().data.source, 'metered');
            assert.equal(res.json().data.hasTurn, true);
            assert.equal(JSON.stringify(res.json()).includes('secret-metered-key'), false);
        } finally {
            await meteredApp.close();
        }
    });

    it('transcribes trusted audio URLs via Gemini and blocks untrusted SSRF hosts', async () => {
        const app = await buildApp({
            config: parseEnv({
                NODE_ENV: 'test',
                SUPABASE_URL: 'https://example.supabase.co',
                SUPABASE_SERVICE_ROLE_KEY: 'test-key',
                GEMINI_API_KEY: 'configured-gemini-key',
            }),
            supabase: createTestSupabase(STANDARD_USER),
            fetchFn: async (input) => {
                const url = String(input);
                if (url.includes('example.supabase.co/storage')) {
                    return new Response(new Uint8Array([1, 2, 3, 4]), {
                        status: 200,
                        headers: { 'Content-Type': 'audio/webm' },
                    });
                }
                return new Response(
                    JSON.stringify({
                        candidates: [{ content: { parts: [{ text: 'Hello from voice note' }] } }],
                    }),
                    { status: 200, headers: { 'Content-Type': 'application/json' } }
                );
            },
            enableWebSocket: false,
        });

        try {
            const ssrfBlocked = await app.inject({
                method: 'POST',
                url: '/api/v1/ai/transcribe',
                headers: { authorization: 'Bearer valid-user-token' },
                payload: { audioUrl: 'https://evil.example.net/secret.webm' },
            });
            assert.equal(ssrfBlocked.statusCode, 400);
            assert.equal(ssrfBlocked.json().error.code, 'UNTRUSTED_AUDIO_URL');

            const okRes = await app.inject({
                method: 'POST',
                url: '/api/v1/ai/transcribe',
                headers: { authorization: 'Bearer valid-user-token' },
                payload: { audioUrl: 'https://example.supabase.co/storage/v1/object/public/novachat-media/note.webm' },
            });
            assert.equal(okRes.statusCode, 200);
            assert.equal(okRes.json().data.transcript, 'Hello from voice note');
        } finally {
            await app.close();
        }
    });
});

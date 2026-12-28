import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { buildApp } from '../src/app.js';
import { parseEnv } from '../src/config/env.js';
import type { SupabaseBackend } from '../src/plugins/supabase.js';

const ALICE_ID = '11111111-1111-4111-8111-111111111111';
const BOB_ID = '22222222-2222-4222-8222-222222222222';
const STRANGER_ID = '33333333-3333-4333-8333-333333333333';
const CONV_ID = '44444444-4444-4444-8444-444444444444';

function makeQueryChain(rows: Record<string, unknown>[], singleError: Record<string, unknown> | null = null) {
    const chain: Record<string, unknown> = {
        select() { return chain; },
        insert() { return chain; },
        update() { return chain; },
        upsert() { return chain; },
        delete() { return chain; },
        eq() { return chain; },
        neq() { return chain; },
        in() { return chain; },
        or() { return chain; },
        gt() { return chain; },
        ilike() { return chain; },
        order() { return chain; },
        range() { return Promise.resolve({ data: rows, count: rows.length, error: singleError }); },
        limit() { return Promise.resolve({ data: rows, error: singleError }); },
        maybeSingle() { return Promise.resolve({ data: rows[0] ?? null, error: singleError }); },
        single() { return Promise.resolve({ data: rows[0] ?? null, error: singleError }); },
        then(onFulfilled: (v: unknown) => unknown, onRejected?: (e: unknown) => unknown) {
            return Promise.resolve({ data: rows, count: rows.length, error: singleError }).then(onFulfilled, onRejected);
        },
    };
    return chain;
}

function createMockSupabase(options?: {
    isMember?: boolean;
    isBlocked?: boolean;
    statuses?: Record<string, unknown>[];
    missingSchema?: boolean;
}): SupabaseBackend {
    const users: Record<string, Record<string, unknown>> = {
        [ALICE_ID]: { id: ALICE_ID, email: 'alice@example.com', display_name: 'Alice', role: 'user', is_banned: false },
        [BOB_ID]: { id: BOB_ID, email: 'bob@example.com', display_name: 'Bob', role: 'user', is_banned: false },
        [STRANGER_ID]: { id: STRANGER_ID, email: 'stranger@example.com', display_name: 'Stranger', role: 'user', is_banned: false },
    };

    const statuses = options?.statuses ?? [
        {
            id: '55555555-5555-4555-8555-555555555555',
            user_id: BOB_ID,
            type: 'text',
            content: 'Friends only status',
            caption: '',
            background: '#111827',
            privacy: 'friends',
            expires_at: new Date(Date.now() + 3600_000).toISOString(),
            created_at: new Date().toISOString(),
            viewed_by: [],
            reactions: [],
            users: { id: BOB_ID, display_name: 'Bob', avatar_url: null },
        },
        {
            id: '66666666-6666-4666-8666-666666666666',
            user_id: BOB_ID,
            type: 'text',
            content: 'Private only_me status',
            caption: '',
            background: '#111827',
            privacy: 'only_me',
            expires_at: new Date(Date.now() + 3600_000).toISOString(),
            created_at: new Date().toISOString(),
            viewed_by: [],
            reactions: [],
            users: { id: BOB_ID, display_name: 'Bob', avatar_url: null },
        },
    ];

    return {
        isConfigured: true,
        async verifyAccessToken(token: string) {
            if (token === 'alice-token') return { id: ALICE_ID, email: 'alice@example.com' };
            if (token === 'bob-token') return { id: BOB_ID, email: 'bob@example.com' };
            return null;
        },
        getAdminClient() {
            return {
                from(table: string) {
                    if (table === 'users') {
                        const rows = [users[ALICE_ID]];
                        return {
                            ...makeQueryChain(rows),
                            eq(col: string, val: string) {
                                if (col === 'id' && users[val]) return makeQueryChain([users[val]]);
                                return makeQueryChain([]);
                            },
                        };
                    }
                    if (table === 'conversation_participants') {
                        return makeQueryChain(options?.isMember ? [{ role: 'member', conversation_id: CONV_ID, user_id: ALICE_ID }] : []);
                    }
                    if (table === 'contacts') {
                        if (options?.isBlocked) {
                            return makeQueryChain([{ user_id: BOB_ID, contact_user_id: ALICE_ID, status: 'blocked' }]);
                        }
                        return makeQueryChain([{ user_id: ALICE_ID, contact_user_id: BOB_ID, status: 'accepted' }]);
                    }
                    if (table === 'user_statuses') {
                        return makeQueryChain(statuses);
                    }
                    if (table === 'user_preferences' && options?.missingSchema) {
                        return makeQueryChain([], { code: '42P01', message: 'relation "user_preferences" does not exist' });
                    }
                    if (table === 'admin_audit_logs') {
                        return makeQueryChain([{ id: 'audit-1' }]);
                    }
                    return makeQueryChain([]);
                },
            } as unknown as ReturnType<SupabaseBackend['getAdminClient']>;
        },
        async checkConnectivity() {
            return { supabaseApi: true, postgresPool: null };
        },
        async close() {},
    };
}

const TEST_CONFIG = parseEnv({
    NODE_ENV: 'test',
    SUPABASE_URL: 'https://example.supabase.co',
    SUPABASE_SERVICE_ROLE_KEY: 'test-key',
    GEMINI_API_KEY: '',
});

describe('Production hardening & feature endpoints', () => {
    it('blocks non-admin system notifications and rejects unsafe notification URLs', async () => {
        const app = await buildApp({
            config: TEST_CONFIG,
            supabase: createMockSupabase(),
            enableWebSocket: false,
        });

        try {
            const sysRes = await app.inject({
                method: 'POST',
                url: '/api/v1/notifications/dispatch',
                headers: { authorization: 'Bearer alice-token' },
                payload: {
                    targetUserId: BOB_ID,
                    title: 'Fake System Alert',
                    body: 'Click here',
                    type: 'system',
                },
            });
            assert.equal(sysRes.statusCode, 403);

            const urlRes = await app.inject({
                method: 'POST',
                url: '/api/v1/notifications/dispatch',
                headers: { authorization: 'Bearer alice-token' },
                payload: {
                    targetUserId: BOB_ID,
                    title: 'Bad URL',
                    body: 'Check this',
                    type: 'new_message',
                    data: { url: 'javascript:alert(1)' },
                },
            });
            assert.equal(urlRes.statusCode, 400);

            const protoRelRes = await app.inject({
                method: 'POST',
                url: '/api/v1/notifications/dispatch',
                headers: { authorization: 'Bearer alice-token' },
                payload: {
                    targetUserId: BOB_ID,
                    title: 'Protocol relative URL',
                    body: 'Check this',
                    type: 'new_message',
                    data: { url: '//evil.example/phish' },
                },
            });
            assert.equal(protoRelRes.statusCode, 400);
        } finally {
            await app.close();
        }
    });

    it('protects /api/v1/ai/assist with auth and conversation membership check', async () => {
        const app = await buildApp({
            config: TEST_CONFIG,
            supabase: createMockSupabase({ isMember: false }),
            enableWebSocket: false,
        });

        try {
            const unauth = await app.inject({
                method: 'POST',
                url: '/api/v1/ai/assist',
                payload: { mode: 'rewrite', text: 'hello' },
            });
            assert.equal(unauth.statusCode, 401);

            const invalidMode = await app.inject({
                method: 'POST',
                url: '/api/v1/ai/assist',
                headers: { authorization: 'Bearer alice-token' },
                payload: { mode: 'hack_mode', text: 'hello' },
            });
            assert.equal(invalidMode.statusCode, 400);

            const forbidden = await app.inject({
                method: 'POST',
                url: '/api/v1/ai/assist',
                headers: { authorization: 'Bearer alice-token' },
                payload: { mode: 'explain', conversationId: CONV_ID },
            });
            assert.equal(forbidden.statusCode, 403);
        } finally {
            await app.close();
        }
    });

    it('validates media status URL scheme and hides only_me statuses from non-owners', async () => {
        const app = await buildApp({
            config: TEST_CONFIG,
            supabase: createMockSupabase(),
            enableWebSocket: false,
        });

        try {
            const badUrl = await app.inject({
                method: 'POST',
                url: '/api/v1/statuses',
                headers: { authorization: 'Bearer alice-token' },
                payload: {
                    type: 'image',
                    content: 'javascript:alert(1)',
                },
            });
            assert.equal(badUrl.statusCode, 400);

            const feed = await app.inject({
                method: 'GET',
                url: '/api/v1/statuses',
                headers: { authorization: 'Bearer alice-token' },
            });
            assert.equal(feed.statusCode, 200);
            const list = feed.json().data.statuses as Array<{ content: string }>;
            assert.equal(list.some((s) => s.content.includes('only_me')), false);
        } finally {
            await app.close();
        }
    });

    it('handles missing user_preferences schema gracefully and protects /users/me endpoints', async () => {
        const app = await buildApp({
            config: TEST_CONFIG,
            supabase: createMockSupabase({ missingSchema: true }),
            enableWebSocket: false,
        });

        try {
            const unauth = await app.inject({ method: 'GET', url: '/api/v1/users/me/preferences' });
            assert.equal(unauth.statusCode, 401);

            const prefs = await app.inject({
                method: 'GET',
                url: '/api/v1/users/me/preferences',
                headers: { authorization: 'Bearer alice-token' },
            });
            assert.equal(prefs.statusCode, 200);
            assert.equal(prefs.json().ok, true);

            const health = await app.inject({ method: 'GET', url: '/health' });
            assert.equal(health.statusCode, 200);
        } finally {
            await app.close();
        }
    });
});

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { buildApp } from '../src/app.js';
import { parseEnv } from '../src/config/env.js';
import type { SupabaseBackend } from '../src/plugins/supabase.js';

interface TestUserRow {
    id: string;
    email: string;
    display_name: string;
    avatar_url: string | null;
    role: 'user' | 'admin' | 'superAdmin';
    is_banned: boolean;
}

function createRbacSupabase(options: {
    tokens: Record<string, TestUserRow>;
    memberships?: Array<{ conversation_id: string; user_id: string; role: string }>;
}): SupabaseBackend {
    return {
        isConfigured: true,
        async verifyAccessToken(token: string) {
            const user = options.tokens[token];
            return user ? { id: user.id, email: user.email } : null;
        },
        getAdminClient() {
            return {
                from(table: string) {
                    const filters: Record<string, unknown> = {};
                    const builder = {
                        select() {
                            return builder;
                        },
                        eq(col: string, val: unknown) {
                            filters[col] = val;
                            return builder;
                        },
                        in() {
                            return builder;
                        },
                        gte() {
                            return builder;
                        },
                        limit() {
                            return Promise.resolve({ data: [], count: 0, error: null });
                        },
                        async maybeSingle() {
                            if (table === 'users') {
                                const user = Object.values(options.tokens).find((u) => u.id === filters.id);
                                return { data: user || null, error: null };
                            }
                            if (table === 'conversation_participants') {
                                const match = (options.memberships || []).find(
                                    (m) =>
                                        m.conversation_id === filters.conversation_id &&
                                        m.user_id === filters.user_id
                                );
                                return { data: match || null, error: null };
                            }
                            return { data: null, error: null };
                        },
                        then(resolve: (val: unknown) => void) {
                            resolve({ data: [], count: 0, error: null });
                        },
                    };
                    return builder;
                },
            } as unknown as ReturnType<SupabaseBackend['getAdminClient']>;
        },
        async checkConnectivity() {
            return { supabaseApi: true, postgresPool: null };
        },
        async close() {},
    };
}

const USERS: Record<string, TestUserRow> = {
    'token-user': {
        id: '11111111-1111-4111-8111-111111111111',
        email: 'user@example.com',
        display_name: 'Regular User',
        avatar_url: null,
        role: 'user',
        is_banned: false,
    },
    'token-banned': {
        id: '22222222-2222-4222-8222-222222222222',
        email: 'banned@example.com',
        display_name: 'Banned User',
        avatar_url: null,
        role: 'user',
        is_banned: true,
    },
    'token-admin': {
        id: '33333333-3333-4333-8333-333333333333',
        email: 'admin@example.com',
        display_name: 'Moderator Admin',
        avatar_url: null,
        role: 'admin',
        is_banned: false,
    },
    'token-super': {
        id: '44444444-4444-4444-8444-444444444444',
        email: 'super@example.com',
        display_name: 'Super Admin',
        avatar_url: null,
        role: 'superAdmin',
        is_banned: false,
    },
};

describe('RBAC, Health, Rate Limiting & Route Authorization', () => {
    it('serves /health liveness and standardized 404 envelope for unknown routes', async () => {
        const app = await buildApp({
            config: parseEnv({
                NODE_ENV: 'test',
                SUPABASE_URL: 'https://example.supabase.co',
                SUPABASE_SERVICE_ROLE_KEY: 'test-key',
            }),
            supabase: createRbacSupabase({ tokens: USERS }),
            enableWebSocket: false,
        });

        try {
            const healthRes = await app.inject({ method: 'GET', url: '/health' });
            assert.equal(healthRes.statusCode, 200);
            assert.equal(healthRes.json().ok, true);
            assert.equal(healthRes.json().data.service, '@gossip/api');

            const notFound = await app.inject({ method: 'GET', url: '/api/v1/does-not-exist' });
            assert.equal(notFound.statusCode, 404);
            assert.equal(notFound.json().ok, false);
            assert.equal(notFound.json().error.code, 'ROUTE_NOT_FOUND');
        } finally {
            await app.close();
        }
    });

    it('blocks banned users, enforces admin/superAdmin RBAC, and prevents self-ban', async () => {
        const app = await buildApp({
            config: parseEnv({
                NODE_ENV: 'test',
                SUPABASE_URL: 'https://example.supabase.co',
                SUPABASE_SERVICE_ROLE_KEY: 'test-key',
            }),
            supabase: createRbacSupabase({ tokens: USERS }),
            enableWebSocket: false,
        });

        try {
            const bannedRes = await app.inject({
                method: 'GET',
                url: '/api/v1/users/me',
                headers: { authorization: 'Bearer token-banned' },
            });
            assert.equal(bannedRes.statusCode, 403);
            assert.equal(bannedRes.json().error.code, 'ACCOUNT_BANNED');

            const userAdminRes = await app.inject({
                method: 'GET',
                url: '/api/v1/admin/stats',
                headers: { authorization: 'Bearer token-user' },
            });
            assert.equal(userAdminRes.statusCode, 403);
            assert.equal(userAdminRes.json().error.code, 'ADMIN_REQUIRED');

            const adminSelfBan = await app.inject({
                method: 'POST',
                url: `/api/v1/admin/users/${USERS['token-admin'].id}/ban`,
                headers: { authorization: 'Bearer token-admin' },
                payload: { isBanned: true },
            });
            assert.equal(adminSelfBan.statusCode, 403);
            assert.equal(adminSelfBan.json().error.code, 'SELF_ACTION_BLOCKED');

            const adminDeleteUser = await app.inject({
                method: 'DELETE',
                url: `/api/v1/admin/users/${USERS['token-user'].id}`,
                headers: { authorization: 'Bearer token-admin' },
            });
            assert.equal(adminDeleteUser.statusCode, 403);
            assert.equal(adminDeleteUser.json().error.code, 'SUPER_ADMIN_REQUIRED');

            const superStatsRes = await app.inject({
                method: 'GET',
                url: '/api/v1/admin/stats',
                headers: { authorization: 'Bearer token-super' },
            });
            assert.equal(superStatsRes.statusCode, 200);
            assert.equal(superStatsRes.json().ok, true);
            assert.equal(superStatsRes.json().data.systemHealth.database, true);
        } finally {
            await app.close();
        }
    });

    it('rejects conversation media preparation when user is not a member and validates schemas', async () => {
        const chatId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
        const app = await buildApp({
            config: parseEnv({
                NODE_ENV: 'test',
                SUPABASE_URL: 'https://example.supabase.co',
                SUPABASE_SERVICE_ROLE_KEY: 'test-key',
            }),
            supabase: createRbacSupabase({ tokens: USERS, memberships: [] }),
            enableWebSocket: false,
        });

        try {
            const forbiddenMedia = await app.inject({
                method: 'POST',
                url: '/api/v1/media/presigned-url',
                headers: { authorization: 'Bearer token-user' },
                payload: {
                    fileName: 'photo.png',
                    fileType: 'image/png',
                    fileSize: 2048,
                    conversationId: chatId,
                },
            });
            assert.equal(forbiddenMedia.statusCode, 403);
            assert.equal(forbiddenMedia.json().error.code, 'NOT_CHAT_MEMBER');

            const badChatId = await app.inject({
                method: 'GET',
                url: '/api/v1/chats/not-a-uuid/messages',
                headers: { authorization: 'Bearer token-user' },
            });
            assert.equal(badChatId.statusCode, 400);
            assert.equal(badChatId.json().error.code, 'VALIDATION_ERROR');
        } finally {
            await app.close();
        }
    });

    it('enforces configurable HTTP rate limits with structured 429 ApiErrorEnvelope', async () => {
        const app = await buildApp({
            config: parseEnv({
                NODE_ENV: 'test',
                RATE_LIMIT_MAX: '2',
                RATE_LIMIT_WINDOW_MS: '60000',
                SUPABASE_URL: 'https://example.supabase.co',
                SUPABASE_SERVICE_ROLE_KEY: 'test-key',
            }),
            supabase: createRbacSupabase({ tokens: USERS }),
            enableWebSocket: false,
        });

        try {
            const h1 = await app.inject({ method: 'GET', url: '/health' });
            assert.equal(h1.statusCode, 200);

            const r1 = await app.inject({ method: 'GET', url: '/api/v1/chats' });
            const r2 = await app.inject({ method: 'GET', url: '/api/v1/chats' });
            const r3 = await app.inject({ method: 'GET', url: '/api/v1/chats' });
            assert.equal(r1.statusCode, 401);
            assert.equal(r2.statusCode, 401);
            assert.equal(r3.statusCode, 429);
            assert.equal(r3.json().ok, false);
            assert.equal(r3.json().error.code, 'RATE_LIMITED');

            // /health remains exempt from rate limiting
            const h2 = await app.inject({ method: 'GET', url: '/health' });
            assert.equal(h2.statusCode, 200);
        } finally {
            await app.close();
        }
    });
});

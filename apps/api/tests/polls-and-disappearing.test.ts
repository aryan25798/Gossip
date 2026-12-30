import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { v4 as uuidv4 } from 'uuid';
import { buildApp } from '../src/app.js';
import { parseEnv } from '../src/config/env.js';
import type { SupabaseBackend } from '../src/plugins/supabase.js';

const ALICE_ID = '11111111-1111-4111-8111-111111111111';
const BOB_ID = '22222222-2222-4222-8222-222222222222';
const GROUP_ID = '33333333-3333-4333-8333-333333333333';
const DIRECT_ID = '44444444-4444-4444-8444-444444444444';

function createPollsMockSupabase() {
    const users = new Map<string, Record<string, unknown>>([
        [ALICE_ID, { id: ALICE_ID, email: 'alice@test.com', display_name: 'Alice', role: 'user', is_banned: false }],
        [BOB_ID, { id: BOB_ID, email: 'bob@test.com', display_name: 'Bob', role: 'user', is_banned: false }],
    ]);
    const conversations = new Map<string, Record<string, unknown>>([
        [GROUP_ID, { id: GROUP_ID, type: 'group', title: 'Team', disappearing_ttl_seconds: 0 }],
        [DIRECT_ID, { id: DIRECT_ID, type: 'direct', title: null, disappearing_ttl_seconds: 0 }],
    ]);
    const participants: Array<Record<string, unknown>> = [
        { conversation_id: GROUP_ID, user_id: ALICE_ID, role: 'owner' },
        { conversation_id: GROUP_ID, user_id: BOB_ID, role: 'member' },
        { conversation_id: DIRECT_ID, user_id: ALICE_ID, role: 'member' },
        { conversation_id: DIRECT_ID, user_id: BOB_ID, role: 'member' },
    ];
    const messages: Array<Record<string, unknown>> = [];
    const polls: Array<Record<string, unknown>> = [];
    const pollVotes: Array<Record<string, unknown>> = [];

    function makeBuilder(table: string) {
        let op: 'select' | 'insert' | 'update' | 'delete' = 'select';
        let payload: Record<string, unknown> | null = null;
        const filters: Array<(r: Record<string, unknown>) => boolean> = [];

        const rowsFor = (): Array<Record<string, unknown>> => {
            if (table === 'users') return Array.from(users.values());
            if (table === 'conversations') return Array.from(conversations.values());
            if (table === 'conversation_participants') return participants;
            if (table === 'messages') return messages;
            if (table === 'polls') return polls;
            if (table === 'poll_votes') return pollVotes;
            return [];
        };

        const exec = async () => {
            const matched = rowsFor().filter((r) => filters.every((fn) => fn(r)));

            if (op === 'insert' && payload) {
                const row = { id: uuidv4(), created_at: new Date().toISOString(), ...payload };
                if (table === 'messages') messages.push(row);
                if (table === 'polls') polls.push(row);
                if (table === 'poll_votes') pollVotes.push(row);
                return { data: [row], error: null };
            }
            if (op === 'update' && payload) {
                for (const r of matched) Object.assign(r, payload);
                return { data: matched, error: null };
            }
            if (op === 'delete') {
                const target = rowsFor();
                const keep = target.filter((r) => !matched.includes(r));
                target.splice(0, target.length, ...keep);
                return { data: matched, error: null };
            }
            return { data: matched, error: null };
        };

        const b: Record<string, unknown> = {
            select() { return b; },
            insert(p: Record<string, unknown>) { op = 'insert'; payload = p; return b; },
            update(p: Record<string, unknown>) { op = 'update'; payload = p; return b; },
            delete() { op = 'delete'; return b; },
            eq(col: string, val: unknown) { filters.push((r) => r[col] === val); return b; },
            neq(col: string, val: unknown) { filters.push((r) => r[col] !== val); return b; },
            in(col: string, vals: unknown[]) { filters.push((r) => vals.includes(r[col])); return b; },
            lte(col: string, val: string) { filters.push((r) => Boolean(r[col]) && String(r[col]) <= val); return b; },
            ilike(col: string, pattern: string) {
                const needle = pattern.replace(/%/g, '').toLowerCase();
                filters.push((r) => String(r[col] || '').toLowerCase().includes(needle));
                return b;
            },
            or() { return b; },
            order() { return b; },
            limit() { return b; },
            async single() {
                const res = await exec();
                return { data: (res.data as Array<Record<string, unknown>>)?.[0] ?? null, error: null };
            },
            async maybeSingle() {
                const res = await exec();
                return { data: (res.data as Array<Record<string, unknown>>)?.[0] ?? null, error: null };
            },
            then(resolve: (v: unknown) => unknown, reject: (e: unknown) => unknown) {
                return exec().then(resolve, reject);
            },
        };
        return b;
    }

    const backend = {
        isConfigured: true,
        async verifyAccessToken(token: string) {
            if (token === 'tok-alice') return { id: ALICE_ID, email: 'alice@test.com' };
            if (token === 'tok-bob') return { id: BOB_ID, email: 'bob@test.com' };
            return null;
        },
        getAdminClient() {
            return {
                from: (t: string) => makeBuilder(t),
                rpc: async () => ({ data: null, error: null }),
            };
        },
        async checkConnectivity() { return { supabaseApi: true, postgresPool: null }; },
        async close() {},
    } as unknown as SupabaseBackend;

    return { backend, messages };
}

describe('Phase B: polls, disappearing messages TTL, and type-filtered search', () => {
    it('supports poll creation, single-choice toggle voting, closing, and RBAC', async () => {
        const { backend } = createPollsMockSupabase();
        const app = await buildApp({
            config: parseEnv({
                NODE_ENV: 'test',
                SUPABASE_URL: 'https://demo.supabase.co',
                SUPABASE_SERVICE_ROLE_KEY: 'srv-key',
            }),
            supabase: backend,
            enableWebSocket: false,
        });

        try {
            const badPoll = await app.inject({
                method: 'POST',
                url: `/api/v1/chats/${GROUP_ID}/polls`,
                headers: { authorization: 'Bearer tok-alice' },
                payload: { question: 'One option?', options: ['Only one'] },
            });
            assert.equal(badPoll.statusCode, 400);

            const created = await app.inject({
                method: 'POST',
                url: `/api/v1/chats/${GROUP_ID}/polls`,
                headers: { authorization: 'Bearer tok-alice' },
                payload: { question: 'Lunch spot?', options: ['Ramen', 'Tacos', 'Pizza'], allowMultiple: false },
            });
            assert.equal(created.statusCode, 201);
            const pollId = created.json().data.poll.id;

            // Bob votes opt_1 then switches to opt_2 (single-choice replaces)
            const v1 = await app.inject({
                method: 'POST',
                url: `/api/v1/chats/${GROUP_ID}/polls/${pollId}/vote`,
                headers: { authorization: 'Bearer tok-bob' },
                payload: { optionId: 'opt_1' },
            });
            assert.equal(v1.statusCode, 200);
            assert.equal(v1.json().data.poll.totalVotes, 1);

            const v2 = await app.inject({
                method: 'POST',
                url: `/api/v1/chats/${GROUP_ID}/polls/${pollId}/vote`,
                headers: { authorization: 'Bearer tok-bob' },
                payload: { optionId: 'opt_2' },
            });
            assert.equal(v2.statusCode, 200);
            assert.equal(v2.json().data.poll.totalVotes, 1);
            assert.deepEqual(v2.json().data.poll.myVotes, ['opt_2']);

            // Toggle same option off
            const v3 = await app.inject({
                method: 'POST',
                url: `/api/v1/chats/${GROUP_ID}/polls/${pollId}/vote`,
                headers: { authorization: 'Bearer tok-bob' },
                payload: { optionId: 'opt_2' },
            });
            assert.equal(v3.json().data.poll.totalVotes, 0);

            // Non-creator member cannot close poll
            const bobClose = await app.inject({
                method: 'POST',
                url: `/api/v1/chats/${GROUP_ID}/polls/${pollId}/close`,
                headers: { authorization: 'Bearer tok-bob' },
            });
            assert.equal(bobClose.statusCode, 403);

            // Creator closes poll -> subsequent votes blocked
            const aliceClose = await app.inject({
                method: 'POST',
                url: `/api/v1/chats/${GROUP_ID}/polls/${pollId}/close`,
                headers: { authorization: 'Bearer tok-alice' },
            });
            assert.equal(aliceClose.statusCode, 200);
            assert.equal(aliceClose.json().data.poll.isClosed, true);

            const lateVote = await app.inject({
                method: 'POST',
                url: `/api/v1/chats/${GROUP_ID}/polls/${pollId}/vote`,
                headers: { authorization: 'Bearer tok-bob' },
                payload: { optionId: 'opt_1' },
            });
            assert.equal(lateVote.statusCode, 400);
            assert.equal(lateVote.json().error.code, 'POLL_CLOSED');

            // Type-filtered search returns the poll
            const searchRes = await app.inject({
                method: 'GET',
                url: `/api/v1/chats/${GROUP_ID}/search?type=poll`,
                headers: { authorization: 'Bearer tok-bob' },
            });
            assert.equal(searchRes.statusCode, 200);
            assert.equal(searchRes.json().data.messages.length, 1);
            assert.equal(searchRes.json().data.messages[0].type, 'poll');
        } finally {
            await app.close();
        }
    });

    it('enforces disappearing messages RBAC, sets expiresAt, and filters expired messages', async () => {
        const { backend, messages } = createPollsMockSupabase();
        const app = await buildApp({
            config: parseEnv({
                NODE_ENV: 'test',
                SUPABASE_URL: 'https://demo.supabase.co',
                SUPABASE_SERVICE_ROLE_KEY: 'srv-key',
            }),
            supabase: backend,
            enableWebSocket: false,
        });

        try {
            // Group non-admin cannot change TTL
            const bobGroup = await app.inject({
                method: 'PATCH',
                url: `/api/v1/chats/${GROUP_ID}/disappearing`,
                headers: { authorization: 'Bearer tok-bob' },
                payload: { ttlSeconds: 86400 },
            });
            assert.equal(bobGroup.statusCode, 403);

            // Direct chat member can enable TTL
            const ttlOk = await app.inject({
                method: 'PATCH',
                url: `/api/v1/chats/${DIRECT_ID}/disappearing`,
                headers: { authorization: 'Bearer tok-bob' },
                payload: { ttlSeconds: 86400 },
            });
            assert.equal(ttlOk.statusCode, 200);
            assert.equal(ttlOk.json().data.ttlSeconds, 86400);

            // New message gets expiresAt
            const msgRes = await app.inject({
                method: 'POST',
                url: `/api/v1/chats/${DIRECT_ID}/messages`,
                headers: { authorization: 'Bearer tok-alice' },
                payload: { content: 'Ephemeral hello' },
            });
            assert.equal(msgRes.statusCode, 201);
            assert.ok(msgRes.json().data.message.expiresAt);

            // Simulate expired message -> filtered out of listMessages
            messages.push({
                id: uuidv4(),
                conversation_id: DIRECT_ID,
                sender_id: ALICE_ID,
                content: 'Old expired',
                message_type: 'text',
                is_deleted: false,
                expires_at: new Date(Date.now() - 5000).toISOString(),
                created_at: new Date(Date.now() - 10_000).toISOString(),
            });

            const listRes = await app.inject({
                method: 'GET',
                url: `/api/v1/chats/${DIRECT_ID}/messages`,
                headers: { authorization: 'Bearer tok-bob' },
            });
            assert.equal(listRes.statusCode, 200);
            const texts = listRes.json().data.messages.map((m: { text: string }) => m.text);
            assert.ok(texts.includes('Ephemeral hello'));
            assert.ok(!texts.includes('Old expired'));
        } finally {
            await app.close();
        }
    });
});

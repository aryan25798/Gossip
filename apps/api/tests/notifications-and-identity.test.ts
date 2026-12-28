import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { v4 as uuidv4 } from 'uuid';
import { generateVAPIDKeys } from 'web-push';
import { buildApp } from '../src/app.js';
import { parseEnv } from '../src/config/env.js';
import type { SupabaseBackend } from '../src/plugins/supabase.js';

function createNotificationsAndIdentityMock() {
    const now = new Date().toISOString();
    const users = new Map<string, Record<string, unknown>>([
        [
            '11111111-1111-4111-8111-111111111111',
            {
                id: '11111111-1111-4111-8111-111111111111',
                email: 'alice@example.com',
                display_name: 'Alice Anderson',
                avatar_url: 'https://cdn.example.test/alice.png',
                about_status: 'Hi',
                role: 'user',
                is_banned: false,
                last_seen_at: now,
            },
        ],
        [
            '22222222-2222-4222-8222-222222222222',
            {
                id: '22222222-2222-4222-8222-222222222222',
                email: 'bob@example.com',
                display_name: 'Bob Builder',
                avatar_url: 'https://cdn.example.test/bob.png',
                about_status: 'Busy',
                role: 'user',
                is_banned: false,
                last_seen_at: now,
            },
        ],
        [
            '33333333-3333-4333-8333-333333333333',
            {
                id: '33333333-3333-4333-8333-333333333333',
                email: 'blocked@example.com',
                display_name: 'Blocked User',
                avatar_url: null,
                about_status: '',
                role: 'user',
                is_banned: false,
                last_seen_at: now,
            },
        ],
    ]);

    const convId = 'aaaa1111-1111-4111-8111-111111111111';
    const conversations = [{ id: convId, type: 'group', title: 'Engineering Team', created_by: '11111111-1111-4111-8111-111111111111' }];
    const participants = [
        { conversation_id: convId, user_id: '11111111-1111-4111-8111-111111111111', role: 'owner', unread_count: 0, is_pinned: false, is_muted: false, is_archived: false },
        { conversation_id: convId, user_id: '22222222-2222-4222-8222-222222222222', role: 'member', unread_count: 0, is_pinned: false, is_muted: false, is_archived: false },
    ];
    const messages: Array<Record<string, unknown>> = [];
    const notifications: Array<Record<string, unknown>> = [];
    const pushSubscriptions: Array<Record<string, unknown>> = [];
    const contacts = [
        {
            id: uuidv4(),
            user_id: '22222222-2222-4222-8222-222222222222',
            contact_user_id: '33333333-3333-4333-8333-333333333333',
            status: 'blocked',
        },
    ];

    function createBuilder(table: string) {
        const state: {
            op: 'select' | 'insert' | 'update' | 'delete';
            filters: Array<(r: Record<string, unknown>) => boolean>;
            payload: Record<string, unknown> | null;
            limitVal: number | null;
            rangeVal: [number, number] | null;
            headOnly: boolean;
        } = {
            op: 'select',
            filters: [],
            payload: null,
            limitVal: null,
            rangeVal: null,
            headOnly: false,
        };

        const getRows = (): Array<Record<string, unknown>> => {
            if (table === 'users') return Array.from(users.values());
            if (table === 'conversations') return conversations;
            if (table === 'conversation_participants') return participants;
            if (table === 'messages') {
                return messages.map((m) => {
                    const u = users.get(String(m.sender_id));
                    return {
                        ...m,
                        users: u ? { display_name: u.display_name, avatar_url: u.avatar_url } : null,
                    };
                });
            }
            if (table === 'notifications') return notifications;
            if (table === 'push_subscriptions') return pushSubscriptions;
            if (table === 'contacts') return contacts;
            return [];
        };

        const run = async () => {
            let rows = getRows().filter((r) => state.filters.every((fn) => fn(r)));

            if (state.op === 'insert' && state.payload) {
                const rec = { id: uuidv4(), created_at: new Date().toISOString(), ...state.payload };
                if (table === 'messages') {
                    messages.push(rec);
                    const u = users.get(String(rec.sender_id));
                    return {
                        data: [{ ...rec, users: u ? { display_name: u.display_name, avatar_url: u.avatar_url } : null }],
                        error: null,
                    };
                }
                if (table === 'notifications') notifications.push(rec);
                if (table === 'push_subscriptions') pushSubscriptions.push(rec);
                return { data: [rec], error: null };
            }

            if (state.op === 'update' && state.payload) {
                for (const row of rows) Object.assign(row, state.payload);
                return { data: rows, error: null };
            }

            if (state.op === 'delete') {
                if (table === 'push_subscriptions') {
                    const keep = pushSubscriptions.filter((s) => !rows.some((r) => r.id === s.id));
                    pushSubscriptions.splice(0, pushSubscriptions.length, ...keep);
                } else if (table === 'notifications') {
                    const keep = notifications.filter((n) => !rows.some((r) => r.id === n.id));
                    notifications.splice(0, notifications.length, ...keep);
                }
                return { data: rows, error: null };
            }

            const total = rows.length;
            if (state.rangeVal) rows = rows.slice(state.rangeVal[0], state.rangeVal[1] + 1);
            if (state.limitVal !== null) rows = rows.slice(0, state.limitVal);
            return { data: state.headOnly ? null : rows, count: total, error: null };
        };

        const b: Record<string, unknown> = {
            select(_cols?: string, opts?: { count?: string; head?: boolean }) {
                if (opts?.head) state.headOnly = true;
                return b;
            },
            insert(payload: Record<string, unknown>) {
                state.op = 'insert';
                state.payload = payload;
                return b;
            },
            update(payload: Record<string, unknown>) {
                state.op = 'update';
                state.payload = payload;
                return b;
            },
            delete() {
                state.op = 'delete';
                return b;
            },
            eq(col: string, val: unknown) {
                state.filters.push((r) => r[col] === val);
                return b;
            },
            neq(col: string, val: unknown) {
                state.filters.push((r) => r[col] !== val);
                return b;
            },
            in(col: string, vals: unknown[]) {
                state.filters.push((r) => vals.includes(r[col]));
                return b;
            },
            or(expr: string) {
                const matchTerm = (r: Record<string, unknown>, term: string): boolean => {
                    const dot1 = term.indexOf('.');
                    const dot2 = dot1 === -1 ? -1 : term.indexOf('.', dot1 + 1);
                    if (dot1 === -1 || dot2 === -1) return true;
                    const col = term.slice(0, dot1);
                    const op = term.slice(dot1 + 1, dot2);
                    const val = term.slice(dot2 + 1);
                    if (op === 'eq') return String(r[col] ?? '') === val;
                    if (op === 'neq') return String(r[col] ?? '') !== val;
                    return true;
                };
                const branches: string[] = [];
                let depth = 0;
                let start = 0;
                for (let i = 0; i < expr.length; i++) {
                    if (expr[i] === '(') depth++;
                    else if (expr[i] === ')') depth--;
                    else if (expr[i] === ',' && depth === 0) {
                        branches.push(expr.slice(start, i).trim());
                        start = i + 1;
                    }
                }
                branches.push(expr.slice(start).trim());
                state.filters.push((r) =>
                    branches.some((branch) => {
                        if (branch.startsWith('and(') && branch.endsWith(')')) {
                            return branch.slice(4, -1).split(',').every((t) => matchTerm(r, t.trim()));
                        }
                        return matchTerm(r, branch);
                    })
                );
                return b;
            },
            contains(col: string, obj: Record<string, unknown>) {
                state.filters.push((r) => {
                    const cur = (r[col] as Record<string, unknown>) || {};
                    return Object.entries(obj).every(([k, v]) => cur[k] === v);
                });
                return b;
            },
            order() {
                return b;
            },
            range(from: number, to: number) {
                state.rangeVal = [from, to];
                return b;
            },
            limit(n: number) {
                state.limitVal = n;
                return b;
            },
            async single() {
                const res = await run();
                return { data: (res.data as unknown[])?.[0] ?? null, error: null };
            },
            async maybeSingle() {
                const res = await run();
                return { data: (res.data as unknown[])?.[0] ?? null, error: null };
            },
            then(resolve: (val: unknown) => unknown, reject: (err: unknown) => unknown) {
                return run().then(resolve, reject);
            },
        };
        return b;
    }

    const adminClient = {
        from(table: string) {
            return createBuilder(table);
        },
        async rpc() {
            return { data: null, error: null };
        },
    };

    const backend = {
        isConfigured: true,
        getAdminClient: () => adminClient,
        async verifyAccessToken(token: string) {
            if (token === 'tok-alice') return { id: '11111111-1111-4111-8111-111111111111', email: 'alice@example.com', role: 'user' };
            if (token === 'tok-bob') return { id: '22222222-2222-4222-8222-222222222222', email: 'bob@example.com', role: 'user' };
            if (token === 'tok-blocked') return { id: '33333333-3333-4333-8333-333333333333', email: 'blocked@example.com', role: 'user' };
            return null;
        },
        async probeDatabase() {
            return { reachable: true, latencyMs: 1 };
        },
        async close() {},
    } as unknown as SupabaseBackend;

    return { backend, convId, notifications, pushSubscriptions };
}

describe('Notifications, Web Push & Sender Identity regression suite', () => {
    it('supports VAPID key discovery, push subscription, deduplication, expired 410 cleanup, and block filtering', async () => {
        const { backend, notifications, pushSubscriptions } = createNotificationsAndIdentityMock();
        const vapidKeys = generateVAPIDKeys();
        const deliveredPayloads: Array<{ endpoint: string; payload: Record<string, unknown> }> = [];

        const config = parseEnv({
            NODE_ENV: 'test',
            SUPABASE_URL: 'https://demo.supabase.co',
            SUPABASE_SERVICE_ROLE_KEY: 'srv-key',
            VAPID_PUBLIC_KEY: vapidKeys.publicKey,
            VAPID_PRIVATE_KEY: vapidKeys.privateKey,
            VAPID_SUBJECT: 'mailto:test@novachat.app',
        });

        const app = await buildApp({
            config,
            supabase: backend,
            enableWebSocket: false,
            sendWebPush: async (sub, payloadStr) => {
                if (sub.endpoint.includes('expired')) {
                    const err = new Error('Gone') as Error & { statusCode: number };
                    err.statusCode = 410;
                    throw err;
                }
                deliveredPayloads.push({
                    endpoint: sub.endpoint,
                    payload: JSON.parse(payloadStr) as Record<string, unknown>,
                });
            },
        });

        try {
            const keyRes = await app.inject({
                method: 'GET',
                url: '/api/v1/notifications/vapid-public-key',
                headers: { authorization: 'Bearer tok-bob' },
            });
            assert.equal(keyRes.statusCode, 200);
            assert.equal(keyRes.json().data.configured, true);
            assert.equal(keyRes.json().data.publicKey, vapidKeys.publicKey);

            // Subscribe valid & expired push endpoints for Bob
            await app.inject({
                method: 'POST',
                url: '/api/v1/notifications/subscribe',
                headers: { authorization: 'Bearer tok-bob' },
                payload: {
                    endpoint: 'https://push.example.test/valid-bob',
                    keys: { p256dh: 'BNcRdreALRFXTkOOUHK1EtK2wtaz5Ry4YfYCA_0QTpQtUbVlUls0VJXg7A8u-Ts1XbjhazAkj7I99e8QcYP7DkM', auth: 'tBHItJI5svbpez7KI4CCXg' },
                },
            });
            await app.inject({
                method: 'POST',
                url: '/api/v1/notifications/subscribe',
                headers: { authorization: 'Bearer tok-bob' },
                payload: {
                    endpoint: 'https://push.example.test/expired-bob',
                    keys: { p256dh: 'BNcRdreALRFXTkOOUHK1EtK2wtaz5Ry4YfYCA_0QTpQtUbVlUls0VJXg7A8u-Ts1XbjhazAkj7I99e8QcYP7DkM', auth: 'tBHItJI5svbpez7KI4CCXg' },
                },
            });
            assert.equal(pushSubscriptions.length, 2);

            // Self-notification rejected
            const selfRes = await app.inject({
                method: 'POST',
                url: '/api/v1/notifications/dispatch',
                headers: { authorization: 'Bearer tok-bob' },
                payload: {
                    targetUserId: '22222222-2222-4222-8222-222222222222',
                    title: 'Self test',
                    body: 'Should fail',
                    type: 'system',
                },
            });
            assert.equal(selfRes.statusCode, 400);

            // Blocked user cannot notify Bob
            const blockedRes = await app.inject({
                method: 'POST',
                url: '/api/v1/notifications/dispatch',
                headers: { authorization: 'Bearer tok-blocked' },
                payload: {
                    targetUserId: '22222222-2222-4222-8222-222222222222',
                    title: 'Spam',
                    body: 'Blocked',
                    type: 'friend_request',
                },
            });
            assert.equal(blockedRes.statusCode, 200);
            assert.equal(blockedRes.json().data.persistedCount, 0);

            // Alice sends incoming call notification -> delivers to valid endpoint & removes expired 410 subscription
            const callDispatch = await app.inject({
                method: 'POST',
                url: '/api/v1/notifications/dispatch',
                headers: { authorization: 'Bearer tok-alice' },
                payload: {
                    targetUserId: '22222222-2222-4222-8222-222222222222',
                    title: 'Incoming video call',
                    body: 'Alice Anderson is calling you',
                    type: 'incoming_call',
                    data: { url: '/calls', dedupeKey: 'call-123' },
                },
            });
            assert.equal(callDispatch.statusCode, 200);
            assert.equal(callDispatch.json().data.persistedCount, 1);
            assert.equal(callDispatch.json().data.pushSentCount, 1);
            assert.equal(callDispatch.json().data.removedExpiredCount, 1);
            assert.equal(pushSubscriptions.length, 1);
            assert.equal(deliveredPayloads[0].payload.title, 'Incoming video call');

            // Duplicate dedupeKey is ignored cleanly
            const dupDispatch = await app.inject({
                method: 'POST',
                url: '/api/v1/notifications/dispatch',
                headers: { authorization: 'Bearer tok-alice' },
                payload: {
                    targetUserId: '22222222-2222-4222-8222-222222222222',
                    title: 'Incoming video call',
                    body: 'Alice Anderson is calling you',
                    type: 'incoming_call',
                    data: { url: '/calls', dedupeKey: 'call-123' },
                },
            });
            assert.equal(dupDispatch.json().data.persistedCount, 0);
            assert.equal(notifications.length, 1);
        } finally {
            await app.close();
        }
    });

    it('returns real senderName and senderPhoto (never generic User) and notifies recipients on new chat messages', async () => {
        const { backend, convId, notifications } = createNotificationsAndIdentityMock();
        const config = parseEnv({
            NODE_ENV: 'test',
            SUPABASE_URL: 'https://demo.supabase.co',
            SUPABASE_SERVICE_ROLE_KEY: 'srv-key',
        });
        const app = await buildApp({ config, supabase: backend, enableWebSocket: false });

        try {
            const sendRes = await app.inject({
                method: 'POST',
                url: `/api/v1/chats/${convId}/messages`,
                headers: { authorization: 'Bearer tok-alice' },
                payload: { content: 'Hello Engineering Team' },
            });
            assert.equal(sendRes.statusCode, 201);
            const sentMsg = sendRes.json().data.message;
            assert.equal(sentMsg.senderName, 'Alice Anderson');
            assert.equal(sentMsg.senderPhoto, 'https://cdn.example.test/alice.png');

            const listRes = await app.inject({
                method: 'GET',
                url: `/api/v1/chats/${convId}/messages`,
                headers: { authorization: 'Bearer tok-bob' },
            });
            assert.equal(listRes.statusCode, 200);
            const loadedMsg = listRes.json().data.messages[0];
            assert.equal(loadedMsg.senderName, 'Alice Anderson');
            assert.equal(loadedMsg.senderPhoto, 'https://cdn.example.test/alice.png');

            // Give async push dispatch microtask a tick to persist notification for Bob (not Alice)
            await new Promise((r) => setTimeout(r, 20));
            assert.equal(notifications.length, 1);
            assert.equal(notifications[0].user_id, '22222222-2222-4222-8222-222222222222');
            assert.equal(notifications[0].title, 'Alice Anderson');
            assert.equal((notifications[0].data as Record<string, unknown>).url, `/c/${convId}`);
        } finally {
            await app.close();
        }
    });
});

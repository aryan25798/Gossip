import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { v4 as uuidv4 } from 'uuid';
import { buildApp } from '../src/app.js';
import { parseEnv } from '../src/config/env.js';
import type { SupabaseBackend } from '../src/plugins/supabase.js';

const ALICE_ID = '11111111-1111-4111-8111-111111111111';
const BOB_ID = '22222222-2222-4222-8222-222222222222';
const CHARLIE_ID = '33333333-3333-4333-8333-333333333333';

function parseOrBranches(expr: string, row: Record<string, unknown>): boolean {
    const matchTerm = (term: string): boolean => {
        const d1 = term.indexOf('.');
        const d2 = d1 === -1 ? -1 : term.indexOf('.', d1 + 1);
        if (d1 === -1 || d2 === -1) return true;
        const col = term.slice(0, d1);
        const op = term.slice(d1 + 1, d2);
        const val = term.slice(d2 + 1);
        if (op === 'eq') return String(row[col] ?? '') === val;
        if (op === 'neq') return String(row[col] ?? '') !== val;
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

    return branches.some((branch) => {
        if (branch.startsWith('and(') && branch.endsWith(')')) {
            return branch.slice(4, -1).split(',').every((t) => matchTerm(t.trim()));
        }
        return matchTerm(branch);
    });
}

function createCallsMockSupabase(options?: { blockedPair?: [string, string] }): {
    backend: SupabaseBackend;
    calls: Array<Record<string, unknown>>;
    events: Array<Record<string, unknown>>;
} {
    const now = new Date().toISOString();
    const users = new Map<string, Record<string, unknown>>([
        [ALICE_ID, { id: ALICE_ID, email: 'alice@example.com', display_name: 'Alice', avatar_url: null, role: 'user', is_banned: false }],
        [BOB_ID, { id: BOB_ID, email: 'bob@example.com', display_name: 'Bob', avatar_url: null, role: 'user', is_banned: false }],
        [CHARLIE_ID, { id: CHARLIE_ID, email: 'charlie@example.com', display_name: 'Charlie', avatar_url: null, role: 'user', is_banned: false }],
    ]);
    const contacts: Array<Record<string, unknown>> = options?.blockedPair
        ? [{ id: uuidv4(), user_id: options.blockedPair[0], contact_user_id: options.blockedPair[1], status: 'blocked' }]
        : [];
    const calls: Array<Record<string, unknown>> = [];
    const events: Array<Record<string, unknown>> = [];

    const makeBuilder = (table: string) => {
        let op: 'select' | 'insert' | 'update' | 'delete' = 'select';
        let payload: Record<string, unknown> | null = null;
        const filters: Array<(r: Record<string, unknown>) => boolean> = [];
        let orderCol: string | null = null;
        let orderAsc = true;
        let limitNum: number | null = null;
        let rangePair: [number, number] | null = null;

        const getRows = () => {
            if (table === 'users') return Array.from(users.values());
            if (table === 'contacts') return contacts;
            if (table === 'calls') return calls;
            if (table === 'call_events') return events;
            return [];
        };

        const exec = async (singleMode: 'none' | 'single' | 'maybe' = 'none') => {
            const store = getRows();
            if (op === 'insert' && payload) {
                if (table === 'call_events' && events.some((e) => e.event_id === payload?.event_id)) {
                    return { data: null, error: { code: '23505', message: 'duplicate event_id' } };
                }
                const row: Record<string, unknown> = {
                    id: uuidv4(),
                    created_at: now,
                    updated_at: now,
                    ...payload,
                };
                store.push(row);
                if (singleMode === 'none') return { data: [row], error: null };
                return { data: row, error: null };
            }

            let matched = store.filter((r) => filters.every((fn) => fn(r)));

            if (op === 'update' && payload) {
                for (const row of matched) Object.assign(row, payload);
                if (singleMode === 'none') return { data: matched, error: null };
                return { data: matched[0] ?? null, error: null };
            }

            if (orderCol) {
                matched = [...matched].sort((a, b) => {
                    const av = String(a[orderCol!] ?? '');
                    const bv = String(b[orderCol!] ?? '');
                    return orderAsc ? av.localeCompare(bv) : bv.localeCompare(av);
                });
            }

            const total = matched.length;
            if (rangePair) matched = matched.slice(rangePair[0], rangePair[1] + 1);
            if (limitNum !== null) matched = matched.slice(0, limitNum);

            if (singleMode === 'single') {
                return matched[0] ? { data: matched[0], error: null } : { data: null, error: { code: 'PGRST116', message: 'No rows' } };
            }
            if (singleMode === 'maybe') {
                return { data: matched[0] ?? null, error: null };
            }
            return { data: matched, count: total, error: null };
        };

        const b: Record<string, unknown> = {
            select() { return b; },
            insert(p: Record<string, unknown>) { op = 'insert'; payload = p; return b; },
            update(p: Record<string, unknown>) { op = 'update'; payload = p; return b; },
            delete() { op = 'delete'; return b; },
            eq(col: string, val: unknown) { filters.push((r) => r[col] === val); return b; },
            neq(col: string, val: unknown) { filters.push((r) => r[col] !== val); return b; },
            in(col: string, vals: unknown[]) { filters.push((r) => vals.includes(r[col])); return b; },
            gte(col: string, val: unknown) { filters.push((r) => String(r[col] ?? '') >= String(val)); return b; },
            or(expr: string) { filters.push((r) => parseOrBranches(expr, r)); return b; },
            order(col: string, opts?: { ascending?: boolean }) { orderCol = col; orderAsc = opts?.ascending !== false; return b; },
            limit(n: number) { limitNum = n; return b; },
            range(from: number, to: number) { rangePair = [from, to]; return exec('none'); },
            single() { return exec('single'); },
            maybeSingle() { return exec('maybe'); },
            then(onFulfilled: (v: unknown) => unknown, onRejected?: (e: unknown) => unknown) {
                return exec('none').then(onFulfilled, onRejected);
            },
        };
        return b;
    };

    const backend: SupabaseBackend = {
        isConfigured: true,
        async verifyAccessToken(token: string) {
            if (token === 'alice') return { id: ALICE_ID, email: 'alice@example.com' };
            if (token === 'bob') return { id: BOB_ID, email: 'bob@example.com' };
            if (token === 'charlie') return { id: CHARLIE_ID, email: 'charlie@example.com' };
            return null;
        },
        getAdminClient() {
            return { from: makeBuilder } as unknown as ReturnType<SupabaseBackend['getAdminClient']>;
        },
        async checkConnectivity() {
            return { supabaseApi: true, postgresPool: null };
        },
        async close() {},
    };

    return { backend, calls, events };
}

const TEST_CONFIG = parseEnv({
    NODE_ENV: 'test',
    SUPABASE_URL: 'https://example.supabase.co',
    SUPABASE_SERVICE_ROLE_KEY: 'test-key',
});

describe('Authoritative Calls State Machine & Lifecycle API', () => {
    it('completes full voice/video lifecycle: initiate -> ringing -> accept -> connected -> end', async () => {
        const { backend } = createCallsMockSupabase();
        const app = await buildApp({ config: TEST_CONFIG, supabase: backend, enableWebSocket: false });

        try {
            const initRes = await app.inject({
                method: 'POST',
                url: '/api/v1/calls/initiate',
                headers: { authorization: 'Bearer alice' },
                payload: { receiverId: BOB_ID, type: 'video', clientCallId: 'client-call-1' },
            });
            assert.equal(initRes.statusCode, 201);
            const callId = initRes.json().data.call.id as string;
            assert.equal(initRes.json().data.call.status, 'RINGING');

            // Idempotent retry returns the same call session
            const dupInit = await app.inject({
                method: 'POST',
                url: '/api/v1/calls/initiate',
                headers: { authorization: 'Bearer alice' },
                payload: { receiverId: BOB_ID, type: 'video', clientCallId: 'client-call-1' },
            });
            assert.equal(dupInit.json().data.call.id, callId);
            assert.equal(dupInit.json().data.deduplicated, true);

            // Receiver acks ringing
            const ringRes = await app.inject({
                method: 'POST',
                url: `/api/v1/calls/${callId}/ringing`,
                headers: { authorization: 'Bearer bob' },
            });
            assert.equal(ringRes.statusCode, 200);

            // Receiver accepts
            const acceptRes = await app.inject({
                method: 'POST',
                url: `/api/v1/calls/${callId}/accept`,
                headers: { authorization: 'Bearer bob' },
            });
            assert.equal(acceptRes.statusCode, 200);
            assert.equal(acceptRes.json().data.call.status, 'CONNECTING');

            // Caller marks connected after ICE succeeds
            const connRes = await app.inject({
                method: 'POST',
                url: `/api/v1/calls/${callId}/connected`,
                headers: { authorization: 'Bearer alice' },
            });
            assert.equal(connRes.statusCode, 200);
            assert.equal(connRes.json().data.call.status, 'CONNECTED');

            // Receiver ends call
            const endRes = await app.inject({
                method: 'POST',
                url: `/api/v1/calls/${callId}/end`,
                headers: { authorization: 'Bearer bob' },
                payload: { reason: 'normal' },
            });
            assert.equal(endRes.statusCode, 200);
            assert.equal(endRes.json().data.call.status, 'ENDED');
            assert.equal(endRes.json().data.alreadyEnded, false);

            // Double-end is idempotent
            const endAgain = await app.inject({
                method: 'POST',
                url: `/api/v1/calls/${callId}/end`,
                headers: { authorization: 'Bearer alice' },
            });
            assert.equal(endAgain.statusCode, 200);
            assert.equal(endAgain.json().data.alreadyEnded, true);
        } finally {
            await app.close();
        }
    });

    it('handles caller cancel before accept and blocks late receiver accept (409)', async () => {
        const { backend } = createCallsMockSupabase();
        const app = await buildApp({ config: TEST_CONFIG, supabase: backend, enableWebSocket: false });

        try {
            const initRes = await app.inject({
                method: 'POST',
                url: '/api/v1/calls/initiate',
                headers: { authorization: 'Bearer alice' },
                payload: { receiverId: BOB_ID, type: 'voice' },
            });
            const callId = initRes.json().data.call.id as string;

            const cancelRes = await app.inject({
                method: 'POST',
                url: `/api/v1/calls/${callId}/cancel`,
                headers: { authorization: 'Bearer alice' },
            });
            assert.equal(cancelRes.statusCode, 200);
            assert.equal(cancelRes.json().data.call.status, 'CANCELLED');

            // Receiver tries accepting after cancellation
            const lateAccept = await app.inject({
                method: 'POST',
                url: `/api/v1/calls/${callId}/accept`,
                headers: { authorization: 'Bearer bob' },
            });
            assert.equal(lateAccept.statusCode, 409);
        } finally {
            await app.close();
        }
    });

    it('handles simultaneous call glare collision and third-party BUSY state', async () => {
        const { backend } = createCallsMockSupabase();
        const app = await buildApp({ config: TEST_CONFIG, supabase: backend, enableWebSocket: false });

        try {
            // Alice calls Bob
            const a2b = await app.inject({
                method: 'POST',
                url: '/api/v1/calls/initiate',
                headers: { authorization: 'Bearer alice' },
                payload: { receiverId: BOB_ID, type: 'video' },
            });
            assert.equal(a2b.statusCode, 201);
            const firstCallId = a2b.json().data.call.id as string;

            // Bob simultaneously calls Alice -> auto-resolves glare to same call session
            const b2a = await app.inject({
                method: 'POST',
                url: '/api/v1/calls/initiate',
                headers: { authorization: 'Bearer bob' },
                payload: { receiverId: ALICE_ID, type: 'video' },
            });
            assert.equal(b2a.json().data.glareResolved, true);
            assert.equal(b2a.json().data.call.id, firstCallId);
            assert.equal(b2a.json().data.call.status, 'CONNECTING');

            // Charlie calls Bob while Bob is in call with Alice -> BUSY
            const c2b = await app.inject({
                method: 'POST',
                url: '/api/v1/calls/initiate',
                headers: { authorization: 'Bearer charlie' },
                payload: { receiverId: BOB_ID, type: 'voice' },
            });
            assert.equal(c2b.statusCode, 200);
            assert.equal(c2b.json().data.busy, true);
            assert.equal(c2b.json().data.call.status, 'BUSY');
        } finally {
            await app.close();
        }
    });

    it('enforces blocked-user and non-participant authorization (403) and signal deduplication', async () => {
        const { backend } = createCallsMockSupabase({ blockedPair: [BOB_ID, CHARLIE_ID] });
        const app = await buildApp({ config: TEST_CONFIG, supabase: backend, enableWebSocket: false });

        try {
            // Blocked call fails with 403
            const blockedRes = await app.inject({
                method: 'POST',
                url: '/api/v1/calls/initiate',
                headers: { authorization: 'Bearer charlie' },
                payload: { receiverId: BOB_ID, type: 'voice' },
            });
            assert.equal(blockedRes.statusCode, 403);

            // Alice calls Bob
            const initRes = await app.inject({
                method: 'POST',
                url: '/api/v1/calls/initiate',
                headers: { authorization: 'Bearer alice' },
                payload: { receiverId: BOB_ID, type: 'video' },
            });
            const callId = initRes.json().data.call.id as string;

            // Charlie cannot accept/end/signal Alice+Bob's call
            const spoofAccept = await app.inject({
                method: 'POST',
                url: `/api/v1/calls/${callId}/accept`,
                headers: { authorization: 'Bearer charlie' },
            });
            assert.equal(spoofAccept.statusCode, 403);

            const spoofEnd = await app.inject({
                method: 'POST',
                url: `/api/v1/calls/${callId}/end`,
                headers: { authorization: 'Bearer charlie' },
            });
            assert.equal(spoofEnd.statusCode, 403);

            // Deduplicate signal events by eventId
            const sig1 = await app.inject({
                method: 'POST',
                url: `/api/v1/calls/${callId}/signal`,
                headers: { authorization: 'Bearer alice' },
                payload: { eventId: 'evt-dedupe-1', eventType: 'ICE_CANDIDATE', payload: { candidate: { candidate: 'a' } } },
            });
            assert.equal(sig1.statusCode, 200);
            assert.equal(sig1.json().data.deduplicated, false);

            const sig2 = await app.inject({
                method: 'POST',
                url: `/api/v1/calls/${callId}/signal`,
                headers: { authorization: 'Bearer alice' },
                payload: { eventId: 'evt-dedupe-1', eventType: 'ICE_CANDIDATE', payload: { candidate: { candidate: 'a' } } },
            });
            assert.equal(sig2.statusCode, 200);
            assert.equal(sig2.json().data.deduplicated, true);

            // Receiver rejects call
            const rejRes = await app.inject({
                method: 'POST',
                url: `/api/v1/calls/${callId}/reject`,
                headers: { authorization: 'Bearer bob' },
            });
            assert.equal(rejRes.statusCode, 200);
            assert.equal(rejRes.json().data.call.status, 'REJECTED');

            // Active sync shows no active call
            const activeSync = await app.inject({
                method: 'GET',
                url: '/api/v1/calls/active',
                headers: { authorization: 'Bearer alice' },
            });
            assert.equal(activeSync.statusCode, 200);
            assert.equal(activeSync.json().data.activeCall, null);

            // Missed filter returns the rejected call
            const missedHistory = await app.inject({
                method: 'GET',
                url: '/api/v1/calls/history?filter=missed',
                headers: { authorization: 'Bearer alice' },
            });
            assert.equal(missedHistory.statusCode, 200);
            assert.equal(missedHistory.json().data.calls.length, 1);
            assert.equal(missedHistory.json().data.calls[0].status, 'REJECTED');
        } finally {
            await app.close();
        }
    });
});

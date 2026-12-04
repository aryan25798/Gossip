import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { v4 as uuidv4 } from 'uuid';
import { buildApp } from '../src/app.js';
import { parseEnv } from '../src/config/env.js';
import type { SupabaseBackend } from '../src/plugins/supabase.js';

interface MemUser {
    id: string;
    email: string;
    display_name: string;
    searchable_name: string;
    avatar_url: string | null;
    about_status: string;
    last_seen_at: string | null;
    role: 'user' | 'admin' | 'superAdmin';
    is_banned: boolean;
    deletion_requested: boolean;
    created_at: string;
    updated_at: string;
}

interface MemStatus {
    id: string;
    user_id: string;
    type: 'text' | 'image' | 'video';
    media_type: string;
    content: string;
    content_url: string;
    caption: string;
    background: string | null;
    expires_at: string;
    created_at: string;
}

interface MemNotification {
    id: string;
    user_id: string;
    title: string;
    body: string;
    type: string;
    data: Record<string, unknown>;
    is_read: boolean;
    created_at: string;
}

interface MemReport {
    id: string;
    reporter_id: string;
    reported_user_id: string;
    message_id: string;
    category: string;
    priority: string;
    status: string;
    admin_notes: string | null;
    created_at: string;
    updated_at: string;
}

interface MemAudit {
    id: string;
    admin_id: string | null;
    admin_email: string | null;
    action: string;
    target_type: string;
    target_id: string;
    details: Record<string, unknown>;
    created_at: string;
}

function createPhase6MockSupabase() {
    const now = new Date().toISOString();
    const future = new Date(Date.now() + 86_400_000).toISOString();
    const past = new Date(Date.now() - 86_400_000).toISOString();

    const users = new Map<string, MemUser>([
        [
            '11111111-1111-4111-8111-111111111111',
            {
                id: '11111111-1111-4111-8111-111111111111',
                email: 'alice@example.com',
                display_name: 'Alice',
                searchable_name: 'alice',
                avatar_url: null,
                about_status: 'Online',
                last_seen_at: now,
                role: 'user',
                is_banned: false,
                deletion_requested: false,
                created_at: now,
                updated_at: now,
            },
        ],
        [
            '22222222-2222-4222-8222-222222222222',
            {
                id: '22222222-2222-4222-8222-222222222222',
                email: 'bob@example.com',
                display_name: 'Bob',
                searchable_name: 'bob',
                avatar_url: null,
                about_status: 'Busy',
                last_seen_at: now,
                role: 'user',
                is_banned: false,
                deletion_requested: false,
                created_at: now,
                updated_at: now,
            },
        ],
        [
            '33333333-3333-4333-8333-333333333333',
            {
                id: '33333333-3333-4333-8333-333333333333',
                email: 'stranger@example.com',
                display_name: 'Stranger',
                searchable_name: 'stranger',
                avatar_url: null,
                about_status: '',
                last_seen_at: now,
                role: 'user',
                is_banned: false,
                deletion_requested: false,
                created_at: now,
                updated_at: now,
            },
        ],
        [
            '44444444-4444-4444-8444-444444444444',
            {
                id: '44444444-4444-4444-8444-444444444444',
                email: 'admin@example.com',
                display_name: 'Admin User',
                searchable_name: 'admin user',
                avatar_url: null,
                about_status: '',
                last_seen_at: now,
                role: 'admin',
                is_banned: false,
                deletion_requested: false,
                created_at: now,
                updated_at: now,
            },
        ],
        [
            '55555555-5555-4555-8555-555555555555',
            {
                id: '55555555-5555-4555-8555-555555555555',
                email: 'super@example.com',
                display_name: 'Super Admin',
                searchable_name: 'super admin',
                avatar_url: null,
                about_status: '',
                last_seen_at: now,
                role: 'superAdmin',
                is_banned: false,
                deletion_requested: false,
                created_at: now,
                updated_at: now,
            },
        ],
    ]);

    const contacts = [
        {
            user_id: '11111111-1111-4111-8111-111111111111',
            contact_user_id: '22222222-2222-4222-8222-222222222222',
            status: 'accepted',
        },
    ];

    const statuses: MemStatus[] = [
        {
            id: 'aaaa1111-1111-4111-8111-111111111111',
            user_id: '22222222-2222-4222-8222-222222222222',
            type: 'text',
            media_type: 'text',
            content: 'Bob active status',
            content_url: 'Bob active status',
            caption: '',
            background: '#075e54',
            expires_at: future,
            created_at: now,
        },
        {
            id: 'aaaa2222-2222-4222-8222-222222222222',
            user_id: '22222222-2222-4222-8222-222222222222',
            type: 'text',
            media_type: 'text',
            content: 'Bob expired status',
            content_url: 'Bob expired status',
            caption: '',
            background: '#075e54',
            expires_at: past,
            created_at: past,
        },
        {
            id: 'aaaa3333-3333-4333-8333-333333333333',
            user_id: '33333333-3333-4333-8333-333333333333',
            type: 'text',
            media_type: 'text',
            content: 'Stranger status',
            content_url: 'Stranger status',
            caption: '',
            background: '#075e54',
            expires_at: future,
            created_at: now,
        },
    ];

    const notifications: MemNotification[] = [
        {
            id: 'bbbb1111-1111-4111-8111-111111111111',
            user_id: '11111111-1111-4111-8111-111111111111',
            title: 'New Message',
            body: 'Bob sent a photo',
            type: 'message',
            data: {},
            is_read: false,
            created_at: now,
        },
        {
            id: 'bbbb2222-2222-4222-8222-222222222222',
            user_id: '11111111-1111-4111-8111-111111111111',
            title: 'Friend Accepted',
            body: 'Bob accepted your request',
            type: 'friend',
            data: {},
            is_read: true,
            created_at: now,
        },
    ];

    const locations = new Map<string, Record<string, unknown>>();
    const reports: MemReport[] = [
        {
            id: 'cccc1111-1111-4111-8111-111111111111',
            reporter_id: '11111111-1111-4111-8111-111111111111',
            reported_user_id: '33333333-3333-4333-8333-333333333333',
            message_id: 'dddd1111-1111-4111-8111-111111111111',
            category: 'spam',
            priority: 'medium',
            status: 'pending',
            admin_notes: null,
            created_at: now,
            updated_at: now,
        },
    ];
    const auditLogs: MemAudit[] = [];
    const uploadedObjects = new Map<string, Buffer>();

    const convId = 'eeee1111-1111-4111-8111-111111111111';
    const participants = new Map<string, { conversation_id: string; user_id: string; role: string }>([
        [`${convId}:11111111-1111-4111-8111-111111111111`, { conversation_id: convId, user_id: '11111111-1111-4111-8111-111111111111', role: 'member' }],
    ]);

    function createTableBuilder(table: string) {
        const state: {
            op: 'select' | 'insert' | 'update' | 'upsert' | 'delete';
            filters: Array<(r: Record<string, unknown>) => boolean>;
            payload: Record<string, unknown> | null;
            limitVal: number | null;
            rangeVal: [number, number] | null;
            headOnly: boolean;
            orExpr: string | null;
        } = {
            op: 'select',
            filters: [],
            payload: null,
            limitVal: null,
            rangeVal: null,
            headOnly: false,
            orExpr: null,
        };

        const getRows = (): Array<Record<string, unknown>> => {
            if (table === 'users') return Array.from(users.values()) as unknown as Array<Record<string, unknown>>;
            if (table === 'contacts') return contacts as unknown as Array<Record<string, unknown>>;
            if (table === 'user_statuses') return statuses as unknown as Array<Record<string, unknown>>;
            if (table === 'notifications') return notifications as unknown as Array<Record<string, unknown>>;
            if (table === 'user_locations') return Array.from(locations.values());
            if (table === 'message_reports') return reports as unknown as Array<Record<string, unknown>>;
            if (table === 'admin_audit_logs') return auditLogs as unknown as Array<Record<string, unknown>>;
            if (table === 'conversation_participants') return Array.from(participants.values()) as unknown as Array<Record<string, unknown>>;
            return [];
        };

        const run = async (): Promise<{ data: unknown; count?: number; error: null }> => {
            let rows = getRows().filter((r) => state.filters.every((fn) => fn(r)));

            if (state.orExpr) {
                const expr = state.orExpr;
                if (table === 'contacts') {
                    const m = expr.match(/user_id\.eq\.([^,]+),contact_user_id\.eq\.([^)]+)/);
                    if (m) {
                        rows = rows.filter((r) => r.user_id === m[1] || r.contact_user_id === m[2]);
                    }
                } else if (table === 'users') {
                    const m = expr.match(/searchable_name\.ilike\.%([^%]+)%/);
                    if (m) {
                        const needle = m[1].replace(/\\/g, '').toLowerCase();
                        rows = rows.filter(
                            (r) =>
                                String(r.searchable_name || '').toLowerCase().includes(needle) ||
                                String(r.email || '').toLowerCase().includes(needle)
                        );
                    }
                }
            }

            if (state.op === 'insert' && state.payload) {
                const rec = { id: uuidv4(), created_at: new Date().toISOString(), ...state.payload };
                if (table === 'user_statuses') statuses.push(rec as unknown as MemStatus);
                if (table === 'admin_audit_logs') auditLogs.push(rec as unknown as MemAudit);
                return { data: [rec], error: null };
            }

            if (state.op === 'upsert' && state.payload) {
                if (table === 'user_locations') {
                    locations.set(String(state.payload.user_id), state.payload);
                }
                return { data: [state.payload], error: null };
            }

            if (state.op === 'update' && state.payload) {
                for (const row of rows) {
                    Object.assign(row, state.payload);
                }
                return { data: rows, error: null };
            }

            if (state.op === 'delete') {
                if (table === 'user_statuses') {
                    const remaining = statuses.filter((s) => !rows.some((r) => r.id === s.id));
                    statuses.splice(0, statuses.length, ...remaining);
                } else if (table === 'notifications') {
                    const remaining = notifications.filter((n) => !rows.some((r) => r.id === n.id));
                    notifications.splice(0, notifications.length, ...remaining);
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
            upsert(payload: Record<string, unknown>) {
                state.op = 'upsert';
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
            gt(col: string, val: string) {
                state.filters.push((r) => String(r[col] || '') > val);
                return b;
            },
            gte(col: string, val: string) {
                state.filters.push((r) => String(r[col] || '') >= val);
                return b;
            },
            or(expr: string) {
                state.orExpr = expr;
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
                const arr = (res.data as unknown[]) || [];
                return { data: arr[0] ?? null, error: null };
            },
            async maybeSingle() {
                const res = await run();
                const arr = (res.data as unknown[]) || [];
                return { data: arr[0] ?? null, error: null };
            },
            then(resolve: (val: unknown) => unknown, reject: (err: unknown) => unknown) {
                return run().then(resolve, reject);
            },
        };

        return b;
    }

    const adminClient = {
        from(table: string) {
            return createTableBuilder(table);
        },
        async rpc(name: string, params: Record<string, unknown>) {
            if (name === 'erase_user_account') {
                const uid = String(params.target_user_id);
                users.delete(uid);
                auditLogs.push({
                    id: uuidv4(),
                    admin_id: params.executing_admin_id ? String(params.executing_admin_id) : null,
                    admin_email: params.admin_email ? String(params.admin_email) : null,
                    action: 'ACCOUNT_ERASED',
                    target_type: 'USER',
                    target_id: uid,
                    details: {},
                    created_at: new Date().toISOString(),
                });
                return { data: { erased: true, userId: uid }, error: null };
            }
            return { data: null, error: null };
        },
        storage: {
            from() {
                return {
                    async upload(key: string, buf: Buffer) {
                        uploadedObjects.set(key, buf);
                        return { data: { path: key }, error: null };
                    },
                    getPublicUrl(key: string) {
                        return { data: { publicUrl: `https://storage.example.test/${key}` } };
                    },
                    async list() {
                        return { data: [], error: null };
                    },
                };
            },
        },
    };

    const backend = {
        isConfigured: true,
        getAdminClient: () => adminClient,
        async verifyAccessToken(token: string) {
            const u = Array.from(users.values()).find((user) => `tok-${user.display_name.split(' ')[0].toLowerCase()}` === token);
            if (!u) return null;
            return { id: u.id, email: u.email, role: u.role };
        },
        async probeDatabase() {
            return { reachable: true, latencyMs: 1 };
        },
        async close() {
            // no-op for in-memory mock
        },
    } as unknown as SupabaseBackend;

    return { backend, users, convId };
}

describe('Phase 6 domains integration (statuses, notifications, users, media, admin)', () => {
    it('supports friend-scoped statuses, create, and owner-only deletion', async () => {
        const { backend } = createPhase6MockSupabase();
        const config = parseEnv({
            NODE_ENV: 'test',
            SUPABASE_URL: 'https://demo.supabase.co',
            SUPABASE_SERVICE_ROLE_KEY: 'srv-key',
        });
        const app = await buildApp({ config, supabase: backend, enableWebSocket: false });

        try {
            const feedRes = await app.inject({
                method: 'GET',
                url: '/api/v1/statuses',
                headers: { authorization: 'Bearer tok-alice' },
            });
            assert.equal(feedRes.statusCode, 200);
            const bobStatusInAliceFeed = feedRes.json().data.statuses.find(
                (s: { content: string }) => s.content === 'Bob active status'
            );
            assert.ok(bobStatusInAliceFeed);
            assert.equal(bobStatusInAliceFeed.viewed_by, undefined);
            assert.equal(bobStatusInAliceFeed.viewerHasViewed, false);
            const feedContents = feedRes.json().data.statuses.map((s: { content: string }) => s.content);
            assert.ok(feedContents.includes('Bob active status'));
            assert.ok(!feedContents.includes('Bob expired status'));
            assert.ok(!feedContents.includes('Stranger status'));

            // Friend views Bob's status -> recorded once; non-friend blocked (403)
            const strangerViewFail = await app.inject({
                method: 'POST',
                url: `/api/v1/statuses/${bobStatusInAliceFeed.id}/view`,
                headers: { authorization: 'Bearer tok-stranger' },
            });
            assert.equal(strangerViewFail.statusCode, 403);

            const aliceViewOk = await app.inject({
                method: 'POST',
                url: `/api/v1/statuses/${bobStatusInAliceFeed.id}/view`,
                headers: { authorization: 'Bearer tok-alice' },
            });
            assert.equal(aliceViewOk.statusCode, 200);
            assert.equal(aliceViewOk.json().data.recorded, true);

            const bobOwnFeed = await app.inject({
                method: 'GET',
                url: '/api/v1/statuses',
                headers: { authorization: 'Bearer tok-bob' },
            });
            const bobOwnStatus = bobOwnFeed.json().data.statuses.find(
                (s: { id: string }) => s.id === bobStatusInAliceFeed.id
            );
            assert.equal(bobOwnStatus.viewed_by.length, 1);
            assert.equal(bobOwnStatus.viewed_by[0].displayName, 'Alice');

            const createRes = await app.inject({
                method: 'POST',
                url: '/api/v1/statuses',
                headers: { authorization: 'Bearer tok-alice' },
                payload: { type: 'text', content: 'Alice live status', background: '#111111' },
            });
            assert.equal(createRes.statusCode, 201);
            const aliceStatusId = createRes.json().data.status.id;

            const bobDeleteFail = await app.inject({
                method: 'DELETE',
                url: `/api/v1/statuses/${aliceStatusId}`,
                headers: { authorization: 'Bearer tok-bob' },
            });
            assert.equal(bobDeleteFail.statusCode, 404);

            const aliceDelete = await app.inject({
                method: 'DELETE',
                url: `/api/v1/statuses/${aliceStatusId}`,
                headers: { authorization: 'Bearer tok-alice' },
            });
            assert.equal(aliceDelete.statusCode, 200);
        } finally {
            await app.close();
        }
    });

    it('supports notifications pagination, read updates, and user profile/search/location', async () => {
        const { backend } = createPhase6MockSupabase();
        const config = parseEnv({
            NODE_ENV: 'test',
            SUPABASE_URL: 'https://demo.supabase.co',
            SUPABASE_SERVICE_ROLE_KEY: 'srv-key',
        });
        const app = await buildApp({ config, supabase: backend, enableWebSocket: false });

        try {
            const notifList = await app.inject({
                method: 'GET',
                url: '/api/v1/notifications?unreadOnly=true',
                headers: { authorization: 'Bearer tok-alice' },
            });
            assert.equal(notifList.statusCode, 200);
            assert.equal(notifList.json().data.unreadCount, 1);
            const notifId = notifList.json().data.items[0].id;

            const readAllRes = await app.inject({
                method: 'POST',
                url: '/api/v1/notifications/read-all',
                headers: { authorization: 'Bearer tok-alice' },
            });
            assert.equal(readAllRes.statusCode, 200);

            const delNotifRes = await app.inject({
                method: 'DELETE',
                url: `/api/v1/notifications/${notifId}`,
                headers: { authorization: 'Bearer tok-alice' },
            });
            assert.equal(delNotifRes.statusCode, 200);

            const searchRes = await app.inject({
                method: 'GET',
                url: '/api/v1/users/search?q=bob',
                headers: { authorization: 'Bearer tok-alice' },
            });
            assert.equal(searchRes.statusCode, 200);
            assert.equal(searchRes.json().data.users.length, 1);

            const profileRes = await app.inject({
                method: 'PUT',
                url: '/api/v1/users/profile',
                headers: { authorization: 'Bearer tok-alice' },
                payload: { displayName: 'Alice Updated', aboutStatus: 'Available' },
            });
            assert.equal(profileRes.statusCode, 200);
            assert.equal(profileRes.json().data.user.displayName, 'Alice Updated');

            const badLoc = await app.inject({
                method: 'POST',
                url: '/api/v1/users/location',
                headers: { authorization: 'Bearer tok-alice' },
                payload: { latitude: 199, longitude: 0 },
            });
            assert.equal(badLoc.statusCode, 400);

            const goodLoc = await app.inject({
                method: 'POST',
                url: '/api/v1/users/location',
                headers: { authorization: 'Bearer tok-alice' },
                payload: { latitude: 28.6139, longitude: 77.209, platform: 'web' },
            });
            assert.equal(goodLoc.statusCode, 200);
        } finally {
            await app.close();
        }
    });

    it('enforces media upload security and admin/superAdmin moderation RBAC', async () => {
        const { backend, convId } = createPhase6MockSupabase();
        const config = parseEnv({
            NODE_ENV: 'test',
            SUPABASE_URL: 'https://demo.supabase.co',
            SUPABASE_SERVICE_ROLE_KEY: 'srv-key',
        });
        const app = await buildApp({ config, supabase: backend, enableWebSocket: false });

        try {
            // Non-member presigned URL blocked
            const strangerMedia = await app.inject({
                method: 'POST',
                url: '/api/v1/media/presigned-url',
                headers: { authorization: 'Bearer tok-stranger' },
                payload: {
                    fileName: 'photo.png',
                    fileType: 'image/png',
                    fileSize: 1024,
                    conversationId: convId,
                },
            });
            assert.equal(strangerMedia.statusCode, 403);

            // Member valid presigned descriptor
            const aliceMedia = await app.inject({
                method: 'POST',
                url: '/api/v1/media/presigned-url',
                headers: { authorization: 'Bearer tok-alice' },
                payload: {
                    fileName: 'photo.png',
                    fileType: 'image/png',
                    fileSize: 1024,
                    conversationId: convId,
                },
            });
            assert.equal(aliceMedia.statusCode, 200);
            assert.equal(aliceMedia.json().data.bucket, 'novachat-media');

            // Admin ban & report update
            const banRes = await app.inject({
                method: 'POST',
                url: '/api/v1/admin/users/33333333-3333-4333-8333-333333333333/ban',
                headers: { authorization: 'Bearer tok-admin' },
                payload: { isBanned: true },
            });
            assert.equal(banRes.statusCode, 200);

            // Standard admin cannot erase users (superAdmin required)
            const adminEraseFail = await app.inject({
                method: 'DELETE',
                url: '/api/v1/admin/users/33333333-3333-4333-8333-333333333333',
                headers: { authorization: 'Bearer tok-admin' },
            });
            assert.equal(adminEraseFail.statusCode, 403);

            // SuperAdmin erase succeeds
            const superEraseOk = await app.inject({
                method: 'DELETE',
                url: '/api/v1/admin/users/33333333-3333-4333-8333-333333333333',
                headers: { authorization: 'Bearer tok-super' },
            });
            assert.equal(superEraseOk.statusCode, 200);

            const logsRes = await app.inject({
                method: 'GET',
                url: '/api/v1/admin/audit-logs',
                headers: { authorization: 'Bearer tok-admin' },
            });
            assert.equal(logsRes.statusCode, 200);
            assert.ok(logsRes.json().data.items.length >= 2);
        } finally {
            await app.close();
        }
    });
});

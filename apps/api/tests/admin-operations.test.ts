import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { v4 as uuidv4 } from 'uuid';
import { buildApp } from '../src/app.js';
import { parseEnv } from '../src/config/env.js';
import type { SupabaseBackend } from '../src/plugins/supabase.js';

const USER_ID = '11111111-1111-4111-8111-111111111111';
const ADMIN_ID = '22222222-2222-4222-8222-222222222222';
const SUPER_ID = '33333333-3333-4333-8333-333333333333';
const CHAT_ID = '44444444-4444-4444-8444-444444444444';
const REPORT_ID = '55555555-5555-4555-8555-555555555555';

function createAdminMockSupabase() {
    const users = new Map<string, Record<string, unknown>>([
        [USER_ID, { id: USER_ID, email: 'user@test.com', display_name: 'Alice', role: 'user', is_banned: false, created_at: new Date().toISOString(), last_seen_at: new Date().toISOString() }],
        [ADMIN_ID, { id: ADMIN_ID, email: 'admin@test.com', display_name: 'Mod', role: 'admin', is_banned: false, created_at: new Date().toISOString(), last_seen_at: new Date().toISOString() }],
        [SUPER_ID, { id: SUPER_ID, email: 'super@test.com', display_name: 'Super', role: 'superAdmin', is_banned: false, created_at: new Date().toISOString(), last_seen_at: new Date().toISOString() }],
    ]);

    const calls: Array<Record<string, unknown>> = [
        { id: 'c1', type: 'video', status: 'ENDED', end_reason: 'NORMAL', duration: 120, created_at: new Date().toISOString() },
        { id: 'c2', type: 'voice', status: 'MISSED', end_reason: 'TIMEOUT', duration: 0, created_at: new Date().toISOString() },
        { id: 'c3', type: 'video', status: 'FAILED', end_reason: 'ICE_FAILED', duration: 0, created_at: new Date().toISOString() },
    ];

    const conversations = new Map<string, Record<string, unknown>>([
        [CHAT_ID, { id: CHAT_ID, title: 'General Group', type: 'group', created_at: new Date().toISOString(), last_message_at: new Date().toISOString() }],
    ]);

    const reports: Array<Record<string, unknown>> = [
        { id: REPORT_ID, status: 'pending', admin_notes: null, created_at: new Date().toISOString(), updated_at: new Date().toISOString() },
    ];

    const announcements: Array<Record<string, unknown>> = [];
    const auditLogs: Array<Record<string, unknown>> = [];

    function makeBuilder(table: string) {
        let op: 'select' | 'insert' | 'update' | 'delete' = 'select';
        let payload: Record<string, unknown> | null = null;
        const filters: Array<(r: Record<string, unknown>) => boolean> = [];
        let headOnly = false;

        const rowsForTable = (): Array<Record<string, unknown>> => {
            if (table === 'users') return Array.from(users.values());
            if (table === 'calls') return calls;
            if (table === 'conversations') return Array.from(conversations.values());
            if (table === 'message_reports') return reports;
            if (table === 'announcements') return announcements;
            if (table === 'admin_audit_logs') return auditLogs;
            return [];
        };

        const exec = async () => {
            const matched = rowsForTable().filter((r) => filters.every((fn) => fn(r)));

            if (op === 'insert' && payload) {
                const row = { id: uuidv4(), created_at: new Date().toISOString(), ...payload };
                if (table === 'admin_audit_logs') auditLogs.push(row);
                if (table === 'announcements') announcements.push(row);
                return { data: [row], count: 1, error: null };
            }

            if (op === 'update' && payload) {
                for (const row of matched) Object.assign(row, payload);
                return { data: matched, count: matched.length, error: null };
            }

            if (op === 'delete') {
                if (table === 'announcements') {
                    const keep = announcements.filter((a) => !matched.some((m) => m.id === a.id));
                    announcements.splice(0, announcements.length, ...keep);
                }
                return { data: matched, count: matched.length, error: null };
            }

            return { data: headOnly ? null : matched, count: matched.length, error: null };
        };

        const b: Record<string, unknown> = {
            select(_cols?: string, opts?: { head?: boolean }) {
                if (opts?.head) headOnly = true;
                return b;
            },
            insert(p: Record<string, unknown>) {
                op = 'insert';
                payload = p;
                return b;
            },
            update(p: Record<string, unknown>) {
                op = 'update';
                payload = p;
                return b;
            },
            delete() {
                op = 'delete';
                return b;
            },
            eq(col: string, val: unknown) {
                filters.push((r) => r[col] === val);
                return b;
            },
            in(col: string, vals: unknown[]) {
                filters.push((r) => vals.includes(r[col]));
                return b;
            },
            gte() { return b; },
            or() { return b; },
            order() { return b; },
            range() { return b; },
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
            if (token === 'tok-user') return { id: USER_ID, email: 'user@test.com' };
            if (token === 'tok-admin') return { id: ADMIN_ID, email: 'admin@test.com' };
            if (token === 'tok-super') return { id: SUPER_ID, email: 'super@test.com' };
            return null;
        },
        getAdminClient() {
            return {
                from: (table: string) => makeBuilder(table),
                storage: {
                    from: () => ({
                        list: async () => ({ data: [], error: null }),
                        remove: async () => ({ data: [], error: null }),
                    }),
                },
                rpc: async (name: string) => {
                    if (name === 'bulk_erase_user_accounts') {
                        return { data: { success: true, success_count: 1, fail_count: 0 }, error: null };
                    }
                    return { data: { success: true }, error: null };
                },
            };
        },
        async checkConnectivity() {
            return { supabaseApi: true, postgresPool: null };
        },
        async close() {},
    } as unknown as SupabaseBackend;

    return { backend, auditLogs, users, reports, announcements };
}

describe('Admin operations hardening (RBAC, diagnostics, audited moderation, announcements)', () => {
    it('enforces calling diagnostics, role management RBAC, report normalization, and audited chat review', async () => {
        const { backend, auditLogs, users, reports } = createAdminMockSupabase();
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
            // 1. Call diagnostics
            const diagRes = await app.inject({
                method: 'GET',
                url: '/api/v1/admin/diagnostics/calls?rangeDays=7',
                headers: { authorization: 'Bearer tok-admin' },
            });
            assert.equal(diagRes.statusCode, 200);
            const diag = diagRes.json().data;
            assert.equal(diag.totalCalls, 3);
            assert.equal(diag.voiceCalls, 1);
            assert.equal(diag.videoCalls, 2);
            assert.equal(diag.connectedCalls, 1);
            assert.equal(diag.missedCalls, 1);
            assert.equal(diag.failedCalls, 1);
            assert.equal(diag.avgDurationSec, 120);
            assert.equal(diag.terminationBreakdown.NORMAL, 1);
            assert.equal(diag.terminationBreakdown.TIMEOUT, 1);
            assert.equal(diag.terminationBreakdown.ICE_FAILED, 1);
            assert.equal(diag.recentFailedCalls.length, 2);

            // 2. Role change: regular admin denied, superAdmin allowed, audit logged
            const modPromoteFail = await app.inject({
                method: 'PATCH',
                url: `/api/v1/admin/users/${USER_ID}/role`,
                headers: { authorization: 'Bearer tok-admin' },
                payload: { role: 'admin', reason: 'Trying to promote' },
            });
            assert.equal(modPromoteFail.statusCode, 403);

            const superSelfDemote = await app.inject({
                method: 'PATCH',
                url: `/api/v1/admin/users/${SUPER_ID}/role`,
                headers: { authorization: 'Bearer tok-super' },
                payload: { role: 'user', reason: 'Self change' },
            });
            assert.equal(superSelfDemote.statusCode, 403);

            const promoteOk = await app.inject({
                method: 'PATCH',
                url: `/api/v1/admin/users/${USER_ID}/role`,
                headers: { authorization: 'Bearer tok-super' },
                payload: { role: 'admin', reason: 'Approved moderator' },
            });
            assert.equal(promoteOk.statusCode, 200);
            assert.equal(users.get(USER_ID)?.role, 'admin');
            assert.ok(auditLogs.some((a) => a.action === 'USER_ROLE_CHANGE' && a.reason === 'Approved moderator'));

            // 3. Report update accepts rejected/moderator_notes and normalizes to dismissed/admin_notes
            const reportRes = await app.inject({
                method: 'PATCH',
                url: `/api/v1/admin/reports/${REPORT_ID}`,
                headers: { authorization: 'Bearer tok-admin' },
                payload: { status: 'rejected', moderator_notes: 'No policy violation' },
            });
            assert.equal(reportRes.statusCode, 200);
            assert.equal(reports[0].status, 'dismissed');
            assert.equal(reports[0].admin_notes, 'No policy violation');

            // 4. Privacy-scoped chat inspection requires a non-empty reason
            const noReason = await app.inject({
                method: 'GET',
                url: `/api/v1/admin/chats/${CHAT_ID}/messages`,
                headers: { authorization: 'Bearer tok-admin' },
            });
            assert.equal(noReason.statusCode, 400);
            assert.equal(noReason.json().error.code, 'REASON_REQUIRED');

            const withReason = await app.inject({
                method: 'GET',
                url: `/api/v1/admin/chats/${CHAT_ID}/messages?reason=Report%20review%20123`,
                headers: { authorization: 'Bearer tok-admin' },
            });
            assert.equal(withReason.statusCode, 200);
            assert.ok(auditLogs.some((a) => a.action === 'VIEW_CONVERSATION_MODERATION'));

            // 5. Bulk erase requires superAdmin
            const modBulkErase = await app.inject({
                method: 'POST',
                url: '/api/v1/admin/users/bulk-erase',
                headers: { authorization: 'Bearer tok-admin' },
                payload: { ids: [USER_ID], reason: 'Cleanup' },
            });
            assert.equal(modBulkErase.statusCode, 403);

            const superBulkErase = await app.inject({
                method: 'POST',
                url: '/api/v1/admin/users/bulk-erase',
                headers: { authorization: 'Bearer tok-super' },
                payload: { ids: [USER_ID], reason: 'Approved GDPR request' },
            });
            assert.equal(superBulkErase.statusCode, 200);

            // 6. Announcement CRUD
            const createAnn = await app.inject({
                method: 'POST',
                url: '/api/v1/admin/announcements',
                headers: { authorization: 'Bearer tok-admin' },
                payload: { title: 'Maintenance', body: 'Scheduled window tonight.', type: 'maintenance', priority: 'high' },
            });
            assert.equal(createAnn.statusCode, 201);
            const annId = createAnn.json().data.announcement.id;

            const delAnn = await app.inject({
                method: 'DELETE',
                url: `/api/v1/admin/announcements/${annId}`,
                headers: { authorization: 'Bearer tok-admin' },
            });
            assert.equal(delAnn.statusCode, 200);

            // 7. Announcement update + legacy 'alert' alias normalized to 'critical'
            const alertAnn = await app.inject({
                method: 'POST',
                url: '/api/v1/admin/announcements',
                headers: { authorization: 'Bearer tok-admin' },
                payload: { title: 'Outage', body: 'Investigating.', type: 'alert', priority: 'urgent' },
            });
            assert.equal(alertAnn.statusCode, 201);
            const alertId = alertAnn.json().data.announcement.id;
            assert.equal(alertAnn.json().data.announcement.type, 'critical');

            const patchAnn = await app.inject({
                method: 'PATCH',
                url: `/api/v1/admin/announcements/${alertId}`,
                headers: { authorization: 'Bearer tok-admin' },
                payload: { title: 'Resolved Outage', type: 'success' },
            });
            assert.equal(patchAnn.statusCode, 200);
            assert.equal(patchAnn.json().data.announcement.title, 'Resolved Outage');

            // 8. Dismiss deletion request RBAC + audit log (restore USER_ID to 'user' first since step 2 promoted it)
            users.get(USER_ID)!.role = 'user';
            const userDismiss = await app.inject({
                method: 'POST',
                url: `/api/v1/admin/users/${USER_ID}/dismiss-deletion`,
                headers: { authorization: 'Bearer tok-user' },
                payload: { reason: 'Unauthorized' },
            });
            assert.equal(userDismiss.statusCode, 403);

            const adminDismiss = await app.inject({
                method: 'POST',
                url: `/api/v1/admin/users/${USER_ID}/dismiss-deletion`,
                headers: { authorization: 'Bearer tok-admin' },
                payload: { reason: 'User changed mind' },
            });
            assert.equal(adminDismiss.statusCode, 200);
            assert.equal(adminDismiss.json().data.dismissed, true);
            assert.ok(auditLogs.some((a) => a.action === 'DISMISS_DELETION_REQUEST' && a.reason === 'User changed mind'));

            // 9. Audit log search endpoint accepts search parameter
            const searchLogs = await app.inject({
                method: 'GET',
                url: '/api/v1/admin/audit-logs?search=admin%40test.com',
                headers: { authorization: 'Bearer tok-admin' },
            });
            assert.equal(searchLogs.statusCode, 200);
        } finally {
            await app.close();
        }
    });
});

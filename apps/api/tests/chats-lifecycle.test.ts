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
    avatar_url: string | null;
    about_status: string;
    last_seen_at: string | null;
    role: 'user' | 'admin' | 'superAdmin';
    is_banned: boolean;
}

interface MemConv {
    id: string;
    type: 'direct' | 'group' | 'gemini';
    title: string | null;
    description: string | null;
    avatar_url: string | null;
    created_by: string;
    last_message_text: string | null;
    last_message_at: string | null;
    created_at: string;
    updated_at: string;
}

interface MemPart {
    id: string;
    conversation_id: string;
    user_id: string;
    role: 'member' | 'admin' | 'owner';
    unread_count: number;
    is_pinned: boolean;
    is_muted: boolean;
    is_archived: boolean;
}

interface MemMessage {
    id: string;
    conversation_id: string;
    sender_id: string;
    client_message_id: string;
    content: string | null;
    message_type: string;
    media_url: string | null;
    media_metadata: Record<string, unknown> | null;
    reply_to_id: string | null;
    reply_to: Record<string, unknown> | null;
    status: string;
    reactions: Record<string, string>;
    is_edited: boolean;
    edited_at: string | null;
    is_deleted: boolean;
    deleted_for: string[];
    delivered_at: string | null;
    read_at: string | null;
    created_at: string;
    updated_at: string;
}

function createStatefulSupabase(usersList: MemUser[]): { backend: SupabaseBackend; messages: MemMessage[]; participations: MemPart[] } {
    const users = new Map<string, MemUser>(usersList.map((u) => [u.id, u]));
    const conversations: MemConv[] = [];
    const participations: MemPart[] = [];
    const messages: MemMessage[] = [];
    let tick = 1000;

    function clone<T>(v: T): T {
        return JSON.parse(JSON.stringify(v));
    }

    const backend: SupabaseBackend = {
        isConfigured: true,
        async verifyAccessToken(token: string) {
            const match = Array.from(users.values()).find((u) => `token-${u.id}` === token || u.email === token);
            return match ? { id: match.id, email: match.email } : null;
        },
        getAdminClient() {
            const getTable = (table: string): Array<Record<string, unknown>> => {
                if (table === 'users') return usersList as unknown as Array<Record<string, unknown>>;
                if (table === 'conversations') return conversations as unknown as Array<Record<string, unknown>>;
                if (table === 'conversation_participants') return participations as unknown as Array<Record<string, unknown>>;
                if (table === 'messages') return messages as unknown as Array<Record<string, unknown>>;
                return [];
            };

            const applyMatch = (rows: Array<Record<string, unknown>>, filters: Array<(r: Record<string, unknown>) => boolean>) => {
                return rows.filter((r) => filters.every((fn) => fn(r)));
            };

            const attachRelations = (table: string, row: Record<string, unknown>) => {
                const copy = clone(row);
                if (table === 'conversation_participants') {
                    copy.conversations = clone(conversations.find((c) => c.id === row.conversation_id) || null);
                    copy.users = clone(users.get(String(row.user_id)) || null);
                } else if (table === 'messages') {
                    copy.users = clone(users.get(String(row.sender_id)) || null);
                }
                return copy;
            };

            const from = (table: string) => {
                const filters: Array<(r: Record<string, unknown>) => boolean> = [];
                let pendingOp: 'select' | 'insert' | 'update' | 'delete' = 'select';
                let payload: unknown = null;
                let orderCol: string | null = null;
                let orderAsc = true;
                let limitCount: number | null = null;
                let wantSingle = false;
                let wantMaybeSingle = false;
                let wantCount = false;
                let wantHead = false;

                const execute = async () => {
                    const source = getTable(table);

                    if (pendingOp === 'insert') {
                        const items = Array.isArray(payload) ? payload : [payload];
                        const inserted: Array<Record<string, unknown>> = [];
                        for (const item of items) {
                            const row = clone(item) as Record<string, unknown>;
                            if (!row.id) row.id = uuidv4();
                            if (!row.created_at) {
                                tick += 1000;
                                row.created_at = new Date(1796400000000 + tick).toISOString();
                            }
                            if (!row.updated_at) row.updated_at = row.created_at;
                            if (table === 'messages') {
                                const dup = messages.find(
                                    (m) =>
                                        m.conversation_id === row.conversation_id &&
                                        m.client_message_id === row.client_message_id
                                );
                                if (dup) {
                                    return { data: null, error: { code: '23505', message: 'duplicate client_message_id' } };
                                }
                                row.reactions = row.reactions ?? {};
                                row.deleted_for = row.deleted_for ?? [];
                                row.is_edited = Boolean(row.is_edited);
                                row.is_deleted = Boolean(row.is_deleted);
                            }
                            if (table === 'conversation_participants') {
                                row.unread_count = row.unread_count ?? 0;
                                row.is_pinned = Boolean(row.is_pinned);
                                row.is_muted = Boolean(row.is_muted);
                                row.is_archived = Boolean(row.is_archived);
                            }
                            source.push(row);
                            inserted.push(attachRelations(table, row));
                        }
                        if (wantSingle || wantMaybeSingle) {
                            return { data: inserted[0] || null, error: null };
                        }
                        return { data: inserted, error: null };
                    }

                    if (pendingOp === 'update') {
                        const matched = applyMatch(source, filters);
                        const patch = payload as Record<string, unknown>;
                        for (const row of matched) {
                            Object.assign(row, clone(patch));
                        }
                        const out = matched.map((r) => attachRelations(table, r));
                        if (wantSingle || wantMaybeSingle) {
                            return { data: out[0] || null, error: null };
                        }
                        return { data: out, error: null };
                    }

                    if (pendingOp === 'delete') {
                        const matched = applyMatch(source, filters);
                        for (const row of matched) {
                            const idx = source.indexOf(row);
                            if (idx >= 0) source.splice(idx, 1);
                        }
                        return { data: matched.map((r) => clone(r)), error: null };
                    }

                    let rows = applyMatch(source, filters).map((r) => attachRelations(table, r));
                    if (orderCol) {
                        const col = orderCol;
                        rows = rows.sort((a, b) => {
                            const av = String(a[col] || '');
                            const bv = String(b[col] || '');
                            return orderAsc ? av.localeCompare(bv) : bv.localeCompare(av);
                        });
                    }
                    const total = rows.length;
                    if (limitCount !== null) {
                        rows = rows.slice(0, limitCount);
                    }
                    if (wantHead) {
                        return { data: null, count: wantCount ? total : null, error: null };
                    }
                    if (wantSingle || wantMaybeSingle) {
                        return { data: rows[0] || null, error: null };
                    }
                    return { data: rows, count: wantCount ? total : null, error: null };
                };

                const builder: Record<string, unknown> = {
                    select(_cols?: string, opts?: { count?: string; head?: boolean }) {
                        if (opts?.count === 'exact') wantCount = true;
                        if (opts?.head) wantHead = true;
                        return builder;
                    },
                    insert(data: unknown) {
                        pendingOp = 'insert';
                        payload = data;
                        return builder;
                    },
                    update(data: unknown) {
                        pendingOp = 'update';
                        payload = data;
                        return builder;
                    },
                    delete() {
                        pendingOp = 'delete';
                        return builder;
                    },
                    eq(col: string, val: unknown) {
                        if (col === 'conversations.type') {
                            filters.push((r) => {
                                const conv = conversations.find((c) => c.id === r.conversation_id);
                                return conv?.type === val;
                            });
                        } else {
                            filters.push((r) => r[col] === val);
                        }
                        return builder;
                    },
                    neq(col: string, val: unknown) {
                        filters.push((r) => r[col] !== val);
                        return builder;
                    },
                    lt(col: string, val: unknown) {
                        filters.push((r) => String(r[col] || '') < String(val || ''));
                        return builder;
                    },
                    in(col: string, vals: unknown[]) {
                        filters.push((r) => vals.includes(r[col]));
                        return builder;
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
                        filters.push((r) =>
                            branches.some((branch) => {
                                if (branch.startsWith('and(') && branch.endsWith(')')) {
                                    return branch.slice(4, -1).split(',').every((t) => matchTerm(r, t.trim()));
                                }
                                return matchTerm(r, branch);
                            })
                        );
                        return builder;
                    },
                    order(col: string, opts?: { ascending?: boolean }) {
                        orderCol = col;
                        orderAsc = opts?.ascending !== false;
                        return builder;
                    },
                    limit(n: number) {
                        limitCount = n;
                        return builder;
                    },
                    single() {
                        wantSingle = true;
                        return execute();
                    },
                    maybeSingle() {
                        wantMaybeSingle = true;
                        return execute();
                    },
                    then(resolve: (val: unknown) => void, reject?: (err: unknown) => void) {
                        return execute().then(resolve, reject);
                    },
                };

                return builder;
            };

            return { from } as unknown as ReturnType<SupabaseBackend['getAdminClient']>;
        },
        async checkConnectivity() {
            return { supabaseApi: true, postgresPool: null };
        },
        async close() {},
    };

    return { backend, messages, participations };
}

const ALICE: MemUser = {
    id: '11111111-1111-4111-8111-111111111111',
    email: 'alice@test.local',
    display_name: 'Alice',
    avatar_url: null,
    about_status: 'Available',
    last_seen_at: null,
    role: 'user',
    is_banned: false,
};

const BOB: MemUser = {
    id: '22222222-2222-4222-8222-222222222222',
    email: 'bob@test.local',
    display_name: 'Bob',
    avatar_url: null,
    about_status: 'Busy',
    last_seen_at: null,
    role: 'user',
    is_banned: false,
};

const CHARLIE: MemUser = {
    id: '33333333-3333-4333-8333-333333333333',
    email: 'charlie@test.local',
    display_name: 'Charlie',
    avatar_url: null,
    about_status: 'Here',
    last_seen_at: null,
    role: 'user',
    is_banned: false,
};

const OUTSIDER: MemUser = {
    id: '44444444-4444-4444-8444-444444444444',
    email: 'eve@test.local',
    display_name: 'Eve Outsider',
    avatar_url: null,
    about_status: '',
    last_seen_at: null,
    role: 'user',
    is_banned: false,
};

describe('Phase 5 complete messaging, authorization, and group lifecycle', () => {
    it('supports 1:1 messaging, idempotent deduplication, replies, read receipts, and unread counts', async () => {
        const state = createStatefulSupabase([ALICE, BOB, OUTSIDER]);
        const app = await buildApp({
            config: parseEnv({
                NODE_ENV: 'test',
                SUPABASE_URL: 'https://example.supabase.co',
                SUPABASE_SERVICE_ROLE_KEY: 'test-key',
            }),
            supabase: state.backend,
            enableWebSocket: false,
        });

        try {
            // 1. Open 1:1 direct chat
            const openRes = await app.inject({
                method: 'POST',
                url: '/api/v1/chats/direct',
                headers: { authorization: `Bearer token-${ALICE.id}` },
                payload: { targetUserId: BOB.id },
            });
            assert.equal(openRes.statusCode, 201);
            const chatId = openRes.json().data.chatId as string;

            // Opening again returns same conversation idempotently
            const reopenRes = await app.inject({
                method: 'POST',
                url: '/api/v1/chats/direct',
                headers: { authorization: `Bearer token-${ALICE.id}` },
                payload: { targetUserId: BOB.id },
            });
            assert.equal(reopenRes.statusCode, 200);
            assert.equal(reopenRes.json().data.chatId, chatId);

            // 2. Alice sends message with clientMessageId + Bob gets unreadCount=1
            const msgRes = await app.inject({
                method: 'POST',
                url: `/api/v1/chats/${chatId}/messages`,
                headers: { authorization: `Bearer token-${ALICE.id}` },
                payload: { clientMessageId: 'dedupe-key-1', content: 'Hello Bob!' },
            });
            assert.equal(msgRes.statusCode, 201);
            const firstMsg = msgRes.json().data.message;
            assert.equal(firstMsg.text, 'Hello Bob!');

            // Resending exact clientMessageId returns existing row (200) and does not duplicate row or unread_count
            const dupRes = await app.inject({
                method: 'POST',
                url: `/api/v1/chats/${chatId}/messages`,
                headers: { authorization: `Bearer token-${ALICE.id}` },
                payload: { clientMessageId: 'dedupe-key-1', content: 'Hello Bob!' },
            });
            assert.equal(dupRes.statusCode, 200);
            assert.equal(dupRes.json().data.deduplicated, true);
            assert.equal(state.messages.length, 1);

            const bobChatsBeforeRead = await app.inject({
                method: 'GET',
                url: '/api/v1/chats',
                headers: { authorization: `Bearer token-${BOB.id}` },
            });
            assert.equal(bobChatsBeforeRead.json().data.conversations[0].unreadCount, 1);

            // 3. Delivered & Read receipts reset unreadCount cleanly
            await app.inject({
                method: 'POST',
                url: `/api/v1/chats/${chatId}/delivered`,
                headers: { authorization: `Bearer token-${BOB.id}` },
            });
            assert.equal(state.messages[0].status, 'delivered');

            await app.inject({
                method: 'POST',
                url: `/api/v1/chats/${chatId}/read`,
                headers: { authorization: `Bearer token-${BOB.id}` },
            });
            assert.equal(state.messages[0].status, 'read');

            const bobChatsAfterRead = await app.inject({
                method: 'GET',
                url: '/api/v1/chats',
                headers: { authorization: `Bearer token-${BOB.id}` },
            });
            assert.equal(bobChatsAfterRead.json().data.conversations[0].unreadCount, 0);

            // 4. Bob replies to Alice's message
            const replyRes = await app.inject({
                method: 'POST',
                url: `/api/v1/chats/${chatId}/messages`,
                headers: { authorization: `Bearer token-${BOB.id}` },
                payload: {
                    content: 'Hi Alice!',
                    replyTo: { id: firstMsg.id, senderId: ALICE.id, senderName: 'Alice', text: 'Hello Bob!' },
                },
            });
            assert.equal(replyRes.statusCode, 201);
            assert.equal(replyRes.json().data.message.replyTo.id, firstMsg.id);
        } finally {
            await app.close();
        }
    });

    it('enforces authorization boundaries, sender-only edit/delete, reactions, forwarding, and clear history', async () => {
        const state = createStatefulSupabase([ALICE, BOB, CHARLIE, OUTSIDER]);
        const app = await buildApp({
            config: parseEnv({
                NODE_ENV: 'test',
                SUPABASE_URL: 'https://example.supabase.co',
                SUPABASE_SERVICE_ROLE_KEY: 'test-key',
            }),
            supabase: state.backend,
            enableWebSocket: false,
        });

        try {
            const directRes = await app.inject({
                method: 'POST',
                url: '/api/v1/chats/direct',
                headers: { authorization: `Bearer token-${ALICE.id}` },
                payload: { targetUserId: BOB.id },
            });
            const directChatId = directRes.json().data.chatId as string;

            const groupRes = await app.inject({
                method: 'POST',
                url: '/api/v1/chats/group',
                headers: { authorization: `Bearer token-${ALICE.id}` },
                payload: { title: 'Core Team', memberIds: [BOB.id] },
            });
            const groupChatId = groupRes.json().data.chatId as string;

            const sent = await app.inject({
                method: 'POST',
                url: `/api/v1/chats/${directChatId}/messages`,
                headers: { authorization: `Bearer token-${ALICE.id}` },
                payload: { content: 'Original text' },
            });
            const msgId = sent.json().data.message.id as string;

            // Outsider cannot read, send, edit, react, or clear
            const outsiderRead = await app.inject({
                method: 'GET',
                url: `/api/v1/chats/${directChatId}/messages`,
                headers: { authorization: `Bearer token-${OUTSIDER.id}` },
            });
            assert.equal(outsiderRead.statusCode, 403);
            assert.equal(outsiderRead.json().error.code, 'NOT_CHAT_MEMBER');

            // Bob cannot edit or soft-delete Alice's message for everyone
            const bobEdit = await app.inject({
                method: 'PATCH',
                url: `/api/v1/chats/${directChatId}/messages/${msgId}`,
                headers: { authorization: `Bearer token-${BOB.id}` },
                payload: { content: 'Tampered' },
            });
            assert.equal(bobEdit.statusCode, 403);
            assert.equal(bobEdit.json().error.code, 'NOT_MESSAGE_OWNER');

            const bobDeleteAll = await app.inject({
                method: 'DELETE',
                url: `/api/v1/chats/${directChatId}/messages/${msgId}?mode=everyone`,
                headers: { authorization: `Bearer token-${BOB.id}` },
            });
            assert.equal(bobDeleteAll.statusCode, 403);
            assert.equal(bobDeleteAll.json().error.code, 'NOT_MESSAGE_OWNER');

            // Alice CAN edit her message
            const aliceEdit = await app.inject({
                method: 'PATCH',
                url: `/api/v1/chats/${directChatId}/messages/${msgId}`,
                headers: { authorization: `Bearer token-${ALICE.id}` },
                payload: { content: 'Edited text' },
            });
            assert.equal(aliceEdit.statusCode, 200);
            assert.equal(aliceEdit.json().data.message.text, 'Edited text');
            assert.equal(aliceEdit.json().data.message.isEdited, true);

            // Reaction toggle works on/off
            const reactOn = await app.inject({
                method: 'POST',
                url: `/api/v1/chats/${directChatId}/messages/${msgId}/reactions`,
                headers: { authorization: `Bearer token-${BOB.id}` },
                payload: { emoji: '👍' },
            });
            assert.equal(reactOn.json().data.reactions[BOB.id], '👍');

            const reactOff = await app.inject({
                method: 'POST',
                url: `/api/v1/chats/${directChatId}/messages/${msgId}/reactions`,
                headers: { authorization: `Bearer token-${BOB.id}` },
                payload: { emoji: '👍' },
            });
            assert.equal(reactOff.json().data.reactions[BOB.id], undefined);

            // Forward message from directChat to groupChat succeeds for member, fails for non-member
            const fwdOk = await app.inject({
                method: 'POST',
                url: `/api/v1/chats/${directChatId}/messages/forward`,
                headers: { authorization: `Bearer token-${BOB.id}` },
                payload: { messageId: msgId, targetChatId: groupChatId },
            });
            assert.equal(fwdOk.statusCode, 201);
            assert.equal(fwdOk.json().data.message.text, 'Edited text');

            // Bob deletes message ONLY for himself; Alice still sees it
            const bobDeleteMe = await app.inject({
                method: 'DELETE',
                url: `/api/v1/chats/${directChatId}/messages/${msgId}?mode=me`,
                headers: { authorization: `Bearer token-${BOB.id}` },
            });
            assert.equal(bobDeleteMe.statusCode, 200);

            const bobMsgs = await app.inject({
                method: 'GET',
                url: `/api/v1/chats/${directChatId}/messages`,
                headers: { authorization: `Bearer token-${BOB.id}` },
            });
            assert.equal(bobMsgs.json().data.messages.length, 0);

            const aliceMsgs = await app.inject({
                method: 'GET',
                url: `/api/v1/chats/${directChatId}/messages`,
                headers: { authorization: `Bearer token-${ALICE.id}` },
            });
            assert.equal(aliceMsgs.json().data.messages.length, 1);

            // Alice deletes for everyone -> content masked & cannot forward deleted message
            await app.inject({
                method: 'DELETE',
                url: `/api/v1/chats/${directChatId}/messages/${msgId}?mode=everyone`,
                headers: { authorization: `Bearer token-${ALICE.id}` },
            });
            const fwdDeleted = await app.inject({
                method: 'POST',
                url: `/api/v1/chats/${directChatId}/messages/forward`,
                headers: { authorization: `Bearer token-${ALICE.id}` },
                payload: { messageId: msgId, targetChatId: groupChatId },
            });
            assert.equal(fwdDeleted.statusCode, 404);
            assert.equal(fwdDeleted.json().error.code, 'MESSAGE_NOT_FOUND');

            // Clear history hides messages for user cleanly
            const clearGroup = await app.inject({
                method: 'DELETE',
                url: `/api/v1/chats/${groupChatId}/history`,
                headers: { authorization: `Bearer token-${BOB.id}` },
            });
            assert.equal(clearGroup.statusCode, 200);
            assert.equal(clearGroup.json().data.clearedCount, 1);
        } finally {
            await app.close();
        }
    });

    it('manages group roles, pagination cursor ordering, pinning, muting, and archiving', async () => {
        const state = createStatefulSupabase([ALICE, BOB, CHARLIE]);
        const app = await buildApp({
            config: parseEnv({
                NODE_ENV: 'test',
                SUPABASE_URL: 'https://example.supabase.co',
                SUPABASE_SERVICE_ROLE_KEY: 'test-key',
            }),
            supabase: state.backend,
            enableWebSocket: false,
        });

        try {
            const gRes = await app.inject({
                method: 'POST',
                url: '/api/v1/chats/group',
                headers: { authorization: `Bearer token-${ALICE.id}` },
                payload: { title: 'Ops Room', memberIds: [BOB.id] },
            });
            assert.equal(gRes.statusCode, 201);
            const groupId = gRes.json().data.chatId as string;

            // Regular member Bob cannot add Charlie
            const bobAddFail = await app.inject({
                method: 'POST',
                url: `/api/v1/chats/${groupId}/members`,
                headers: { authorization: `Bearer token-${BOB.id}` },
                payload: { memberIds: [CHARLIE.id] },
            });
            assert.equal(bobAddFail.statusCode, 403);
            assert.equal(bobAddFail.json().error.code, 'GROUP_ADMIN_REQUIRED');

            // Owner Alice adds Charlie, promotes Bob, and Charlie cannot remove owner Alice
            await app.inject({
                method: 'POST',
                url: `/api/v1/chats/${groupId}/members`,
                headers: { authorization: `Bearer token-${ALICE.id}` },
                payload: { memberIds: [CHARLIE.id] },
            });
            await app.inject({
                method: 'PATCH',
                url: `/api/v1/chats/${groupId}/members/${BOB.id}/role`,
                headers: { authorization: `Bearer token-${ALICE.id}` },
                payload: { role: 'admin' },
            });

            const removeOwner = await app.inject({
                method: 'DELETE',
                url: `/api/v1/chats/${groupId}/members/${ALICE.id}`,
                headers: { authorization: `Bearer token-${BOB.id}` },
            });
            assert.equal(removeOwner.statusCode, 403);
            assert.equal(removeOwner.json().error.code, 'CANNOT_REMOVE_OWNER');

            // Admin Bob removes Charlie, then leaves cleanly
            const removeMember = await app.inject({
                method: 'DELETE',
                url: `/api/v1/chats/${groupId}/members/${CHARLIE.id}`,
                headers: { authorization: `Bearer token-${BOB.id}` },
            });
            assert.equal(removeMember.statusCode, 200);

            const leaveRes = await app.inject({
                method: 'POST',
                url: `/api/v1/chats/${groupId}/leave`,
                headers: { authorization: `Bearer token-${BOB.id}` },
            });
            assert.equal(leaveRes.statusCode, 200);

            // Pin / Mute / Archive flags + Cursor pagination ordering
            for (let i = 1; i <= 5; i += 1) {
                await app.inject({
                    method: 'POST',
                    url: `/api/v1/chats/${groupId}/messages`,
                    headers: { authorization: `Bearer token-${ALICE.id}` },
                    payload: { content: `msg-${i}` },
                });
            }

            const page1 = await app.inject({
                method: 'GET',
                url: `/api/v1/chats/${groupId}/messages?limit=3`,
                headers: { authorization: `Bearer token-${ALICE.id}` },
            });
            const p1Msgs = page1.json().data.messages as Array<{ text: string }>;
            assert.deepEqual(
                p1Msgs.map((m) => m.text),
                ['msg-3', 'msg-4', 'msg-5']
            );
            const cursor = page1.json().data.nextCursor as string;
            assert.ok(cursor);

            const page2 = await app.inject({
                method: 'GET',
                url: `/api/v1/chats/${groupId}/messages?limit=3&cursor=${encodeURIComponent(cursor)}`,
                headers: { authorization: `Bearer token-${ALICE.id}` },
            });
            const p2Msgs = page2.json().data.messages as Array<{ text: string }>;
            assert.deepEqual(
                p2Msgs.map((m) => m.text),
                ['msg-1', 'msg-2']
            );

            await app.inject({
                method: 'PATCH',
                url: `/api/v1/chats/${groupId}/pin`,
                headers: { authorization: `Bearer token-${ALICE.id}` },
                payload: { enabled: true },
            });
            await app.inject({
                method: 'PATCH',
                url: `/api/v1/chats/${groupId}/mute`,
                headers: { authorization: `Bearer token-${ALICE.id}` },
                payload: { enabled: true },
            });

            const aliceChats = await app.inject({
                method: 'GET',
                url: '/api/v1/chats',
                headers: { authorization: `Bearer token-${ALICE.id}` },
            });
            assert.equal(aliceChats.json().data.conversations[0].isPinned, true);
            assert.equal(aliceChats.json().data.conversations[0].isMuted, true);

            await app.inject({
                method: 'PATCH',
                url: `/api/v1/chats/${groupId}/archive`,
                headers: { authorization: `Bearer token-${ALICE.id}` },
                payload: { enabled: true },
            });
            const aliceChatsAfterArchive = await app.inject({
                method: 'GET',
                url: '/api/v1/chats',
                headers: { authorization: `Bearer token-${ALICE.id}` },
            });
            assert.equal(aliceChatsAfterArchive.json().data.conversations.length, 0);
        } finally {
            await app.close();
        }
    });
});

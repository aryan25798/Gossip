import type { SupabaseBackend } from '../plugins/supabase.js';
import { escapeIlike } from './users.repo.js';

const SORT_COLUMNS = new Set(['created_at', 'last_seen_at', 'display_name', 'email', 'role']);

export interface AuditEntry {
    adminId: string;
    adminEmail: string;
    action: string;
    targetType: string;
    targetId: string;
    reason?: string | null;
    correlationId?: string | null;
    beforeState?: Record<string, unknown> | null;
    afterState?: Record<string, unknown> | null;
    outcome?: 'success' | 'failure' | 'denied';
    details?: Record<string, unknown>;
}

function isMissingColumnOrTable(err: unknown): boolean {
    const code = (err as { code?: string } | null)?.code;
    const msg = String((err as { message?: string } | null)?.message || '');
    return code === '42703' || code === '42P01' || msg.includes('does not exist') || msg.includes('Could not find');
}

export function createAdminRepository(supabase: SupabaseBackend) {
    return {
        async getTelemetryStats(rangeDays = 30) {
            const client = supabase.getAdminClient();
            const yesterday = new Date(Date.now() - 86_400_000).toISOString();
            const pastDate = new Date(Date.now() - rangeDays * 86_400_000).toISOString();

            const dbStart = performance.now();
            const [
                totalUsers,
                activeUsers24h,
                newUsersInRange,
                totalChats,
                totalGroups,
                totalMessages,
                totalCalls,
                pendingReports,
                deletionRequested,
            ] = await Promise.all([
                client.from('users').select('*', { count: 'exact', head: true }),
                client.from('users').select('*', { count: 'exact', head: true }).gte('last_seen_at', yesterday),
                client.from('users').select('*', { count: 'exact', head: true }).gte('created_at', pastDate),
                client.from('conversations').select('*', { count: 'exact', head: true }),
                client.from('conversations').select('*', { count: 'exact', head: true }).eq('type', 'group'),
                client.from('messages').select('*', { count: 'exact', head: true }),
                client.from('calls').select('*', { count: 'exact', head: true }),
                client.from('message_reports').select('*', { count: 'exact', head: true }).in('status', ['pending', 'open']),
                client.from('users').select('*', { count: 'exact', head: true }).eq('deletion_requested', true),
            ]);
            const databaseLatencyMs = Math.round(performance.now() - dbStart);

            // Probe Supabase Storage honestly (gracefully handle lightweight test mocks)
            let storageHealthy = false;
            let storageLatencyMs = 0;
            try {
                if (client.storage && typeof client.storage.from === 'function') {
                    const storageStart = performance.now();
                    const { error: storageError } = await client.storage.from('novachat-media').list('', { limit: 1 });
                    storageLatencyMs = Math.round(performance.now() - storageStart);
                    storageHealthy = !storageError;
                }
            } catch {
                storageHealthy = false;
            }

            // Honest daily user registration series (no fabricated totalUsers spike when 0)
            const registrationByDay: Record<string, number> = {};
            try {
                const regQuery = client
                    .from('users')
                    .select('created_at')
                    .gte('created_at', pastDate);
                const ordered = typeof regQuery.order === 'function'
                    ? regQuery.order('created_at', { ascending: true }).limit(2000)
                    : regQuery.limit(2000);
                const { data: regRows } = await ordered;
                for (const row of (regRows || []) as Array<{ created_at?: string }>) {
                    if (!row.created_at) continue;
                    const day = new Date(row.created_at).toISOString().split('T')[0];
                    registrationByDay[day] = (registrationByDay[day] || 0) + 1;
                }
            } catch {
                // Keep empty chart series on query failure rather than fabricating data
            }

            const userGrowth = Object.entries(registrationByDay)
                .sort(([a], [b]) => a.localeCompare(b))
                .map(([date, count]) => ({ date: date.slice(5), count }));

            const newCount = newUsersInRange.count || 0;
            const pendingDel = deletionRequested.count || 0;

            return {
                totalUsers: totalUsers.count || 0,
                activeUsers24h: activeUsers24h.count || 0,
                newUsersInRange: newCount,
                newUsersRange: newCount,
                totalChats: totalChats.count || 0,
                totalGroups: totalGroups.count || 0,
                totalMessages: totalMessages.count || 0,
                totalCalls: totalCalls.count || 0,
                pendingReports: pendingReports.count || 0,
                deletionRequested: pendingDel,
                pendingDeletions: pendingDel,
                databaseLatencyMs,
                storageHealthy,
                storageLatencyMs,
                charts: { userGrowth },
            };
        },

        async getCallDiagnostics(rangeDays = 7) {
            const client = supabase.getAdminClient();
            const pastDate = new Date(Date.now() - rangeDays * 86_400_000).toISOString();

            let calls: Array<Record<string, unknown>> = [];
            let schemaSupportsReasons = true;
            try {
                const res = await client
                    .from('calls')
                    .select('id, type, status, end_reason, duration, created_at')
                    .gte('created_at', pastDate)
                    .order('created_at', { ascending: false })
                    .limit(1000);
                if (res.error) {
                    if (isMissingColumnOrTable(res.error)) {
                        schemaSupportsReasons = false;
                        const fallback = await client
                            .from('calls')
                            .select('id, status, created_at')
                            .gte('created_at', pastDate)
                            .order('created_at', { ascending: false })
                            .limit(1000);
                        calls = (fallback.data || []) as Array<Record<string, unknown>>;
                    } else {
                        throw res.error;
                    }
                } else {
                    calls = (res.data || []) as Array<Record<string, unknown>>;
                }
            } catch {
                calls = [];
            }

            let voiceCalls = 0;
            let videoCalls = 0;
            let connectedCalls = 0;
            let missedCalls = 0;
            let rejectedCalls = 0;
            let cancelledCalls = 0;
            let failedCalls = 0;
            let durationSum = 0;
            let durationCount = 0;
            const terminationBreakdown: Record<string, number> = {};
            const recentFailedCalls: Array<Record<string, unknown>> = [];

            for (const c of calls) {
                const type = String(c.type ?? c.call_type ?? 'voice').toLowerCase();
                if (type === 'video') videoCalls += 1;
                else voiceCalls += 1;

                const status = String(c.status || '').toUpperCase();
                const endReason = c.end_reason ?? c.termination_reason ?? null;
                const reason = String(endReason || status || 'UNKNOWN').toUpperCase();
                terminationBreakdown[reason] = (terminationBreakdown[reason] || 0) + 1;

                if (status === 'CONNECTED' || status === 'ENDED' || status === 'ANSWERED') {
                    connectedCalls += 1;
                } else if (status === 'MISSED' || status === 'TIMEOUT') {
                    missedCalls += 1;
                } else if (status === 'REJECTED' || status === 'BUSY') {
                    rejectedCalls += 1;
                } else if (status === 'CANCELLED') {
                    cancelledCalls += 1;
                } else if (status === 'FAILED') {
                    failedCalls += 1;
                }

                const dur = Number(c.duration ?? c.duration_seconds ?? 0);
                if (dur > 0) {
                    durationSum += dur;
                    durationCount += 1;
                }

                if (
                    recentFailedCalls.length < 25 &&
                    (status === 'FAILED' || status === 'MISSED' || status === 'TIMEOUT' || status === 'REJECTED' || status === 'BUSY')
                ) {
                    recentFailedCalls.push({
                        id: c.id,
                        callType: type,
                        status: status || 'UNKNOWN',
                        terminationReason: endReason,
                        durationSeconds: dur,
                        createdAt: c.created_at,
                    });
                }
            }

            const totalCalls = calls.length;
            const successRatePct = totalCalls > 0 ? Math.round((connectedCalls / totalCalls) * 100) : 0;
            const avgDurationSec = durationCount > 0 ? Math.round(durationSum / durationCount) : 0;

            return {
                rangeDays,
                schemaSupportsReasons,
                totalCalls,
                voiceCalls,
                videoCalls,
                connectedCalls,
                missedCalls,
                rejectedCalls,
                cancelledCalls,
                failedCalls,
                successRatePct,
                avgDurationSec,
                terminationBreakdown,
                recentFailedCalls,
            };
        },

        async listLocations() {
            const client = supabase.getAdminClient();
            const { data, error } = await client
                .from('user_locations')
                .select('user_id, latitude, longitude, is_online, platform, user_agent, updated_at, users(id, display_name, avatar_url, email, role)')
                .order('updated_at', { ascending: false })
                .limit(200);

            if (error) throw error;
            return (data || []).map((row) => {
                const u = row.users as unknown as Record<string, unknown> | null;
                return {
                    uid: row.user_id,
                    userId: row.user_id,
                    lat: row.latitude,
                    lng: row.longitude,
                    isOnline: Boolean(row.is_online),
                    platform: row.platform,
                    updatedAt: row.updated_at,
                    displayName: (u?.display_name as string) || 'User',
                    photoURL: (u?.avatar_url as string | null) || null,
                    email: (u?.email as string) || '',
                    role: (u?.role as string) || 'user',
                };
            });
        },

        async listUsers({
            page = 1,
            pageSize = 25,
            search = '',
            role = 'all',
            status = 'all',
            sortBy = 'created_at',
            sortOrder = 'desc',
        }: {
            page?: number;
            pageSize?: number;
            search?: string;
            role?: string;
            status?: string;
            sortBy?: string;
            sortOrder?: string;
        }) {
            const client = supabase.getAdminClient();
            const from = (page - 1) * pageSize;
            const to = from + pageSize - 1;
            const safeSort = SORT_COLUMNS.has(sortBy) ? sortBy : 'created_at';
            const ascending = sortOrder === 'asc';

            let query = client
                .from('users')
                .select(
                    'id, email, display_name, phone_number, avatar_url, role, is_banned, deletion_requested, last_seen_at, created_at',
                    { count: 'exact' }
                );

            if (search.trim()) {
                const rawSearch = search.trim();
                const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(rawSearch);
                if (isUuid) {
                    query = query.eq('id', rawSearch);
                } else {
                    const term = `%${escapeIlike(rawSearch.toLowerCase())}%`;
                    query = query.or(`searchable_name.ilike.${term},email.ilike.${term}`);
                }
            }

            if (role && role !== 'all') {
                query = query.eq('role', role);
            }

            if (status === 'banned') {
                query = query.eq('is_banned', true);
            } else if (status === 'active') {
                query = query.or('is_banned.is.null,is_banned.eq.false');
            } else if (status === 'deletion_requested') {
                query = query.eq('deletion_requested', true);
            }

            const { data, count, error } = await query
                .order(safeSort, { ascending })
                .range(from, to);

            if (error) throw error;
            const totalCount = count || 0;
            return {
                items: data || [],
                totalCount,
                page,
                pageSize,
                totalPages: Math.max(1, Math.ceil(totalCount / pageSize)),
            };
        },

        async getUserDossier(userId: string) {
            const client = supabase.getAdminClient();
            const [userRes, msgCountRes, partRes, callsRes, reportsRes] = await Promise.all([
                client
                    .from('users')
                    .select('id, email, display_name, phone_number, avatar_url, about_status, role, is_banned, deletion_requested, last_seen_at, created_at, updated_at')
                    .eq('id', userId)
                    .maybeSingle(),
                client.from('messages').select('*', { count: 'exact', head: true }).eq('sender_id', userId),
                client.from('conversation_participants').select('conversation_id').eq('user_id', userId),
                client.from('calls').select('*', { count: 'exact', head: true }).or(`caller_id.eq.${userId},receiver_id.eq.${userId}`),
                client.from('message_reports').select('*', { count: 'exact', head: true }).eq('reported_user_id', userId),
            ]);

            if (userRes.error) throw userRes.error;
            if (!userRes.data) return null;

            return {
                user: userRes.data,
                metrics: {
                    messagesSent: msgCountRes.count || 0,
                    conversationsJoined: (partRes.data || []).length,
                    callsParticipated: callsRes.count || 0,
                    reportsReceived: reportsRes.count || 0,
                },
            };
        },

        async findTargetUser(userId: string) {
            const client = supabase.getAdminClient();
            const { data, error } = await client
                .from('users')
                .select('id, email, role, is_banned')
                .eq('id', userId)
                .maybeSingle();
            if (error) throw error;
            return data;
        },

        async setUserBanned(userId: string, isBanned: boolean): Promise<void> {
            const client = supabase.getAdminClient();
            const { error } = await client
                .from('users')
                .update({ is_banned: isBanned, updated_at: new Date().toISOString() })
                .eq('id', userId);
            if (error) throw error;
        },

        async bulkSetUserBanned(userIds: string[], isBanned: boolean): Promise<void> {
            const client = supabase.getAdminClient();
            const { error } = await client
                .from('users')
                .update({ is_banned: isBanned, updated_at: new Date().toISOString() })
                .in('id', userIds);
            if (error) throw error;
        },

        async setUserRole(userId: string, role: 'user' | 'admin'): Promise<void> {
            const client = supabase.getAdminClient();
            const { error } = await client
                .from('users')
                .update({ role, updated_at: new Date().toISOString() })
                .eq('id', userId);
            if (error) throw error;
        },

        async dismissDeletionRequest(userId: string): Promise<void> {
            const client = supabase.getAdminClient();
            const { error } = await client
                .from('users')
                .update({ deletion_requested: false, updated_at: new Date().toISOString() })
                .eq('id', userId);
            if (error) throw error;
        },

        async purgeUserStorage(userId: string): Promise<{ removedCount: number; warnings: string[] }> {
            const client = supabase.getAdminClient();
            const warnings: string[] = [];
            if (!client.storage || typeof client.storage.from !== 'function') {
                return { removedCount: 0, warnings };
            }

            const bucket = client.storage.from('novachat-media');
            const paths = new Set<string>();

            try {
                const { data: avatarFiles } = await bucket.list('avatars', { search: userId });
                for (const f of avatarFiles || []) {
                    if (f?.name) paths.add(`avatars/${f.name}`);
                }
            } catch (err) {
                warnings.push(`avatar list failed: ${(err as Error).message}`);
            }

            try {
                const { data: statusFiles } = await bucket.list(`status/${userId}`);
                for (const f of statusFiles || []) {
                    if (f?.name) paths.add(`status/${userId}/${f.name}`);
                }
            } catch (err) {
                warnings.push(`status list failed: ${(err as Error).message}`);
            }

            try {
                const { data: mediaMsgs } = await client
                    .from('messages')
                    .select('media_url')
                    .eq('sender_id', userId)
                    .not('media_url', 'is', null)
                    .limit(500);
                const marker = '/storage/v1/object/public/novachat-media/';
                for (const row of (mediaMsgs || []) as Array<{ media_url?: string | null }>) {
                    const url = row.media_url;
                    if (!url) continue;
                    const idx = url.indexOf(marker);
                    if (idx !== -1) {
                        paths.add(url.slice(idx + marker.length));
                    }
                }
            } catch (err) {
                warnings.push(`media message discovery failed: ${(err as Error).message}`);
            }

            if (paths.size > 0 && typeof bucket.remove === 'function') {
                try {
                    const list = Array.from(paths);
                    await bucket.remove(list);
                    return { removedCount: list.length, warnings };
                } catch (err) {
                    warnings.push(`storage remove failed: ${(err as Error).message}`);
                }
            }

            return { removedCount: 0, warnings };
        },

        async listChats({
            page = 1,
            pageSize = 25,
            search = '',
            type = 'all',
        }: {
            page?: number;
            pageSize?: number;
            search?: string;
            type?: string;
        }) {
            const client = supabase.getAdminClient();
            const from = (page - 1) * pageSize;
            const to = from + pageSize - 1;

            let query = client
                .from('conversations')
                .select(
                    'id, title, type, last_message_text, last_message_at, created_at, conversation_participants(user_id, role, users(id, display_name, avatar_url, email))',
                    { count: 'exact' }
                );

            if (type && type !== 'all') {
                query = query.eq('type', type);
            }

            if (search.trim()) {
                const rawSearch = search.trim();
                const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(rawSearch);
                if (isUuid) {
                    query = query.eq('id', rawSearch);
                } else {
                    const escaped = escapeIlike(rawSearch);
                    const lowerTerm = `%${escapeIlike(rawSearch.toLowerCase())}%`;
                    let matchedConvIds: string[] = [];
                    try {
                        const { data: matchedUsers } = await client
                            .from('users')
                            .select('id')
                            .or(`searchable_name.ilike.${lowerTerm},email.ilike.${lowerTerm}`)
                            .limit(50);
                        const userIds = (matchedUsers || []).map((u) => String((u as { id: string }).id)).filter(Boolean);
                        if (userIds.length > 0) {
                            const { data: partRows } = await client
                                .from('conversation_participants')
                                .select('conversation_id')
                                .in('user_id', userIds)
                                .limit(200);
                            matchedConvIds = Array.from(
                                new Set((partRows || []).map((r) => String((r as { conversation_id: string }).conversation_id)).filter(Boolean))
                            );
                        }
                    } catch {
                        matchedConvIds = [];
                    }

                    if (matchedConvIds.length > 0) {
                        query = query.or(`title.ilike.%${escaped}%,id.in.(${matchedConvIds.join(',')})`);
                    } else {
                        query = query.ilike('title', `%${escaped}%`);
                    }
                }
            }

            const { data, count, error } = await query
                .order('last_message_at', { ascending: false })
                .range(from, to);

            if (error) throw error;
            const totalCount = count || 0;
            return {
                items: data || [],
                totalCount,
                page,
                pageSize,
                totalPages: Math.max(1, Math.ceil(totalCount / pageSize)),
            };
        },

        async getChatMessages(chatId: string, { page = 1, pageSize = 50 }: { page?: number; pageSize?: number }) {
            const client = supabase.getAdminClient();
            const from = (page - 1) * pageSize;
            const to = from + pageSize - 1;

            const [convRes, partRes, msgRes] = await Promise.all([
                client.from('conversations').select('*').eq('id', chatId).maybeSingle(),
                client.from('conversation_participants').select('user_id, role, users(id, display_name, avatar_url, email)').eq('conversation_id', chatId),
                client
                    .from('messages')
                    .select('*, users!messages_sender_id_fkey(display_name, avatar_url, email)', { count: 'exact' })
                    .eq('conversation_id', chatId)
                    .order('created_at', { ascending: false })
                    .range(from, to),
            ]);

            if (convRes.error) throw convRes.error;
            if (msgRes.error) throw msgRes.error;

            return {
                conversation: convRes.data,
                participants: partRes.data || [],
                messages: (msgRes.data || []).reverse(),
                totalCount: msgRes.count || 0,
            };
        },

        async hardDeleteChat(chatId: string): Promise<void> {
            const client = supabase.getAdminClient();
            const msgErr = (await client.from('messages').delete().eq('conversation_id', chatId)).error;
            if (msgErr) throw msgErr;
            const partErr = (await client.from('conversation_participants').delete().eq('conversation_id', chatId)).error;
            if (partErr) throw partErr;
            const convErr = (await client.from('conversations').delete().eq('id', chatId)).error;
            if (convErr) throw convErr;
        },

        async removeGroupMember(chatId: string, userId: string): Promise<void> {
            const client = supabase.getAdminClient();
            const { error } = await client
                .from('conversation_participants')
                .delete()
                .eq('conversation_id', chatId)
                .eq('user_id', userId);
            if (error) throw error;
        },

        async listFlaggedMessages({ page = 1, pageSize = 20 }: { page?: number; pageSize?: number }) {
            const client = supabase.getAdminClient();
            const from = (page - 1) * pageSize;
            const to = from + pageSize - 1;

            const { data, count, error } = await client
                .from('messages')
                .select('*, sender:users!messages_sender_id_fkey(id, display_name, email, avatar_url)', { count: 'exact' })
                .eq('status', 'flagged')
                .order('created_at', { ascending: false })
                .range(from, to);

            if (error) throw error;
            const totalCount = count || 0;
            return {
                items: data || [],
                totalCount,
                page,
                pageSize,
                totalPages: Math.max(1, Math.ceil(totalCount / pageSize)),
            };
        },

        async clearMessageFlag(messageId: string): Promise<void> {
            const client = supabase.getAdminClient();
            const { error } = await client
                .from('messages')
                .update({ status: 'sent', updated_at: new Date().toISOString() })
                .eq('id', messageId);
            if (error) throw error;
        },

        async hardDeleteMessage(messageId: string): Promise<void> {
            const client = supabase.getAdminClient();
            const { error } = await client.from('messages').delete().eq('id', messageId);
            if (error) throw error;
        },

        async bulkDeleteMessages(messageIds: string[]): Promise<void> {
            const client = supabase.getAdminClient();
            const { error } = await client.from('messages').delete().in('id', messageIds);
            if (error) throw error;
        },

        async listReports({
            page = 1,
            pageSize = 20,
            status,
            category,
            priority,
        }: {
            page?: number;
            pageSize?: number;
            status?: string;
            category?: string;
            priority?: string;
        }) {
            const client = supabase.getAdminClient();
            const from = (page - 1) * pageSize;
            const to = from + pageSize - 1;

            let query = client
                .from('message_reports')
                .select(
                    `*,
                    reporter:users!message_reports_reporter_id_fkey(id, display_name, email, avatar_url),
                    reported_user:users!message_reports_reported_user_id_fkey(id, display_name, email, avatar_url),
                    message:messages(id, content, media_url, message_type, created_at)`,
                    { count: 'exact' }
                );
            if (status && status !== 'all') {
                if (status === 'pending') query = query.in('status', ['pending', 'open']);
                else if (status === 'rejected') query = query.eq('status', 'dismissed');
                else query = query.eq('status', status);
            }
            if (category && category !== 'all') query = query.eq('category', category);
            if (priority && priority !== 'all') query = query.eq('priority', priority);

            const { data, count, error } = await query
                .order('created_at', { ascending: false })
                .range(from, to);

            if (error) throw error;
            const totalCount = count || 0;
            return {
                items: data || [],
                totalCount,
                page,
                pageSize,
                totalPages: Math.max(1, Math.ceil(totalCount / pageSize)),
            };
        },

        async updateReport(reportId: string, updates: { status?: string; admin_notes?: string }) {
            const client = supabase.getAdminClient();
            const { data, error } = await client
                .from('message_reports')
                .update({ ...updates, updated_at: new Date().toISOString() })
                .eq('id', reportId)
                .select('*')
                .maybeSingle();
            if (error) throw error;
            return data;
        },

        async listAnnouncements({
            page = 1,
            pageSize = 20,
            type,
            priority,
            activeOnly = false,
        }: {
            page?: number;
            pageSize?: number;
            type?: string;
            priority?: string;
            activeOnly?: boolean;
        }) {
            const client = supabase.getAdminClient();
            const from = (page - 1) * pageSize;
            const to = from + pageSize - 1;

            let query = client.from('announcements').select('*', { count: 'exact' });
            if (type && type !== 'all') query = query.eq('type', type);
            if (priority && priority !== 'all') query = query.eq('priority', priority);
            if (activeOnly) query = query.eq('is_active', true);

            const { data, count, error } = await query
                .order('created_at', { ascending: false })
                .range(from, to);

            if (error) throw error;
            const totalCount = count || 0;
            return {
                items: data || [],
                totalCount,
                page,
                pageSize,
                totalPages: Math.max(1, Math.ceil(totalCount / pageSize)),
            };
        },

        async createAnnouncement(payload: {
            title: string;
            body: string;
            type?: string;
            priority?: string;
            sender_name?: string;
            is_active?: boolean;
        }) {
            const client = supabase.getAdminClient();
            const { data, error } = await client
                .from('announcements')
                .insert({
                    title: payload.title,
                    body: payload.body,
                    type: payload.type || 'info',
                    priority: payload.priority || 'normal',
                    sender_name: payload.sender_name || 'System Administrator',
                    is_active: payload.is_active ?? true,
                })
                .select('*')
                .single();
            if (error) throw error;
            return data;
        },

        async updateAnnouncement(id: string, updates: Record<string, unknown>) {
            const client = supabase.getAdminClient();
            const { data, error } = await client
                .from('announcements')
                .update(updates)
                .eq('id', id)
                .select('*')
                .maybeSingle();
            if (error) throw error;
            return data;
        },

        async deleteAnnouncement(id: string): Promise<void> {
            const client = supabase.getAdminClient();
            const { error } = await client.from('announcements').delete().eq('id', id);
            if (error) throw error;
        },

        async bulkDeleteAnnouncements(ids: string[]): Promise<void> {
            const client = supabase.getAdminClient();
            const { error } = await client.from('announcements').delete().in('id', ids);
            if (error) throw error;
        },

        async eraseUserAccount(targetUserId: string, executingAdminId: string, adminEmail: string) {
            const client = supabase.getAdminClient();
            const { data, error } = await client.rpc('erase_user_account', {
                target_user_id: targetUserId,
                executing_admin_id: executingAdminId,
                admin_email: adminEmail,
            });
            if (error) throw error;
            return data;
        },

        async bulkEraseUserAccounts(targetUserIds: string[], executingAdminId: string, adminEmail: string) {
            const client = supabase.getAdminClient();
            const { data, error } = await client.rpc('bulk_erase_user_accounts', {
                target_user_ids: targetUserIds,
                executing_admin_id: executingAdminId,
                admin_email: adminEmail,
            });
            if (error) throw error;
            return data;
        },

        async logAuditAction(entry: AuditEntry) {
            const client = supabase.getAdminClient();
            const mergedDetails: Record<string, unknown> = {
                ...(entry.details || {}),
                ...(entry.reason ? { reason: entry.reason } : {}),
                ...(entry.beforeState ? { beforeState: entry.beforeState } : {}),
                ...(entry.afterState ? { afterState: entry.afterState } : {}),
            };

            const extendedRow = {
                admin_id: entry.adminId,
                admin_email: entry.adminEmail,
                action: entry.action,
                target_type: entry.targetType,
                target_id: entry.targetId,
                details: mergedDetails,
                reason: entry.reason ?? null,
                correlation_id: entry.correlationId ?? null,
                before_state: entry.beforeState ?? null,
                after_state: entry.afterState ?? null,
                outcome: entry.outcome ?? 'success',
            };

            const { error } = await client.from('admin_audit_logs').insert(extendedRow);
            if (error && isMissingColumnOrTable(error)) {
                // Graceful fallback if migration 0005 has not been applied yet on the target DB
                await client.from('admin_audit_logs').insert({
                    admin_id: entry.adminId,
                    admin_email: entry.adminEmail,
                    action: entry.action,
                    target_type: entry.targetType,
                    target_id: entry.targetId,
                    details: mergedDetails,
                });
            }
        },

        async listAuditLogs({
            page = 1,
            pageSize = 25,
            action,
            search = '',
        }: {
            page?: number;
            pageSize?: number;
            action?: string;
            search?: string;
        }) {
            const client = supabase.getAdminClient();
            const from = (page - 1) * pageSize;
            const to = from + pageSize - 1;

            let query = client.from('admin_audit_logs').select('*', { count: 'exact' });
            if (action && action !== 'all') query = query.eq('action', action);
            if (search.trim()) {
                const term = `%${escapeIlike(search.trim())}%`;
                query = query.or(
                    `admin_email.ilike.${term},target_id.ilike.${term},action.ilike.${term},reason.ilike.${term}`
                );
            }

            const { data, count, error } = await query
                .order('created_at', { ascending: false })
                .range(from, to);

            if (error) throw error;
            const totalCount = count || 0;
            return {
                items: data || [],
                totalCount,
                page,
                pageSize,
                totalPages: Math.max(1, Math.ceil(totalCount / pageSize)),
            };
        },

        async getAiUsageOverview(rangeDays = 7) {
            const client = supabase.getAdminClient();
            const pastDate = new Date(Date.now() - rangeDays * 86_400_000).toISOString();

            const { data, error } = await client
                .from('ai_usage_logs')
                .select('provider, model, feature, status, fallback_used, latency_ms, prompt_tokens, completion_tokens, error_code, created_at')
                .gte('created_at', pastDate)
                .order('created_at', { ascending: false })
                .limit(2000);

            if (error) {
                if (isMissingColumnOrTable(error)) {
                    return {
                        schemaReady: false,
                        rangeDays,
                        totalRequests: 0,
                        successRequests: 0,
                        failedRequests: 0,
                        fallbackRequests: 0,
                        avgLatencyMs: 0,
                        totalTokens: 0,
                        byProvider: {},
                        byFeature: {},
                        recentErrors: [],
                    };
                }
                throw error;
            }

            const rows = (data || []) as Array<{
                provider?: string;
                model?: string;
                feature?: string;
                status?: string;
                fallback_used?: boolean;
                latency_ms?: number;
                prompt_tokens?: number;
                completion_tokens?: number;
                error_code?: string | null;
                created_at?: string;
            }>;

            let successRequests = 0;
            let failedRequests = 0;
            let fallbackRequests = 0;
            let latencySum = 0;
            let latencyCount = 0;
            let totalTokens = 0;
            const byProvider: Record<string, { requests: number; failures: number; tokens: number }> = {};
            const byFeature: Record<string, number> = {};
            const recentErrors: Array<{ provider: string; feature: string; errorCode: string; createdAt: string }> = [];

            for (const row of rows) {
                const provider = String(row.provider || 'unknown');
                const feature = String(row.feature || 'unknown');
                const isOk = row.status === 'success';
                if (isOk) successRequests += 1;
                else failedRequests += 1;
                if (row.fallback_used) fallbackRequests += 1;

                const lat = Number(row.latency_ms || 0);
                if (lat > 0) {
                    latencySum += lat;
                    latencyCount += 1;
                }
                const tokens = Number(row.prompt_tokens || 0) + Number(row.completion_tokens || 0);
                totalTokens += tokens;

                if (!byProvider[provider]) byProvider[provider] = { requests: 0, failures: 0, tokens: 0 };
                byProvider[provider].requests += 1;
                if (!isOk) byProvider[provider].failures += 1;
                byProvider[provider].tokens += tokens;

                byFeature[feature] = (byFeature[feature] || 0) + 1;

                if (!isOk && recentErrors.length < 20) {
                    recentErrors.push({
                        provider,
                        feature,
                        errorCode: String(row.error_code || 'UNKNOWN'),
                        createdAt: String(row.created_at || ''),
                    });
                }
            }

            return {
                schemaReady: true,
                rangeDays,
                totalRequests: rows.length,
                successRequests,
                failedRequests,
                fallbackRequests,
                avgLatencyMs: latencyCount > 0 ? Math.round(latencySum / latencyCount) : 0,
                totalTokens,
                byProvider,
                byFeature,
                recentErrors,
            };
        },
    };
}

export type AdminRepository = ReturnType<typeof createAdminRepository>;

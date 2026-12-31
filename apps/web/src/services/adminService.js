import { supabase } from '../supabase';
import { apiRequest, isApiConfigured } from '../lib/apiClient';
import { accountErasureService } from './accountErasureService';

function normalizeChatRow(c) {
    const parts = c.conversation_participants || [];
    return {
        id: c.id,
        title: c.title,
        type: c.type,
        lastMessage: c.last_message_text,
        lastMessageTimestamp: c.last_message_at,
        participants: parts.map((p) => p.user_id),
        participantDetails: parts.map((p) => ({
            id: p.user_id,
            role: p.role || 'member',
            ...(p.users || {}),
        })),
    };
}

function normalizeMessageRow(m) {
    const u = m.users || m.sender || null;
    return {
        id: m.id,
        senderId: m.sender_id,
        senderName: u?.display_name || u?.email || 'Unknown user',
        senderPhoto: u?.avatar_url || null,
        text: m.content,
        content: m.content,
        type: m.message_type,
        fileUrl: m.media_url,
        status: m.status,
        timestamp: m.created_at,
    };
}

export const adminService = {
    // ----------------------------------------------------
    // 1. Operational Telemetry & System Analytics (No Mock Data)
    // ----------------------------------------------------
    getStats: async (timeRangeDays = 30) => {
        if (isApiConfigured) {
            const data = await apiRequest(`/admin/stats?rangeDays=${encodeURIComponent(timeRangeDays)}`);
            return {
                ...data,
                newUsersRange: data.newUsersRange ?? data.newUsersInRange ?? 0,
                pendingDeletions: data.pendingDeletions ?? data.deletionRequested ?? 0,
                charts: data.charts || { userGrowth: [] },
            };
        }

        const now = new Date();
        const pastDate = new Date(now.getTime() - timeRangeDays * 24 * 60 * 60 * 1000).toISOString();
        const yesterday = new Date(now.getTime() - 24 * 60 * 60 * 1000).toISOString();

        const dbProbeStart = performance.now();
        const [
            usersRes,
            active24hRes,
            newUsersRes,
            chatsRes,
            groupsRes,
            messagesRes,
            callsRes,
            pendingReportsRes,
            deletionRequestsRes,
        ] = await Promise.all([
            supabase.from('users').select('*', { count: 'exact', head: true }),
            supabase.from('users').select('*', { count: 'exact', head: true }).gte('last_seen_at', yesterday),
            supabase.from('users').select('*', { count: 'exact', head: true }).gte('created_at', pastDate),
            supabase.from('conversations').select('*', { count: 'exact', head: true }),
            supabase.from('conversations').select('*', { count: 'exact', head: true }).eq('type', 'group'),
            supabase.from('messages').select('*', { count: 'exact', head: true }),
            supabase.from('calls').select('*', { count: 'exact', head: true }),
            supabase.from('message_reports').select('*', { count: 'exact', head: true }).in('status', ['pending', 'open']),
            supabase.from('users').select('*', { count: 'exact', head: true }).eq('deletion_requested', true),
        ]);
        const dbLatencyMs = Math.round(performance.now() - dbProbeStart);

        const storageProbeStart = performance.now();
        const { error: storageError } = await supabase.storage.from('novachat-media').list('', { limit: 1 });
        const storageLatencyMs = Math.round(performance.now() - storageProbeStart);

        const { data: registrationData } = await supabase
            .from('users')
            .select('created_at')
            .gte('created_at', pastDate)
            .order('created_at', { ascending: true })
            .limit(1000);

        const registrationByDay = {};
        (registrationData || []).forEach((row) => {
            const dateStr = new Date(row.created_at).toISOString().split('T')[0];
            registrationByDay[dateStr] = (registrationByDay[dateStr] || 0) + 1;
        });

        const userGrowth = Object.entries(registrationByDay).map(([date, count]) => ({
            date: date.slice(5),
            count,
        }));

        return {
            totalUsers: usersRes.count || 0,
            activeUsers24h: active24hRes.count || 0,
            newUsersRange: newUsersRes.count || 0,
            totalChats: chatsRes.count || 0,
            totalGroups: groupsRes.count || 0,
            totalMessages: messagesRes.count || 0,
            totalCalls: callsRes.count || 0,
            pendingReports: pendingReportsRes.count || 0,
            pendingDeletions: deletionRequestsRes.count || 0,
            systemHealth: {
                database: !usersRes.error,
                databaseLatency: `${dbLatencyMs}ms`,
                realtime: false,
                connectedUsers: 0,
                activeSockets: 0,
                storage: !storageError,
                storageLatency: `${storageLatencyMs}ms`,
            },
            charts: { userGrowth },
        };
    },

    getCallDiagnostics: async (rangeDays = 7) => {
        if (isApiConfigured) {
            return apiRequest(`/admin/diagnostics/calls?rangeDays=${encodeURIComponent(rangeDays)}`);
        }

        const pastDate = new Date(Date.now() - rangeDays * 24 * 60 * 60 * 1000).toISOString();
        const { data, error } = await supabase
            .from('calls')
            .select('id, type, status, end_reason, duration, created_at')
            .gte('created_at', pastDate)
            .order('created_at', { ascending: false })
            .limit(500);
        if (error) throw error;

        const rows = data || [];
        let voiceCalls = 0;
        let videoCalls = 0;
        let connectedCalls = 0;
        let missedCalls = 0;
        let rejectedCalls = 0;
        let cancelledCalls = 0;
        let failedCalls = 0;
        let durationSum = 0;
        let durationCount = 0;
        const terminationBreakdown = {};
        const recentFailedCalls = [];

        for (const c of rows) {
            const type = String(c.type ?? c.call_type ?? 'voice').toLowerCase();
            if (type === 'video') videoCalls += 1;
            else voiceCalls += 1;

            const status = String(c.status || '').toUpperCase();
            const endReason = c.end_reason ?? c.termination_reason ?? null;
            const reason = String(endReason || status || 'UNKNOWN').toUpperCase();
            terminationBreakdown[reason] = (terminationBreakdown[reason] || 0) + 1;

            if (status === 'CONNECTED' || status === 'ENDED' || status === 'ANSWERED') connectedCalls += 1;
            else if (status === 'MISSED' || status === 'TIMEOUT') missedCalls += 1;
            else if (status === 'REJECTED' || status === 'BUSY') rejectedCalls += 1;
            else if (status === 'CANCELLED') cancelledCalls += 1;
            else if (status === 'FAILED') failedCalls += 1;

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

        const totalCalls = rows.length;
        return {
            rangeDays,
            totalCalls,
            voiceCalls,
            videoCalls,
            connectedCalls,
            missedCalls,
            rejectedCalls,
            cancelledCalls,
            failedCalls,
            successRatePct: totalCalls > 0 ? Math.round((connectedCalls / totalCalls) * 100) : 0,
            avgDurationSec: durationCount > 0 ? Math.round(durationSum / durationCount) : 0,
            terminationBreakdown,
            recentFailedCalls,
            realtime: { connectedUsers: 0, activeSockets: 0, status: 'disabled' },
        };
    },

    // ----------------------------------------------------
    // 2. User Registry with Server-Side Pagination & Filtering
    // ----------------------------------------------------
    getUsersPaginated: async ({
        page = 1,
        pageSize = 20,
        search = '',
        role = 'all',
        status = 'all',
        sortBy = 'created_at',
        sortOrder = 'desc',
    }) => {
        if (isApiConfigured) {
            const qs = new URLSearchParams({
                page: String(page),
                pageSize: String(pageSize),
                search: search || '',
                role: role || 'all',
                status: status || 'all',
                sortBy: sortBy || 'created_at',
                sortOrder: sortOrder || 'desc',
            });
            const res = await apiRequest(`/admin/users?${qs.toString()}`);
            return {
                users: res.items || res.users || [],
                totalCount: res.totalCount || 0,
                page: res.page || page,
                pageSize: res.pageSize || pageSize,
                totalPages: res.totalPages || 1,
            };
        }

        const from = (page - 1) * pageSize;
        const to = from + pageSize - 1;

        let query = supabase
            .from('users')
            .select(
                'id, email, display_name, phone_number, avatar_url, role, is_banned, deletion_requested, last_seen_at, created_at',
                { count: 'exact' }
            );

        if (search && search.trim()) {
            const term = `%${search.trim().toLowerCase()}%`;
            query = query.or(`display_name.ilike.${term},email.ilike.${term}`);
        }
        if (role && role !== 'all') query = query.eq('role', role);
        if (status === 'banned') query = query.eq('is_banned', true);
        else if (status === 'active') query = query.or('is_banned.is.null,is_banned.eq.false');
        else if (status === 'deletion_requested') query = query.eq('deletion_requested', true);

        const { data, count, error } = await query
            .order(sortBy, { ascending: sortOrder === 'asc' })
            .range(from, to);

        if (error) throw error;
        return {
            users: data || [],
            totalCount: count || 0,
            page,
            pageSize,
            totalPages: Math.max(1, Math.ceil((count || 0) / pageSize)),
        };
    },

    // ----------------------------------------------------
    // 3. User Dossier
    // ----------------------------------------------------
    getUserDossier: async (userId) => {
        if (isApiConfigured) {
            return apiRequest(`/admin/users/${userId}/dossier`);
        }

        const [userRes, msgCountRes, partRes, callsRes, reportsRes] = await Promise.all([
            supabase.from('users').select('*').eq('id', userId).maybeSingle(),
            supabase.from('messages').select('*', { count: 'exact', head: true }).eq('sender_id', userId),
            supabase.from('conversation_participants').select('conversation_id').eq('user_id', userId),
            supabase.from('calls').select('*', { count: 'exact', head: true }).or(`caller_id.eq.${userId},receiver_id.eq.${userId}`),
            supabase.from('message_reports').select('*', { count: 'exact', head: true }).eq('reported_user_id', userId),
        ]);
        if (userRes.error) throw userRes.error;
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

    // ----------------------------------------------------
    // 4. User Moderation & RBAC
    // ----------------------------------------------------
    banUser: async (userId, isBanned = true, _adminInfo = null, reason = '') => {
        if (isApiConfigured) {
            return apiRequest(`/admin/users/${userId}/ban`, {
                method: 'POST',
                body: { isBanned: Boolean(isBanned), ...(reason ? { reason } : {}) },
            });
        }
        const { data, error } = await supabase
            .from('users')
            .update({ is_banned: isBanned, updated_at: new Date().toISOString() })
            .eq('id', userId);
        if (error) throw error;
        return data;
    },

    bulkBanUsers: async (userIds = [], isBanned = true, _adminInfo = null, reason = '') => {
        if (!userIds.length) return { success: true, count: 0 };
        if (isApiConfigured) {
            return apiRequest('/admin/users/bulk-ban', {
                method: 'POST',
                body: { userIds, isBanned: Boolean(isBanned), ...(reason ? { reason } : {}) },
            });
        }
        const { error } = await supabase
            .from('users')
            .update({ is_banned: isBanned, updated_at: new Date().toISOString() })
            .in('id', userIds);
        if (error) throw error;
        return { success: true, count: userIds.length };
    },

    updateUserRole: async (userId, role, reason = '') => {
        if (isApiConfigured) {
            return apiRequest(`/admin/users/${userId}/role`, {
                method: 'PATCH',
                body: { role, ...(reason ? { reason } : {}) },
            });
        }
        const { data, error } = await supabase
            .from('users')
            .update({ role, updated_at: new Date().toISOString() })
            .eq('id', userId)
            .select()
            .single();
        if (error) throw error;
        return data;
    },

    dismissDeletionRequest: async (userId, reason = '') => {
        if (isApiConfigured) {
            return apiRequest(`/admin/users/${userId}/dismiss-deletion`, {
                method: 'POST',
                body: reason ? { reason } : {},
            });
        }
        const { error } = await supabase
            .from('users')
            .update({ deletion_requested: false, updated_at: new Date().toISOString() })
            .eq('id', userId);
        if (error) throw error;
        return { dismissed: true, userId };
    },

    // ----------------------------------------------------
    // 5. Account Erasure (Single & Bulk)
    // ----------------------------------------------------
    eraseUser: async (targetUserId, executingAdmin = null, reason = '') => {
        return accountErasureService.eraseAccount(targetUserId, executingAdmin, reason);
    },

    bulkEraseUsers: async (targetUserIds = [], executingAdmin = null, reason = '') => {
        return accountErasureService.bulkEraseAccounts(targetUserIds, executingAdmin, reason);
    },

    // ----------------------------------------------------
    // 6. Moderation Queue & Content Review
    // ----------------------------------------------------
    getReportsPaginated: async ({
        page = 1,
        pageSize = 20,
        status = 'all',
        category = 'all',
        priority = 'all',
    }) => {
        if (isApiConfigured) {
            const qs = new URLSearchParams({
                page: String(page),
                pageSize: String(pageSize),
                ...(status && status !== 'all' ? { status } : {}),
                ...(category && category !== 'all' ? { category } : {}),
                ...(priority && priority !== 'all' ? { priority } : {}),
            });
            const res = await apiRequest(`/admin/reports?${qs.toString()}`);
            return {
                reports: res.items || res.reports || [],
                totalCount: res.totalCount || 0,
                page: res.page || page,
                pageSize: res.pageSize || pageSize,
                totalPages: res.totalPages || 1,
            };
        }

        const from = (page - 1) * pageSize;
        const to = from + pageSize - 1;
        let query = supabase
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
        return {
            reports: data || [],
            totalCount: count || 0,
            page,
            pageSize,
            totalPages: Math.max(1, Math.ceil((count || 0) / pageSize)),
        };
    },

    updateReportStatus: async (reportId, updates = {}) => {
        const normalized = {
            ...updates,
            status: updates.status === 'rejected' ? 'dismissed' : updates.status,
            ...(updates.moderator_notes && !updates.admin_notes
                ? { admin_notes: updates.moderator_notes }
                : {}),
        };
        delete normalized.moderator_notes;

        if (isApiConfigured) {
            return apiRequest(`/admin/reports/${reportId}`, {
                method: 'PATCH',
                body: normalized,
            });
        }
        const { data, error } = await supabase
            .from('message_reports')
            .update({ ...normalized, updated_at: new Date().toISOString() })
            .eq('id', reportId);
        if (error) throw error;
        return data;
    },

    getFlaggedMessagesPaginated: async ({ page = 1, pageSize = 20 }) => {
        if (isApiConfigured) {
            const qs = new URLSearchParams({ page: String(page), pageSize: String(pageSize) });
            const res = await apiRequest(`/admin/messages/flagged?${qs.toString()}`);
            return {
                messages: res.items || res.messages || [],
                totalCount: res.totalCount || 0,
                page: res.page || page,
                pageSize: res.pageSize || pageSize,
                totalPages: res.totalPages || 1,
            };
        }

        const from = (page - 1) * pageSize;
        const to = from + pageSize - 1;
        const { data, count, error } = await supabase
            .from('messages')
            .select('*, sender:users!messages_sender_id_fkey(id, display_name, email, avatar_url)', { count: 'exact' })
            .eq('status', 'flagged')
            .order('created_at', { ascending: false })
            .range(from, to);
        if (error) throw error;
        return {
            messages: data || [],
            totalCount: count || 0,
            page,
            pageSize,
            totalPages: Math.max(1, Math.ceil((count || 0) / pageSize)),
        };
    },

    clearMessageFlag: async (messageId, _adminInfo = null, reason = '') => {
        if (isApiConfigured) {
            return apiRequest(`/admin/messages/${messageId}/clear-flag`, {
                method: 'POST',
                body: reason ? { reason } : {},
            });
        }
        const { data, error } = await supabase
            .from('messages')
            .update({ status: 'sent', updated_at: new Date().toISOString() })
            .eq('id', messageId);
        if (error) throw error;
        return data;
    },

    hardDeleteMessage: async (messageId, _adminInfo = null, reason = '') => {
        if (isApiConfigured) {
            await apiRequest(`/admin/messages/${messageId}`, {
                method: 'DELETE',
                body: reason ? { reason } : {},
            });
            return true;
        }
        const { error } = await supabase.from('messages').delete().eq('id', messageId);
        if (error) throw error;
        return true;
    },

    bulkDeleteMessages: async (messageIds = [], _adminInfo = null, reason = '') => {
        if (!messageIds.length) return { success: true, count: 0 };
        if (isApiConfigured) {
            return apiRequest('/admin/messages/bulk-delete', {
                method: 'POST',
                body: { ids: messageIds, ...(reason ? { reason } : {}) },
            });
        }
        const { error } = await supabase.from('messages').delete().in('id', messageIds);
        if (error) throw error;
        return { success: true, count: messageIds.length };
    },

    // ----------------------------------------------------
    // 7. Announcements Management
    // ----------------------------------------------------
    getAnnouncementsPaginated: async ({
        page = 1,
        pageSize = 20,
        type = 'all',
        priority = 'all',
        activeOnly = false,
    }) => {
        if (isApiConfigured) {
            const qs = new URLSearchParams({
                page: String(page),
                pageSize: String(pageSize),
                ...(type && type !== 'all' ? { type } : {}),
                ...(priority && priority !== 'all' ? { priority } : {}),
                ...(activeOnly ? { activeOnly: 'true' } : {}),
            });
            const res = await apiRequest(`/admin/announcements?${qs.toString()}`);
            return {
                announcements: res.items || res.announcements || [],
                totalCount: res.totalCount || 0,
                page: res.page || page,
                pageSize: res.pageSize || pageSize,
                totalPages: res.totalPages || 1,
            };
        }

        const from = (page - 1) * pageSize;
        const to = from + pageSize - 1;
        let query = supabase.from('announcements').select('*', { count: 'exact' });
        if (type && type !== 'all') query = query.eq('type', type);
        if (priority && priority !== 'all') query = query.eq('priority', priority);
        if (activeOnly) query = query.eq('is_active', true);

        const { data, count, error } = await query
            .order('created_at', { ascending: false })
            .range(from, to);
        if (error) throw error;
        return {
            announcements: data || [],
            totalCount: count || 0,
            page,
            pageSize,
            totalPages: Math.max(1, Math.ceil((count || 0) / pageSize)),
        };
    },

    createAnnouncement: async (announcementData, adminInfo = null) => {
        if (isApiConfigured) {
            const res = await apiRequest('/admin/announcements', {
                method: 'POST',
                body: {
                    title: announcementData.title,
                    body: announcementData.body,
                    type: announcementData.type || 'info',
                    priority: announcementData.priority || 'normal',
                    is_active: announcementData.is_active ?? true,
                },
            });
            return res.announcement || res;
        }
        const { data, error } = await supabase
            .from('announcements')
            .insert({
                title: announcementData.title,
                body: announcementData.body,
                type: announcementData.type || 'info',
                priority: announcementData.priority || 'normal',
                sender_name: adminInfo?.display_name || 'System Administrator',
                is_active: announcementData.is_active ?? true,
            })
            .select()
            .single();
        if (error) throw error;
        return data;
    },

    updateAnnouncement: async (id, updates) => {
        if (isApiConfigured) {
            const res = await apiRequest(`/admin/announcements/${id}`, {
                method: 'PATCH',
                body: updates,
            });
            return res.announcement || res;
        }
        const { data, error } = await supabase.from('announcements').update(updates).eq('id', id);
        if (error) throw error;
        return data;
    },

    deleteAnnouncement: async (id) => {
        if (isApiConfigured) {
            await apiRequest(`/admin/announcements/${id}`, { method: 'DELETE' });
            return true;
        }
        const { error } = await supabase.from('announcements').delete().eq('id', id);
        if (error) throw error;
        return true;
    },

    bulkDeleteAnnouncements: async (ids = []) => {
        if (!ids.length) return { success: true, count: 0 };
        if (isApiConfigured) {
            return apiRequest('/admin/announcements/bulk-delete', {
                method: 'POST',
                body: { ids },
            });
        }
        const { error } = await supabase.from('announcements').delete().in('id', ids);
        if (error) throw error;
        return { success: true, count: ids.length };
    },

    // ----------------------------------------------------
    // 8. Location Telemetry (Audit Logged Only on Explicit View)
    // ----------------------------------------------------
    getUserLocations: async (_adminInfo = null, { logAudit = false } = {}) => {
        if (isApiConfigured) {
            const qs = logAudit ? '?logAudit=true' : '';
            const res = await apiRequest(`/admin/locations${qs}`);
            return res.locations || [];
        }
        const { data, error } = await supabase
            .from('user_locations')
            .select('user_id, latitude, longitude, is_online, platform, updated_at, users(display_name, avatar_url, email, role)')
            .order('updated_at', { ascending: false })
            .limit(100);
        if (error) return [];
        return (data || []).map((r) => ({
            uid: r.user_id,
            userId: r.user_id,
            lat: r.latitude,
            lng: r.longitude,
            isOnline: r.is_online,
            displayName: r.users?.display_name || 'User',
            photoURL: r.users?.avatar_url || null,
            email: r.users?.email || null,
            role: r.users?.role || 'user',
            platform: r.platform,
            updatedAt: r.updated_at,
        }));
    },

    // ----------------------------------------------------
    // 9. Privacy-Scoped Conversation & Group Moderation
    // ----------------------------------------------------
    getAllChatsPaginated: async ({ page = 1, pageSize = 20, search = '', type = 'all' }) => {
        if (isApiConfigured) {
            const qs = new URLSearchParams({
                page: String(page),
                pageSize: String(pageSize),
                ...(search ? { search } : {}),
                ...(type && type !== 'all' ? { type } : {}),
            });
            const res = await apiRequest(`/admin/chats?${qs.toString()}`);
            return {
                chats: (res.items || []).map(normalizeChatRow),
                totalCount: res.totalCount || 0,
                page: res.page || page,
                pageSize: res.pageSize || pageSize,
                totalPages: res.totalPages || 1,
            };
        }

        const from = (page - 1) * pageSize;
        const to = from + pageSize - 1;
        let query = supabase
            .from('conversations')
            .select(
                'id, title, type, last_message_text, last_message_at, created_at, conversation_participants(user_id, role, users(id, display_name, avatar_url, email))',
                { count: 'exact' }
            );
        if (type && type !== 'all') query = query.eq('type', type);
        if (search && search.trim()) query = query.ilike('title', `%${search.trim()}%`);

        const { data, count, error } = await query
            .order('last_message_at', { ascending: false })
            .range(from, to);
        if (error) throw error;
        return {
            chats: (data || []).map(normalizeChatRow),
            totalCount: count || 0,
            page,
            pageSize,
            totalPages: Math.max(1, Math.ceil((count || 0) / pageSize)),
        };
    },

    getChatMessagesPaginated: async (chatId, { page = 1, pageSize = 50, reason = '' }) => {
        if (isApiConfigured) {
            const qs = new URLSearchParams({
                page: String(page),
                pageSize: String(pageSize),
                reason: reason || '',
            });
            const res = await apiRequest(`/admin/chats/${chatId}/messages?${qs.toString()}`);
            return {
                conversation: res.conversation,
                participants: (res.participants || []).map((p) => ({
                    id: p.user_id,
                    role: p.role || 'member',
                    display_name: p.users?.display_name || p.users?.email || 'Unknown user',
                    avatar_url: p.users?.avatar_url || null,
                    email: p.users?.email || null,
                })),
                messages: (res.messages || []).map(normalizeMessageRow),
                totalCount: res.totalCount || 0,
            };
        }

        const from = (page - 1) * pageSize;
        const to = from + pageSize - 1;
        const [convRes, partRes, msgRes] = await Promise.all([
            supabase.from('conversations').select('*').eq('id', chatId).maybeSingle(),
            supabase.from('conversation_participants').select('user_id, role, users(*)').eq('conversation_id', chatId),
            supabase
                .from('messages')
                .select('*, users!messages_sender_id_fkey(display_name, avatar_url, email)', { count: 'exact' })
                .eq('conversation_id', chatId)
                .order('created_at', { ascending: false })
                .range(from, to),
        ]);
        if (msgRes.error) throw msgRes.error;
        return {
            conversation: convRes.data,
            participants: (partRes.data || []).map((p) => ({
                id: p.user_id,
                role: p.role || 'member',
                display_name: p.users?.display_name || p.users?.email || 'Unknown user',
                avatar_url: p.users?.avatar_url || null,
                email: p.users?.email || null,
            })),
            messages: (msgRes.data || []).reverse().map(normalizeMessageRow),
            totalCount: msgRes.count || 0,
        };
    },

    removeGroupMember: async (chatId, userId, reason = '') => {
        if (isApiConfigured) {
            return apiRequest(`/admin/chats/${chatId}/members/${userId}`, {
                method: 'DELETE',
                body: reason ? { reason } : {},
            });
        }
        const { error } = await supabase
            .from('conversation_participants')
            .delete()
            .eq('conversation_id', chatId)
            .eq('user_id', userId);
        if (error) throw error;
        return { removed: true };
    },

    hardDeleteChat: async (chatId, _adminInfo = null, reason = '') => {
        if (isApiConfigured) {
            await apiRequest(`/admin/chats/${chatId}`, {
                method: 'DELETE',
                body: reason ? { reason } : {},
            });
            return true;
        }
        await supabase.from('messages').delete().eq('conversation_id', chatId);
        await supabase.from('conversation_participants').delete().eq('conversation_id', chatId);
        const { error } = await supabase.from('conversations').delete().eq('id', chatId);
        if (error) throw error;
        return true;
    },

    // ----------------------------------------------------
    // 10. Server-Authoritative Audit Logs
    // ----------------------------------------------------
    logAuditAction: async (entry) => {
        // When API is configured, all audit logs are strictly written server-side.
        if (isApiConfigured) return;
        try {
            await supabase.from('admin_audit_logs').insert({
                admin_id: entry.adminId || null,
                admin_email: entry.adminEmail || null,
                action: entry.action,
                target_type: entry.targetType,
                target_id: String(entry.targetId || ''),
                details: entry.details || {},
            });
        } catch (err) {
            console.error('[Audit] Failed to log fallback action:', err);
        }
    },

    getAuditLogsPaginated: async ({ page = 1, pageSize = 20, action = 'all', search = '' }) => {
        if (isApiConfigured) {
            const qs = new URLSearchParams({
                page: String(page),
                pageSize: String(pageSize),
                ...(action && action !== 'all' ? { action } : {}),
                ...(search && search.trim() ? { search: search.trim() } : {}),
            });
            const res = await apiRequest(`/admin/audit-logs?${qs.toString()}`);
            return {
                logs: res?.items || res?.logs || [],
                totalCount: res?.totalCount || 0,
                page: res?.page || page,
                pageSize: res?.pageSize || pageSize,
                totalPages: res?.totalPages || 1,
            };
        }

        const from = (page - 1) * pageSize;
        const to = from + pageSize - 1;
        let query = supabase.from('admin_audit_logs').select('*', { count: 'exact' });
        if (action && action !== 'all') query = query.eq('action', action);
        if (search && search.trim()) {
            const term = `%${search.trim()}%`;
            query = query.or(`admin_email.ilike.${term},target_id.ilike.${term},action.ilike.${term}`);
        }

        const { data, count, error } = await query
            .order('created_at', { ascending: false })
            .range(from, to);
        if (error) throw error;
        return {
            logs: data || [],
            totalCount: count || 0,
            page,
            pageSize,
            totalPages: Math.max(1, Math.ceil((count || 0) / pageSize)),
        };
    },

    getAiOverview: async (rangeDays = 7) => {
        if (!isApiConfigured) {
            return {
                status: null,
                usage: {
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
                },
            };
        }
        return apiRequest(`/admin/ai/overview?rangeDays=${encodeURIComponent(rangeDays)}`);
    },

    testAiProvider: async (provider, model) => {
        if (!isApiConfigured) {
            return { ok: false, latencyMs: 0, error: 'Backend API is not configured' };
        }
        return apiRequest(`/admin/ai/test/${encodeURIComponent(provider)}`, {
            method: 'POST',
            body: model ? { model } : {},
        });
    },
};

export default adminService;

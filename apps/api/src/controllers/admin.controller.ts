import type { FastifyReply, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { sendSuccess } from '../plugins/errorHandler.js';
import type { AdminService } from '../services/admin.service.js';

const StatsQuerySchema = z.object({
    rangeDays: z.coerce.number().int().min(1).max(365).optional().default(30),
});

const LocationsQuerySchema = z.object({
    logAudit: z.coerce.boolean().optional().default(false),
});

const UsersQuerySchema = z.object({
    page: z.coerce.number().int().min(1).optional().default(1),
    pageSize: z.coerce.number().int().min(1).max(100).optional().default(25),
    search: z.string().max(120).optional().default(''),
    role: z.enum(['all', 'user', 'admin', 'superAdmin']).optional().default('all'),
    status: z.enum(['all', 'active', 'banned', 'deletion_requested']).optional().default('all'),
    sortBy: z.enum(['created_at', 'last_seen_at', 'display_name', 'email', 'role']).optional().default('created_at'),
    sortOrder: z.enum(['asc', 'desc']).optional().default('desc'),
});

const ChatsQuerySchema = z.object({
    page: z.coerce.number().int().min(1).optional().default(1),
    pageSize: z.coerce.number().int().min(1).max(100).optional().default(25),
    search: z.string().max(120).optional().default(''),
    type: z.enum(['all', 'direct', 'group']).optional().default('all'),
});

const ChatMessagesQuerySchema = z.object({
    page: z.coerce.number().int().min(1).optional().default(1),
    pageSize: z.coerce.number().int().min(1).max(100).optional().default(50),
    reason: z.string().max(500).optional(),
});

const PagedQuerySchema = z.object({
    page: z.coerce.number().int().min(1).optional().default(1),
    pageSize: z.coerce.number().int().min(1).max(100).optional().default(20),
});

const UserParamSchema = z.object({ userId: z.string().uuid() });
const ChatParamSchema = z.object({ chatId: z.string().uuid() });
const ChatMemberParamSchema = z.object({ chatId: z.string().uuid(), userId: z.string().uuid() });
const MessageParamSchema = z.object({ messageId: z.string().uuid() });
const ReportParamSchema = z.object({ reportId: z.string().uuid() });
const AnnouncementParamSchema = z.object({ announcementId: z.string().uuid() });

const BanSchema = z.object({
    isBanned: z.boolean().optional().default(true),
    reason: z.string().max(500).optional(),
});

const BulkBanSchema = z.object({
    userIds: z.array(z.string().uuid()).min(1).max(100),
    isBanned: z.boolean().optional().default(true),
    reason: z.string().max(500).optional(),
});

const BulkIdsSchema = z.object({
    ids: z.array(z.string().uuid()).min(1).max(100),
    reason: z.string().max(500).optional(),
});

const RoleSchema = z.object({
    role: z.enum(['user', 'admin']),
    reason: z.string().max(500).optional(),
});

const ReasonOptionalSchema = z.object({
    reason: z.string().max(500).optional(),
});

const ReportsQuerySchema = z.object({
    page: z.coerce.number().int().min(1).optional().default(1),
    pageSize: z.coerce.number().int().min(1).max(100).optional().default(20),
    status: z.string().max(40).optional(),
    category: z.string().max(40).optional(),
    priority: z.string().max(40).optional(),
});

const UpdateReportSchema = z.object({
    status: z.enum(['pending', 'reviewed', 'resolved', 'dismissed', 'rejected']).optional(),
    admin_notes: z.string().max(1000).optional(),
    moderator_notes: z.string().max(1000).optional(),
    reason: z.string().max(500).optional(),
});

const AnnouncementsQuerySchema = z.object({
    page: z.coerce.number().int().min(1).optional().default(1),
    pageSize: z.coerce.number().int().min(1).max(100).optional().default(20),
    type: z.string().max(40).optional(),
    priority: z.string().max(40).optional(),
    activeOnly: z.coerce.boolean().optional().default(false),
});

const CreateAnnouncementSchema = z.object({
    title: z.string().trim().min(1).max(160),
    body: z.string().trim().min(1).max(2000),
    type: z
        .enum(['info', 'warning', 'critical', 'success', 'maintenance', 'alert'])
        .optional()
        .default('info')
        .transform((t) => (t === 'alert' ? 'critical' : t)),
    priority: z.enum(['low', 'normal', 'high', 'urgent']).optional().default('normal'),
    is_active: z.boolean().optional().default(true),
});

const UpdateAnnouncementSchema = z.object({
    title: z.string().trim().min(1).max(160).optional(),
    body: z.string().trim().min(1).max(2000).optional(),
    type: z
        .enum(['info', 'warning', 'critical', 'success', 'maintenance', 'alert'])
        .optional()
        .transform((t) => (t === 'alert' ? 'critical' : t)),
    priority: z.enum(['low', 'normal', 'high', 'urgent']).optional(),
    is_active: z.boolean().optional(),
});

const AuditLogsQuerySchema = z.object({
    page: z.coerce.number().int().min(1).optional().default(1),
    pageSize: z.coerce.number().int().min(1).max(100).optional().default(25),
    action: z.string().max(80).optional(),
    search: z.string().max(120).optional().default(''),
});

const AiProviderParamSchema = z.object({
    provider: z.enum(['openai', 'gemini']),
});

const AiTestBodySchema = z.object({
    model: z.string().max(80).optional(),
});

export function createAdminController(adminService: AdminService) {
    return {
        async stats(request: FastifyRequest, reply: FastifyReply) {
            const { rangeDays } = StatsQuerySchema.parse(request.query);
            const data = await adminService.getOverviewStats(rangeDays);
            return sendSuccess(reply, data);
        },

        async callDiagnostics(request: FastifyRequest, reply: FastifyReply) {
            const { rangeDays } = StatsQuerySchema.parse(request.query);
            const data = await adminService.getCallDiagnostics(rangeDays);
            return sendSuccess(reply, data);
        },

        async locations(request: FastifyRequest, reply: FastifyReply) {
            const { logAudit } = LocationsQuerySchema.parse(request.query);
            const data = await adminService.getLocations(request.user, { logAudit });
            return sendSuccess(reply, data);
        },

        async listUsers(request: FastifyRequest, reply: FastifyReply) {
            const query = UsersQuerySchema.parse(request.query);
            const data = await adminService.listUsers(query);
            return sendSuccess(reply, data);
        },

        async userDossier(request: FastifyRequest, reply: FastifyReply) {
            const { userId } = UserParamSchema.parse(request.params);
            const data = await adminService.getUserDossier(userId);
            return sendSuccess(reply, data);
        },

        async setBan(request: FastifyRequest, reply: FastifyReply) {
            const { userId } = UserParamSchema.parse(request.params);
            const { isBanned, reason } = BanSchema.parse(request.body || {});
            const data = await adminService.setBanStatus(request.user!, userId, isBanned, reason);
            return sendSuccess(reply, data);
        },

        async bulkBan(request: FastifyRequest, reply: FastifyReply) {
            const { userIds, isBanned, reason } = BulkBanSchema.parse(request.body);
            const data = await adminService.bulkSetBanStatus(request.user!, userIds, isBanned, reason);
            return sendSuccess(reply, data);
        },

        async setRole(request: FastifyRequest, reply: FastifyReply) {
            const { userId } = UserParamSchema.parse(request.params);
            const { role, reason } = RoleSchema.parse(request.body);
            const data = await adminService.setUserRole(request.user!, userId, role, reason);
            return sendSuccess(reply, data);
        },

        async dismissDeletion(request: FastifyRequest, reply: FastifyReply) {
            const { userId } = UserParamSchema.parse(request.params);
            const { reason } = ReasonOptionalSchema.parse(request.body || {});
            const data = await adminService.dismissDeletionRequest(request.user!, userId, reason);
            return sendSuccess(reply, data);
        },

        async eraseUser(request: FastifyRequest, reply: FastifyReply) {
            const { userId } = UserParamSchema.parse(request.params);
            const { reason } = ReasonOptionalSchema.parse(request.body || {});
            const data = await adminService.eraseAccount(request.user!, userId, reason);
            return sendSuccess(reply, { erased: true, result: data });
        },

        async bulkEraseUsers(request: FastifyRequest, reply: FastifyReply) {
            const { ids, reason } = BulkIdsSchema.parse(request.body);
            const data = await adminService.bulkEraseAccounts(request.user!, ids, reason);
            return sendSuccess(reply, { erased: true, result: data });
        },

        async listChats(request: FastifyRequest, reply: FastifyReply) {
            const query = ChatsQuerySchema.parse(request.query);
            const data = await adminService.listChats(query);
            return sendSuccess(reply, data);
        },

        async chatMessages(request: FastifyRequest, reply: FastifyReply) {
            const { chatId } = ChatParamSchema.parse(request.params);
            const { page, pageSize, reason } = ChatMessagesQuerySchema.parse(request.query);
            const headerReason = typeof request.headers['x-moderation-reason'] === 'string'
                ? request.headers['x-moderation-reason']
                : undefined;
            const data = await adminService.getChatMessages(
                request.user!,
                chatId,
                { page, pageSize },
                reason || headerReason
            );
            return sendSuccess(reply, data);
        },

        async deleteChat(request: FastifyRequest, reply: FastifyReply) {
            const { chatId } = ChatParamSchema.parse(request.params);
            const { reason } = ReasonOptionalSchema.parse(request.body || {});
            const data = await adminService.hardDeleteChat(request.user!, chatId, reason);
            return sendSuccess(reply, data);
        },

        async removeGroupMember(request: FastifyRequest, reply: FastifyReply) {
            const { chatId, userId } = ChatMemberParamSchema.parse(request.params);
            const { reason } = ReasonOptionalSchema.parse(request.body || {});
            const data = await adminService.removeGroupMember(request.user!, chatId, userId, reason);
            return sendSuccess(reply, data);
        },

        async listFlaggedMessages(request: FastifyRequest, reply: FastifyReply) {
            const query = PagedQuerySchema.parse(request.query);
            const data = await adminService.listFlaggedMessages(query);
            return sendSuccess(reply, data);
        },

        async clearMessageFlag(request: FastifyRequest, reply: FastifyReply) {
            const { messageId } = MessageParamSchema.parse(request.params);
            const { reason } = ReasonOptionalSchema.parse(request.body || {});
            const data = await adminService.clearMessageFlag(request.user!, messageId, reason);
            return sendSuccess(reply, data);
        },

        async deleteMessage(request: FastifyRequest, reply: FastifyReply) {
            const { messageId } = MessageParamSchema.parse(request.params);
            const { reason } = ReasonOptionalSchema.parse(request.body || {});
            const data = await adminService.hardDeleteMessage(request.user!, messageId, reason);
            return sendSuccess(reply, data);
        },

        async bulkDeleteMessages(request: FastifyRequest, reply: FastifyReply) {
            const { ids, reason } = BulkIdsSchema.parse(request.body);
            const data = await adminService.bulkDeleteMessages(request.user!, ids, reason);
            return sendSuccess(reply, data);
        },

        async listReports(request: FastifyRequest, reply: FastifyReply) {
            const query = ReportsQuerySchema.parse(request.query);
            const data = await adminService.listReports(query);
            return sendSuccess(reply, data);
        },

        async updateReport(request: FastifyRequest, reply: FastifyReply) {
            const { reportId } = ReportParamSchema.parse(request.params);
            const parsed = UpdateReportSchema.parse(request.body);
            const data = await adminService.updateReport(request.user!, reportId, {
                status: parsed.status,
                admin_notes: parsed.admin_notes ?? parsed.moderator_notes,
                reason: parsed.reason,
            });
            return sendSuccess(reply, { report: data });
        },

        async listAnnouncements(request: FastifyRequest, reply: FastifyReply) {
            const query = AnnouncementsQuerySchema.parse(request.query);
            const data = await adminService.listAnnouncements(query);
            return sendSuccess(reply, data);
        },

        async createAnnouncement(request: FastifyRequest, reply: FastifyReply) {
            const payload = CreateAnnouncementSchema.parse(request.body);
            const data = await adminService.createAnnouncement(request.user!, payload);
            return sendSuccess(reply, { announcement: data }, 201);
        },

        async updateAnnouncement(request: FastifyRequest, reply: FastifyReply) {
            const { announcementId } = AnnouncementParamSchema.parse(request.params);
            const updates = UpdateAnnouncementSchema.parse(request.body);
            const data = await adminService.updateAnnouncement(request.user!, announcementId, updates);
            return sendSuccess(reply, { announcement: data });
        },

        async deleteAnnouncement(request: FastifyRequest, reply: FastifyReply) {
            const { announcementId } = AnnouncementParamSchema.parse(request.params);
            const data = await adminService.deleteAnnouncement(request.user!, announcementId);
            return sendSuccess(reply, data);
        },

        async bulkDeleteAnnouncements(request: FastifyRequest, reply: FastifyReply) {
            const { ids } = BulkIdsSchema.parse(request.body);
            const data = await adminService.bulkDeleteAnnouncements(request.user!, ids);
            return sendSuccess(reply, data);
        },

        async listAuditLogs(request: FastifyRequest, reply: FastifyReply) {
            const query = AuditLogsQuerySchema.parse(request.query);
            const data = await adminService.listAuditLogs(query);
            return sendSuccess(reply, data);
        },

        async aiOverview(request: FastifyRequest, reply: FastifyReply) {
            const { rangeDays } = StatsQuerySchema.parse(request.query);
            const data = await adminService.getAiOverview(rangeDays);
            return sendSuccess(reply, data);
        },

        async testAiProvider(request: FastifyRequest, reply: FastifyReply) {
            const { provider } = AiProviderParamSchema.parse(request.params);
            const { model } = AiTestBodySchema.parse(request.body || {});
            const data = await adminService.testAiProvider(request.user!, provider, model);
            return sendSuccess(reply, data);
        },
    };
}

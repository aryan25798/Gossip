import type { FastifyReply, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { sendSuccess } from '../plugins/errorHandler.js';
import type { AdminService } from '../services/admin.service.js';

const StatsQuerySchema = z.object({
    rangeDays: z.coerce.number().int().min(1).max(365).optional().default(30),
});

const PagedSearchQuerySchema = z.object({
    page: z.coerce.number().int().min(1).optional().default(1),
    pageSize: z.coerce.number().int().min(1).max(100).optional().default(25),
    search: z.string().max(120).optional().default(''),
});

const UserParamSchema = z.object({
    userId: z.string().uuid(),
});

const ChatParamSchema = z.object({
    chatId: z.string().uuid(),
});

const MessageParamSchema = z.object({
    messageId: z.string().uuid(),
});

const ReportParamSchema = z.object({
    reportId: z.string().uuid(),
});

const BanSchema = z.object({
    isBanned: z.boolean().optional().default(true),
});

const ReportsQuerySchema = z.object({
    page: z.coerce.number().int().min(1).optional().default(1),
    pageSize: z.coerce.number().int().min(1).max(100).optional().default(20),
    status: z.string().max(40).optional(),
    category: z.string().max(40).optional(),
    priority: z.string().max(40).optional(),
});

const UpdateReportSchema = z.object({
    status: z.enum(['pending', 'reviewed', 'resolved', 'dismissed']).optional(),
    admin_notes: z.string().max(1000).optional(),
});

const AuditLogsQuerySchema = z.object({
    page: z.coerce.number().int().min(1).optional().default(1),
    pageSize: z.coerce.number().int().min(1).max(100).optional().default(25),
    action: z.string().max(80).optional(),
});

export function createAdminController(adminService: AdminService) {
    return {
        async stats(request: FastifyRequest, reply: FastifyReply) {
            const { rangeDays } = StatsQuerySchema.parse(request.query);
            const data = await adminService.getOverviewStats(rangeDays);
            return sendSuccess(reply, data);
        },

        async locations(_request: FastifyRequest, reply: FastifyReply) {
            const data = await adminService.getLocations();
            return sendSuccess(reply, data);
        },

        async listUsers(request: FastifyRequest, reply: FastifyReply) {
            const query = PagedSearchQuerySchema.parse(request.query);
            const data = await adminService.listUsers(query);
            return sendSuccess(reply, data);
        },

        async setBan(request: FastifyRequest, reply: FastifyReply) {
            const { userId } = UserParamSchema.parse(request.params);
            const { isBanned } = BanSchema.parse(request.body || {});
            const data = await adminService.setBanStatus(request.user!, userId, isBanned);
            return sendSuccess(reply, data);
        },

        async eraseUser(request: FastifyRequest, reply: FastifyReply) {
            const { userId } = UserParamSchema.parse(request.params);
            const data = await adminService.eraseAccount(request.user!, userId);
            return sendSuccess(reply, { erased: true, result: data });
        },

        async listChats(request: FastifyRequest, reply: FastifyReply) {
            const query = PagedSearchQuerySchema.parse(request.query);
            const data = await adminService.listChats(query);
            return sendSuccess(reply, data);
        },

        async chatMessages(request: FastifyRequest, reply: FastifyReply) {
            const { chatId } = ChatParamSchema.parse(request.params);
            const { page, pageSize } = PagedSearchQuerySchema.parse(request.query);
            const data = await adminService.getChatMessages(chatId, { page, pageSize });
            return sendSuccess(reply, data);
        },

        async deleteMessage(request: FastifyRequest, reply: FastifyReply) {
            const { messageId } = MessageParamSchema.parse(request.params);
            const data = await adminService.hardDeleteMessage(request.user!, messageId);
            return sendSuccess(reply, data);
        },

        async listReports(request: FastifyRequest, reply: FastifyReply) {
            const query = ReportsQuerySchema.parse(request.query);
            const data = await adminService.listReports(query);
            return sendSuccess(reply, data);
        },

        async updateReport(request: FastifyRequest, reply: FastifyReply) {
            const { reportId } = ReportParamSchema.parse(request.params);
            const updates = UpdateReportSchema.parse(request.body);
            const data = await adminService.updateReport(request.user!, reportId, updates);
            return sendSuccess(reply, { report: data });
        },

        async listAuditLogs(request: FastifyRequest, reply: FastifyReply) {
            const query = AuditLogsQuerySchema.parse(request.query);
            const data = await adminService.listAuditLogs(query);
            return sendSuccess(reply, data);
        },
    };
}

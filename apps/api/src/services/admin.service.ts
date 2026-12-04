import { ForbiddenError, NotFoundError } from '../plugins/errorHandler.js';
import type { AuthenticatedUser } from '../middleware/auth.js';
import type { AdminRepository } from '../repositories/admin.repo.js';
import type { SupabaseBackend } from '../plugins/supabase.js';

export function createAdminService(adminRepo: AdminRepository, supabase: SupabaseBackend) {
    return {
        async getOverviewStats(rangeDays = 30) {
            const metrics = await adminRepo.getTelemetryStats(rangeDays);
            const health = await supabase.checkConnectivity();
            return {
                ...metrics,
                systemHealth: {
                    database: health.supabaseApi,
                    postgresPool: health.postgresPool,
                    storage: true,
                },
            };
        },

        async getLocations() {
            const locations = await adminRepo.listLocations();
            return { locations };
        },

        async listUsers(params: { page?: number; pageSize?: number; search?: string }) {
            return adminRepo.listUsers(params);
        },

        async setBanStatus(actor: AuthenticatedUser, targetUserId: string, isBanned: boolean) {
            if (targetUserId === actor.id) {
                throw new ForbiddenError('Administrators cannot ban or suspend their own account', 'SELF_ACTION_BLOCKED');
            }

            const target = await adminRepo.findTargetUser(targetUserId);
            if (!target) {
                throw new NotFoundError('Target user not found');
            }

            if ((target.role === 'admin' || target.role === 'superAdmin') && !actor.superAdmin) {
                throw new ForbiddenError(
                    'Only a Super Administrator can modify another administrator account',
                    'SUPER_ADMIN_REQUIRED'
                );
            }

            await adminRepo.setUserBanned(targetUserId, isBanned);
            await adminRepo.logAuditAction({
                adminId: actor.id,
                adminEmail: actor.email,
                action: isBanned ? 'USER_BAN' : 'USER_UNBAN',
                targetType: 'USER',
                targetId: targetUserId,
                details: { isBanned },
            });

            return { userId: targetUserId, isBanned };
        },

        async listChats(params: { page?: number; pageSize?: number; search?: string }) {
            return adminRepo.listChats(params);
        },

        async getChatMessages(chatId: string, params: { page?: number; pageSize?: number }) {
            const result = await adminRepo.getChatMessages(chatId, params);
            if (!result.conversation) {
                throw new NotFoundError('Conversation not found');
            }
            return result;
        },

        async hardDeleteMessage(actor: AuthenticatedUser, messageId: string) {
            await adminRepo.hardDeleteMessage(messageId);
            await adminRepo.logAuditAction({
                adminId: actor.id,
                adminEmail: actor.email,
                action: 'HARD_DELETE_MESSAGE',
                targetType: 'MESSAGE',
                targetId: messageId,
            });
            return { deleted: true, messageId };
        },

        async listReports(params: {
            page?: number;
            pageSize?: number;
            status?: string;
            category?: string;
            priority?: string;
        }) {
            return adminRepo.listReports(params);
        },

        async updateReport(
            actor: AuthenticatedUser,
            reportId: string,
            updates: { status?: string; admin_notes?: string }
        ) {
            const updated = await adminRepo.updateReport(reportId, updates);
            await adminRepo.logAuditAction({
                adminId: actor.id,
                adminEmail: actor.email,
                action: 'REPORT_STATUS_UPDATE',
                targetType: 'REPORT',
                targetId: reportId,
                details: updates,
            });
            return updated;
        },

        async eraseAccount(actor: AuthenticatedUser, targetUserId: string) {
            if (targetUserId === actor.id) {
                throw new ForbiddenError('Self-erasure is blocked', 'SELF_ACTION_BLOCKED');
            }
            const target = await adminRepo.findTargetUser(targetUserId);
            if (!target) {
                throw new NotFoundError('Target user not found');
            }
            if ((target.role === 'admin' || target.role === 'superAdmin') && !actor.superAdmin) {
                throw new ForbiddenError(
                    'Only a Super Administrator can erase an administrator account',
                    'SUPER_ADMIN_REQUIRED'
                );
            }

            const result = await adminRepo.eraseUserAccount(targetUserId, actor.id, actor.email);
            return result;
        },

        async listAuditLogs(params: { page?: number; pageSize?: number; action?: string }) {
            return adminRepo.listAuditLogs(params);
        },
    };
}

export type AdminService = ReturnType<typeof createAdminService>;

import type { AiProviderId } from '@gossip/shared';
import { BadRequestError, ForbiddenError, NotFoundError } from '../plugins/errorHandler.js';
import type { AuthenticatedUser } from '../middleware/auth.js';
import type { AdminRepository } from '../repositories/admin.repo.js';
import type { SupabaseBackend } from '../plugins/supabase.js';
import type { AiService } from './ai.service.js';

export interface WsMetricsSnapshot {
    connectedUsers: number;
    activeSockets: number;
    status: 'operational' | 'disabled';
}

export interface AdminServiceOptions {
    getWsMetrics?: () => WsMetricsSnapshot;
    aiService?: AiService;
}

export function createAdminService(
    adminRepo: AdminRepository,
    supabase: SupabaseBackend,
    options: AdminServiceOptions = {}
) {
    const readWsMetrics = (): WsMetricsSnapshot =>
        options.getWsMetrics
            ? options.getWsMetrics()
            : { connectedUsers: 0, activeSockets: 0, status: 'disabled' };

    return {
        async getOverviewStats(rangeDays = 30) {
            const metrics = await adminRepo.getTelemetryStats(rangeDays);
            const health = await supabase.checkConnectivity();
            const ws = readWsMetrics();
            return {
                ...metrics,
                systemHealth: {
                    database: health.supabaseApi,
                    databaseLatency: `${metrics.databaseLatencyMs}ms`,
                    postgresPool: health.postgresPool,
                    storage: metrics.storageHealthy,
                    storageLatency: `${metrics.storageLatencyMs}ms`,
                    realtime: ws.status === 'operational',
                    connectedUsers: ws.connectedUsers,
                    activeSockets: ws.activeSockets,
                },
            };
        },

        async getCallDiagnostics(rangeDays = 7) {
            const diagnostics = await adminRepo.getCallDiagnostics(rangeDays);
            const ws = readWsMetrics();
            return {
                ...diagnostics,
                realtime: ws,
            };
        },

        async getLocations(actor?: AuthenticatedUser, opts: { logAudit?: boolean } = {}) {
            if (actor && opts.logAudit) {
                await adminRepo.logAuditAction({
                    adminId: actor.id,
                    adminEmail: actor.email,
                    action: 'VIEW_LOCATION_TELEMETRY',
                    targetType: 'GEOSPATIAL_MAP',
                    targetId: 'ALL',
                });
            }
            const locations = await adminRepo.listLocations();
            return { locations };
        },

        async listUsers(params: {
            page?: number;
            pageSize?: number;
            search?: string;
            role?: string;
            status?: string;
            sortBy?: string;
            sortOrder?: string;
        }) {
            return adminRepo.listUsers(params);
        },

        async getUserDossier(userId: string) {
            const dossier = await adminRepo.getUserDossier(userId);
            if (!dossier) {
                throw new NotFoundError('User not found');
            }
            return dossier;
        },

        async setBanStatus(actor: AuthenticatedUser, targetUserId: string, isBanned: boolean, reason?: string) {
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
                reason: reason || null,
                beforeState: { is_banned: Boolean(target.is_banned) },
                afterState: { is_banned: isBanned },
                details: { isBanned },
            });

            return { userId: targetUserId, isBanned };
        },

        async bulkSetBanStatus(actor: AuthenticatedUser, userIds: string[], isBanned: boolean, reason?: string) {
            const filtered = userIds.filter((id) => id !== actor.id);
            if (filtered.length === 0) {
                throw new ForbiddenError('No eligible accounts selected (cannot ban your own account)', 'SELF_ACTION_BLOCKED');
            }

            await adminRepo.bulkSetUserBanned(filtered, isBanned);
            await adminRepo.logAuditAction({
                adminId: actor.id,
                adminEmail: actor.email,
                action: isBanned ? 'BULK_USER_BAN' : 'BULK_USER_UNBAN',
                targetType: 'USER_BATCH',
                targetId: filtered.join(','),
                reason: reason || null,
                details: { count: filtered.length, isBanned },
            });

            return { success: true, count: filtered.length, isBanned };
        },

        async setUserRole(actor: AuthenticatedUser, targetUserId: string, role: 'user' | 'admin', reason?: string) {
            if (!actor.superAdmin) {
                throw new ForbiddenError('Only a Super Administrator can change user roles', 'SUPER_ADMIN_REQUIRED');
            }
            if (targetUserId === actor.id) {
                throw new ForbiddenError('Administrators cannot modify their own role', 'SELF_ACTION_BLOCKED');
            }

            const target = await adminRepo.findTargetUser(targetUserId);
            if (!target) {
                throw new NotFoundError('Target user not found');
            }
            if (target.role === 'superAdmin') {
                throw new ForbiddenError('Super Administrator role cannot be modified here', 'SUPER_ADMIN_PROTECTED');
            }

            await adminRepo.setUserRole(targetUserId, role);
            await adminRepo.logAuditAction({
                adminId: actor.id,
                adminEmail: actor.email,
                action: 'USER_ROLE_CHANGE',
                targetType: 'USER',
                targetId: targetUserId,
                reason: reason || null,
                beforeState: { role: target.role },
                afterState: { role },
                details: { from: target.role, to: role },
            });

            return { userId: targetUserId, role };
        },

        async listChats(params: { page?: number; pageSize?: number; search?: string; type?: string }) {
            return adminRepo.listChats(params);
        },

        async getChatMessages(
            actor: AuthenticatedUser,
            chatId: string,
            params: { page?: number; pageSize?: number },
            reason?: string
        ) {
            const cleanReason = (reason || '').trim();
            if (cleanReason.length < 3) {
                throw new BadRequestError(
                    'A moderation reason (at least 3 characters) is required to inspect conversation messages',
                    'REASON_REQUIRED'
                );
            }

            const result = await adminRepo.getChatMessages(chatId, params);
            if (!result.conversation) {
                throw new NotFoundError('Conversation not found');
            }

            await adminRepo.logAuditAction({
                adminId: actor.id,
                adminEmail: actor.email,
                action: 'VIEW_CONVERSATION_MODERATION',
                targetType: 'CONVERSATION',
                targetId: chatId,
                reason: cleanReason,
                details: {
                    page: params.page ?? 1,
                    conversationType: (result.conversation as Record<string, unknown>).type || 'unknown',
                },
            });

            return result;
        },

        async hardDeleteChat(actor: AuthenticatedUser, chatId: string, reason?: string) {
            await adminRepo.hardDeleteChat(chatId);
            await adminRepo.logAuditAction({
                adminId: actor.id,
                adminEmail: actor.email,
                action: 'HARD_DELETE_CHAT',
                targetType: 'CONVERSATION',
                targetId: chatId,
                reason: reason || null,
            });
            return { deleted: true, chatId };
        },

        async removeGroupMember(actor: AuthenticatedUser, chatId: string, userId: string, reason?: string) {
            await adminRepo.removeGroupMember(chatId, userId);
            await adminRepo.logAuditAction({
                adminId: actor.id,
                adminEmail: actor.email,
                action: 'GROUP_MEMBER_REMOVE',
                targetType: 'CONVERSATION',
                targetId: chatId,
                reason: reason || null,
                details: { removedUserId: userId },
            });
            return { removed: true, chatId, userId };
        },

        async listFlaggedMessages(params: { page?: number; pageSize?: number }) {
            return adminRepo.listFlaggedMessages(params);
        },

        async clearMessageFlag(actor: AuthenticatedUser, messageId: string, reason?: string) {
            await adminRepo.clearMessageFlag(messageId);
            await adminRepo.logAuditAction({
                adminId: actor.id,
                adminEmail: actor.email,
                action: 'CLEAR_MESSAGE_FLAG',
                targetType: 'MESSAGE',
                targetId: messageId,
                reason: reason || null,
            });
            return { cleared: true, messageId };
        },

        async hardDeleteMessage(actor: AuthenticatedUser, messageId: string, reason?: string) {
            await adminRepo.hardDeleteMessage(messageId);
            await adminRepo.logAuditAction({
                adminId: actor.id,
                adminEmail: actor.email,
                action: 'HARD_DELETE_MESSAGE',
                targetType: 'MESSAGE',
                targetId: messageId,
                reason: reason || null,
            });
            return { deleted: true, messageId };
        },

        async bulkDeleteMessages(actor: AuthenticatedUser, messageIds: string[], reason?: string) {
            await adminRepo.bulkDeleteMessages(messageIds);
            await adminRepo.logAuditAction({
                adminId: actor.id,
                adminEmail: actor.email,
                action: 'BULK_DELETE_MESSAGES',
                targetType: 'MESSAGE_BATCH',
                targetId: messageIds.join(','),
                reason: reason || null,
                details: { count: messageIds.length },
            });
            return { success: true, count: messageIds.length };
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
            updates: { status?: string; admin_notes?: string; reason?: string }
        ) {
            const dbUpdates: { status?: string; admin_notes?: string } = {};
            if (updates.status) {
                dbUpdates.status = updates.status === 'rejected' ? 'dismissed' : updates.status;
            }
            if (updates.admin_notes !== undefined) {
                dbUpdates.admin_notes = updates.admin_notes;
            }

            const updated = await adminRepo.updateReport(reportId, dbUpdates);
            await adminRepo.logAuditAction({
                adminId: actor.id,
                adminEmail: actor.email,
                action: 'REPORT_STATUS_UPDATE',
                targetType: 'REPORT',
                targetId: reportId,
                reason: updates.reason || null,
                details: dbUpdates,
            });
            return updated;
        },

        async listAnnouncements(params: {
            page?: number;
            pageSize?: number;
            type?: string;
            priority?: string;
            activeOnly?: boolean;
        }) {
            return adminRepo.listAnnouncements(params);
        },

        async createAnnouncement(
            actor: AuthenticatedUser,
            payload: { title: string; body: string; type?: string; priority?: string; is_active?: boolean }
        ) {
            const created = await adminRepo.createAnnouncement({
                ...payload,
                sender_name: actor.displayName || actor.email || 'System Administrator',
            });
            await adminRepo.logAuditAction({
                adminId: actor.id,
                adminEmail: actor.email,
                action: 'CREATE_ANNOUNCEMENT',
                targetType: 'ANNOUNCEMENT',
                targetId: String((created as { id?: string })?.id || ''),
                details: { title: payload.title, type: payload.type, priority: payload.priority },
            });
            return created;
        },

        async updateAnnouncement(actor: AuthenticatedUser, id: string, updates: Record<string, unknown>) {
            const updated = await adminRepo.updateAnnouncement(id, updates);
            await adminRepo.logAuditAction({
                adminId: actor.id,
                adminEmail: actor.email,
                action: 'UPDATE_ANNOUNCEMENT',
                targetType: 'ANNOUNCEMENT',
                targetId: id,
                details: updates,
            });
            return updated;
        },

        async deleteAnnouncement(actor: AuthenticatedUser, id: string) {
            await adminRepo.deleteAnnouncement(id);
            await adminRepo.logAuditAction({
                adminId: actor.id,
                adminEmail: actor.email,
                action: 'DELETE_ANNOUNCEMENT',
                targetType: 'ANNOUNCEMENT',
                targetId: id,
            });
            return { deleted: true, id };
        },

        async bulkDeleteAnnouncements(actor: AuthenticatedUser, ids: string[]) {
            await adminRepo.bulkDeleteAnnouncements(ids);
            await adminRepo.logAuditAction({
                adminId: actor.id,
                adminEmail: actor.email,
                action: 'BULK_DELETE_ANNOUNCEMENTS',
                targetType: 'ANNOUNCEMENT_BATCH',
                targetId: ids.join(','),
                details: { count: ids.length },
            });
            return { success: true, count: ids.length };
        },

        async eraseAccount(actor: AuthenticatedUser, targetUserId: string, reason?: string) {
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

            await adminRepo.purgeUserStorage(targetUserId);
            const result = await adminRepo.eraseUserAccount(targetUserId, actor.id, actor.email);
            if (reason) {
                await adminRepo.logAuditAction({
                    adminId: actor.id,
                    adminEmail: actor.email,
                    action: 'ACCOUNT_ERASURE_REASON',
                    targetType: 'USER',
                    targetId: targetUserId,
                    reason,
                });
            }
            return result;
        },

        async bulkEraseAccounts(actor: AuthenticatedUser, targetUserIds: string[], reason?: string) {
            if (!actor.superAdmin) {
                throw new ForbiddenError('Only a Super Administrator can perform bulk erasure', 'SUPER_ADMIN_REQUIRED');
            }
            const filtered = targetUserIds.filter((id) => id !== actor.id);
            if (filtered.length === 0) {
                throw new ForbiddenError('No eligible accounts selected for erasure', 'SELF_ACTION_BLOCKED');
            }

            for (const uid of filtered) {
                await adminRepo.purgeUserStorage(uid);
            }
            const result = await adminRepo.bulkEraseUserAccounts(filtered, actor.id, actor.email);
            await adminRepo.logAuditAction({
                adminId: actor.id,
                adminEmail: actor.email,
                action: 'BULK_USER_ERASE',
                targetType: 'USER_BATCH',
                targetId: filtered.join(','),
                reason: reason || null,
                details: { count: filtered.length },
            });
            return result;
        },

        async dismissDeletionRequest(actor: AuthenticatedUser, targetUserId: string, reason?: string) {
            const target = await adminRepo.findTargetUser(targetUserId);
            if (!target) {
                throw new NotFoundError('Target user not found');
            }
            await adminRepo.dismissDeletionRequest(targetUserId);
            await adminRepo.logAuditAction({
                adminId: actor.id,
                adminEmail: actor.email,
                action: 'DISMISS_DELETION_REQUEST',
                targetType: 'USER',
                targetId: targetUserId,
                reason: reason || null,
            });
            return { dismissed: true, userId: targetUserId };
        },

        async listAuditLogs(params: { page?: number; pageSize?: number; action?: string; search?: string }) {
            return adminRepo.listAuditLogs(params);
        },

        async getAiOverview(rangeDays = 7) {
            const [status, usage] = await Promise.all([
                options.aiService ? options.aiService.getStatus() : Promise.resolve(null),
                adminRepo.getAiUsageOverview(rangeDays),
            ]);
            return {
                status,
                usage,
            };
        },

        async testAiProvider(actor: AuthenticatedUser, provider: AiProviderId, model?: string) {
            if (!options.aiService) {
                return { ok: false, latencyMs: 0, error: 'AI service not attached' };
            }
            const res = await options.aiService.testPlatformProvider(provider, model);
            await adminRepo.logAuditAction({
                adminId: actor.id,
                adminEmail: actor.email,
                action: 'AI_PROVIDER_TEST',
                targetType: 'AI_PROVIDER',
                targetId: provider,
                details: { ok: res.ok, latencyMs: res.latencyMs },
            });
            return res;
        },
    };
}

export type AdminService = ReturnType<typeof createAdminService>;

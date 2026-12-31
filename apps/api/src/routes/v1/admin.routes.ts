import type { FastifyInstance, preHandlerHookHandler } from 'fastify';
import { createAdminController } from '../../controllers/admin.controller.js';
import type { AdminService } from '../../services/admin.service.js';

export async function adminRoutes(
    app: FastifyInstance,
    opts: {
        adminService: AdminService;
        requireAdmin: preHandlerHookHandler;
        requireSuperAdmin: preHandlerHookHandler;
    }
) {
    const ctrl = createAdminController(opts.adminService);
    app.addHook('preHandler', opts.requireAdmin);

    // Telemetry & diagnostics
    app.get('/stats', ctrl.stats);
    app.get('/diagnostics/calls', ctrl.callDiagnostics);
    app.get('/locations', ctrl.locations);

    // User registry & RBAC
    app.get('/users', ctrl.listUsers);
    app.get('/users/:userId/dossier', ctrl.userDossier);
    app.post('/users/bulk-ban', ctrl.bulkBan);
    app.post('/users/bulk-erase', { preHandler: [opts.requireSuperAdmin] }, ctrl.bulkEraseUsers);
    app.post('/users/:userId/ban', ctrl.setBan);
    app.post('/users/:userId/dismiss-deletion', ctrl.dismissDeletion);
    app.patch('/users/:userId/role', { preHandler: [opts.requireSuperAdmin] }, ctrl.setRole);
    app.delete('/users/:userId', { preHandler: [opts.requireSuperAdmin] }, ctrl.eraseUser);

    // Conversations, groups & audited moderation
    app.get('/chats', ctrl.listChats);
    app.get('/chats/:chatId/messages', ctrl.chatMessages);
    app.delete('/chats/:chatId', { preHandler: [opts.requireSuperAdmin] }, ctrl.deleteChat);
    app.delete('/chats/:chatId/members/:userId', ctrl.removeGroupMember);

    // Messages & moderation queue
    app.get('/messages/flagged', ctrl.listFlaggedMessages);
    app.post('/messages/bulk-delete', ctrl.bulkDeleteMessages);
    app.post('/messages/:messageId/clear-flag', ctrl.clearMessageFlag);
    app.delete('/messages/:messageId', ctrl.deleteMessage);

    // Reports
    app.get('/reports', ctrl.listReports);
    app.patch('/reports/:reportId', ctrl.updateReport);

    // Announcements
    app.get('/announcements', ctrl.listAnnouncements);
    app.post('/announcements', ctrl.createAnnouncement);
    app.post('/announcements/bulk-delete', ctrl.bulkDeleteAnnouncements);
    app.patch('/announcements/:announcementId', ctrl.updateAnnouncement);
    app.delete('/announcements/:announcementId', ctrl.deleteAnnouncement);

    // Immutable audit trail
    app.get('/audit-logs', ctrl.listAuditLogs);

    // AI Operations (zero prompts or secrets exposed)
    app.get('/ai/overview', ctrl.aiOverview);
    app.post('/ai/test/:provider', ctrl.testAiProvider);
}

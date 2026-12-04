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

    app.get('/stats', ctrl.stats);
    app.get('/locations', ctrl.locations);
    app.get('/users', ctrl.listUsers);
    app.post('/users/:userId/ban', ctrl.setBan);
    app.delete('/users/:userId', { preHandler: [opts.requireSuperAdmin] }, ctrl.eraseUser);
    app.get('/chats', ctrl.listChats);
    app.get('/chats/:chatId/messages', ctrl.chatMessages);
    app.delete('/messages/:messageId', ctrl.deleteMessage);
    app.get('/reports', ctrl.listReports);
    app.patch('/reports/:reportId', ctrl.updateReport);
    app.get('/audit-logs', ctrl.listAuditLogs);
}

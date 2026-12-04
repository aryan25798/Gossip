import type { FastifyInstance, preHandlerHookHandler } from 'fastify';
import { createNotificationsController } from '../../controllers/notifications.controller.js';
import type { NotificationsRepository } from '../../repositories/notifications.repo.js';

export async function notificationRoutes(
    app: FastifyInstance,
    opts: {
        notificationsRepo: NotificationsRepository;
        authenticate: preHandlerHookHandler;
    }
) {
    const ctrl = createNotificationsController(opts.notificationsRepo);
    app.addHook('preHandler', opts.authenticate);

    app.get('/', ctrl.list);
    app.patch('/:notificationId/read', ctrl.markRead);
    app.post('/read-all', ctrl.markAllRead);
    app.delete('/:notificationId', ctrl.remove);
}

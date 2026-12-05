import type { FastifyInstance, preHandlerHookHandler } from 'fastify';
import { createNotificationsController } from '../../controllers/notifications.controller.js';
import type { NotificationsRepository } from '../../repositories/notifications.repo.js';
import type { PushService } from '../../services/push.service.js';

export async function notificationRoutes(
    app: FastifyInstance,
    opts: {
        notificationsRepo: NotificationsRepository;
        pushService?: PushService;
        authenticate: preHandlerHookHandler;
    }
) {
    const ctrl = createNotificationsController(opts.notificationsRepo, opts.pushService);
    app.addHook('preHandler', opts.authenticate);

    app.get('/', ctrl.list);
    app.get('/vapid-public-key', ctrl.vapidPublicKey);
    app.post('/subscribe', ctrl.subscribe);
    app.delete('/subscribe', ctrl.unsubscribe);
    app.post('/dispatch', ctrl.dispatch);
    app.patch('/:notificationId/read', ctrl.markRead);
    app.post('/read-all', ctrl.markAllRead);
    app.delete('/:notificationId', ctrl.remove);
}

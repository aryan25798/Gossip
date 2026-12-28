import type { FastifyInstance, preHandlerHookHandler } from 'fastify';
import { createUsersController } from '../../controllers/users.controller.js';
import type { UserService } from '../../services/user.service.js';

export async function userRoutes(
    app: FastifyInstance,
    opts: {
        userService: UserService;
        authenticate: preHandlerHookHandler;
    }
) {
    const ctrl = createUsersController(opts.userService);
    app.addHook('preHandler', opts.authenticate);

    app.get('/me', ctrl.me);
    app.get('/me/preferences', ctrl.getPreferences);
    app.patch('/me/preferences', ctrl.updatePreferences);
    app.get('/me/blocked', ctrl.listBlocked);
    app.delete('/me/blocked/:targetUserId', ctrl.unblockUser);
    app.get('/me/export', ctrl.exportData);
    app.post('/me/deletion-request', ctrl.requestDeletion);
    app.get('/search', ctrl.search);
    app.put('/profile', ctrl.updateProfile);
    app.post('/location', ctrl.updateLocation);
}

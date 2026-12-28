import type { FastifyInstance, preHandlerHookHandler } from 'fastify';
import { createStatusesController } from '../../controllers/statuses.controller.js';
import type { StatusesRepository } from '../../repositories/statuses.repo.js';
import type { UsersRepository } from '../../repositories/users.repo.js';

export async function statusRoutes(
    app: FastifyInstance,
    opts: {
        statusesRepo: StatusesRepository;
        usersRepo: UsersRepository;
        authenticate: preHandlerHookHandler;
    }
) {
    const ctrl = createStatusesController(opts.statusesRepo, opts.usersRepo);
    app.addHook('preHandler', opts.authenticate);

    app.get('/', ctrl.listFeed);
    app.post('/', ctrl.create);
    app.post('/:statusId/view', ctrl.recordView);
    app.post('/:statusId/reactions', ctrl.react);
    app.delete('/:statusId', ctrl.remove);
}

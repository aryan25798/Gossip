import type { FastifyInstance, preHandlerHookHandler } from 'fastify';
import { createMediaController } from '../../controllers/media.controller.js';
import type { MediaService } from '../../services/media.service.js';

export async function mediaRoutes(
    app: FastifyInstance,
    opts: {
        mediaService: MediaService;
        authenticate: preHandlerHookHandler;
    }
) {
    const ctrl = createMediaController(opts.mediaService);
    app.addHook('preHandler', opts.authenticate);

    app.post('/presigned-url', ctrl.prepareDescriptor);
    app.post('/upload', { config: { rateLimit: { max: 30, timeWindow: 60_000 } } }, ctrl.upload);
}

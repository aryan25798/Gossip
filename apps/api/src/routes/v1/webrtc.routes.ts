import type { FastifyInstance, preHandlerHookHandler } from 'fastify';
import { createWebRtcController } from '../../controllers/webrtc.controller.js';
import type { WebRtcService } from '../../services/webrtc.service.js';

export async function webrtcRoutes(
    app: FastifyInstance,
    opts: {
        webRtcService: WebRtcService;
        authenticate: preHandlerHookHandler;
    }
) {
    const ctrl = createWebRtcController(opts.webRtcService);
    app.addHook('preHandler', opts.authenticate);
    app.get('/ice-servers', ctrl.getIceServers);
}

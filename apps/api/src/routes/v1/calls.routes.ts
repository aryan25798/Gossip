import type { FastifyInstance, preHandlerHookHandler } from 'fastify';
import { createCallsController } from '../../controllers/calls.controller.js';
import type { CallService } from '../../services/call.service.js';

export async function callRoutes(
    app: FastifyInstance,
    opts: {
        callService: CallService;
        authenticate: preHandlerHookHandler;
    }
) {
    const ctrl = createCallsController(opts.callService);
    app.addHook('preHandler', opts.authenticate);

    app.get('/active', ctrl.getActive);
    app.get('/history', ctrl.getHistory);
    app.post('/initiate', ctrl.initiate);
    app.post('/:callId/ringing', ctrl.ringing);
    app.post('/:callId/accept', ctrl.accept);
    app.post('/:callId/reject', ctrl.reject);
    app.post('/:callId/cancel', ctrl.cancel);
    app.post('/:callId/connected', ctrl.connected);
    app.post('/:callId/connection-state', ctrl.connectionState);
    app.post('/:callId/end', ctrl.end);
    app.post('/:callId/timeout', ctrl.timeout);
    app.post('/:callId/signal', ctrl.signal);
}

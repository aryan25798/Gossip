import type { FastifyReply, FastifyRequest } from 'fastify';
import { sendSuccess } from '../plugins/errorHandler.js';
import type { WebRtcService } from '../services/webrtc.service.js';

export function createWebRtcController(webRtcService: WebRtcService) {
    return {
        async getIceServers(_request: FastifyRequest, reply: FastifyReply) {
            const result = await webRtcService.getIceServers();
            return sendSuccess(reply, result);
        },
    };
}

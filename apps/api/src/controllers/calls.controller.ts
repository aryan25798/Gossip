import type { FastifyReply, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { AppError } from '../plugins/errorHandler.js';
import type { CallService } from '../services/call.service.js';
import type { CallEndReason, CallSignalEventType } from '@gossip/shared';

const InitiateCallSchema = z.object({
    receiverId: z.string().uuid(),
    type: z.enum(['voice', 'video']).default('voice'),
    clientCallId: z.string().min(4).max(120).optional(),
});

const EndCallSchema = z.object({
    reason: z
        .enum([
            'normal',
            'caller_cancelled',
            'receiver_rejected',
            'receiver_busy',
            'timeout',
            'network_failed',
            'ice_failed',
            'permission_denied',
            'disconnected',
            'server_expired',
            'simultaneous_collision',
        ])
        .optional(),
});

const ConnectionStateSchema = z.object({
    state: z.enum(['new', 'connecting', 'connected', 'reconnecting', 'disconnected', 'failed', 'closed']),
});

const SignalSchema = z.object({
    eventId: z.string().min(4).max(120).optional(),
    eventType: z.enum([
        'OFFER',
        'ANSWER',
        'ICE_CANDIDATE',
        'ICE_RESTART',
        'PARTICIPANT_DISCONNECTED',
        'PARTICIPANT_RECONNECTED',
    ]),
    payload: z.record(z.string(), z.unknown()),
});

const HistoryQuerySchema = z.object({
    page: z.coerce.number().int().min(1).default(1),
    pageSize: z.coerce.number().int().min(1).max(50).default(20),
    filter: z.enum(['all', 'missed']).default('all'),
});

const CallIdParamSchema = z.object({
    callId: z.string().uuid(),
});

function requireUserId(req: FastifyRequest): string {
    const id = req.user?.id;
    if (!id) throw new AppError(401, 'UNAUTHORIZED', 'Authentication required');
    return id;
}

export function createCallsController(callService: CallService) {
    return {
        async getActive(req: FastifyRequest, reply: FastifyReply) {
            const userId = requireUserId(req);
            const data = await callService.syncState(userId);
            return reply.send({ ok: true, data });
        },

        async getHistory(req: FastifyRequest, reply: FastifyReply) {
            const userId = requireUserId(req);
            const query = HistoryQuerySchema.parse(req.query);
            const data = await callService.getCallHistory(userId, query);
            return reply.send({ ok: true, data });
        },

        async initiate(req: FastifyRequest, reply: FastifyReply) {
            const callerId = requireUserId(req);
            const body = InitiateCallSchema.parse(req.body);
            const result = await callService.initiateCall({
                callerId,
                receiverId: body.receiverId,
                type: body.type,
                clientCallId: body.clientCallId,
            });
            return reply.status(result.busy ? 200 : 201).send({ ok: true, data: result });
        },

        async ringing(req: FastifyRequest, reply: FastifyReply) {
            const userId = requireUserId(req);
            const { callId } = CallIdParamSchema.parse(req.params);
            const call = await callService.markRinging({ callId, userId });
            return reply.send({ ok: true, data: { call } });
        },

        async accept(req: FastifyRequest, reply: FastifyReply) {
            const userId = requireUserId(req);
            const { callId } = CallIdParamSchema.parse(req.params);
            const call = await callService.acceptCall({ callId, userId });
            return reply.send({ ok: true, data: { call } });
        },

        async reject(req: FastifyRequest, reply: FastifyReply) {
            const userId = requireUserId(req);
            const { callId } = CallIdParamSchema.parse(req.params);
            const body = EndCallSchema.parse(req.body || {});
            const call = await callService.rejectCall({
                callId,
                userId,
                reason: body.reason as CallEndReason | undefined,
            });
            return reply.send({ ok: true, data: { call } });
        },

        async cancel(req: FastifyRequest, reply: FastifyReply) {
            const userId = requireUserId(req);
            const { callId } = CallIdParamSchema.parse(req.params);
            const call = await callService.cancelCall({ callId, userId });
            return reply.send({ ok: true, data: { call } });
        },

        async connected(req: FastifyRequest, reply: FastifyReply) {
            const userId = requireUserId(req);
            const { callId } = CallIdParamSchema.parse(req.params);
            const call = await callService.markConnected({ callId, userId });
            return reply.send({ ok: true, data: { call } });
        },

        async connectionState(req: FastifyRequest, reply: FastifyReply) {
            const userId = requireUserId(req);
            const { callId } = CallIdParamSchema.parse(req.params);
            const body = ConnectionStateSchema.parse(req.body);
            const call = await callService.updateConnectionState({
                callId,
                userId,
                state: body.state,
            });
            return reply.send({ ok: true, data: { call } });
        },

        async end(req: FastifyRequest, reply: FastifyReply) {
            const userId = requireUserId(req);
            const { callId } = CallIdParamSchema.parse(req.params);
            const body = EndCallSchema.parse(req.body || {});
            const result = await callService.endCall({
                callId,
                userId,
                reason: body.reason as CallEndReason | undefined,
            });
            return reply.send({ ok: true, data: result });
        },

        async timeout(req: FastifyRequest, reply: FastifyReply) {
            const userId = requireUserId(req);
            const { callId } = CallIdParamSchema.parse(req.params);
            const call = await callService.timeoutCall({ callId, userId });
            return reply.send({ ok: true, data: { call } });
        },

        async signal(req: FastifyRequest, reply: FastifyReply) {
            const senderId = requireUserId(req);
            const { callId } = CallIdParamSchema.parse(req.params);
            const body = SignalSchema.parse(req.body);
            const result = await callService.relaySignal({
                callId,
                senderId,
                eventId: body.eventId,
                eventType: body.eventType as CallSignalEventType,
                payload: body.payload,
            });
            return reply.send({ ok: true, data: result });
        },
    };
}

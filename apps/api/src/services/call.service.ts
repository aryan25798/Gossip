import { v4 as uuidv4 } from 'uuid';
import type {
    CallEndReason,
    CallSession,
    CallSignalEnvelope,
    CallSignalEventType,
    CallStatus,
    CallType,
} from '@gossip/shared';
import { isActiveCallState, isTerminalCallState } from '@gossip/shared';
import { AppError } from '../plugins/errorHandler.js';
import type { CallsRepository } from '../repositories/calls.repo.js';
import type { UsersRepository } from '../repositories/users.repo.js';
import type { ChatsRepository } from '../repositories/chats.repo.js';
import type { PushService } from './push.service.js';

export const CALL_RING_TIMEOUT_MS = 40_000;
export const DISCONNECT_GRACE_MS = 20_000;

export interface CallServiceDeps {
    callsRepo: CallsRepository;
    usersRepo: UsersRepository;
    chatsRepo: ChatsRepository;
    pushService?: PushService;
    emitToUser?: (userId: string, event: CallSignalEnvelope) => number;
    isUserOnline?: (userId: string) => boolean;
}

function makeEnvelope(
    call: CallSession,
    senderId: string,
    receiverId: string | null,
    eventType: CallSignalEventType,
    payload: Record<string, unknown> = {},
    eventId?: string
): CallSignalEnvelope {
    return {
        eventId: eventId || `evt_${uuidv4()}`,
        callId: call.id,
        senderId,
        receiverId,
        eventType,
        timestamp: new Date().toISOString(),
        payload,
        call,
    };
}

export function createCallService(deps: CallServiceDeps) {
    const disconnectTimers = new Map<string, ReturnType<typeof setTimeout>>();

    const emit = (targetUserId: string, envelope: CallSignalEnvelope) => {
        if (!targetUserId || !deps.emitToUser) return 0;
        return deps.emitToUser(targetUserId, envelope);
    };

    const emitToBoth = (call: CallSession, senderId: string, eventType: CallSignalEventType, payload: Record<string, unknown> = {}) => {
        const envelope = makeEnvelope(call, senderId, null, eventType, payload);
        emit(call.callerId, { ...envelope, receiverId: call.callerId });
        emit(call.receiverId, { ...envelope, receiverId: call.receiverId });
        return envelope;
    };

    const ensureParticipant = (call: CallSession | null, userId: string): CallSession => {
        if (!call) {
            throw new AppError(404, 'CALL_NOT_FOUND', 'Call session not found');
        }
        if (call.callerId !== userId && call.receiverId !== userId) {
            throw new AppError(403, 'FORBIDDEN', 'You are not a participant in this call');
        }
        return call;
    };

    const computeDuration = (call: CallSession, endedAtIso: string): number => {
        if (!call.connectedAt) return 0;
        const start = new Date(call.connectedAt).getTime();
        const end = new Date(endedAtIso).getTime();
        if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) return 0;
        return Math.max(1, Math.round((end - start) / 1000));
    };

    const dispatchMissedNotification = async (call: CallSession) => {
        if (!deps.pushService) return;
        try {
            await deps.pushService.notifyUsers({
                actorId: call.callerId,
                recipientIds: [call.receiverId],
                title: `Missed ${call.type === 'video' ? 'video' : 'voice'} call`,
                body: `Missed ${call.type === 'video' ? 'video' : 'voice'} call from ${call.callerName}`,
                type: 'missed_call',
                data: {
                    url: '/calls',
                    callId: call.id,
                    callType: call.type,
                    dedupeKey: `missed_call:${call.id}`,
                },
            });
        } catch {
            // Best-effort notification
        }
    };

    return {
        clearTimers() {
            for (const timer of disconnectTimers.values()) {
                clearTimeout(timer);
            }
            disconnectTimers.clear();
        },

        async initiateCall(input: {
            callerId: string;
            receiverId: string;
            type: CallType;
            clientCallId?: string | null;
        }): Promise<{ call: CallSession; busy?: boolean; glareResolved?: boolean; deduplicated?: boolean }> {
            if (input.callerId === input.receiverId) {
                throw new AppError(400, 'INVALID_RECIPIENT', 'Cannot call yourself');
            }

            const [caller, receiver, blocked] = await Promise.all([
                deps.usersRepo.findAuthUserById(input.callerId),
                deps.usersRepo.findAuthUserById(input.receiverId),
                deps.chatsRepo.isBlockedPair(input.callerId, input.receiverId),
            ]);

            if (!caller) throw new AppError(401, 'UNAUTHORIZED', 'Caller account not found');
            if (!receiver || receiver.is_banned) {
                throw new AppError(404, 'RECEIVER_UNAVAILABLE', 'Recipient is unavailable');
            }
            if (blocked) {
                throw new AppError(403, 'USER_BLOCKED', 'Cannot call a blocked user');
            }

            // Reap expired calls first so stale sessions never cause phantom BUSY errors
            await deps.callsRepo.expireStaleCalls();

            // Idempotency check by clientCallId
            if (input.clientCallId) {
                const existing = await deps.callsRepo.findByClientCallId(input.clientCallId, input.callerId);
                if (existing) {
                    return { call: existing, deduplicated: true };
                }
            }

            const [callerActive, receiverActive] = await Promise.all([
                deps.callsRepo.findActiveForUser(input.callerId),
                deps.callsRepo.findActiveForUser(input.receiverId),
            ]);

            // Simultaneous glare collision: receiver is already calling caller right now!
            const reverseRinging = receiverActive.find(
                (c) =>
                    c.callerId === input.receiverId &&
                    c.receiverId === input.callerId &&
                    (c.status === 'INITIATING' || c.status === 'RINGING' || c.status === 'INCOMING')
            );
            if (reverseRinging) {
                const now = new Date().toISOString();
                const res = await deps.callsRepo.transitionCall(reverseRinging.id, {
                    allowedFrom: ['INITIATING', 'RINGING', 'INCOMING'],
                    nextStatus: 'CONNECTING',
                    patch: { acceptedAt: now, endReason: null },
                });
                const acceptedCall = res.call || reverseRinging;
                emitToBoth(acceptedCall, input.callerId, 'CALL_ACCEPT', { glareResolved: true });
                return { call: acceptedCall, glareResolved: true };
            }

            if (callerActive.length > 0) {
                throw new AppError(409, 'CALL_ALREADY_ACTIVE', 'You are already on another call');
            }

            if (receiverActive.length > 0) {
                const now = new Date().toISOString();
                const busyCall = await deps.callsRepo.createCall({
                    callerId: input.callerId,
                    receiverId: input.receiverId,
                    callerName: caller.display_name || caller.email?.split('@')[0] || 'User',
                    callerPhoto: caller.avatar_url || null,
                    receiverName: receiver.display_name || receiver.email?.split('@')[0] || 'User',
                    receiverPhoto: receiver.avatar_url || null,
                    type: input.type,
                    status: 'BUSY',
                    clientCallId: input.clientCallId || null,
                    endReason: 'receiver_busy',
                    endedAt: now,
                });
                emit(input.callerId, makeEnvelope(busyCall, input.receiverId, input.callerId, 'CALL_BUSY', { reason: 'receiver_busy' }));
                return { call: busyCall, busy: true };
            }

            const expiresAt = new Date(Date.now() + CALL_RING_TIMEOUT_MS).toISOString();
            const call = await deps.callsRepo.createCall({
                callerId: input.callerId,
                receiverId: input.receiverId,
                callerName: caller.display_name || caller.email?.split('@')[0] || 'User',
                callerPhoto: caller.avatar_url || null,
                receiverName: receiver.display_name || receiver.email?.split('@')[0] || 'User',
                receiverPhoto: receiver.avatar_url || null,
                type: input.type,
                status: 'RINGING',
                clientCallId: input.clientCallId || null,
                expiresAt,
            });

            // Deliver incoming call over WebSocket to receiver & sync caller's other devices
            emit(input.receiverId, makeEnvelope(call, input.callerId, input.receiverId, 'CALL_INITIATE', { type: call.type }));
            emit(input.callerId, makeEnvelope(call, input.callerId, input.callerId, 'CALL_STATE_SYNC', { status: call.status }));

            // Deliver push notification so backgrounded/locked PWA devices wake up
            if (deps.pushService) {
                void deps.pushService.notifyUsers({
                    actorId: call.callerId,
                    recipientIds: [call.receiverId],
                    title: `Incoming ${call.type === 'video' ? 'video' : 'voice'} call`,
                    body: `${call.callerName} is calling you`,
                    type: 'incoming_call',
                    data: {
                        url: `/?incomingCall=${call.id}`,
                        callId: call.id,
                        callType: call.type,
                        callerId: call.callerId,
                        callerName: call.callerName,
                        callerPhoto: call.callerPhoto,
                        dedupeKey: `incoming_call:${call.id}`,
                    },
                });
            }

            return { call };
        },

        async markRinging(input: { callId: string; userId: string }): Promise<CallSession> {
            const call = ensureParticipant(await deps.callsRepo.findById(input.callId), input.userId);
            if (call.receiverId !== input.userId) {
                throw new AppError(403, 'FORBIDDEN', 'Only receiver can acknowledge ringing');
            }
            if (isTerminalCallState(call.status)) {
                throw new AppError(409, 'CALL_ALREADY_ENDED', 'Call has already ended');
            }
            emit(call.callerId, makeEnvelope(call, input.userId, call.callerId, 'CALL_RINGING', { status: 'RINGING' }));
            return call;
        },

        async acceptCall(input: { callId: string; userId: string }): Promise<CallSession> {
            const call = ensureParticipant(await deps.callsRepo.findById(input.callId), input.userId);
            if (call.receiverId !== input.userId) {
                throw new AppError(403, 'FORBIDDEN', 'Only the receiver can accept this call');
            }
            if (isTerminalCallState(call.status)) {
                throw new AppError(409, 'CALL_ALREADY_ENDED', 'Call is no longer available');
            }
            if (call.expiresAt && new Date(call.expiresAt).getTime() <= Date.now()) {
                await this.timeoutCall({ callId: call.id, userId: input.userId });
                throw new AppError(409, 'CALL_EXPIRED', 'Call has expired');
            }
            if (call.status === 'CONNECTING' || call.status === 'CONNECTED' || call.status === 'RECONNECTING') {
                return call;
            }

            const now = new Date().toISOString();
            const res = await deps.callsRepo.transitionCall(call.id, {
                allowedFrom: ['INITIATING', 'RINGING', 'INCOMING', 'ACCEPTING'],
                nextStatus: 'CONNECTING',
                patch: {
                    acceptedAt: now,
                    expiresAt: null,
                },
            });
            if (!res.call || !res.transitioned) {
                const latest = await deps.callsRepo.findById(call.id);
                if (latest && (latest.status === 'CONNECTING' || latest.status === 'CONNECTED')) {
                    return latest;
                }
                throw new AppError(409, 'CALL_ALREADY_ENDED', 'Call is no longer available');
            }

            emitToBoth(res.call, input.userId, 'CALL_ACCEPT', { acceptedAt: now });
            return res.call;
        },

        async rejectCall(input: { callId: string; userId: string; reason?: CallEndReason }): Promise<CallSession> {
            const call = ensureParticipant(await deps.callsRepo.findById(input.callId), input.userId);
            if (call.receiverId !== input.userId) {
                throw new AppError(403, 'FORBIDDEN', 'Only the receiver can reject this call');
            }
            if (isTerminalCallState(call.status)) {
                return call;
            }
            const now = new Date().toISOString();
            const res = await deps.callsRepo.transitionCall(call.id, {
                allowedFrom: ['INITIATING', 'RINGING', 'INCOMING', 'ACCEPTING'],
                nextStatus: 'REJECTED',
                patch: {
                    endedAt: now,
                    endReason: input.reason || 'receiver_rejected',
                    duration: 0,
                },
            });
            const updated = res.call || call;
            emitToBoth(updated, input.userId, 'CALL_REJECT', { reason: updated.endReason || 'receiver_rejected' });
            return updated;
        },

        async cancelCall(input: { callId: string; userId: string }): Promise<CallSession> {
            const call = ensureParticipant(await deps.callsRepo.findById(input.callId), input.userId);
            if (call.callerId !== input.userId) {
                throw new AppError(403, 'FORBIDDEN', 'Only the caller can cancel this call');
            }
            if (isTerminalCallState(call.status)) {
                return call;
            }
            const now = new Date().toISOString();
            const res = await deps.callsRepo.transitionCall(call.id, {
                allowedFrom: ['INITIATING', 'RINGING', 'INCOMING', 'ACCEPTING'],
                nextStatus: 'CANCELLED',
                patch: {
                    endedAt: now,
                    endReason: 'caller_cancelled',
                    duration: 0,
                },
            });
            const updated = res.call || call;
            emitToBoth(updated, input.userId, 'CALL_CANCEL', { reason: 'caller_cancelled' });
            return updated;
        },

        async markConnected(input: { callId: string; userId: string }): Promise<CallSession> {
            const call = ensureParticipant(await deps.callsRepo.findById(input.callId), input.userId);
            if (isTerminalCallState(call.status)) {
                throw new AppError(409, 'CALL_ALREADY_ENDED', 'Call has already ended');
            }
            const now = new Date().toISOString();
            const role = call.callerId === input.userId ? 'caller' : 'receiver';
            const res = await deps.callsRepo.transitionCall(call.id, {
                allowedFrom: ['ACCEPTING', 'CONNECTING', 'RECONNECTING', 'CONNECTED'],
                nextStatus: 'CONNECTED',
                patch: {
                    connectedAt: call.connectedAt || now,
                    ...(role === 'caller' ? { callerConnectionState: 'connected' } : { receiverConnectionState: 'connected' }),
                },
            });
            const updated = res.call || call;
            emitToBoth(updated, input.userId, 'CALL_STATE_SYNC', { status: 'CONNECTED', connectedAt: updated.connectedAt });
            return updated;
        },

        async updateConnectionState(input: { callId: string; userId: string; state: string }): Promise<CallSession> {
            const call = ensureParticipant(await deps.callsRepo.findById(input.callId), input.userId);
            if (isTerminalCallState(call.status)) return call;

            const role = call.callerId === input.userId ? 'caller' : 'receiver';
            const peerId = role === 'caller' ? call.receiverId : call.callerId;
            let nextStatus: CallStatus = call.status;

            if (input.state === 'reconnecting' || input.state === 'disconnected') {
                if (call.status === 'CONNECTED') nextStatus = 'RECONNECTING';
            } else if (input.state === 'connected') {
                if (call.status === 'RECONNECTING' || call.status === 'CONNECTING') nextStatus = 'CONNECTED';
            }

            const res = await deps.callsRepo.transitionCall(call.id, {
                nextStatus,
                patch: {
                    ...(role === 'caller'
                        ? { callerConnectionState: input.state }
                        : { receiverConnectionState: input.state }),
                    ...(nextStatus === 'CONNECTED' && !call.connectedAt ? { connectedAt: new Date().toISOString() } : {}),
                },
            });
            const updated = res.call || call;

            const eventType: CallSignalEventType =
                input.state === 'disconnected' || input.state === 'reconnecting'
                    ? 'PARTICIPANT_DISCONNECTED'
                    : input.state === 'connected'
                        ? 'PARTICIPANT_RECONNECTED'
                        : 'CALL_STATE_SYNC';

            emit(peerId, makeEnvelope(updated, input.userId, peerId, eventType, { connectionState: input.state }));
            return updated;
        },

        async endCall(input: {
            callId: string;
            userId: string;
            reason?: CallEndReason | string;
        }): Promise<{ call: CallSession; alreadyEnded: boolean }> {
            const call = ensureParticipant(await deps.callsRepo.findById(input.callId), input.userId);
            if (isTerminalCallState(call.status)) {
                return { call, alreadyEnded: true };
            }

            const now = new Date().toISOString();
            const isPreAccept = call.status === 'INITIATING' || call.status === 'RINGING' || call.status === 'INCOMING';
            const isFailure = input.reason === 'ice_failed' || input.reason === 'network_failed' || input.reason === 'permission_denied';

            let targetStatus: CallStatus = 'ENDED';
            let endReason: CallEndReason | string = input.reason || 'normal';

            if (isFailure) {
                targetStatus = 'FAILED';
            } else if (isPreAccept && input.userId === call.callerId) {
                targetStatus = 'CANCELLED';
                endReason = input.reason || 'caller_cancelled';
            } else if (isPreAccept && input.userId === call.receiverId) {
                targetStatus = 'REJECTED';
                endReason = input.reason || 'receiver_rejected';
            }

            const duration = targetStatus === 'ENDED' ? computeDuration(call, now) : 0;
            const res = await deps.callsRepo.transitionCall(call.id, {
                allowedFrom: ['INITIATING', 'RINGING', 'INCOMING', 'ACCEPTING', 'CONNECTING', 'CONNECTED', 'RECONNECTING'],
                nextStatus: targetStatus,
                patch: {
                    endedAt: now,
                    endReason,
                    duration,
                },
            });

            const finalCall = res.call || call;
            if (!res.transitioned) {
                return { call: finalCall, alreadyEnded: true };
            }

            const timerKey = `${call.id}:${call.callerId}`;
            const peerTimerKey = `${call.id}:${call.receiverId}`;
            for (const k of [timerKey, peerTimerKey]) {
                const t = disconnectTimers.get(k);
                if (t) {
                    clearTimeout(t);
                    disconnectTimers.delete(k);
                }
            }

            const eventType: CallSignalEventType =
                targetStatus === 'CANCELLED'
                    ? 'CALL_CANCEL'
                    : targetStatus === 'REJECTED'
                        ? 'CALL_REJECT'
                        : targetStatus === 'FAILED'
                            ? 'CALL_FAILED'
                            : 'CALL_END';

            emitToBoth(finalCall, input.userId, eventType, { reason: endReason, duration });
            return { call: finalCall, alreadyEnded: false };
        },

        async timeoutCall(input: { callId: string; userId?: string }): Promise<CallSession | null> {
            const raw = await deps.callsRepo.findById(input.callId);
            if (!raw) return null;
            if (input.userId) ensureParticipant(raw, input.userId);
            if (isTerminalCallState(raw.status)) return raw;

            const now = new Date().toISOString();
            const res = await deps.callsRepo.transitionCall(raw.id, {
                allowedFrom: ['INITIATING', 'RINGING', 'INCOMING', 'ACCEPTING'],
                nextStatus: 'MISSED',
                patch: {
                    endedAt: now,
                    endReason: 'timeout',
                    duration: 0,
                },
            });
            if (!res.transitioned || !res.call) return res.call;

            emitToBoth(res.call, res.call.callerId, 'CALL_TIMEOUT', { reason: 'timeout' });
            await dispatchMissedNotification(res.call);
            return res.call;
        },

        async relaySignal(input: {
            callId: string;
            senderId: string;
            eventType: CallSignalEventType;
            eventId?: string;
            payload: Record<string, unknown>;
        }): Promise<{ delivered: boolean; deduplicated: boolean }> {
            const call = ensureParticipant(await deps.callsRepo.findById(input.callId), input.senderId);
            if (!isActiveCallState(call.status)) {
                throw new AppError(409, 'CALL_ALREADY_ENDED', 'Cannot relay signal for an ended call');
            }

            const peerId = call.callerId === input.senderId ? call.receiverId : call.callerId;
            const envelope = makeEnvelope(
                call,
                input.senderId,
                peerId,
                input.eventType,
                input.payload,
                input.eventId
            );

            const isNew = await deps.callsRepo.recordSignalEvent(envelope);
            if (!isNew) {
                return { delivered: false, deduplicated: true };
            }

            const count = emit(peerId, envelope);
            return { delivered: count > 0, deduplicated: false };
        },

        async syncState(userId: string): Promise<{ activeCall: CallSession | null; recentEndedCalls: CallSession[] }> {
            await deps.callsRepo.expireStaleCalls();
            const sinceIso = new Date(Date.now() - 10 * 60 * 1000).toISOString();
            const [activeList, recentEndedCalls] = await Promise.all([
                deps.callsRepo.findActiveForUser(userId),
                deps.callsRepo.findRecentTerminalForUser(userId, sinceIso),
            ]);
            return {
                activeCall: activeList[0] || null,
                recentEndedCalls,
            };
        },

        async getCallHistory(userId: string, opts: { page?: number; pageSize?: number; filter?: 'all' | 'missed' }) {
            return deps.callsRepo.listHistory(userId, opts);
        },

        async reapExpiredCalls(): Promise<number> {
            const expired = await deps.callsRepo.expireStaleCalls();
            for (const call of expired) {
                emitToBoth(call, call.callerId, 'CALL_TIMEOUT', { reason: 'timeout' });
                await dispatchMissedNotification(call);
            }
            return expired.length;
        },

        async handleUserSocketDisconnected(userId: string): Promise<void> {
            const activeCalls = await deps.callsRepo.findActiveForUser(userId);
            for (const call of activeCalls) {
                const peerId = call.callerId === userId ? call.receiverId : call.callerId;
                emit(
                    peerId,
                    makeEnvelope(call, userId, peerId, 'PARTICIPANT_DISCONNECTED', {
                        reason: 'socket_closed',
                    })
                );

                const timerKey = `${call.id}:${userId}`;
                if (disconnectTimers.has(timerKey)) continue;

                const timer = setTimeout(async () => {
                    disconnectTimers.delete(timerKey);
                    if (deps.isUserOnline?.(userId)) return;
                    const latest = await deps.callsRepo.findById(call.id);
                    if (!latest || isTerminalCallState(latest.status)) return;
                    await this.endCall({ callId: call.id, userId, reason: 'disconnected' }).catch(() => {});
                }, DISCONNECT_GRACE_MS);

                disconnectTimers.set(timerKey, timer);
            }
        },
    };
}

export type CallService = ReturnType<typeof createCallService>;

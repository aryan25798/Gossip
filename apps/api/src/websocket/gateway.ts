import type { FastifyInstance } from 'fastify';
import websocket from '@fastify/websocket';
import { z } from 'zod';
import { extractBearerToken } from '../middleware/auth.js';
import type { SupabaseBackend } from '../plugins/supabase.js';
import type { ChatService } from '../services/chat.service.js';
import type { CallService } from '../services/call.service.js';
import type { ChatsRepository } from '../repositories/chats.repo.js';
import type { UsersRepository } from '../repositories/users.repo.js';
import type { CallSignalEventType } from '@gossip/shared';

interface SocketLike {
    readyState: number;
    send(data: string): void;
    close(code?: number, reason?: string): void;
    on(event: string, listener: (...args: unknown[]) => void): void;
}

const WsSendMessageSchema = z.object({
    type: z.literal('SEND_MESSAGE'),
    clientMessageId: z.string().max(120).optional(),
    conversationId: z.string().uuid(),
    content: z.string().max(8000).nullable().optional(),
    messageType: z.enum(['text', 'image', 'video', 'audio', 'document', 'file', 'system']).optional().default('text'),
    mediaUrl: z.string().url().nullable().optional(),
});

const WsMarkReadSchema = z.object({
    type: z.literal('MARK_READ'),
    conversationId: z.string().uuid(),
});

const WsTypingSchema = z.object({
    type: z.literal('TYPING'),
    conversationId: z.string().uuid(),
    isTyping: z.boolean(),
});

const WsWebRtcSchema = z.object({
    type: z.literal('WEBRTC_SIGNAL'),
    targetUserId: z.string().uuid(),
    signalType: z.enum(['offer', 'answer', 'ice-candidate', 'hangup', 'ringing']),
    payload: z.record(z.string(), z.unknown()),
});

const WsCallSignalSchema = z.object({
    type: z.literal('CALL_SIGNAL'),
    eventId: z.string().min(4).max(120).optional(),
    callId: z.string().uuid(),
    eventType: z.enum([
        'CALL_RINGING',
        'CALL_ACCEPT',
        'CALL_REJECT',
        'CALL_CANCEL',
        'CALL_END',
        'CALL_TIMEOUT',
        'OFFER',
        'ANSWER',
        'ICE_CANDIDATE',
        'ICE_RESTART',
        'PARTICIPANT_DISCONNECTED',
        'PARTICIPANT_RECONNECTED',
    ]),
    payload: z.record(z.string(), z.unknown()).optional().default({}),
});

const WsPingSchema = z.object({
    type: z.literal('PING'),
});

const WsInboundSchema = z.discriminatedUnion('type', [
    WsSendMessageSchema,
    WsMarkReadSchema,
    WsTypingSchema,
    WsWebRtcSchema,
    WsCallSignalSchema,
    WsPingSchema,
]);

export interface WsGatewayDeps {
    supabase: SupabaseBackend;
    usersRepo: UsersRepository;
    chatsRepo: ChatsRepository;
    chatService: ChatService;
    callService?: CallService;
}

export class WebSocketGateway {
    private readonly userSockets = new Map<string, Set<SocketLike>>();
    private readonly deps: WsGatewayDeps;
    private callService: CallService | null = null;
    private heartbeatTimer: ReturnType<typeof setInterval> | null = null;

    constructor(deps: WsGatewayDeps) {
        this.deps = deps;
        this.callService = deps.callService ?? null;
    }

    public setCallService(callService: CallService): void {
        this.callService = callService;
    }

    public isUserOnline(userId: string): boolean {
        const set = this.userSockets.get(userId);
        if (!set || set.size === 0) return false;
        for (const ws of set) {
            if (ws.readyState === 1) return true;
        }
        return false;
    }

    public getMetrics(): { connectedUsers: number; activeSockets: number; status: 'operational' } {
        let connectedUsers = 0;
        let activeSockets = 0;
        for (const sockets of this.userSockets.values()) {
            let userActive = 0;
            for (const ws of sockets) {
                if (ws.readyState === 1) userActive += 1;
            }
            if (userActive > 0) {
                connectedUsers += 1;
                activeSockets += userActive;
            }
        }
        return { connectedUsers, activeSockets, status: 'operational' };
    }

    async register(app: FastifyInstance): Promise<void> {
        await app.register(websocket);

        // Server-side heartbeat keeps connections healthy & clears dead sockets
        this.heartbeatTimer = setInterval(() => {
            for (const [uid, sockets] of this.userSockets.entries()) {
                for (const ws of sockets) {
                    if (ws.readyState !== 1) {
                        sockets.delete(ws);
                        continue;
                    }
                    try {
                        ws.send(JSON.stringify({ type: 'HEARTBEAT', serverTime: Date.now() }));
                    } catch {
                        sockets.delete(ws);
                        try { ws.close(4000, 'Heartbeat failed'); } catch { /* ignore */ }
                    }
                }
                if (sockets.size === 0) {
                    this.userSockets.delete(uid);
                    this.deps.usersRepo.markOnlineState(uid, false).catch(() => {});
                }
            }
        }, 30_000);

        app.addHook('onClose', async () => {
            if (this.heartbeatTimer) {
                clearInterval(this.heartbeatTimer);
                this.heartbeatTimer = null;
            }
            for (const sockets of this.userSockets.values()) {
                for (const ws of sockets) {
                    try { ws.close(1001, 'Server shutting down'); } catch { /* ignore */ }
                }
            }
            this.userSockets.clear();
        });

        app.get('/ws', { websocket: true }, async (socket, req) => {
            const ws = socket as unknown as SocketLike;

            if (!this.deps.supabase.isConfigured) {
                ws.send(JSON.stringify({ type: 'ERROR', code: 'SUPABASE_UNCONFIGURED', message: 'Auth unavailable' }));
                ws.close(4503, 'Service unavailable');
                return;
            }

            const headerToken = extractBearerToken(req.headers.authorization);
            const url = new URL(req.raw.url || '/ws', `http://${req.headers.host || 'localhost'}`);
            const queryToken = url.searchParams.get('token');
            const token = headerToken || queryToken;

            if (!token) {
                ws.send(JSON.stringify({ type: 'ERROR', code: 'UNAUTHORIZED', message: 'Token required' }));
                ws.close(4001, 'Unauthorized');
                return;
            }

            try {
                const identity = await this.deps.supabase.verifyAccessToken(token);
                if (!identity?.id) {
                    ws.send(JSON.stringify({ type: 'ERROR', code: 'INVALID_TOKEN', message: 'Invalid token' }));
                    ws.close(4001, 'Unauthorized');
                    return;
                }

                const dbUser = await this.deps.usersRepo.findAuthUserById(identity.id);
                if (!dbUser || dbUser.is_banned) {
                    ws.send(JSON.stringify({ type: 'ERROR', code: 'FORBIDDEN', message: 'Account inactive or suspended' }));
                    ws.close(4003, 'Forbidden');
                    return;
                }

                this.attachSocket(ws, dbUser.id, dbUser.display_name || 'User');
            } catch {
                ws.send(JSON.stringify({ type: 'ERROR', code: 'AUTH_ERROR', message: 'Handshake verification failed' }));
                ws.close(4001, 'Unauthorized');
            }
        });
    }

    private attachSocket(socket: SocketLike, userId: string, displayName: string): void {
        let bucket = this.userSockets.get(userId);
        if (!bucket) {
            bucket = new Set();
            this.userSockets.set(userId, bucket);
        }
        bucket.add(socket);

        this.deps.usersRepo.markOnlineState(userId, true).catch(() => {});

        socket.send(
            JSON.stringify({
                type: 'CONNECTED',
                userId,
                serverTime: new Date().toISOString(),
            })
        );

        socket.on('message', async (raw: unknown) => {
            try {
                const text = Buffer.isBuffer(raw) ? raw.toString('utf8') : String(raw);
                const parsed = WsInboundSchema.parse(JSON.parse(text));
                await this.handleInbound(socket, userId, displayName, parsed);
            } catch (err) {
                const message = err instanceof Error ? err.message : 'Invalid WebSocket message frame';
                socket.send(JSON.stringify({ type: 'ERROR', code: 'BAD_FRAME', message }));
            }
        });

        const cleanupSocket = () => {
            const set = this.userSockets.get(userId);
            if (set) {
                set.delete(socket);
                if (set.size === 0) {
                    this.userSockets.delete(userId);
                    this.deps.usersRepo.markOnlineState(userId, false).catch(() => {});
                    this.callService?.handleUserSocketDisconnected(userId).catch(() => {});
                }
            }
        };

        socket.on('error', cleanupSocket);
        socket.on('close', cleanupSocket);
    }

    private async handleInbound(
        socket: SocketLike,
        userId: string,
        displayName: string,
        frame: z.infer<typeof WsInboundSchema>
    ): Promise<void> {
        switch (frame.type) {
            case 'PING': {
                socket.send(JSON.stringify({ type: 'PONG', serverTime: new Date().toISOString() }));
                return;
            }
            case 'SEND_MESSAGE': {
                const { message, deduplicated, participantIds } = await this.deps.chatService.sendMessage({
                    conversationId: frame.conversationId,
                    userId,
                    clientMessageId: frame.clientMessageId,
                    content: frame.content,
                    messageType: frame.messageType,
                    mediaUrl: frame.mediaUrl,
                });

                this.sendToUser(userId, {
                    type: 'MESSAGE_ACK',
                    clientMessageId: message.clientMessageId,
                    deduplicated,
                    message,
                });

                if (!deduplicated) {
                    for (const pid of participantIds) {
                        if (pid !== userId) {
                            this.sendToUser(pid, {
                                type: 'NEW_MESSAGE',
                                conversationId: frame.conversationId,
                                message,
                            });
                        }
                    }
                }
                return;
            }
            case 'MARK_READ': {
                await this.deps.chatService.markRead(frame.conversationId, userId);
                const participants = await this.deps.chatsRepo.getConversationParticipantIds(frame.conversationId);
                for (const pid of participants) {
                    if (pid !== userId) {
                        this.sendToUser(pid, {
                            type: 'READ_RECEIPT',
                            conversationId: frame.conversationId,
                            readerId: userId,
                            readAt: new Date().toISOString(),
                        });
                    }
                }
                return;
            }
            case 'TYPING': {
                const role = await this.deps.chatsRepo.getParticipantRole(frame.conversationId, userId);
                if (!role) return;
                const participants = await this.deps.chatsRepo.getConversationParticipantIds(frame.conversationId);
                for (const pid of participants) {
                    if (pid !== userId) {
                        this.sendToUser(pid, {
                            type: 'TYPING_STATUS',
                            conversationId: frame.conversationId,
                            userId,
                            displayName,
                            isTyping: frame.isTyping,
                        });
                    }
                }
                return;
            }
            case 'WEBRTC_SIGNAL': {
                const blocked = await this.deps.chatsRepo.isBlockedPair(userId, frame.targetUserId);
                if (blocked) {
                    socket.send(JSON.stringify({ type: 'ERROR', code: 'USER_BLOCKED', message: 'Cannot signal a blocked user' }));
                    return;
                }
                this.sendToUser(frame.targetUserId, {
                    type: 'WEBRTC_SIGNAL',
                    fromUserId: userId,
                    signalType: frame.signalType,
                    payload: frame.payload,
                });
                return;
            }
            case 'CALL_SIGNAL': {
                if (!this.callService) {
                    socket.send(JSON.stringify({ type: 'ERROR', code: 'CALLS_UNAVAILABLE', message: 'Call service unavailable' }));
                    return;
                }
                try {
                    if (frame.eventType === 'CALL_RINGING') {
                        await this.callService.markRinging({ callId: frame.callId, userId });
                    } else if (frame.eventType === 'CALL_ACCEPT') {
                        await this.callService.acceptCall({ callId: frame.callId, userId });
                    } else if (frame.eventType === 'CALL_REJECT') {
                        await this.callService.rejectCall({ callId: frame.callId, userId });
                    } else if (frame.eventType === 'CALL_CANCEL') {
                        await this.callService.cancelCall({ callId: frame.callId, userId });
                    } else if (frame.eventType === 'CALL_END') {
                        await this.callService.endCall({
                            callId: frame.callId,
                            userId,
                            reason: typeof frame.payload?.reason === 'string' ? frame.payload.reason : 'normal',
                        });
                    } else if (frame.eventType === 'CALL_TIMEOUT') {
                        await this.callService.timeoutCall({ callId: frame.callId, userId });
                    } else {
                        await this.callService.relaySignal({
                            callId: frame.callId,
                            senderId: userId,
                            eventId: frame.eventId,
                            eventType: frame.eventType as CallSignalEventType,
                            payload: frame.payload || {},
                        });
                    }
                } catch (err) {
                    const msg = err instanceof Error ? err.message : 'Call signal rejected';
                    socket.send(JSON.stringify({
                        type: 'CALL_ERROR',
                        callId: frame.callId,
                        eventType: frame.eventType,
                        message: msg,
                    }));
                }
            }
        }
    }

    public sendToUser(userId: string, payload: unknown): number {
        const sockets = this.userSockets.get(userId);
        if (!sockets || sockets.size === 0) return 0;

        const serialized = JSON.stringify(payload);
        let delivered = 0;
        for (const ws of sockets) {
            if (ws.readyState === 1) {
                try {
                    ws.send(serialized);
                    delivered += 1;
                } catch {
                    sockets.delete(ws);
                }
            }
        }
        return delivered;
    }

    public getConnectionStats() {
        let totalSockets = 0;
        for (const set of this.userSockets.values()) {
            totalSockets += set.size;
        }
        return {
            onlineUsers: this.userSockets.size,
            totalSockets,
        };
    }
}

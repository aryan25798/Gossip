export type CallStatus =
    | 'IDLE'
    | 'INITIATING'
    | 'RINGING'
    | 'INCOMING'
    | 'ACCEPTING'
    | 'CONNECTING'
    | 'CONNECTED'
    | 'RECONNECTING'
    | 'REJECTED'
    | 'BUSY'
    | 'CANCELLED'
    | 'MISSED'
    | 'ENDED'
    | 'FAILED';

export type CallType = 'voice' | 'video';

export type CallEndReason =
    | 'normal'
    | 'caller_cancelled'
    | 'receiver_rejected'
    | 'receiver_busy'
    | 'timeout'
    | 'network_failed'
    | 'ice_failed'
    | 'permission_denied'
    | 'disconnected'
    | 'server_expired'
    | 'simultaneous_collision';

export type CallSignalEventType =
    | 'CALL_INITIATE'
    | 'CALL_RINGING'
    | 'CALL_ACCEPT'
    | 'CALL_REJECT'
    | 'CALL_CANCEL'
    | 'CALL_BUSY'
    | 'CALL_TIMEOUT'
    | 'CALL_END'
    | 'CALL_FAILED'
    | 'CALL_STATE_SYNC'
    | 'OFFER'
    | 'ANSWER'
    | 'ICE_CANDIDATE'
    | 'ICE_RESTART'
    | 'PARTICIPANT_DISCONNECTED'
    | 'PARTICIPANT_RECONNECTED';

export const TERMINAL_CALL_STATES: ReadonlySet<CallStatus> = new Set<CallStatus>([
    'REJECTED',
    'BUSY',
    'CANCELLED',
    'MISSED',
    'ENDED',
    'FAILED',
]);

export const ACTIVE_CALL_STATES: ReadonlySet<CallStatus> = new Set<CallStatus>([
    'INITIATING',
    'RINGING',
    'INCOMING',
    'ACCEPTING',
    'CONNECTING',
    'CONNECTED',
    'RECONNECTING',
]);

export const CALL_STATE_TRANSITIONS: Record<CallStatus, ReadonlySet<CallStatus>> = {
    IDLE: new Set<CallStatus>(['INITIATING', 'INCOMING', 'RINGING']),
    INITIATING: new Set<CallStatus>(['RINGING', 'CONNECTING', 'CANCELLED', 'REJECTED', 'BUSY', 'MISSED', 'FAILED', 'ENDED']),
    RINGING: new Set<CallStatus>(['INCOMING', 'ACCEPTING', 'CONNECTING', 'CANCELLED', 'REJECTED', 'BUSY', 'MISSED', 'FAILED', 'ENDED']),
    INCOMING: new Set<CallStatus>(['ACCEPTING', 'CONNECTING', 'CANCELLED', 'REJECTED', 'MISSED', 'FAILED', 'ENDED']),
    ACCEPTING: new Set<CallStatus>(['CONNECTING', 'CONNECTED', 'CANCELLED', 'REJECTED', 'MISSED', 'FAILED', 'ENDED']),
    CONNECTING: new Set<CallStatus>(['CONNECTED', 'RECONNECTING', 'CANCELLED', 'ENDED', 'FAILED']),
    CONNECTED: new Set<CallStatus>(['RECONNECTING', 'ENDED', 'FAILED']),
    RECONNECTING: new Set<CallStatus>(['CONNECTED', 'ENDED', 'FAILED']),
    REJECTED: new Set<CallStatus>(),
    BUSY: new Set<CallStatus>(),
    CANCELLED: new Set<CallStatus>(),
    MISSED: new Set<CallStatus>(),
    ENDED: new Set<CallStatus>(),
    FAILED: new Set<CallStatus>(),
};

export function isTerminalCallState(status: string | null | undefined): boolean {
    if (!status) return false;
    return TERMINAL_CALL_STATES.has(status.toUpperCase() as CallStatus);
}

export function isActiveCallState(status: string | null | undefined): boolean {
    if (!status) return false;
    return ACTIVE_CALL_STATES.has(status.toUpperCase() as CallStatus);
}

export function canTransitionCallState(from: CallStatus, to: CallStatus): boolean {
    if (from === to) return true;
    return CALL_STATE_TRANSITIONS[from]?.has(to) ?? false;
}

export function normalizeLegacyCallStatus(raw: string | null | undefined): CallStatus {
    const val = String(raw || '').trim().toLowerCase();
    switch (val) {
        case 'idle':
            return 'IDLE';
        case 'initiating':
        case 'dialing':
            return 'INITIATING';
        case 'ringing':
            return 'RINGING';
        case 'incoming':
            return 'INCOMING';
        case 'accepting':
            return 'ACCEPTING';
        case 'connecting':
            return 'CONNECTING';
        case 'connected':
            return 'CONNECTED';
        case 'reconnecting':
            return 'RECONNECTING';
        case 'rejected':
            return 'REJECTED';
        case 'busy':
            return 'BUSY';
        case 'cancelled':
        case 'canceled':
            return 'CANCELLED';
        case 'missed':
            return 'MISSED';
        case 'ended':
            return 'ENDED';
        case 'failed':
            return 'FAILED';
        default:
            return 'ENDED';
    }
}

export interface CallParticipantInfo {
    id: string;
    displayName: string;
    photoURL: string | null;
}

export interface CallSession {
    id: string;
    clientCallId?: string | null;
    callerId: string;
    receiverId: string;
    callerName: string;
    callerPhoto: string | null;
    receiverName: string;
    receiverPhoto: string | null;
    type: CallType;
    status: CallStatus;
    duration: number;
    createdAt: string;
    acceptedAt: string | null;
    connectedAt: string | null;
    endedAt: string | null;
    endReason: CallEndReason | string | null;
    callerConnectionState: string;
    receiverConnectionState: string;
    expiresAt: string | null;
    version: number;
    updatedAt: string;
}

export interface CallSignalEnvelope<TPayload = Record<string, unknown>> {
    eventId: string;
    callId: string;
    senderId: string;
    receiverId?: string | null;
    eventType: CallSignalEventType;
    timestamp: string;
    payload: TPayload;
    call?: CallSession;
}

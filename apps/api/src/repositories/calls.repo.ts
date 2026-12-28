import type {
    CallEndReason,
    CallSession,
    CallSignalEnvelope,
    CallStatus,
    CallType,
} from '@gossip/shared';
import {
    isActiveCallState,
    isTerminalCallState,
    normalizeLegacyCallStatus,
} from '@gossip/shared';
import type { SupabaseBackend } from '../plugins/supabase.js';

interface ExtendedCallMeta {
    clientCallId?: string | null;
    acceptedAt?: string | null;
    connectedAt?: string | null;
    endedAt?: string | null;
    endReason?: CallEndReason | string | null;
    callerConnectionState?: string;
    receiverConnectionState?: string;
    expiresAt?: string | null;
    version?: number;
    updatedAt?: string;
}

const ACTIVE_DB_STATUSES = [
    'INITIATING',
    'RINGING',
    'INCOMING',
    'ACCEPTING',
    'CONNECTING',
    'CONNECTED',
    'RECONNECTING',
    'initiating',
    'dialing',
    'ringing',
    'incoming',
    'accepting',
    'connecting',
    'connected',
    'reconnecting',
];

const TERMINAL_DB_STATUSES = [
    'REJECTED',
    'BUSY',
    'CANCELLED',
    'MISSED',
    'ENDED',
    'FAILED',
    'rejected',
    'busy',
    'cancelled',
    'missed',
    'ended',
    'failed',
];

function isMissingSchemaError(err: unknown): boolean {
    if (!err || typeof err !== 'object') return false;
    const e = err as { code?: string; message?: string };
    const code = String(e.code || '');
    const msg = String(e.message || '').toLowerCase();
    return (
        code === '42703' ||
        code === '42P01' ||
        code === 'PGRST204' ||
        code === 'PGRST205' ||
        msg.includes('column') && msg.includes('does not exist') ||
        msg.includes('schema cache') ||
        msg.includes('relation') && msg.includes('does not exist')
    );
}

function toDbStatus(status: CallStatus): string {
    return status.toLowerCase();
}

function mapRawCall(row: Record<string, unknown>, meta?: ExtendedCallMeta): CallSession {
    const id = String(row.id);
    const createdAt = String(row.created_at || new Date().toISOString());
    const rawType = String(row.type || 'voice').toLowerCase();
    const callType: CallType = rawType === 'video' ? 'video' : 'voice';

    return {
        id,
        clientCallId: (row.client_call_id as string | null | undefined) ?? meta?.clientCallId ?? null,
        callerId: String(row.caller_id),
        receiverId: String(row.receiver_id),
        callerName: String(row.caller_name || 'User'),
        callerPhoto: (row.caller_photo as string | null) ?? null,
        receiverName: String(row.receiver_name || 'User'),
        receiverPhoto: (row.receiver_photo as string | null) ?? null,
        type: callType,
        status: normalizeLegacyCallStatus(row.status as string),
        duration: Number(row.duration || 0),
        createdAt,
        acceptedAt: (row.accepted_at as string | null | undefined) ?? meta?.acceptedAt ?? null,
        connectedAt: (row.connected_at as string | null | undefined) ?? meta?.connectedAt ?? null,
        endedAt: (row.ended_at as string | null | undefined) ?? meta?.endedAt ?? null,
        endReason: (row.end_reason as CallEndReason | string | null | undefined) ?? meta?.endReason ?? null,
        callerConnectionState: String(row.caller_connection_state ?? meta?.callerConnectionState ?? 'new'),
        receiverConnectionState: String(row.receiver_connection_state ?? meta?.receiverConnectionState ?? 'new'),
        expiresAt: (row.expires_at as string | null | undefined) ?? meta?.expiresAt ?? null,
        version: Number(row.version ?? meta?.version ?? 1),
        updatedAt: String(row.updated_at ?? meta?.updatedAt ?? createdAt),
    };
}

export interface CreateCallInput {
    callerId: string;
    receiverId: string;
    callerName: string;
    callerPhoto: string | null;
    receiverName: string;
    receiverPhoto: string | null;
    type: CallType;
    status: CallStatus;
    clientCallId?: string | null;
    expiresAt?: string | null;
    endReason?: CallEndReason | string | null;
    endedAt?: string | null;
}

export interface TransitionCallOptions {
    allowedFrom?: CallStatus[];
    nextStatus: CallStatus;
    patch?: {
        duration?: number;
        acceptedAt?: string | null;
        connectedAt?: string | null;
        endedAt?: string | null;
        endReason?: CallEndReason | string | null;
        callerConnectionState?: string;
        receiverConnectionState?: string;
        expiresAt?: string | null;
    };
}

export function createCallsRepository(supabase: SupabaseBackend) {
    // Graceful fallback caches when migration 0004 has not yet been applied on live Supabase
    const extMetaCache = new Map<string, ExtendedCallMeta>();
    const clientCallIdIndex = new Map<string, string>();
    const seenEventIds = new Set<string>();
    const MAX_CACHE_SIZE = 2000;

    let extendedColumnsAvailable = true;
    let callEventsTableAvailable = true;

    const rememberMeta = (id: string, meta: ExtendedCallMeta) => {
        if (extMetaCache.size > MAX_CACHE_SIZE) {
            const firstKey = extMetaCache.keys().next().value;
            if (firstKey) extMetaCache.delete(firstKey);
        }
        const prev = extMetaCache.get(id) || {};
        const next: ExtendedCallMeta = {
            ...prev,
            ...meta,
            version: meta.version ?? (prev.version ? prev.version + 1 : 1),
            updatedAt: new Date().toISOString(),
        };
        extMetaCache.set(id, next);
        if (next.clientCallId) {
            clientCallIdIndex.set(next.clientCallId, id);
        }
        return next;
    };

    const rememberEventId = (eventId: string): boolean => {
        if (seenEventIds.has(eventId)) return false;
        if (seenEventIds.size > MAX_CACHE_SIZE * 2) {
            const iter = seenEventIds.values();
            for (let i = 0; i < 500; i++) {
                const v = iter.next().value;
                if (v) seenEventIds.delete(v);
            }
        }
        seenEventIds.add(eventId);
        return true;
    };

    return {
        async createCall(input: CreateCallInput): Promise<CallSession> {
            const client = supabase.getAdminClient();
            const now = new Date().toISOString();
            const basePayload: Record<string, unknown> = {
                caller_id: input.callerId,
                receiver_id: input.receiverId,
                caller_name: input.callerName,
                caller_photo: input.callerPhoto,
                receiver_name: input.receiverName,
                receiver_photo: input.receiverPhoto,
                type: input.type,
                status: toDbStatus(input.status),
                duration: 0,
            };

            const extendedPayload: Record<string, unknown> = {
                ...basePayload,
                client_call_id: input.clientCallId || null,
                expires_at: input.expiresAt || null,
                end_reason: input.endReason || null,
                ended_at: input.endedAt || null,
                caller_connection_state: 'new',
                receiver_connection_state: 'new',
                version: 1,
                updated_at: now,
            };

            let data: Record<string, unknown> | null = null;
            if (extendedColumnsAvailable) {
                const res = await client.from('calls').insert(extendedPayload).select('*').single();
                if (!res.error && res.data) {
                    data = res.data as Record<string, unknown>;
                } else if (isMissingSchemaError(res.error)) {
                    extendedColumnsAvailable = false;
                } else if (res.error) {
                    throw res.error;
                }
            }

            if (!data) {
                const fallback = await client.from('calls').insert(basePayload).select('*').single();
                if (fallback.error || !fallback.data) throw fallback.error || new Error('Failed to create call');
                data = fallback.data as Record<string, unknown>;
            }

            const callId = String(data.id);
            const meta = rememberMeta(callId, {
                clientCallId: input.clientCallId || null,
                expiresAt: input.expiresAt || null,
                endReason: input.endReason || null,
                endedAt: input.endedAt || null,
                callerConnectionState: 'new',
                receiverConnectionState: 'new',
                version: 1,
                updatedAt: now,
            });
            return mapRawCall(data, meta);
        },

        async findById(callId: string): Promise<CallSession | null> {
            const client = supabase.getAdminClient();
            const { data, error } = await client.from('calls').select('*').eq('id', callId).maybeSingle();
            if (error || !data) return null;
            return mapRawCall(data as Record<string, unknown>, extMetaCache.get(callId));
        },

        async findByClientCallId(clientCallId: string, callerId: string): Promise<CallSession | null> {
            if (!clientCallId) return null;
            const cachedId = clientCallIdIndex.get(clientCallId);
            if (cachedId) {
                const found = await this.findById(cachedId);
                if (found && found.callerId === callerId) return found;
            }
            if (!extendedColumnsAvailable) return null;
            const client = supabase.getAdminClient();
            const { data, error } = await client
                .from('calls')
                .select('*')
                .eq('client_call_id', clientCallId)
                .eq('caller_id', callerId)
                .maybeSingle();
            if (error) {
                if (isMissingSchemaError(error)) {
                    extendedColumnsAvailable = false;
                    return null;
                }
                return null;
            }
            if (!data) return null;
            return mapRawCall(data as Record<string, unknown>, extMetaCache.get(String(data.id)));
        },

        async findActiveForUser(userId: string): Promise<CallSession[]> {
            const client = supabase.getAdminClient();
            const { data, error } = await client
                .from('calls')
                .select('*')
                .or(`caller_id.eq.${userId},receiver_id.eq.${userId}`)
                .in('status', ACTIVE_DB_STATUSES)
                .order('created_at', { ascending: false })
                .limit(10);

            if (error || !data) return [];
            return (data as Record<string, unknown>[])
                .map((row) => mapRawCall(row, extMetaCache.get(String(row.id))))
                .filter((c) => isActiveCallState(c.status));
        },

        async findRecentTerminalForUser(userId: string, sinceIso: string): Promise<CallSession[]> {
            const client = supabase.getAdminClient();
            const { data, error } = await client
                .from('calls')
                .select('*')
                .or(`caller_id.eq.${userId},receiver_id.eq.${userId}`)
                .in('status', TERMINAL_DB_STATUSES)
                .gte('created_at', sinceIso)
                .order('created_at', { ascending: false })
                .limit(10);

            if (error || !data) return [];
            return (data as Record<string, unknown>[])
                .map((row) => mapRawCall(row, extMetaCache.get(String(row.id))))
                .filter((c) => isTerminalCallState(c.status));
        },

        async transitionCall(callId: string, opts: TransitionCallOptions): Promise<{ call: CallSession | null; transitioned: boolean }> {
            const current = await this.findById(callId);
            if (!current) return { call: null, transitioned: false };

            if (opts.allowedFrom && !opts.allowedFrom.includes(current.status)) {
                return { call: current, transitioned: false };
            }

            const client = supabase.getAdminClient();
            const now = new Date().toISOString();
            const nextVersion = (current.version || 1) + 1;

            const baseUpdate: Record<string, unknown> = {
                status: toDbStatus(opts.nextStatus),
            };
            if (opts.patch?.duration !== undefined) {
                baseUpdate.duration = opts.patch.duration;
            }

            const extUpdate: Record<string, unknown> = {
                ...baseUpdate,
                version: nextVersion,
                updated_at: now,
            };
            if (opts.patch?.acceptedAt !== undefined) extUpdate.accepted_at = opts.patch.acceptedAt;
            if (opts.patch?.connectedAt !== undefined) extUpdate.connected_at = opts.patch.connectedAt;
            if (opts.patch?.endedAt !== undefined) extUpdate.ended_at = opts.patch.endedAt;
            if (opts.patch?.endReason !== undefined) extUpdate.end_reason = opts.patch.endReason;
            if (opts.patch?.callerConnectionState !== undefined) {
                extUpdate.caller_connection_state = opts.patch.callerConnectionState;
            }
            if (opts.patch?.receiverConnectionState !== undefined) {
                extUpdate.receiver_connection_state = opts.patch.receiverConnectionState;
            }
            if (opts.patch?.expiresAt !== undefined) extUpdate.expires_at = opts.patch.expiresAt;

            const allowedDbStatuses = opts.allowedFrom
                ? opts.allowedFrom.flatMap((s) => [s.toLowerCase(), s.toUpperCase()])
                : null;

            const runUpdate = async (payload: Record<string, unknown>) => {
                let q = client.from('calls').update(payload).eq('id', callId);
                if (allowedDbStatuses && allowedDbStatuses.length > 0) {
                    q = q.in('status', allowedDbStatuses);
                }
                return q.select('*').maybeSingle();
            };

            let data: Record<string, unknown> | null = null;
            if (extendedColumnsAvailable) {
                const res = await runUpdate(extUpdate);
                if (!res.error) {
                    data = (res.data as Record<string, unknown>) || null;
                } else if (isMissingSchemaError(res.error)) {
                    extendedColumnsAvailable = false;
                } else {
                    throw res.error;
                }
            }

            if (!extendedColumnsAvailable) {
                const fallback = await runUpdate(baseUpdate);
                if (fallback.error) throw fallback.error;
                data = (fallback.data as Record<string, unknown>) || null;
            }

            if (!data) {
                const latest = await this.findById(callId);
                return { call: latest, transitioned: false };
            }

            const meta = rememberMeta(callId, {
                acceptedAt: opts.patch?.acceptedAt !== undefined ? opts.patch.acceptedAt : current.acceptedAt,
                connectedAt: opts.patch?.connectedAt !== undefined ? opts.patch.connectedAt : current.connectedAt,
                endedAt: opts.patch?.endedAt !== undefined ? opts.patch.endedAt : current.endedAt,
                endReason: opts.patch?.endReason !== undefined ? opts.patch.endReason : current.endReason,
                callerConnectionState: opts.patch?.callerConnectionState ?? current.callerConnectionState,
                receiverConnectionState: opts.patch?.receiverConnectionState ?? current.receiverConnectionState,
                expiresAt: opts.patch?.expiresAt !== undefined ? opts.patch.expiresAt : current.expiresAt,
                version: nextVersion,
                updatedAt: now,
            });

            return { call: mapRawCall(data, meta), transitioned: true };
        },

        async updateParticipantConnection(callId: string, role: 'caller' | 'receiver', connState: string): Promise<CallSession | null> {
            const current = await this.findById(callId);
            if (!current) return null;
            const patch = role === 'caller'
                ? { callerConnectionState: connState }
                : { receiverConnectionState: connState };
            const res = await this.transitionCall(callId, {
                nextStatus: current.status,
                patch,
            });
            return res.call;
        },

        async expireStaleCalls(nowIso = new Date().toISOString()): Promise<CallSession[]> {
            const client = supabase.getAdminClient();
            const nowMs = new Date(nowIso).getTime();
            const ringingStatuses = ['INITIATING', 'RINGING', 'INCOMING', 'initiating', 'dialing', 'ringing', 'incoming'];

            const { data, error } = await client
                .from('calls')
                .select('*')
                .in('status', ringingStatuses)
                .order('created_at', { ascending: true })
                .limit(50);

            if (error || !data) return [];

            const expired: CallSession[] = [];
            for (const raw of data as Record<string, unknown>[]) {
                const call = mapRawCall(raw, extMetaCache.get(String(raw.id)));
                const expiresMs = call.expiresAt
                    ? new Date(call.expiresAt).getTime()
                    : new Date(call.createdAt).getTime() + 45_000;

                if (Number.isFinite(expiresMs) && expiresMs <= nowMs) {
                    const res = await this.transitionCall(call.id, {
                        allowedFrom: ['INITIATING', 'RINGING', 'INCOMING'],
                        nextStatus: 'MISSED',
                        patch: {
                            endedAt: nowIso,
                            endReason: 'timeout',
                            duration: 0,
                        },
                    });
                    if (res.transitioned && res.call) {
                        expired.push(res.call);
                    }
                }
            }
            return expired;
        },

        async listHistory(
            userId: string,
            opts: { page?: number; pageSize?: number; filter?: 'all' | 'missed' } = {}
        ): Promise<{ calls: CallSession[]; totalCount: number }> {
            const client = supabase.getAdminClient();
            const page = Math.max(1, opts.page || 1);
            const pageSize = Math.min(50, Math.max(1, opts.pageSize || 20));
            const from = (page - 1) * pageSize;
            const to = from + pageSize - 1;

            let q = client
                .from('calls')
                .select('*', { count: 'exact' })
                .or(`caller_id.eq.${userId},receiver_id.eq.${userId}`);

            if (opts.filter === 'missed') {
                q = q.in('status', ['missed', 'rejected', 'cancelled', 'busy', 'failed', 'MISSED', 'REJECTED', 'CANCELLED', 'BUSY', 'FAILED']);
            }

            const { data, count, error } = await q.order('created_at', { ascending: false }).range(from, to);
            if (error) throw error;

            const calls = ((data || []) as Record<string, unknown>[]).map((row) =>
                mapRawCall(row, extMetaCache.get(String(row.id)))
            );
            return { calls, totalCount: count || 0 };
        },

        async recordSignalEvent(envelope: CallSignalEnvelope): Promise<boolean> {
            if (!rememberEventId(envelope.eventId)) return false;

            if (!callEventsTableAvailable) return true;
            try {
                const client = supabase.getAdminClient();
                const { error } = await client.from('call_events').insert({
                    event_id: envelope.eventId,
                    call_id: envelope.callId,
                    sender_id: envelope.senderId,
                    receiver_id: envelope.receiverId || null,
                    event_type: envelope.eventType,
                    payload: envelope.payload || {},
                });
                if (error) {
                    if (String(error.code) === '23505') return false;
                    if (isMissingSchemaError(error)) {
                        callEventsTableAvailable = false;
                        return true;
                    }
                }
            } catch {
                // Keep live signaling resilient even if audit insert fails
            }
            return true;
        },
    };
}

export type CallsRepository = ReturnType<typeof createCallsRepository>;

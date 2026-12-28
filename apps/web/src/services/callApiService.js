import { API_BASE_URL, apiRequest, isApiConfigured } from '../lib/apiClient';
import { supabase } from '../supabase';

function buildWsBaseUrl() {
    if (!API_BASE_URL) return '';
    try {
        const u = new URL(API_BASE_URL);
        u.protocol = u.protocol === 'https:' ? 'wss:' : 'ws:';
        u.pathname = '/ws';
        u.search = '';
        return u.toString();
    } catch {
        return '';
    }
}

export const callApi = {
    isConfigured: isApiConfigured,

    async getActiveCall() {
        return apiRequest('/calls/active');
    },

    async getCallHistory({ page = 1, pageSize = 20, filter = 'all' } = {}) {
        const qs = new URLSearchParams({
            page: String(page),
            pageSize: String(pageSize),
            filter,
        });
        return apiRequest(`/calls/history?${qs.toString()}`);
    },

    async initiateCall({ receiverId, type = 'voice', clientCallId }) {
        return apiRequest('/calls/initiate', {
            method: 'POST',
            body: { receiverId, type, clientCallId },
        });
    },

    async markRinging(callId) {
        return apiRequest(`/calls/${callId}/ringing`, { method: 'POST' });
    },

    async acceptCall(callId) {
        return apiRequest(`/calls/${callId}/accept`, { method: 'POST' });
    },

    async rejectCall(callId, reason = 'receiver_rejected') {
        return apiRequest(`/calls/${callId}/reject`, {
            method: 'POST',
            body: { reason },
        });
    },

    async cancelCall(callId) {
        return apiRequest(`/calls/${callId}/cancel`, { method: 'POST' });
    },

    async markConnected(callId) {
        return apiRequest(`/calls/${callId}/connected`, { method: 'POST' });
    },

    async updateConnectionState(callId, state) {
        return apiRequest(`/calls/${callId}/connection-state`, {
            method: 'POST',
            body: { state },
        });
    },

    async endCall(callId, reason = 'normal') {
        return apiRequest(`/calls/${callId}/end`, {
            method: 'POST',
            body: { reason },
        });
    },

    async timeoutCall(callId) {
        return apiRequest(`/calls/${callId}/timeout`, { method: 'POST' });
    },

    async sendSignal(callId, eventType, payload = {}, eventId) {
        return apiRequest(`/calls/${callId}/signal`, {
            method: 'POST',
            body: { eventType, payload, eventId },
        });
    },

    sendKeepaliveEnd(callId, reason = 'disconnected') {
        if (!isApiConfigured || !callId || typeof fetch !== 'function') return;
        supabase.auth.getSession().then(({ data: { session } }) => {
            const token = session?.access_token;
            if (!token) return;
            try {
                fetch(`${API_BASE_URL}/calls/${callId}/end`, {
                    method: 'POST',
                    keepalive: true,
                    headers: {
                        'Content-Type': 'application/json',
                        Authorization: `Bearer ${token}`,
                    },
                    body: JSON.stringify({ reason }),
                }).catch(() => {});
            } catch {
                // ignore unload errors
            }
        }).catch(() => {});
    },
};

export function createCallWebSocket({ onMessage, onOpen, onClose } = {}) {
    const wsBase = buildWsBaseUrl();
    if (!wsBase || typeof WebSocket === 'undefined') {
        return { send: () => false, close: () => {}, isOpen: () => false };
    }

    let ws = null;
    let closed = false;
    let retryDelay = 1000;
    let reconnectTimer = null;
    let pingTimer = null;

    const clearTimers = () => {
        if (reconnectTimer) {
            clearTimeout(reconnectTimer);
            reconnectTimer = null;
        }
        if (pingTimer) {
            clearInterval(pingTimer);
            pingTimer = null;
        }
    };

    const connect = async () => {
        if (closed) return;
        try {
            const { data: { session } } = await supabase.auth.getSession();
            const token = session?.access_token;
            if (!token || closed) return;

            const socket = new WebSocket(`${wsBase}?token=${encodeURIComponent(token)}`);
            ws = socket;

            socket.onopen = () => {
                retryDelay = 1000;
                onOpen?.();
                if (pingTimer) clearInterval(pingTimer);
                pingTimer = setInterval(() => {
                    if (socket.readyState === WebSocket.OPEN) {
                        try {
                            socket.send(JSON.stringify({ type: 'PING' }));
                        } catch {
                            // ignore
                        }
                    }
                }, 25_000);
            };

            socket.onmessage = (evt) => {
                try {
                    const parsed = JSON.parse(String(evt.data || '{}'));
                    onMessage?.(parsed);
                } catch {
                    // ignore malformed frames
                }
            };

            socket.onclose = () => {
                if (pingTimer) {
                    clearInterval(pingTimer);
                    pingTimer = null;
                }
                onClose?.();
                if (!closed) {
                    const wait = retryDelay;
                    retryDelay = Math.min(retryDelay * 1.8, 15_000);
                    reconnectTimer = setTimeout(connect, wait);
                }
            };

            socket.onerror = () => {
                try {
                    socket.close();
                } catch {
                    // ignore
                }
            };
        } catch {
            if (!closed) {
                reconnectTimer = setTimeout(connect, retryDelay);
            }
        }
    };

    void connect();

    return {
        send(frame) {
            if (ws && ws.readyState === WebSocket.OPEN) {
                try {
                    ws.send(JSON.stringify(frame));
                    return true;
                } catch {
                    return false;
                }
            }
            return false;
        },
        isOpen() {
            return Boolean(ws && ws.readyState === WebSocket.OPEN);
        },
        close() {
            closed = true;
            clearTimers();
            if (ws) {
                try {
                    ws.close(1000, 'Client cleanup');
                } catch {
                    // ignore
                }
                ws = null;
            }
        },
    };
}

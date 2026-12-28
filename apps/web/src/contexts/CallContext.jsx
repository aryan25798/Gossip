import React, { createContext, useContext, useState, useEffect, useRef, useCallback, useMemo } from 'react';
import toast from 'react-hot-toast';
import { v4 as uuidv4 } from 'uuid';
import { isTerminalCallState, normalizeLegacyCallStatus } from '@gossip/shared';
import { useAuth } from './AuthContext';
import { supabase } from '../supabase';
import { soundService } from '../services/SoundService';
import { notificationService } from '../services/notificationService';
import { callApi, createCallWebSocket } from '../services/callApiService';
import CallOverlay from '../components/CallOverlay';
import {
    getIceServers,
    fetchMeteredCredentials,
    getMediaConstraints,
    buildVideoConstraints,
    applySenderQualityParameters,
    VIDEO_QUALITY_PRESETS,
} from '../utils/webrtcConfig';

const CallContext = createContext(null);
const RING_TIMEOUT_MS = 40_000;
const ICE_RECOVERY_TIMEOUT_MS = 15_000;

export function useCall() {
    const context = useContext(CallContext);
    if (!context) {
        throw new Error('useCall must be used within a CallProvider');
    }
    return context;
}

function buildCallUser(session, myUid) {
    const amCaller = session.callerId === myUid;
    return amCaller
        ? {
              id: session.receiverId,
              uid: session.receiverId,
              displayName: session.receiverName || 'User',
              photoURL: session.receiverPhoto || null,
          }
        : {
              id: session.callerId,
              uid: session.callerId,
              displayName: session.callerName || 'User',
              photoURL: session.callerPhoto || null,
          };
}

function formatTerminalNotice(status, endReason, isCaller) {
    const s = String(status || '').toUpperCase();
    const r = String(endReason || '').toLowerCase();
    if (s === 'BUSY' || r === 'receiver_busy') return 'User is on another call';
    if (s === 'REJECTED' || r === 'receiver_rejected') return isCaller ? 'Call declined' : 'Call rejected';
    if (s === 'CANCELLED' || r === 'caller_cancelled') return isCaller ? 'Call cancelled' : 'Caller cancelled the call';
    if (s === 'MISSED' || r === 'timeout') return isCaller ? 'No answer' : 'Missed call';
    if (s === 'FAILED' || r === 'ice_failed' || r === 'network_failed') return 'Call connection failed';
    if (r === 'disconnected') return 'Call disconnected';
    return 'Call ended';
}

export function CallProvider({ children }) {
    const { currentUser } = useAuth();
    const currentUserId = currentUser?.id || currentUser?.uid || null;
    const currentUserName = currentUser?.displayName || currentUser?.email?.split('@')[0] || 'User';
    const currentUserPhoto = currentUser?.avatar_url || currentUser?.photoURL || null;

    // Pre-fetch dynamic TURN credentials once authenticated
    useEffect(() => {
        if (!currentUserId) return;
        void fetchMeteredCredentials();
    }, [currentUserId]);

    // Authoritative call state
    const [callState, setCallState] = useState(null);
    const [isMuted, setIsMuted] = useState(false);
    const [isVideoEnabled, setIsVideoEnabled] = useState(true);
    const [facingMode, setFacingMode] = useState('user');
    const [videoQuality, setVideoQuality] = useState('auto');
    const [actualVideoStats, setActualVideoStats] = useState(null);
    const [callNotice, setCallNotice] = useState(null);
    const [canSwitchCamera, setCanSwitchCamera] = useState(true);
    const [isSwitchingCamera, setIsSwitchingCamera] = useState(false);
    const [isSpeakerOn, setIsSpeakerOn] = useState(true);
    const [isScreenSharing, setIsScreenSharing] = useState(false);
    const [isMinimized, setIsMinimized] = useState(false);
    const [availableDevices, setAvailableDevices] = useState({ audioInputs: [], videoInputs: [], audioOutputs: [] });
    const [selectedDevices, setSelectedDevices] = useState({ audioInputId: '', videoInputId: '', audioOutputId: '' });

    // Refs
    const callStateRef = useRef(null);
    const pcRef = useRef(null);
    const localStreamRef = useRef(null);
    const remoteStreamRef = useRef(null);
    const localVideoRef = useRef(null);
    const remoteVideoRef = useRef(null);
    const remoteAudioRef = useRef(null);
    const cameraTrackBackupRef = useRef(null);
    const wakeLockRef = useRef(null);
    const wsRef = useRef(null);
    const bcRef = useRef(null);
    const outboundChannelsRef = useRef(new Map());
    const subscribedOutboundRef = useRef(new Set());
    const queuedBroadcastsRef = useRef(new Map());
    const seenEventIdsRef = useRef(new Set());
    const bufferedCandidatesRef = useRef([]);
    const ringingTimeoutRef = useRef(null);
    const iceRecoveryTimerRef = useRef(null);
    const statsIntervalRef = useRef(null);
    const noticeTimerRef = useRef(null);
    const lastStatsSnapshotRef = useRef({ packetsLost: 0, packetsReceived: 0 });
    const videoQualityRef = useRef('auto');
    const isCleaningRef = useRef(false);
    const isCreatingOfferRef = useRef(false);
    const deepLinkHandledRef = useRef(null);

    useEffect(() => {
        callStateRef.current = callState;
    }, [callState]);

    const rememberEventId = useCallback((eventId) => {
        if (!eventId) return true;
        if (seenEventIdsRef.current.has(eventId)) return false;
        if (seenEventIdsRef.current.size > 1000) {
            const iter = seenEventIdsRef.current.values();
            for (let i = 0; i < 200; i++) {
                const v = iter.next().value;
                if (v) seenEventIdsRef.current.delete(v);
            }
        }
        seenEventIdsRef.current.add(eventId);
        return true;
    }, []);

    const showCallNotice = useCallback((message) => {
        setCallNotice(message);
        if (noticeTimerRef.current) clearTimeout(noticeTimerRef.current);
        noticeTimerRef.current = setTimeout(() => setCallNotice(null), 4500);
    }, []);

    const refreshDevices = useCallback(async () => {
        if (typeof navigator === 'undefined' || !navigator.mediaDevices?.enumerateDevices) return;
        try {
            const devices = await navigator.mediaDevices.enumerateDevices();
            setAvailableDevices({
                audioInputs: devices.filter((d) => d.kind === 'audioinput'),
                videoInputs: devices.filter((d) => d.kind === 'videoinput'),
                audioOutputs: devices.filter((d) => d.kind === 'audiooutput'),
            });
        } catch {
            // ignore
        }
    }, []);

    useEffect(() => {
        if (typeof navigator === 'undefined' || !navigator.mediaDevices) return;
        const onDeviceChange = () => {
            void refreshDevices();
        };
        navigator.mediaDevices.addEventListener?.('devicechange', onDeviceChange);
        return () => {
            navigator.mediaDevices.removeEventListener?.('devicechange', onDeviceChange);
        };
    }, [refreshDevices]);

    const releaseWakeLock = useCallback(async () => {
        const lock = wakeLockRef.current;
        wakeLockRef.current = null;
        if (lock) {
            try {
                await lock.release();
            } catch {
                // ignore
            }
        }
    }, []);

    const requestWakeLock = useCallback(async () => {
        if (typeof navigator === 'undefined' || !('wakeLock' in navigator)) return;
        try {
            if (!wakeLockRef.current) {
                wakeLockRef.current = await navigator.wakeLock.request('screen');
                wakeLockRef.current?.addEventListener?.('release', () => {
                    wakeLockRef.current = null;
                });
            }
        } catch {
            // Unsupported or denied
        }
    }, []);

    const syncLocalTrackStats = useCallback((stream) => {
        const videoTrack = stream?.getVideoTracks?.()[0];
        if (!videoTrack || typeof videoTrack.getSettings !== 'function') {
            setActualVideoStats(null);
            return null;
        }
        const s = videoTrack.getSettings();
        const stats = {
            width: s.width || null,
            height: s.height || null,
            frameRate: s.frameRate ? Math.round(s.frameRate) : null,
            deviceId: s.deviceId || null,
            facingMode: s.facingMode || null,
        };
        setActualVideoStats(stats);
        return stats;
    }, []);

    const postCrossTab = useCallback((msg) => {
        try {
            bcRef.current?.postMessage(msg);
        } catch {
            // ignore
        }
    }, []);

    const sendFallbackBroadcast = useCallback((targetUserId, eventName, payload) => {
        if (!targetUserId) return;
        const channelName = `calls_${targetUserId}`;
        let chan = outboundChannelsRef.current.get(channelName);
        const msg = { type: 'broadcast', event: eventName, payload };

        if (!chan) {
            chan = supabase.channel(channelName);
            outboundChannelsRef.current.set(channelName, chan);
            queuedBroadcastsRef.current.set(channelName, [msg]);
            chan.subscribe((status) => {
                if (status === 'SUBSCRIBED') {
                    subscribedOutboundRef.current.add(channelName);
                    const queue = queuedBroadcastsRef.current.get(channelName) || [];
                    while (queue.length > 0) {
                        const next = queue.shift();
                        chan.send(next).catch(() => {});
                    }
                }
            });
            return;
        }

        if (chan.state === 'joined' || subscribedOutboundRef.current.has(channelName)) {
            chan.send(msg).catch(() => {});
        } else {
            const q = queuedBroadcastsRef.current.get(channelName) || [];
            q.push(msg);
            queuedBroadcastsRef.current.set(channelName, q);
        }
    }, []);

    const cleanupOutboundChannels = useCallback(() => {
        for (const chan of outboundChannelsRef.current.values()) {
            try {
                supabase.removeChannel(chan);
            } catch {
                // ignore
            }
        }
        outboundChannelsRef.current.clear();
        subscribedOutboundRef.current.clear();
        queuedBroadcastsRef.current.clear();
    }, []);

    const sendCallSignal = useCallback(
        async (callId, targetUserId, eventType, payload = {}) => {
            const eventId = `evt_${uuidv4()}`;
            rememberEventId(eventId);

            if (callApi.isConfigured) {
                const wsSent = wsRef.current?.send({
                    type: 'CALL_SIGNAL',
                    eventId,
                    callId,
                    eventType,
                    payload,
                });
                if (!wsSent) {
                    try {
                        await callApi.sendSignal(callId, eventType, payload, eventId);
                    } catch {
                        // Fall through to Supabase Realtime broadcast backup
                        sendFallbackBroadcast(targetUserId, 'call_signal', {
                            eventId,
                            callId,
                            senderId: currentUserId,
                            eventType,
                            payload,
                        });
                    }
                }
                return;
            }

            sendFallbackBroadcast(targetUserId, 'call_signal', {
                eventId,
                callId,
                senderId: currentUserId,
                eventType,
                payload,
            });
        },
        [currentUserId, rememberEventId, sendFallbackBroadcast]
    );

    const cleanupResources = useCallback(() => {
        if (ringingTimeoutRef.current) {
            clearTimeout(ringingTimeoutRef.current);
            ringingTimeoutRef.current = null;
        }
        if (iceRecoveryTimerRef.current) {
            clearTimeout(iceRecoveryTimerRef.current);
            iceRecoveryTimerRef.current = null;
        }
        if (statsIntervalRef.current) {
            clearInterval(statsIntervalRef.current);
            statsIntervalRef.current = null;
        }
        if (noticeTimerRef.current) {
            clearTimeout(noticeTimerRef.current);
            noticeTimerRef.current = null;
        }

        soundService.stop();
        void releaseWakeLock();

        if (cameraTrackBackupRef.current) {
            try {
                cameraTrackBackupRef.current.stop();
            } catch {
                // ignore
            }
            cameraTrackBackupRef.current = null;
        }

        if (localStreamRef.current) {
            localStreamRef.current.getTracks().forEach((track) => {
                try {
                    track.stop();
                } catch {
                    // ignore
                }
            });
            localStreamRef.current = null;
        }

        if (remoteStreamRef.current) {
            remoteStreamRef.current.getTracks().forEach((track) => {
                try {
                    track.stop();
                } catch {
                    // ignore
                }
            });
            remoteStreamRef.current = null;
        }

        if (localVideoRef.current) localVideoRef.current.srcObject = null;
        if (remoteVideoRef.current) remoteVideoRef.current.srcObject = null;
        if (remoteAudioRef.current) remoteAudioRef.current.srcObject = null;

        if (pcRef.current) {
            pcRef.current.onicecandidate = null;
            pcRef.current.ontrack = null;
            pcRef.current.onconnectionstatechange = null;
            pcRef.current.oniceconnectionstatechange = null;
            pcRef.current.onnegotiationneeded = null;
            try {
                pcRef.current.close();
            } catch {
                // ignore
            }
            pcRef.current = null;
        }

        if (typeof document !== 'undefined' && document.pictureInPictureElement) {
            document.exitPictureInPicture?.().catch(() => {});
        }

        bufferedCandidatesRef.current = [];
        lastStatsSnapshotRef.current = { packetsLost: 0, packetsReceived: 0 };
        isCreatingOfferRef.current = false;
        cleanupOutboundChannels();

        setIsMuted(false);
        setIsVideoEnabled(true);
        setFacingMode('user');
        setVideoQuality('auto');
        videoQualityRef.current = 'auto';
        setActualVideoStats(null);
        setCallNotice(null);
        setCanSwitchCamera(true);
        setIsSwitchingCamera(false);
        setIsSpeakerOn(true);
        setIsScreenSharing(false);
        setIsMinimized(false);
    }, [releaseWakeLock, cleanupOutboundChannels]);

    const dismissCallToIdle = useCallback(
        (reasonText = null, { notifyCrossTab = true, callId = null } = {}) => {
            if (isCleaningRef.current) return;
            isCleaningRef.current = true;
            const prevCallId = callId || callStateRef.current?.id || null;
            cleanupResources();
            setCallState(null);
            if (reasonText) {
                toast(reasonText, { id: prevCallId ? `call-end-${prevCallId}` : undefined });
            }
            if (notifyCrossTab && prevCallId) {
                postCrossTab({ type: 'CALL_DISMISSED', callId: prevCallId });
            }
            setTimeout(() => {
                isCleaningRef.current = false;
            }, 200);
        },
        [cleanupResources, postCrossTab]
    );

    const handleRemoteTermination = useCallback(
        (incomingCallId, status, endReason) => {
            const active = callStateRef.current;
            if (!active) return;
            // Strict callId match so stale events from previous calls never kill a newer active call
            if (incomingCallId && active.id !== incomingCallId && active.dbId !== incomingCallId) return;
            const msg = formatTerminalNotice(status, endReason, active.isCaller);
            soundService.play('end');
            dismissCallToIdle(msg, { notifyCrossTab: true, callId: active.id });
        },
        [dismissCallToIdle]
    );

    const startStatsPolling = useCallback(() => {
        if (statsIntervalRef.current) clearInterval(statsIntervalRef.current);

        statsIntervalRef.current = setInterval(async () => {
            const pc = pcRef.current;
            if (!pc) return;
            if (pc.connectionState !== 'connected' && pc.iceConnectionState !== 'connected' && pc.iceConnectionState !== 'completed') {
                return;
            }

            try {
                const stats = await pc.getStats();
                let candidatePairType = 'direct';
                let currentRtt = 0;
                let jitterMs = 0;
                let packetsLost = 0;
                let packetsReceived = 0;

                stats.forEach((report) => {
                    if (report.type === 'candidate-pair' && report.state === 'succeeded') {
                        currentRtt = report.currentRoundTripTime ? Math.round(report.currentRoundTripTime * 1000) : 0;
                        const remoteCandidate = stats.get(report.remoteCandidateId);
                        const localCandidate = stats.get(report.localCandidateId);
                        if (localCandidate?.candidateType === 'relay' || remoteCandidate?.candidateType === 'relay') {
                            candidatePairType = 'relay';
                        }
                    } else if (report.type === 'inbound-rtp' && report.kind === 'audio') {
                        jitterMs = report.jitter ? Math.round(report.jitter * 1000) : 0;
                        packetsLost += Number(report.packetsLost || 0);
                        packetsReceived += Number(report.packetsReceived || 0);
                    }
                });

                const prev = lastStatsSnapshotRef.current;
                const dLost = Math.max(0, packetsLost - prev.packetsLost);
                const dRecv = Math.max(0, packetsReceived - prev.packetsReceived);
                const lossPct = dLost + dRecv > 0 ? Math.round((dLost / (dLost + dRecv)) * 100) : 0;
                lastStatsSnapshotRef.current = { packetsLost, packetsReceived };

                const quality =
                    currentRtt > 400 || lossPct > 10
                        ? 'poor'
                        : currentRtt > 180 || lossPct > 3
                            ? 'fair'
                            : 'good';

                syncLocalTrackStats(localStreamRef.current);

                if (videoQualityRef.current === 'auto') {
                    const videoSender = pc.getSenders().find((s) => s.track && s.track.kind === 'video');
                    if (videoSender) {
                        void applySenderQualityParameters(videoSender, 'auto', quality);
                    }
                }

                setCallState((prevState) => {
                    if (!prevState) return prevState;
                    return {
                        ...prevState,
                        networkQuality: quality,
                        candidateType: candidatePairType,
                        rtt: currentRtt,
                        jitterMs,
                        packetLoss: lossPct,
                    };
                });
            } catch {
                // Ignore stats errors during teardown/renegotiation
            }
        }, 2000);
    }, [syncLocalTrackStats]);

    const markPeerConnected = useCallback(
        (callId) => {
            if (iceRecoveryTimerRef.current) {
                clearTimeout(iceRecoveryTimerRef.current);
                iceRecoveryTimerRef.current = null;
            }
            soundService.stop();
            if (ringingTimeoutRef.current) {
                clearTimeout(ringingTimeoutRef.current);
                ringingTimeoutRef.current = null;
            }
            const active = callStateRef.current;
            if (!active || active.id !== callId) return;

            const alreadyConnected = active.status === 'CONNECTED';
            const startedAt = active.startTime || Date.now();
            setCallState((prev) => {
                if (!prev || prev.id !== callId) return prev;
                return {
                    ...prev,
                    status: 'CONNECTED',
                    connectionState: 'connected',
                    startTime: prev.startTime || startedAt,
                };
            });
            startStatsPolling();

            if (!alreadyConnected && callApi.isConfigured) {
                void callApi.markConnected(callId).catch(() => {});
            }
        },
        [startStatsPolling]
    );

    const endCall = useCallback(
        async (reason = 'normal') => {
            const active = callStateRef.current;
            if (!active) return;

            const callId = active.id;
            const targetId = active.otherUser?.id || active.otherUser?.uid;
            const isPreAccept = active.status === 'INITIATING' || active.status === 'RINGING' || active.status === 'INCOMING';
            const duration = active.startTime ? Math.max(1, Math.round((Date.now() - active.startTime) / 1000)) : 0;

            soundService.play('end');
            // Immediately dismiss local UI so user never feels stuck
            dismissCallToIdle(null, { notifyCrossTab: true, callId });

            if (callApi.isConfigured) {
                try {
                    if (isPreAccept && active.isCaller) {
                        await callApi.cancelCall(callId);
                    } else {
                        await callApi.endCall(callId, reason);
                    }
                } catch {
                    // Best-effort fallback update
                    if (targetId) {
                        sendFallbackBroadcast(targetId, 'call_signal', {
                            eventId: `evt_${uuidv4()}`,
                            callId,
                            senderId: currentUserId,
                            eventType: isPreAccept && active.isCaller ? 'CALL_CANCEL' : 'CALL_END',
                            payload: { reason },
                        });
                    }
                }
                return;
            }

            if (targetId) {
                sendFallbackBroadcast(targetId, 'call_signal', {
                    eventId: `evt_${uuidv4()}`,
                    callId,
                    senderId: currentUserId,
                    eventType: isPreAccept && active.isCaller ? 'CALL_CANCEL' : 'CALL_END',
                    payload: { reason },
                });
            }
            if (active.dbId || callId) {
                try {
                    await supabase
                        .from('calls')
                        .update({
                            status: isPreAccept ? (active.isCaller ? 'cancelled' : 'rejected') : 'ended',
                            duration,
                        })
                        .eq('id', active.dbId || callId);
                } catch {
                    // ignore
                }
            }
        },
        [currentUserId, dismissCallToIdle, sendFallbackBroadcast]
    );

    const createPeerConnection = useCallback(
        (targetUserId, callId) => {
            if (pcRef.current) {
                try {
                    pcRef.current.close();
                } catch {
                    // ignore
                }
                pcRef.current = null;
            }

            const iceServers = getIceServers();
            const pc = new RTCPeerConnection({
                iceServers,
                iceTransportPolicy: 'all',
                bundlePolicy: 'max-bundle',
                rtcpMuxPolicy: 'require',
            });

            pc.onicecandidate = (event) => {
                if (!event.candidate) return;
                const cand = event.candidate.toJSON ? event.candidate.toJSON() : event.candidate;
                void sendCallSignal(callId, targetUserId, 'ICE_CANDIDATE', { candidate: cand });
            };

            pc.ontrack = (event) => {
                if (!remoteStreamRef.current) {
                    remoteStreamRef.current = new MediaStream();
                }
                const existingIds = new Set(remoteStreamRef.current.getTracks().map((t) => t.id));
                if (!existingIds.has(event.track.id)) {
                    remoteStreamRef.current.addTrack(event.track);
                }

                if (remoteVideoRef.current && remoteVideoRef.current.srcObject !== remoteStreamRef.current) {
                    remoteVideoRef.current.srcObject = remoteStreamRef.current;
                    remoteVideoRef.current.play().catch(() => {});
                }
                if (remoteAudioRef.current && remoteAudioRef.current.srcObject !== remoteStreamRef.current) {
                    remoteAudioRef.current.srcObject = remoteStreamRef.current;
                    remoteAudioRef.current.play().catch(() => {});
                }

                setCallState((prev) =>
                    prev && prev.id === callId ? { ...prev, activeRemoteStream: remoteStreamRef.current } : prev
                );
            };

            const handleDisconnectOrFailure = (state) => {
                const active = callStateRef.current;
                if (!active || active.id !== callId) return;

                setCallState((prev) =>
                    prev && prev.id === callId
                        ? { ...prev, status: 'RECONNECTING', connectionState: state }
                        : prev
                );
                if (callApi.isConfigured) {
                    void callApi.updateConnectionState(callId, 'reconnecting').catch(() => {});
                }

                if (active.isCaller && !isCreatingOfferRef.current && state === 'failed') {
                    isCreatingOfferRef.current = true;
                    pc.createOffer({ iceRestart: true })
                        .then((offer) => pc.setLocalDescription(offer))
                        .then(() =>
                            sendCallSignal(callId, targetUserId, 'ICE_RESTART', {
                                offerSdp: pc.localDescription,
                            })
                        )
                        .catch(() => {})
                        .finally(() => {
                            isCreatingOfferRef.current = false;
                        });
                }

                if (!iceRecoveryTimerRef.current) {
                    iceRecoveryTimerRef.current = setTimeout(() => {
                        iceRecoveryTimerRef.current = null;
                        const curr = callStateRef.current;
                        if (curr && curr.id === callId && curr.status === 'RECONNECTING') {
                            void endCall('ice_failed');
                        }
                    }, ICE_RECOVERY_TIMEOUT_MS);
                }
            };

            pc.onconnectionstatechange = () => {
                const state = pc.connectionState;
                if (state === 'connected') {
                    markPeerConnected(callId);
                } else if (state === 'disconnected' || state === 'failed') {
                    handleDisconnectOrFailure(state);
                } else if (state === 'closed') {
                    const curr = callStateRef.current;
                    if (curr && curr.id === callId) {
                        dismissCallToIdle('Call ended', { callId });
                    }
                }
            };

            pc.oniceconnectionstatechange = () => {
                const iceState = pc.iceConnectionState;
                if (iceState === 'connected' || iceState === 'completed') {
                    markPeerConnected(callId);
                } else if (iceState === 'disconnected' || iceState === 'failed') {
                    handleDisconnectOrFailure(iceState);
                }
            };

            pcRef.current = pc;
            return pc;
        },
        [sendCallSignal, markPeerConnected, endCall, dismissCallToIdle]
    );

    const flushBufferedCandidates = useCallback(async (pc) => {
        if (!pc || !pc.remoteDescription?.type) return;
        while (bufferedCandidatesRef.current.length > 0) {
            const candidate = bufferedCandidatesRef.current.shift();
            try {
                await pc.addIceCandidate(new RTCIceCandidate(candidate));
            } catch {
                // ignore malformed/duplicate candidate
            }
        }
    }, []);

    const beginCallerOffer = useCallback(
        async (callId, targetUserId, callType) => {
            if (isCreatingOfferRef.current) return;
            isCreatingOfferRef.current = true;
            try {
                await fetchMeteredCredentials();
                const stream = localStreamRef.current;
                if (!stream) return;

                const pc = createPeerConnection(targetUserId, callId);
                stream.getTracks().forEach((track) => pc.addTrack(track, stream));

                const offer = await pc.createOffer({
                    offerToReceiveAudio: true,
                    offerToReceiveVideo: callType === 'video',
                });
                await pc.setLocalDescription(offer);
                await sendCallSignal(callId, targetUserId, 'OFFER', {
                    offerSdp: pc.localDescription,
                });
            } catch (err) {
                console.error('[Call] Offer creation failed:', err);
                void endCall('network_failed');
            } finally {
                isCreatingOfferRef.current = false;
            }
        },
        [createPeerConnection, sendCallSignal, endCall]
    );

    const startCall = useCallback(
        async (user, type = 'video') => {
            if (!currentUserId) return;
            if (callStateRef.current) {
                toast('You are already in a call');
                return;
            }

            const targetId = user?.id || user?.uid;
            if (!targetId) {
                toast.error('Cannot initiate call: missing participant ID.');
                return;
            }

            const requestedType = type === 'audio' ? 'voice' : type;
            const clientCallId = `c_${uuidv4()}`;

            // Optimistically show outgoing UI immediately
            setCallState({
                id: clientCallId,
                dbId: null,
                otherUser: {
                    id: targetId,
                    uid: targetId,
                    displayName: user.displayName || user.name || 'User',
                    photoURL: user.avatar_url || user.photoURL || null,
                },
                isCaller: true,
                isIncoming: false,
                type: requestedType,
                status: 'INITIATING',
                activeLocalStream: null,
                activeRemoteStream: null,
                connectionState: 'new',
                networkQuality: 'good',
                startTime: null,
                endReason: null,
            });
            void requestWakeLock();

            // Pre-fetch TURN credentials & acquire local media in parallel
            let localStream = null;
            let effectiveType = requestedType;
            try {
                const [, media] = await Promise.all([
                    fetchMeteredCredentials(),
                    navigator.mediaDevices.getUserMedia(
                        getMediaConstraints(requestedType, { quality: videoQualityRef.current, facingMode: 'user' })
                    ),
                ]);
                localStream = media;
            } catch {
                if (requestedType === 'video') {
                    try {
                        localStream = await navigator.mediaDevices.getUserMedia(getMediaConstraints('voice'));
                        effectiveType = 'voice';
                        toast('Camera unavailable — continuing as voice call');
                    } catch {
                        dismissCallToIdle('Microphone access was denied or unavailable.');
                        return;
                    }
                } else {
                    dismissCallToIdle('Microphone access was denied or unavailable.');
                    return;
                }
            }

            localStreamRef.current = localStream;
            syncLocalTrackStats(localStream);
            void refreshDevices();

            setCallState((prev) =>
                prev && prev.id === clientCallId
                    ? { ...prev, type: effectiveType, activeLocalStream: localStream }
                    : prev
            );

            // Authoritative backend call creation
            if (callApi.isConfigured) {
                try {
                    const res = await callApi.initiateCall({
                        receiverId: targetId,
                        type: effectiveType,
                        clientCallId,
                    });
                    const session = res?.call;
                    if (!session) throw new Error('Invalid call session response');

                    if (res.busy || session.status === 'BUSY') {
                        soundService.play('end');
                        dismissCallToIdle('User is currently on another call');
                        return;
                    }

                    // Simultaneous call glare resolved by server — proceed directly to CONNECTING
                    if (res.glareResolved || session.status === 'CONNECTING') {
                        setCallState((prev) => ({
                            ...prev,
                            id: session.id,
                            dbId: session.id,
                            status: 'CONNECTING',
                            connectionState: 'connecting',
                            isCaller: session.callerId === currentUserId,
                            otherUser: buildCallUser(session, currentUserId),
                            activeLocalStream: localStream,
                        }));
                        if (session.callerId === currentUserId) {
                            void beginCallerOffer(session.id, targetId, session.type);
                        }
                        return;
                    }

                    setCallState((prev) =>
                        prev && prev.id === clientCallId
                            ? {
                                  ...prev,
                                  id: session.id,
                                  dbId: session.id,
                                  status: 'RINGING',
                                  otherUser: buildCallUser(session, currentUserId),
                              }
                            : prev
                    );

                    soundService.play('dialing', true);

                    ringingTimeoutRef.current = setTimeout(() => {
                        const curr = callStateRef.current;
                        if (curr && curr.id === session.id && (curr.status === 'INITIATING' || curr.status === 'RINGING')) {
                            void callApi.timeoutCall(session.id).catch(() => {});
                            soundService.play('end');
                            dismissCallToIdle('No answer', { callId: session.id });
                        }
                    }, RING_TIMEOUT_MS);
                    return;
                } catch (err) {
                    const msg = err?.message || 'Unable to place call';
                    dismissCallToIdle(msg);
                    return;
                }
            }

            // Fallback mode when backend API URL is not configured
            let dbId = null;
            try {
                const { data: callRow } = await supabase
                    .from('calls')
                    .insert({
                        caller_id: currentUserId,
                        receiver_id: targetId,
                        caller_name: currentUserName,
                        receiver_name: user.displayName || user.name || 'User',
                        caller_photo: currentUserPhoto,
                        receiver_photo: user.avatar_url || user.photoURL || null,
                        type: effectiveType,
                        status: 'ringing',
                        duration: 0,
                    })
                    .select('id')
                    .single();
                dbId = callRow?.id || null;
            } catch {
                // continue
            }

            const callId = dbId || clientCallId;
            setCallState((prev) =>
                prev && prev.id === clientCallId ? { ...prev, id: callId, dbId, status: 'RINGING' } : prev
            );
            soundService.play('dialing', true);

            sendFallbackBroadcast(targetId, 'call_signal', {
                eventId: `evt_${uuidv4()}`,
                callId,
                senderId: currentUserId,
                eventType: 'CALL_INITIATE',
                payload: {
                    callId,
                    dbId,
                    callerId: currentUserId,
                    callerName: currentUserName,
                    callerPhoto: currentUserPhoto,
                    type: effectiveType,
                },
            });

            void notificationService.dispatchNotification({
                targetUserId: targetId,
                title: `Incoming ${effectiveType === 'video' ? 'video' : 'voice'} call`,
                body: `${currentUserName} is calling you`,
                type: 'incoming_call',
                data: {
                    url: `/?incomingCall=${callId}`,
                    callId,
                    callType: effectiveType,
                    dedupeKey: `incoming_call:${callId}`,
                },
            });

            ringingTimeoutRef.current = setTimeout(() => {
                const curr = callStateRef.current;
                if (curr && curr.id === callId && (curr.status === 'INITIATING' || curr.status === 'RINGING')) {
                    if (dbId) {
                        supabase.from('calls').update({ status: 'missed', duration: 0 }).eq('id', dbId).then(() => {}, () => {});
                    }
                    sendFallbackBroadcast(targetId, 'call_signal', {
                        eventId: `evt_${uuidv4()}`,
                        callId,
                        senderId: currentUserId,
                        eventType: 'CALL_TIMEOUT',
                        payload: { reason: 'timeout' },
                    });
                    dismissCallToIdle('No answer', { callId });
                }
            }, RING_TIMEOUT_MS);
        },
        [
            currentUserId,
            currentUserName,
            currentUserPhoto,
            requestWakeLock,
            syncLocalTrackStats,
            refreshDevices,
            dismissCallToIdle,
            beginCallerOffer,
            sendFallbackBroadcast,
        ]
    );

    const rejectCall = useCallback(
        async (reason = 'receiver_rejected') => {
            const active = callStateRef.current;
            if (!active) return;

            const callId = active.id;
            const targetId = active.otherUser?.id || active.otherUser?.uid;
            soundService.play('end');
            dismissCallToIdle(null, { notifyCrossTab: true, callId });

            if (callApi.isConfigured) {
                try {
                    await callApi.rejectCall(callId, reason);
                } catch {
                    // already ended or network error
                }
                return;
            }

            if (targetId) {
                sendFallbackBroadcast(targetId, 'call_signal', {
                    eventId: `evt_${uuidv4()}`,
                    callId,
                    senderId: currentUserId,
                    eventType: 'CALL_REJECT',
                    payload: { reason },
                });
            }
            if (active.dbId || callId) {
                supabase
                    .from('calls')
                    .update({ status: 'rejected', duration: 0 })
                    .eq('id', active.dbId || callId)
                    .then(() => {}, () => {});
            }
        },
        [currentUserId, dismissCallToIdle, sendFallbackBroadcast]
    );

    const acceptCall = useCallback(async () => {
        const active = callStateRef.current;
        if (!active || !active.isIncoming || active.status === 'ACCEPTING' || active.status === 'CONNECTING' || active.status === 'CONNECTED') {
            return;
        }

        const callId = active.id;
        const targetId = active.otherUser?.id || active.otherUser?.uid;
        const callType = active.type;

        soundService.stop();
        if (ringingTimeoutRef.current) {
            clearTimeout(ringingTimeoutRef.current);
            ringingTimeoutRef.current = null;
        }

        setCallState((prev) => (prev && prev.id === callId ? { ...prev, status: 'ACCEPTING' } : prev));
        void requestWakeLock();

        // 1. Pre-fetch TURN and capture local media in parallel
        let localStream = null;
        try {
            const [, media] = await Promise.all([
                fetchMeteredCredentials(),
                navigator.mediaDevices.getUserMedia(
                    getMediaConstraints(callType, { quality: videoQualityRef.current, facingMode: 'user' })
                ),
            ]);
            localStream = media;
        } catch {
            if (callType === 'video') {
                try {
                    localStream = await navigator.mediaDevices.getUserMedia(getMediaConstraints('voice'));
                    toast('Camera unavailable — answering with audio only');
                } catch {
                    toast.error('Could not access microphone or camera.');
                    await rejectCall('permission_denied');
                    return;
                }
            } else {
                toast.error('Could not access microphone.');
                await rejectCall('permission_denied');
                return;
            }
        }

        localStreamRef.current = localStream;
        syncLocalTrackStats(localStream);
        void refreshDevices();

        // 2. Authoritative accept on backend (prevents answering a cancelled/expired call)
        if (callApi.isConfigured) {
            try {
                await callApi.acceptCall(callId);
            } catch (err) {
                dismissCallToIdle(err?.message || 'Call is no longer available', { callId });
                return;
            }
        } else if (targetId) {
            sendFallbackBroadcast(targetId, 'call_signal', {
                eventId: `evt_${uuidv4()}`,
                callId,
                senderId: currentUserId,
                eventType: 'CALL_ACCEPT',
                payload: { acceptedAt: new Date().toISOString() },
            });
        }

        const curr = callStateRef.current;
        if (!curr || curr.id !== callId) {
            localStream.getTracks().forEach((t) => t.stop());
            return;
        }

        // Prepare peer connection so incoming OFFER from caller is handled immediately
        const pc = createPeerConnection(targetId, callId);
        localStream.getTracks().forEach((track) => pc.addTrack(track, localStream));

        setCallState((prev) =>
            prev && prev.id === callId
                ? {
                      ...prev,
                      status: 'CONNECTING',
                      connectionState: 'connecting',
                      activeLocalStream: localStream,
                  }
                : prev
        );
        postCrossTab({ type: 'CALL_ACCEPTED', callId });
    }, [
        currentUserId,
        requestWakeLock,
        syncLocalTrackStats,
        refreshDevices,
        rejectCall,
        dismissCallToIdle,
        createPeerConnection,
        sendFallbackBroadcast,
        postCrossTab,
    ]);

    const handleInboundSignal = useCallback(
        async (envelope) => {
            if (!envelope || !currentUserId) return;
            const { eventId, callId, eventType, senderId, payload = {}, call } = envelope;
            if (!rememberEventId(eventId)) return;

            if (eventType === 'CALL_INITIATE') {
                const active = callStateRef.current;
                if (active && active.id !== callId) {
                    // Busy with another call
                    if (callApi.isConfigured) {
                        void callApi.rejectCall(callId, 'receiver_busy').catch(() => {});
                    } else if (senderId) {
                        sendFallbackBroadcast(senderId, 'call_signal', {
                            eventId: `evt_${uuidv4()}`,
                            callId,
                            senderId: currentUserId,
                            eventType: 'CALL_BUSY',
                            payload: { reason: 'receiver_busy' },
                        });
                    }
                    return;
                }
                if (active && active.id === callId) return;

                const callType = (call?.type || payload.type) === 'video' ? 'video' : 'voice';
                const otherUser = call
                    ? buildCallUser(call, currentUserId)
                    : {
                          id: payload.callerId || senderId,
                          uid: payload.callerId || senderId,
                          displayName: payload.callerName || 'User',
                          photoURL: payload.callerPhoto || null,
                      };

                soundService.play('ringtone', true);
                setIsMinimized(false);
                setCallState({
                    id: callId,
                    dbId: payload.dbId || call?.id || callId,
                    otherUser,
                    isCaller: false,
                    isIncoming: true,
                    type: callType,
                    status: 'INCOMING',
                    activeLocalStream: null,
                    activeRemoteStream: null,
                    connectionState: 'new',
                    networkQuality: 'good',
                    startTime: null,
                });

                if (callApi.isConfigured) {
                    void callApi.markRinging(callId).catch(() => {});
                } else if (senderId) {
                    sendFallbackBroadcast(senderId, 'call_signal', {
                        eventId: `evt_${uuidv4()}`,
                        callId,
                        senderId: currentUserId,
                        eventType: 'CALL_RINGING',
                        payload: { status: 'RINGING' },
                    });
                }

                if (ringingTimeoutRef.current) clearTimeout(ringingTimeoutRef.current);
                ringingTimeoutRef.current = setTimeout(() => {
                    const curr = callStateRef.current;
                    if (curr && curr.id === callId && curr.status === 'INCOMING') {
                        dismissCallToIdle('Missed call', { callId });
                    }
                }, RING_TIMEOUT_MS);
                return;
            }

            if (eventType === 'CALL_RINGING') {
                setCallState((prev) =>
                    prev && prev.id === callId && prev.status === 'INITIATING'
                        ? { ...prev, status: 'RINGING' }
                        : prev
                );
                return;
            }

            if (eventType === 'CALL_ACCEPT') {
                const active = callStateRef.current;
                if (!active || active.id !== callId) return;
                if (active.isCaller) {
                    soundService.stop();
                    if (ringingTimeoutRef.current) {
                        clearTimeout(ringingTimeoutRef.current);
                        ringingTimeoutRef.current = null;
                    }
                    setCallState((prev) =>
                        prev && prev.id === callId
                            ? { ...prev, status: 'CONNECTING', connectionState: 'connecting' }
                            : prev
                    );
                    const targetId = active.otherUser?.id || active.otherUser?.uid;
                    await beginCallerOffer(callId, targetId, active.type);
                } else if (senderId === currentUserId) {
                    // Another tab/device of this receiver accepted — dismiss here
                    dismissCallToIdle(null, { notifyCrossTab: false, callId });
                }
                return;
            }

            if (
                eventType === 'CALL_REJECT' ||
                eventType === 'CALL_CANCEL' ||
                eventType === 'CALL_BUSY' ||
                eventType === 'CALL_TIMEOUT' ||
                eventType === 'CALL_END' ||
                eventType === 'CALL_FAILED'
            ) {
                handleRemoteTermination(callId, eventType.replace('CALL_', ''), payload.reason);
                return;
            }

            if (eventType === 'CALL_STATE_SYNC' && call) {
                if (isTerminalCallState(call.status)) {
                    handleRemoteTermination(call.id, call.status, call.endReason);
                } else if (call.status === 'CONNECTED') {
                    markPeerConnected(call.id);
                }
                return;
            }

            if (eventType === 'PARTICIPANT_DISCONNECTED') {
                setCallState((prev) =>
                    prev && prev.id === callId ? { ...prev, peerDisconnected: true, status: prev.status === 'CONNECTED' ? 'RECONNECTING' : prev.status } : prev
                );
                return;
            }

            if (eventType === 'PARTICIPANT_RECONNECTED') {
                setCallState((prev) =>
                    prev && prev.id === callId ? { ...prev, peerDisconnected: false } : prev
                );
                return;
            }

            if (eventType === 'OFFER' || eventType === 'ICE_RESTART') {
                const active = callStateRef.current;
                if (!active || active.id !== callId || !payload.offerSdp) return;
                const targetId = active.otherUser?.id || active.otherUser?.uid;
                let pc = pcRef.current;
                if (!pc) {
                    pc = createPeerConnection(targetId, callId);
                    if (localStreamRef.current) {
                        localStreamRef.current.getTracks().forEach((t) => pc.addTrack(t, localStreamRef.current));
                    }
                }
                try {
                    // Polite peer collision handling
                    if (pc.signalingState !== 'stable') {
                        await pc.setLocalDescription({ type: 'rollback' }).catch(() => {});
                    }
                    await pc.setRemoteDescription(new RTCSessionDescription(payload.offerSdp));
                    await flushBufferedCandidates(pc);
                    const answer = await pc.createAnswer();
                    await pc.setLocalDescription(answer);
                    await sendCallSignal(callId, targetId, 'ANSWER', { answerSdp: pc.localDescription });
                } catch (err) {
                    console.error('[Call] Failed handling offer:', err);
                }
                return;
            }

            if (eventType === 'ANSWER') {
                const active = callStateRef.current;
                const pc = pcRef.current;
                if (!active || active.id !== callId || !pc || !payload.answerSdp) return;
                try {
                    await pc.setRemoteDescription(new RTCSessionDescription(payload.answerSdp));
                    await flushBufferedCandidates(pc);
                } catch (err) {
                    console.error('[Call] Failed setting remote answer:', err);
                }
                return;
            }

            if (eventType === 'ICE_CANDIDATE') {
                const active = callStateRef.current;
                if (!active || active.id !== callId || !payload.candidate) return;
                const pc = pcRef.current;
                if (pc && pc.remoteDescription?.type) {
                    try {
                        await pc.addIceCandidate(new RTCIceCandidate(payload.candidate));
                    } catch {
                        // ignore
                    }
                } else {
                    bufferedCandidatesRef.current.push(payload.candidate);
                }
            }
        },
        [
            currentUserId,
            rememberEventId,
            sendFallbackBroadcast,
            dismissCallToIdle,
            beginCallerOffer,
            handleRemoteTermination,
            markPeerConnected,
            createPeerConnection,
            flushBufferedCandidates,
            sendCallSignal,
        ]
    );

    const syncActiveCall = useCallback(async () => {
        if (!currentUserId || !callApi.isConfigured) return;
        try {
            const res = await callApi.getActiveCall();
            const active = callStateRef.current;
            const serverActive = res?.activeCall || null;

            if (serverActive) {
                if (!active) {
                    if (serverActive.receiverId === currentUserId && (serverActive.status === 'RINGING' || serverActive.status === 'INITIATING')) {
                        await handleInboundSignal({
                            eventId: `sync_${serverActive.id}_${serverActive.version}`,
                            callId: serverActive.id,
                            senderId: serverActive.callerId,
                            eventType: 'CALL_INITIATE',
                            call: serverActive,
                            payload: { type: serverActive.type },
                        });
                    }
                } else if (active.id === serverActive.id && isTerminalCallState(serverActive.status)) {
                    handleRemoteTermination(serverActive.id, serverActive.status, serverActive.endReason);
                }
            } else if (active && active.status !== 'INITIATING') {
                // Server says no active call exists — prevent stale screen!
                const matchedEnded = (res?.recentEndedCalls || []).find((c) => c.id === active.id);
                handleRemoteTermination(active.id, matchedEnded?.status || 'ENDED', matchedEnded?.endReason);
            }
        } catch {
            // Silent when offline
        }
    }, [currentUserId, handleInboundSignal, handleRemoteTermination]);

    // Deep-link handling for PWA push notification Accept/Decline actions
    useEffect(() => {
        if (!currentUserId || typeof window === 'undefined') return;
        const params = new URLSearchParams(window.location.search);
        const callId = params.get('incomingCall');
        const action = params.get('action');
        if (!callId || deepLinkHandledRef.current === `${callId}:${action}`) return;
        deepLinkHandledRef.current = `${callId}:${action}`;

        void (async () => {
            await syncActiveCall();
            if (action === 'accept') {
                await acceptCall();
            } else if (action === 'reject') {
                await rejectCall('receiver_rejected');
            }
            const url = new URL(window.location.href);
            url.searchParams.delete('incomingCall');
            url.searchParams.delete('action');
            window.history.replaceState({}, '', url.toString());
        })();
    }, [currentUserId, syncActiveCall, acceptCall, rejectCall]);

    // Main signaling subscriptions: Fastify WS + Supabase postgres_changes + fallback broadcast + BroadcastChannel
    useEffect(() => {
        if (!currentUserId) return;

        // 1. Cross-tab sync
        if (typeof BroadcastChannel !== 'undefined') {
            const bc = new BroadcastChannel('gossip_call_sync');
            bcRef.current = bc;
            bc.onmessage = (e) => {
                const msg = e.data;
                if (!msg?.callId) return;
                if (msg.type === 'CALL_DISMISSED' || msg.type === 'CALL_ACCEPTED') {
                    const active = callStateRef.current;
                    if (active && active.id === msg.callId) {
                        dismissCallToIdle(null, { notifyCrossTab: false, callId: msg.callId });
                    }
                }
            };
        }

        // 2. Fastify WebSocket signaling
        if (callApi.isConfigured) {
            wsRef.current = createCallWebSocket({
                onOpen: () => {
                    void syncActiveCall();
                },
                onMessage: (frame) => {
                    if (frame?.eventType && frame?.callId) {
                        void handleInboundSignal(frame);
                    }
                },
            });
        }

        // 3. Authoritative Supabase postgres_changes on public.calls (syncs terminations even if WS drops)
        const handleCallRowChange = (payload) => {
            const row = payload?.new;
            if (!row?.id) return;
            const status = normalizeLegacyCallStatus(row.status);
            if (isTerminalCallState(status)) {
                handleRemoteTermination(String(row.id), status, row.end_reason || null);
            } else if (status === 'CONNECTED' && callStateRef.current?.id === String(row.id)) {
                markPeerConnected(String(row.id));
            }
        };

        const dbChannel = supabase
            .channel(`calls_db_${currentUserId}`)
            .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'calls', filter: `caller_id=eq.${currentUserId}` }, handleCallRowChange)
            .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'calls', filter: `receiver_id=eq.${currentUserId}` }, handleCallRowChange)
            .subscribe();

        // 4. Fallback broadcast listener
        const bcastChannel = supabase
            .channel(`calls_${currentUserId}`)
            .on('broadcast', { event: 'call_signal' }, ({ payload }) => {
                void handleInboundSignal(payload);
            })
            .subscribe();

        // 5. Reconnect / visibility / tab-close hooks
        const handleOnline = () => void syncActiveCall();
        const handleVisibility = () => {
            if (document.visibilityState === 'visible') {
                void syncActiveCall();
            }
        };
        const handleUnload = () => {
            const active = callStateRef.current;
            if (active?.id) {
                callApi.sendKeepaliveEnd(active.id, 'disconnected');
            }
        };

        window.addEventListener('online', handleOnline);
        document.addEventListener('visibilitychange', handleVisibility);
        window.addEventListener('pagehide', handleUnload);
        window.addEventListener('beforeunload', handleUnload);

        // Initial active call sync on mount
        void syncActiveCall();

        return () => {
            wsRef.current?.close();
            wsRef.current = null;
            bcRef.current?.close();
            bcRef.current = null;
            supabase.removeChannel(dbChannel);
            supabase.removeChannel(bcastChannel);
            window.removeEventListener('online', handleOnline);
            document.removeEventListener('visibilitychange', handleVisibility);
            window.removeEventListener('pagehide', handleUnload);
            window.removeEventListener('beforeunload', handleUnload);
        };
    }, [currentUserId, handleInboundSignal, handleRemoteTermination, markPeerConnected, syncActiveCall, dismissCallToIdle]);

    // Media Controls
    const toggleMute = useCallback(() => {
        if (!localStreamRef.current) return;
        const nextMuted = !isMuted;
        localStreamRef.current.getAudioTracks().forEach((t) => { t.enabled = !nextMuted; });
        setIsMuted(nextMuted);
    }, [isMuted]);

    const toggleVideo = useCallback(() => {
        if (!localStreamRef.current) return;
        const nextEnabled = !isVideoEnabled;
        localStreamRef.current.getVideoTracks().forEach((t) => { t.enabled = nextEnabled; });
        setIsVideoEnabled(nextEnabled);
    }, [isVideoEnabled]);

    const toggleSpeaker = useCallback(() => {
        setIsSpeakerOn((prev) => {
            const next = !prev;
            if (remoteAudioRef.current) remoteAudioRef.current.muted = !next;
            if (remoteVideoRef.current) remoteVideoRef.current.muted = !next;
            return next;
        });
    }, []);

    const selectAudioInput = useCallback(async (deviceId) => {
        if (!deviceId || !localStreamRef.current || !pcRef.current) return;
        try {
            const stream = await navigator.mediaDevices.getUserMedia({ audio: { deviceId: { exact: deviceId } }, video: false });
            const newTrack = stream.getAudioTracks()[0];
            if (!newTrack) return;
            newTrack.enabled = !isMuted;
            const sender = pcRef.current.getSenders().find((s) => s.track?.kind === 'audio');
            if (sender) await sender.replaceTrack(newTrack);
            localStreamRef.current.getAudioTracks().forEach((t) => { localStreamRef.current.removeTrack(t); t.stop(); });
            localStreamRef.current.addTrack(newTrack);
            setSelectedDevices((prev) => ({ ...prev, audioInputId: deviceId }));
            toast.success('Microphone updated');
        } catch {
            toast.error('Failed to switch microphone');
        }
    }, [isMuted]);

    const selectVideoInput = useCallback(async (deviceId) => {
        if (!deviceId || !localStreamRef.current || !pcRef.current) return;
        try {
            const stream = await navigator.mediaDevices.getUserMedia({
                audio: false,
                video: buildVideoConstraints({ quality: videoQualityRef.current, deviceId }),
            });
            const newTrack = stream.getVideoTracks()[0];
            if (!newTrack) return;
            newTrack.enabled = isVideoEnabled;
            const sender = pcRef.current.getSenders().find((s) => s.track?.kind === 'video');
            if (sender) await sender.replaceTrack(newTrack);
            localStreamRef.current.getVideoTracks().forEach((t) => { localStreamRef.current.removeTrack(t); t.stop(); });
            localStreamRef.current.addTrack(newTrack);
            if (localVideoRef.current) localVideoRef.current.srcObject = localStreamRef.current;
            syncLocalTrackStats(localStreamRef.current);
            setSelectedDevices((prev) => ({ ...prev, videoInputId: deviceId }));
            toast.success('Camera updated');
        } catch {
            toast.error('Failed to switch camera');
        }
    }, [isVideoEnabled, syncLocalTrackStats]);

    const selectAudioOutput = useCallback(async (deviceId) => {
        if (!deviceId) return;
        const el = remoteAudioRef.current;
        if (!el || typeof el.setSinkId !== 'function') {
            toast('Output switching is not supported in this browser');
            return;
        }
        try {
            await el.setSinkId(deviceId);
            setSelectedDevices((prev) => ({ ...prev, audioOutputId: deviceId }));
            toast.success('Audio output updated');
        } catch {
            toast.error('Failed to switch audio output');
        }
    }, []);

    const switchCamera = useCallback(async () => {
        if (!localStreamRef.current || !pcRef.current || isSwitchingCamera) return;
        const currentTrack = localStreamRef.current.getVideoTracks()[0];
        if (!currentTrack) {
            showCallNotice('No active video track to switch.');
            return;
        }
        const prevSettings = currentTrack.getSettings?.() || {};
        const prevDeviceId = prevSettings.deviceId || null;
        const nextFacing = facingMode === 'user' ? 'environment' : 'user';
        setIsSwitchingCamera(true);

        let videoInputs = [];
        try {
            const devices = await navigator.mediaDevices.enumerateDevices();
            videoInputs = devices.filter((d) => d.kind === 'videoinput');
            if (videoInputs.length === 1 && !prevSettings.facingMode) setCanSwitchCamera(false);
        } catch {
            // ignore
        }

        try {
            if (localVideoRef.current) localVideoRef.current.srcObject = null;
            localStreamRef.current.removeTrack(currentTrack);
            currentTrack.stop();
        } catch {
            // ignore
        }

        await new Promise((r) => setTimeout(r, 200));
        let newStream = null;
        try {
            newStream = await navigator.mediaDevices.getUserMedia({
                audio: false,
                video: buildVideoConstraints({
                    quality: videoQualityRef.current,
                    facingMode: nextFacing,
                    networkQuality: callStateRef.current?.networkQuality || 'good',
                }),
            });
            const candSettings = newStream.getVideoTracks()[0]?.getSettings?.() || {};
            if (prevDeviceId && candSettings.deviceId === prevDeviceId && videoInputs.length > 1) {
                const idx = videoInputs.findIndex((d) => d.deviceId === prevDeviceId);
                const alt = videoInputs[(idx + 1) % videoInputs.length];
                if (alt?.deviceId) {
                    newStream.getTracks().forEach((t) => t.stop());
                    await new Promise((r) => setTimeout(r, 200));
                    newStream = await navigator.mediaDevices.getUserMedia({
                        audio: false,
                        video: buildVideoConstraints({ quality: videoQualityRef.current, deviceId: alt.deviceId }),
                    });
                }
            }
        } catch (err) {
            if (err?.name === 'NotAllowedError') showCallNotice('Camera permission denied.');
            else if (err?.name === 'NotReadableError') showCallNotice('Camera is busy in another app.');
            else showCallNotice('Could not switch camera.');
        }

        try {
            const newTrack = newStream?.getVideoTracks?.()[0];
            if (newTrack) {
                newTrack.enabled = isVideoEnabled;
                const videoSender = pcRef.current.getSenders().find((s) => s.track?.kind === 'video' || !s.track);
                if (videoSender) {
                    await videoSender.replaceTrack(newTrack);
                    await applySenderQualityParameters(videoSender, videoQualityRef.current, callStateRef.current?.networkQuality || 'good');
                }
                localStreamRef.current.addTrack(newTrack);
                if (localVideoRef.current) localVideoRef.current.srcObject = localStreamRef.current;
                syncLocalTrackStats(localStreamRef.current);
                setFacingMode(nextFacing);
            } else {
                const recover = await navigator.mediaDevices.getUserMedia({
                    audio: false,
                    video: buildVideoConstraints({ quality: videoQualityRef.current, facingMode, deviceId: prevDeviceId }),
                }).catch(() => null);
                const rTrack = recover?.getVideoTracks?.()[0];
                if (rTrack) {
                    rTrack.enabled = isVideoEnabled;
                    localStreamRef.current.addTrack(rTrack);
                    const videoSender = pcRef.current.getSenders().find((s) => s.track?.kind === 'video' || !s.track);
                    if (videoSender) await videoSender.replaceTrack(rTrack);
                    if (localVideoRef.current) localVideoRef.current.srcObject = localStreamRef.current;
                    syncLocalTrackStats(localStreamRef.current);
                }
            }
        } finally {
            setIsSwitchingCamera(false);
        }
    }, [facingMode, isSwitchingCamera, isVideoEnabled, showCallNotice, syncLocalTrackStats]);

    const changeVideoQuality = useCallback(
        async (presetId) => {
            const preset = VIDEO_QUALITY_PRESETS[presetId] || VIDEO_QUALITY_PRESETS.auto;
            setVideoQuality(preset.id);
            videoQualityRef.current = preset.id;

            const stream = localStreamRef.current;
            const pc = pcRef.current;
            const track = stream?.getVideoTracks?.()[0];
            if (!stream || !pc || !track) return;

            const netQuality = callStateRef.current?.networkQuality || 'good';
            try {
                if (typeof track.applyConstraints === 'function') {
                    await track.applyConstraints(buildVideoConstraints({ quality: preset.id, facingMode, networkQuality: netQuality }));
                }
                const sender = pc.getSenders().find((s) => s.track?.kind === 'video');
                if (sender) await applySenderQualityParameters(sender, preset.id, netQuality);
                const negotiated = syncLocalTrackStats(stream);
                if (negotiated?.height && preset.id !== 'auto' && negotiated.height < preset.height * 0.85) {
                    showCallNotice(`${preset.shortLabel} adjusted to ${negotiated.width || '?'}×${negotiated.height}`);
                }
            } catch {
                showCallNotice(`Unable to lock ${preset.shortLabel}; keeping best supported quality.`);
            }
        },
        [facingMode, showCallNotice, syncLocalTrackStats]
    );

    const toggleScreenShare = useCallback(async () => {
        if (!pcRef.current || !localStreamRef.current || !navigator.mediaDevices?.getDisplayMedia) {
            toast('Screen sharing is not supported in this browser');
            return;
        }
        const videoSender = pcRef.current.getSenders().find((s) => s.track?.kind === 'video');
        if (!videoSender) return;

        if (isScreenSharing) {
            const prevTrack = cameraTrackBackupRef.current;
            const currScreen = localStreamRef.current.getVideoTracks()[0];
            if (prevTrack) {
                await videoSender.replaceTrack(prevTrack);
                if (currScreen) {
                    localStreamRef.current.removeTrack(currScreen);
                    currScreen.stop();
                }
                localStreamRef.current.addTrack(prevTrack);
                cameraTrackBackupRef.current = null;
                if (localVideoRef.current) localVideoRef.current.srcObject = localStreamRef.current;
            }
            setIsScreenSharing(false);
            return;
        }

        try {
            const screenStream = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: false });
            const screenTrack = screenStream.getVideoTracks()[0];
            if (!screenTrack) return;

            const currentCam = localStreamRef.current.getVideoTracks()[0];
            if (currentCam) {
                cameraTrackBackupRef.current = currentCam;
                localStreamRef.current.removeTrack(currentCam);
            }
            await videoSender.replaceTrack(screenTrack);
            localStreamRef.current.addTrack(screenTrack);
            if (localVideoRef.current) localVideoRef.current.srcObject = localStreamRef.current;
            setIsScreenSharing(true);

            screenTrack.onended = () => {
                void toggleScreenShare();
            };
        } catch {
            // User cancelled screen share prompt
        }
    }, [isScreenSharing]);

    const togglePiP = useCallback(async () => {
        const videoEl = remoteVideoRef.current;
        if (!videoEl || typeof document === 'undefined' || !document.pictureInPictureEnabled) {
            toast('Picture-in-Picture is not supported in this browser');
            return;
        }
        try {
            if (document.pictureInPictureElement) {
                await document.exitPictureInPicture();
            } else {
                await videoEl.requestPictureInPicture();
            }
        } catch {
            toast.error('Unable to toggle Picture-in-Picture');
        }
    }, []);

    const value = useMemo(
        () => ({
            callState,
            startCall,
            acceptCall,
            rejectCall,
            endCall,
            isMuted,
            setIsMuted,
            isVideoEnabled,
            setIsVideoEnabled,
            facingMode,
            toggleMute,
            toggleVideo,
            switchCamera,
            videoQuality,
            changeVideoQuality,
            actualVideoStats,
            callNotice,
            canSwitchCamera,
            isSwitchingCamera,
            isSpeakerOn,
            toggleSpeaker,
            isScreenSharing,
            toggleScreenShare,
            isMinimized,
            setIsMinimized,
            togglePiP,
            availableDevices,
            selectedDevices,
            selectAudioInput,
            selectVideoInput,
            selectAudioOutput,
        }),
        [
            callState,
            startCall,
            acceptCall,
            rejectCall,
            endCall,
            isMuted,
            isVideoEnabled,
            facingMode,
            toggleMute,
            toggleVideo,
            switchCamera,
            videoQuality,
            changeVideoQuality,
            actualVideoStats,
            callNotice,
            canSwitchCamera,
            isSwitchingCamera,
            isSpeakerOn,
            toggleSpeaker,
            isScreenSharing,
            toggleScreenShare,
            isMinimized,
            togglePiP,
            availableDevices,
            selectedDevices,
            selectAudioInput,
            selectVideoInput,
            selectAudioOutput,
        ]
    );

    return (
        <CallContext.Provider value={value}>
            {children}

            {/* Single authoritative hidden audio output element for voice & video calls */}
            <audio ref={remoteAudioRef} autoPlay playsInline className="hidden" />

            {callState && (
                <CallOverlay
                    callState={callState}
                    localVideoRef={localVideoRef}
                    remoteVideoRef={remoteVideoRef}
                    onEnd={() => void endCall('normal')}
                    onAnswer={() => void acceptCall()}
                    onReject={() => void rejectCall('receiver_rejected')}
                    onToggleMute={toggleMute}
                    onToggleVideo={toggleVideo}
                    onSwitchCamera={() => void switchCamera()}
                    isMuted={isMuted}
                    isVideoEnabled={isVideoEnabled}
                    facingMode={facingMode}
                    videoQuality={videoQuality}
                    onChangeVideoQuality={changeVideoQuality}
                    actualVideoStats={actualVideoStats}
                    callNotice={callNotice}
                    canSwitchCamera={canSwitchCamera}
                    isSwitchingCamera={isSwitchingCamera}
                    isSpeakerOn={isSpeakerOn}
                    onToggleSpeaker={toggleSpeaker}
                    isScreenSharing={isScreenSharing}
                    onToggleScreenShare={() => void toggleScreenShare()}
                    isMinimized={isMinimized}
                    onToggleMinimize={() => setIsMinimized((p) => !p)}
                    onTogglePiP={() => void togglePiP()}
                    availableDevices={availableDevices}
                    selectedDevices={selectedDevices}
                    onSelectAudioInput={selectAudioInput}
                    onSelectVideoInput={selectVideoInput}
                    onSelectAudioOutput={selectAudioOutput}
                />
            )}
        </CallContext.Provider>
    );
}

export default CallContext;

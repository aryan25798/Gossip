/**
 * NovaChat WebRTC Configuration & ICE Server Manager
 *
 * Supports:
 * - Backend-proxied dynamic TURN credentials via /api/v1/webrtc/ice-servers (keeps Metered secrets server-side)
 * - Direct P2P media routing via Google Public STUN servers (Free zero-cost fallback)
 * - Optional self-hosted Turn env vars for standalone static mode
 */
import { apiRequest, isApiConfigured } from '../lib/apiClient';

let cachedMeteredServers = null;
let lastFetchTime = 0;
const CACHE_TTL_MS = 60 * 60 * 1000; // 1 hour TTL

/**
 * Fetch ephemeral TURN credentials via backend API so Metered API keys stay private.
 */
export const fetchMeteredCredentials = async () => {
    if (cachedMeteredServers && (Date.now() - lastFetchTime < CACHE_TTL_MS)) {
        return cachedMeteredServers;
    }

    if (isApiConfigured) {
        try {
            const data = await apiRequest('/webrtc/ice-servers');
            if (Array.isArray(data?.iceServers) && data.iceServers.length > 0) {
                cachedMeteredServers = data.iceServers;
                lastFetchTime = Date.now();
                return cachedMeteredServers;
            }
        } catch {
            // Fall back cleanly to STUN servers when API is unavailable or unauthenticated
        }
    }

    return null;
};

export const getIceServers = () => {
    // 1. If dynamic Metered credentials are cached in memory, use them with Google STUN fallback
    if (cachedMeteredServers && cachedMeteredServers.length > 0) {
        return [
            ...cachedMeteredServers,
            { urls: "stun:stun.l.google.com:19302" }
        ];
    }

    // 2. High-availability public STUN servers (Direct P2P NAT Hole Punching)
    const servers = [
        { urls: "stun:stun.l.google.com:19302" },
        { urls: "stun:stun1.l.google.com:19302" },
        { urls: "stun:stun2.l.google.com:19302" }
    ];

    // 3. Dynamic / Static TURN Relay Configuration (Self-Hosted Coturn / Metered.ca)
    const turnUrl = import.meta.env.VITE_TURN_SERVER_URL;
    const turnUsername = import.meta.env.VITE_TURN_USERNAME;
    const turnCredential = import.meta.env.VITE_TURN_CREDENTIAL;

    if (turnUrl && turnUsername && turnCredential) {
        const parsedUrls = turnUrl.includes(',') 
            ? turnUrl.split(',').map(u => u.trim()).filter(Boolean)
            : turnUrl;

        servers.push({
            urls: parsedUrls,
            username: turnUsername,
            credential: turnCredential
        });

        if (import.meta.env.VITE_TURN_SERVER_URL_TCP) {
            servers.push({
                urls: import.meta.env.VITE_TURN_SERVER_URL_TCP,
                username: turnUsername,
                credential: turnCredential
            });
        }
    }

    return servers;
};

/**
 * Returns diagnostic summary of the current ICE/TURN configuration.
 */
export const getIceConfigSummary = () => {
    const servers = getIceServers();
    const hasTurn = servers.some(s => {
        const u = typeof s.urls === 'string' ? s.urls : (s.urls[0] || '');
        return u.startsWith('turn:') || u.startsWith('turns:');
    });

    return {
        hasTurn,
        serverCount: servers.length,
        servers: servers.map(s => ({
            url: typeof s.urls === 'string' ? s.urls : s.urls.join(', '),
            type: (typeof s.urls === 'string' ? s.urls : s.urls[0] || '').startsWith('turn') ? 'TURN Relay' : 'STUN Discovery',
            hasAuth: Boolean(s.username && s.credential)
        }))
    };
};

export const VIDEO_QUALITY_PRESETS = {
    auto: {
        id: 'auto',
        label: 'Auto (Adaptive)',
        shortLabel: 'Auto',
        width: 1280,
        height: 1080,
        frameRate: 30,
        maxBitrate: 2_500_000,
    },
    '480p': {
        id: '480p',
        label: 'Standard (480p)',
        shortLabel: '480p',
        width: 854,
        height: 480,
        frameRate: 30,
        maxBitrate: 800_000,
    },
    '720p': {
        id: '720p',
        label: 'HD (720p)',
        shortLabel: '720p',
        width: 1280,
        height: 720,
        frameRate: 30,
        maxBitrate: 2_000_000,
    },
    '1080p': {
        id: '1080p',
        label: 'Full HD (1080p)',
        shortLabel: '1080p',
        width: 1920,
        height: 1080,
        frameRate: 30,
        maxBitrate: 3_800_000,
    },
    '1080p60': {
        id: '1080p60',
        label: 'Ultra / 1080p 60fps',
        shortLabel: '1080p60',
        width: 1920,
        height: 1080,
        frameRate: 60,
        maxBitrate: 5_500_000,
    },
};

export function resolveEffectiveQualityPreset(presetId = 'auto', networkQuality = 'good') {
    const requested = VIDEO_QUALITY_PRESETS[presetId] || VIDEO_QUALITY_PRESETS.auto;
    if (requested.id !== 'auto') {
        if (networkQuality === 'poor') {
            return {
                ...requested,
                maxBitrate: Math.min(requested.maxBitrate, 900_000),
                frameRate: Math.min(requested.frameRate, 24),
            };
        }
        return requested;
    }

    const nav = typeof navigator !== 'undefined' ? navigator : null;
    const effectiveType = nav?.connection?.effectiveType || '4g';
    const lowMemory = typeof nav?.deviceMemory === 'number' && nav.deviceMemory <= 2;

    if (networkQuality === 'poor' || effectiveType === '2g' || effectiveType === 'slow-2g' || effectiveType === '3g') {
        return { ...VIDEO_QUALITY_PRESETS['480p'], id: 'auto', shortLabel: 'Auto (480p)', frameRate: 24, maxBitrate: 700_000 };
    }
    if (networkQuality === 'fair' || lowMemory) {
        return { ...VIDEO_QUALITY_PRESETS['720p'], id: 'auto', shortLabel: 'Auto (720p)', frameRate: 30, maxBitrate: 1_800_000 };
    }
    return { ...VIDEO_QUALITY_PRESETS['1080p'], id: 'auto', shortLabel: 'Auto (1080p)', frameRate: 30, maxBitrate: 2_500_000 };
}

export function buildVideoConstraints({ quality = 'auto', facingMode = 'user', deviceId = null, networkQuality = 'good' } = {}) {
    const target = resolveEffectiveQualityPreset(quality, networkQuality);
    const constraints = {
        width: { min: Math.min(640, target.width), ideal: target.width },
        height: { min: Math.min(480, target.height), ideal: target.height },
        frameRate: { ideal: target.frameRate, max: target.frameRate },
    };
    if (deviceId) {
        constraints.deviceId = { exact: deviceId };
    } else if (facingMode) {
        constraints.facingMode = { ideal: facingMode };
    }
    return constraints;
}

export async function applySenderQualityParameters(sender, quality = 'auto', networkQuality = 'good') {
    if (!sender || typeof sender.getParameters !== 'function' || typeof sender.setParameters !== 'function') {
        return false;
    }
    try {
        const target = resolveEffectiveQualityPreset(quality, networkQuality);
        const params = sender.getParameters();
        if (!params.encodings || params.encodings.length === 0) {
            params.encodings = [{}];
        }
        params.encodings[0].maxBitrate = target.maxBitrate;
        params.encodings[0].maxFramerate = target.frameRate;
        params.degradationPreference = (networkQuality === 'poor' || quality === '480p')
            ? 'balanced'
            : 'maintain-resolution';
        await sender.setParameters(params);
        return true;
    } catch (err) {
        console.warn('[WebRTC] setParameters skipped or unsupported:', err?.message || err);
        return false;
    }
}

/**
 * WhatsApp-Grade WebRTC Audio & Video Media Constraints
 */
export const getMediaConstraints = (type = 'video', options = {}) => {
    const isVideo = type === 'video';

    return {
        audio: {
            echoCancellation: true,
            noiseSuppression: true,
            autoGainControl: true,
            sampleRate: 48000,
            channelCount: 2
        },
        video: isVideo ? buildVideoConstraints({
            quality: options.quality || 'auto',
            facingMode: options.facingMode || 'user',
            deviceId: options.deviceId || null,
            networkQuality: options.networkQuality || 'good',
        }) : false
    };
};

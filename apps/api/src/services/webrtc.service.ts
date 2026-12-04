import type { AppConfig } from '../config/env.js';

export interface IceServerEntry {
    urls: string | string[];
    username?: string;
    credential?: string;
}

const PUBLIC_STUN_SERVERS: IceServerEntry[] = [
    { urls: 'stun:stun.l.google.com:19302' },
    { urls: 'stun:stun1.l.google.com:19302' },
    { urls: 'stun:stun2.l.google.com:19302' },
];

export function createWebRtcService(config: AppConfig, fetchFn: typeof fetch = fetch) {
    let cachedMetered: IceServerEntry[] | null = null;
    let cachedAt = 0;
    const CACHE_TTL_MS = 60 * 60 * 1000;

    return {
        async getIceServers(): Promise<{
            iceServers: IceServerEntry[];
            hasTurn: boolean;
            source: 'metered' | 'static-turn' | 'stun-only';
        }> {
            if (config.meteredConfigured) {
                if (cachedMetered && Date.now() - cachedAt < CACHE_TTL_MS) {
                    return {
                        iceServers: [...cachedMetered, PUBLIC_STUN_SERVERS[0]],
                        hasTurn: true,
                        source: 'metered',
                    };
                }

                try {
                    const url = `https://${config.meteredDomain}/api/v1/turn/credentials?apiKey=${encodeURIComponent(
                        config.meteredApiKey
                    )}`;
                    const res = await fetchFn(url, { signal: AbortSignal.timeout(8_000) });
                    if (res.ok) {
                        const data = (await res.json()) as unknown;
                        if (Array.isArray(data) && data.length > 0) {
                            cachedMetered = data as IceServerEntry[];
                            cachedAt = Date.now();
                            return {
                                iceServers: [...cachedMetered, PUBLIC_STUN_SERVERS[0]],
                                hasTurn: true,
                                source: 'metered',
                            };
                        }
                    }
                } catch {
                    // Fall back safely to static TURN or free public STUN
                }
            }

            if (config.turnServerUrl && config.turnUsername && config.turnCredential) {
                const parsedUrls = config.turnServerUrl.includes(',')
                    ? config.turnServerUrl.split(',').map((u) => u.trim()).filter(Boolean)
                    : config.turnServerUrl;

                return {
                    iceServers: [
                        ...PUBLIC_STUN_SERVERS,
                        {
                            urls: parsedUrls,
                            username: config.turnUsername,
                            credential: config.turnCredential,
                        },
                    ],
                    hasTurn: true,
                    source: 'static-turn',
                };
            }

            return {
                iceServers: PUBLIC_STUN_SERVERS,
                hasTurn: false,
                source: 'stun-only',
            };
        },
    };
}

export type WebRtcService = ReturnType<typeof createWebRtcService>;

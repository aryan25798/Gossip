import type { FastifyReply, FastifyRequest } from 'fastify';
import type { AppConfig } from '../config/env.js';
import type { SupabaseBackend } from '../plugins/supabase.js';
import { sendSuccess } from '../plugins/errorHandler.js';

export function createHealthController(config: AppConfig, supabase: SupabaseBackend) {
    return {
        async liveness(_request: FastifyRequest, reply: FastifyReply) {
            return sendSuccess(reply, {
                status: 'ok',
                service: '@gossip/api',
                version: '3.0.0',
                environment: config.nodeEnv,
                uptimeSeconds: Math.round(process.uptime()),
                timestamp: new Date().toISOString(),
            });
        },

        async readiness(_request: FastifyRequest, reply: FastifyReply) {
            const connectivity = await supabase.checkConnectivity();
            const ready = !config.supabaseConfigured || connectivity.supabaseApi;
            const statusCode = ready ? 200 : 503;

            return sendSuccess(
                reply,
                {
                    status: ready ? 'ready' : 'degraded',
                    integrations: {
                        supabaseConfigured: config.supabaseConfigured,
                        supabaseApiReachable: connectivity.supabaseApi,
                        postgresPoolReachable: connectivity.postgresPool,
                        geminiConfigured: config.geminiConfigured,
                        openaiConfigured: config.openaiConfigured,
                        aiConfigured: config.aiConfigured,
                        meteredConfigured: config.meteredConfigured,
                    },
                    timestamp: new Date().toISOString(),
                },
                statusCode
            );
        },
    };
}

import cors from '@fastify/cors';
import helmet from '@fastify/helmet';
import multipart from '@fastify/multipart';
import rateLimit from '@fastify/rate-limit';
import type { FastifyInstance } from 'fastify';
import type { AppConfig } from '../config/env.js';

export async function registerSecurityPlugins(app: FastifyInstance, config: AppConfig) {
    await app.register(helmet, {
        contentSecurityPolicy: false,
        crossOriginResourcePolicy: { policy: 'cross-origin' },
    });

    await app.register(cors, {
        origin: (origin, cb) => {
            // Allow same-origin / server-to-server requests with no Origin header
            if (!origin) {
                cb(null, true);
                return;
            }
            if (config.corsOrigins.includes('*') || config.corsOrigins.includes(origin)) {
                cb(null, true);
                return;
            }
            cb(new Error('Origin not allowed by CORS policy'), false);
        },
        credentials: true,
        methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
        allowedHeaders: ['Content-Type', 'Authorization', 'X-Request-Id'],
    });

    await app.register(rateLimit, {
        max: config.rateLimitMax,
        timeWindow: config.rateLimitWindowMs,
        keyGenerator: (req) => req.user?.id || req.ip,
        allowList: (req) => {
            const url = req.url || '';
            return url === '/health' || url.startsWith('/health?') || url.startsWith('/api/v1/health');
        },
        addHeaders: {
            'x-ratelimit-limit': true,
            'x-ratelimit-remaining': true,
            'x-ratelimit-reset': true,
        },
    });

    await app.register(multipart, {
        limits: {
            fileSize: config.maxUploadBytes,
            files: 1,
            fields: 10,
        },
    });
}

import Fastify, { type FastifyInstance } from 'fastify';
import { parseEnv, type AppConfig } from './config/env.js';
import { registerErrorHandlers } from './plugins/errorHandler.js';
import { registerSecurityPlugins } from './plugins/security.js';
import { createSupabaseBackend, type SupabaseBackend } from './plugins/supabase.js';
import { buildAuthMiddleware } from './middleware/auth.js';

import { createUsersRepository } from './repositories/users.repo.js';
import { createChatsRepository } from './repositories/chats.repo.js';
import { createNotificationsRepository } from './repositories/notifications.repo.js';
import { createStatusesRepository } from './repositories/statuses.repo.js';
import { createAdminRepository } from './repositories/admin.repo.js';
import { createCallsRepository } from './repositories/calls.repo.js';
import { createAiRepository } from './repositories/ai.repo.js';

import { createAiService } from './services/ai.service.js';
import { createWebRtcService } from './services/webrtc.service.js';
import { createMediaService } from './services/media.service.js';
import { createUserService } from './services/user.service.js';
import { createChatService } from './services/chat.service.js';
import { createAdminService } from './services/admin.service.js';
import { createPushService, type SendWebPushFn } from './services/push.service.js';
import { createCallService } from './services/call.service.js';

import { createHealthController } from './controllers/health.controller.js';
import { registerV1Routes } from './routes/v1/index.js';
import { WebSocketGateway } from './websocket/gateway.js';

export interface BuildAppOptions {
    config?: AppConfig;
    supabase?: SupabaseBackend;
    fetchFn?: typeof fetch;
    enableWebSocket?: boolean;
    sendWebPush?: SendWebPushFn;
}

export async function buildApp(options: BuildAppOptions = {}): Promise<FastifyInstance> {
    const appConfig = options.config ?? parseEnv();
    const supabase = options.supabase ?? createSupabaseBackend(appConfig);
    const fetchFn = options.fetchFn ?? fetch;

    const app = Fastify({
        logger: {
            level: appConfig.logLevel,
            redact: {
                paths: [
                    'req.headers.authorization',
                    'req.headers.cookie',
                    'req.headers["x-api-key"]',
                    '*.apiKey',
                    '*.privateKey',
                    '*.token',
                    '*.password',
                    '*.secret',
                ],
                censor: '[REDACTED]',
            },
        },
        trustProxy: true,
    });

    await registerSecurityPlugins(app, appConfig);
    registerErrorHandlers(app, appConfig);

    // Repositories
    const usersRepo = createUsersRepository(supabase);
    const chatsRepo = createChatsRepository(supabase);
    const notificationsRepo = createNotificationsRepository(supabase);
    const statusesRepo = createStatusesRepository(supabase);
    const adminRepo = createAdminRepository(supabase);
    const callsRepo = createCallsRepository(supabase);
    const aiRepo = createAiRepository(supabase);

    // Auth & RBAC Middleware
    const { authenticate, requireAdmin, requireSuperAdmin } = buildAuthMiddleware({
        supabase,
        findUserById: (userId) => usersRepo.findAuthUserById(userId),
    });

    // Domain Services
    const aiService = createAiService({ config: appConfig, fetchFn, aiRepo });
    const webRtcService = createWebRtcService(appConfig, fetchFn);
    const mediaService = createMediaService({
        supabase,
        chatsRepo,
        maxUploadBytes: appConfig.maxUploadBytes,
    });
    const userService = createUserService(usersRepo);
    const pushService = createPushService({
        config: appConfig,
        notificationsRepo,
        sendWebPush: options.sendWebPush,
    });
    const chatService = createChatService(chatsRepo, pushService, aiService);

    // Root Liveness Probe (matches Dockerfile / Render / Koyeb health checks)
    const healthController = createHealthController(appConfig, supabase);
    app.get('/health', healthController.liveness);

    // WebSocket Gateway
    let wsGateway: WebSocketGateway | null = null;
    if (options.enableWebSocket !== false) {
        wsGateway = new WebSocketGateway({
            supabase,
            usersRepo,
            chatsRepo,
            chatService,
        });
        await wsGateway.register(app);
    }

    const adminService = createAdminService(adminRepo, supabase, {
        getWsMetrics: () =>
            wsGateway
                ? wsGateway.getMetrics()
                : { connectedUsers: 0, activeSockets: 0, status: 'disabled' },
        aiService,
    });

    const callService = createCallService({
        callsRepo,
        usersRepo,
        chatsRepo,
        pushService,
        emitToUser: (userId, event) => (wsGateway ? wsGateway.sendToUser(userId, event) : 0),
        isUserOnline: (userId) => (wsGateway ? wsGateway.isUserOnline(userId) : false),
    });
    if (wsGateway) {
        wsGateway.setCallService(callService);
    }

    // Periodic server-side reaper for expired/unanswered calls
    const callReaperTimer = appConfig.nodeEnv === 'test'
        ? null
        : setInterval(() => {
              callService.reapExpiredCalls().catch(() => {});
          }, 15_000);

    // Periodic server-side reaper for disappearing messages
    const disappearingReaperTimer = appConfig.nodeEnv === 'test'
        ? null
        : setInterval(() => {
              chatService.reapExpiredMessages().catch(() => {});
          }, 60_000);

    // Versioned API Routes (/api/v1/*)
    await app.register(
        async (v1Scope) => {
            await registerV1Routes(v1Scope, {
                appConfig,
                supabase,
                authenticate,
                requireAdmin,
                requireSuperAdmin,
                aiService,
                webRtcService,
                mediaService,
                userService,
                chatService,
                adminService,
                pushService,
                callService,
                notificationsRepo,
                statusesRepo,
                usersRepo,
                chatsRepo,
            });
        },
        { prefix: '/api/v1' }
    );

    app.addHook('onClose', async () => {
        if (callReaperTimer) clearInterval(callReaperTimer);
        if (disappearingReaperTimer) clearInterval(disappearingReaperTimer);
        callService.clearTimers();
        await supabase.close();
    });

    return app;
}

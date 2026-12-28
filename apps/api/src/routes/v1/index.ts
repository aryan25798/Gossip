import type { FastifyInstance, preHandlerHookHandler } from 'fastify';
import type { AppConfig } from '../../config/env.js';
import type { SupabaseBackend } from '../../plugins/supabase.js';
import type { AiService } from '../../services/ai.service.js';
import type { WebRtcService } from '../../services/webrtc.service.js';
import type { MediaService } from '../../services/media.service.js';
import type { UserService } from '../../services/user.service.js';
import type { ChatService } from '../../services/chat.service.js';
import type { AdminService } from '../../services/admin.service.js';
import type { PushService } from '../../services/push.service.js';
import type { CallService } from '../../services/call.service.js';
import type { NotificationsRepository } from '../../repositories/notifications.repo.js';
import type { StatusesRepository } from '../../repositories/statuses.repo.js';
import type { UsersRepository } from '../../repositories/users.repo.js';
import type { ChatsRepository } from '../../repositories/chats.repo.js';

import { healthRoutes } from './health.routes.js';
import { aiRoutes } from './ai.routes.js';
import { webrtcRoutes } from './webrtc.routes.js';
import { callRoutes } from './calls.routes.js';
import { mediaRoutes } from './media.routes.js';
import { userRoutes } from './users.routes.js';
import { chatRoutes } from './chats.routes.js';
import { notificationRoutes } from './notifications.routes.js';
import { statusRoutes } from './statuses.routes.js';
import { adminRoutes } from './admin.routes.js';

export interface V1RouterDependencies {
    appConfig: AppConfig;
    supabase: SupabaseBackend;
    authenticate: preHandlerHookHandler;
    requireAdmin: preHandlerHookHandler;
    requireSuperAdmin: preHandlerHookHandler;
    aiService: AiService;
    webRtcService: WebRtcService;
    mediaService: MediaService;
    userService: UserService;
    chatService: ChatService;
    adminService: AdminService;
    pushService: PushService;
    callService?: CallService;
    notificationsRepo: NotificationsRepository;
    statusesRepo: StatusesRepository;
    usersRepo: UsersRepository;
    chatsRepo?: ChatsRepository;
}

export async function registerV1Routes(app: FastifyInstance, deps: V1RouterDependencies) {
    await app.register(healthRoutes, {
        prefix: '/health',
        appConfig: deps.appConfig,
        supabase: deps.supabase,
    });

    await app.register(aiRoutes, {
        prefix: '/ai',
        aiService: deps.aiService,
        chatsRepo: deps.chatsRepo,
        authenticate: deps.authenticate,
        appConfig: deps.appConfig,
    });

    await app.register(webrtcRoutes, {
        prefix: '/webrtc',
        webRtcService: deps.webRtcService,
        authenticate: deps.authenticate,
    });

    if (deps.callService) {
        await app.register(callRoutes, {
            prefix: '/calls',
            callService: deps.callService,
            authenticate: deps.authenticate,
        });
    }

    await app.register(mediaRoutes, {
        prefix: '/media',
        mediaService: deps.mediaService,
        authenticate: deps.authenticate,
    });

    await app.register(userRoutes, {
        prefix: '/users',
        userService: deps.userService,
        authenticate: deps.authenticate,
    });

    await app.register(chatRoutes, {
        prefix: '/chats',
        chatService: deps.chatService,
        authenticate: deps.authenticate,
    });

    await app.register(notificationRoutes, {
        prefix: '/notifications',
        notificationsRepo: deps.notificationsRepo,
        pushService: deps.pushService,
        authenticate: deps.authenticate,
    });

    await app.register(statusRoutes, {
        prefix: '/statuses',
        statusesRepo: deps.statusesRepo,
        usersRepo: deps.usersRepo,
        authenticate: deps.authenticate,
    });

    await app.register(adminRoutes, {
        prefix: '/admin',
        adminService: deps.adminService,
        requireAdmin: deps.requireAdmin,
        requireSuperAdmin: deps.requireSuperAdmin,
    });
}

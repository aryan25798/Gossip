import type { FastifyInstance, preHandlerHookHandler } from 'fastify';
import type { AppConfig } from '../../config/env.js';
import { createAiController } from '../../controllers/ai.controller.js';
import type { AiService } from '../../services/ai.service.js';
import type { ChatsRepository } from '../../repositories/chats.repo.js';

export async function aiRoutes(
    app: FastifyInstance,
    opts: {
        aiService: AiService;
        chatsRepo?: ChatsRepository;
        authenticate: preHandlerHookHandler;
        appConfig: AppConfig;
    }
) {
    const ctrl = createAiController(opts.aiService, opts.chatsRepo, {
        supabaseUrl: opts.appConfig.supabaseUrl,
    });
    app.addHook('preHandler', opts.authenticate);

    app.get('/status', ctrl.status);
    app.post(
        '/summarize',
        { config: { rateLimit: { max: opts.appConfig.aiRateLimitMax, timeWindow: opts.appConfig.rateLimitWindowMs } } },
        ctrl.summarize
    );
    app.post(
        '/smart-replies',
        { config: { rateLimit: { max: opts.appConfig.aiRateLimitMax, timeWindow: opts.appConfig.rateLimitWindowMs } } },
        ctrl.smartReplies
    );
    app.post(
        '/chat',
        { config: { rateLimit: { max: opts.appConfig.aiRateLimitMax, timeWindow: opts.appConfig.rateLimitWindowMs } } },
        ctrl.chat
    );
    app.post(
        '/assist',
        { config: { rateLimit: { max: opts.appConfig.aiRateLimitMax, timeWindow: opts.appConfig.rateLimitWindowMs } } },
        ctrl.assist
    );
    app.post(
        '/transcribe',
        { config: { rateLimit: { max: opts.appConfig.aiRateLimitMax, timeWindow: opts.appConfig.rateLimitWindowMs } } },
        ctrl.transcribe
    );
}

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
    const aiLimit = {
        config: {
            rateLimit: {
                max: opts.appConfig.aiRateLimitMax,
                timeWindow: opts.appConfig.rateLimitWindowMs,
            },
        },
    };

    app.addHook('preHandler', opts.authenticate);

    app.get('/status', ctrl.status);
    app.post('/summarize', aiLimit, ctrl.summarize);
    app.post('/smart-replies', aiLimit, ctrl.smartReplies);
    app.post('/chat', aiLimit, ctrl.chat);
    app.post('/chat/stream', aiLimit, ctrl.streamChat);
    app.post('/assist', aiLimit, ctrl.assist);
    app.post('/transcribe', aiLimit, ctrl.transcribe);
    app.post('/vision', aiLimit, ctrl.vision);
    app.post('/image', aiLimit, ctrl.generateImage);

    // Persistent AI Conversations
    app.get('/conversations', ctrl.listConversations);
    app.post('/conversations', ctrl.createConversation);
    app.get('/conversations/:id', ctrl.getConversation);
    app.delete('/conversations/:id', ctrl.deleteConversation);
    app.post('/conversations/:id/messages/stream', aiLimit, ctrl.streamConversationMessage);
    app.patch('/messages/:messageId/feedback', ctrl.setFeedback);

    // Encrypted BYOK Credentials
    app.get('/credentials', ctrl.listCredentials);
    app.put('/credentials/:provider', ctrl.saveCredential);
    app.delete('/credentials/:provider', ctrl.deleteCredential);
    app.post('/credentials/:provider/test', aiLimit, ctrl.testCredential);

    // Optional User AI Memory
    app.get('/memory', ctrl.listMemory);
    app.put('/memory', ctrl.upsertMemory);
    app.delete('/memory', ctrl.clearMemory);
}

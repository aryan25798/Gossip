import type { FastifyInstance, preHandlerHookHandler } from 'fastify';
import { createChatsController } from '../../controllers/chats.controller.js';
import type { ChatService } from '../../services/chat.service.js';

export async function chatRoutes(
    app: FastifyInstance,
    opts: {
        chatService: ChatService;
        authenticate: preHandlerHookHandler;
    }
) {
    const ctrl = createChatsController(opts.chatService);
    app.addHook('preHandler', opts.authenticate);

    app.get('/', ctrl.listChats);
    app.post('/direct', ctrl.openDirect);
    app.post('/group', ctrl.createGroup);
    app.get('/:chatId/messages', ctrl.listMessages);
    app.post('/:chatId/messages', ctrl.sendMessage);
    app.patch('/:chatId/mute', ctrl.setMute);
    app.patch('/:chatId/archive', ctrl.setArchive);
}

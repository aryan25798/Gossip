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
    app.post('/:chatId/messages/forward', ctrl.forwardMessage);
    app.patch('/:chatId/messages/:messageId', ctrl.editMessage);
    app.delete('/:chatId/messages/:messageId', ctrl.deleteMessage);
    app.post('/:chatId/messages/:messageId/reactions', ctrl.toggleReaction);

    app.post('/:chatId/delivered', ctrl.markDelivered);
    app.post('/:chatId/read', ctrl.markRead);
    app.patch('/:chatId/pin', ctrl.setPin);
    app.patch('/:chatId/mute', ctrl.setMute);
    app.patch('/:chatId/archive', ctrl.setArchive);
    app.delete('/:chatId/history', ctrl.clearHistory);

    app.post('/:chatId/members', ctrl.addGroupMembers);
    app.delete('/:chatId/members/:memberId', ctrl.removeGroupMember);
    app.patch('/:chatId/members/:memberId/role', ctrl.updateGroupMemberRole);
    app.post('/:chatId/leave', ctrl.leaveGroup);
}

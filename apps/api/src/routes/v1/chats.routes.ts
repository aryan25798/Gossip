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
    app.get('/search', ctrl.searchGlobalMessages);
    app.get('/starred', ctrl.listStarredMessages);
    app.post('/direct', ctrl.openDirect);
    app.post('/group', ctrl.createGroup);

    app.get('/:chatId/search', ctrl.searchConversationMessages);
    app.get('/:chatId/pinned', ctrl.listPinnedMessages);
    app.get('/:chatId/starred', ctrl.listStarredMessages);
    app.post('/:chatId/reports', ctrl.reportMessage);

    app.get('/:chatId/messages', ctrl.listMessages);
    app.post('/:chatId/messages', ctrl.sendMessage);
    app.post('/:chatId/messages/forward', ctrl.forwardMessage);
    app.patch('/:chatId/messages/:messageId', ctrl.editMessage);
    app.delete('/:chatId/messages/:messageId', ctrl.deleteMessage);
    app.post('/:chatId/messages/:messageId/reactions', ctrl.toggleReaction);
    app.patch('/:chatId/messages/:messageId/pin', ctrl.pinMessage);
    app.post('/:chatId/messages/:messageId/star', ctrl.starMessage);
    app.delete('/:chatId/messages/:messageId/star', ctrl.unstarMessage);

    app.post('/:chatId/delivered', ctrl.markDelivered);
    app.post('/:chatId/read', ctrl.markRead);
    app.patch('/:chatId/pin', ctrl.setPin);
    app.patch('/:chatId/mute', ctrl.setMute);
    app.patch('/:chatId/archive', ctrl.setArchive);
    app.patch('/:chatId/disappearing', ctrl.setDisappearing);
    app.patch('/:chatId/ai', ctrl.setGroupAi);
    app.post('/:chatId/ai-mention', ctrl.aiMention);
    app.delete('/:chatId/history', ctrl.clearHistory);

    app.get('/:chatId/polls', ctrl.listPolls);
    app.post('/:chatId/polls', ctrl.createPoll);
    app.post('/:chatId/polls/:pollId/vote', ctrl.votePoll);
    app.post('/:chatId/polls/:pollId/close', ctrl.closePoll);

    app.post('/:chatId/members', ctrl.addGroupMembers);
    app.delete('/:chatId/members/:memberId', ctrl.removeGroupMember);
    app.patch('/:chatId/members/:memberId/role', ctrl.updateGroupMemberRole);
    app.post('/:chatId/leave', ctrl.leaveGroup);
}

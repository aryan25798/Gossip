import type { FastifyReply, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { sendSuccess } from '../plugins/errorHandler.js';
import type { NotificationsRepository } from '../repositories/notifications.repo.js';

const ListQuerySchema = z.object({
    page: z.coerce.number().int().min(1).optional().default(1),
    pageSize: z.coerce.number().int().min(1).max(100).optional().default(20),
    unreadOnly: z.coerce.boolean().optional().default(false),
});

const IdParamSchema = z.object({
    notificationId: z.string().uuid(),
});

export function createNotificationsController(notificationsRepo: NotificationsRepository) {
    return {
        async list(request: FastifyRequest, reply: FastifyReply) {
            const query = ListQuerySchema.parse(request.query);
            const result = await notificationsRepo.listPaginated(request.user!.id, query);
            return sendSuccess(reply, result);
        },

        async markRead(request: FastifyRequest, reply: FastifyReply) {
            const { notificationId } = IdParamSchema.parse(request.params);
            await notificationsRepo.markRead(notificationId, request.user!.id);
            return sendSuccess(reply, { id: notificationId, isRead: true });
        },

        async markAllRead(request: FastifyRequest, reply: FastifyReply) {
            await notificationsRepo.markAllRead(request.user!.id);
            return sendSuccess(reply, { markedAll: true });
        },

        async remove(request: FastifyRequest, reply: FastifyReply) {
            const { notificationId } = IdParamSchema.parse(request.params);
            await notificationsRepo.deleteOne(notificationId, request.user!.id);
            return sendSuccess(reply, { deleted: true, id: notificationId });
        },
    };
}

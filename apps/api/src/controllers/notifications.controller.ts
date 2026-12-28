import type { FastifyReply, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { BadRequestError, ForbiddenError, sendSuccess } from '../plugins/errorHandler.js';
import type { NotificationsRepository } from '../repositories/notifications.repo.js';
import type { PushService } from '../services/push.service.js';

const ListQuerySchema = z.object({
    page: z.coerce.number().int().min(1).optional().default(1),
    pageSize: z.coerce.number().int().min(1).max(100).optional().default(20),
    unreadOnly: z.coerce.boolean().optional().default(false),
});

const IdParamSchema = z.object({
    notificationId: z.string().uuid(),
});

const SubscribeSchema = z.object({
    endpoint: z.string().url().max(2000),
    keys: z.object({
        p256dh: z.string().min(10).max(500),
        auth: z.string().min(6).max(300),
    }),
});

const UnsubscribeSchema = z.object({
    endpoint: z.string().url().max(2000),
});

const DispatchNotificationSchema = z.object({
    targetUserId: z.string().uuid(),
    title: z.string().trim().min(1).max(160),
    body: z.string().trim().min(1).max(500),
    type: z.enum([
        'new_message',
        'incoming_call',
        'missed_call',
        'friend_request',
        'friend_accepted',
        'group_invite',
        'status_update',
        'system',
    ]),
    data: z.record(z.unknown()).optional().default({}),
});

export function createNotificationsController(
    notificationsRepo: NotificationsRepository,
    pushService?: PushService
) {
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

        async vapidPublicKey(_request: FastifyRequest, reply: FastifyReply) {
            return sendSuccess(reply, {
                configured: Boolean(pushService?.isVapidConfigured()),
                publicKey: pushService?.getPublicKey() ?? null,
            });
        },

        async subscribe(request: FastifyRequest, reply: FastifyReply) {
            const body = SubscribeSchema.parse(request.body);
            const saved = await notificationsRepo.savePushSubscription({
                userId: request.user!.id,
                endpoint: body.endpoint,
                p256dhKey: body.keys.p256dh,
                authKey: body.keys.auth,
            });
            return sendSuccess(reply, { subscribed: true, id: saved.id }, 201);
        },

        async unsubscribe(request: FastifyRequest, reply: FastifyReply) {
            const body = UnsubscribeSchema.parse(request.body);
            await notificationsRepo.deletePushSubscription(request.user!.id, body.endpoint);
            return sendSuccess(reply, { unsubscribed: true });
        },

        async dispatch(request: FastifyRequest, reply: FastifyReply) {
            const body = DispatchNotificationSchema.parse(request.body);
            if (body.targetUserId === request.user!.id) {
                throw new BadRequestError('Cannot dispatch notification to self', 'SELF_NOTIFICATION_BLOCKED');
            }
            const isAdmin = request.user!.role === 'admin' || request.user!.role === 'superAdmin';
            if (body.type === 'system' && !isAdmin) {
                throw new ForbiddenError('Only administrators can dispatch system notifications', 'ADMIN_REQUIRED');
            }
            if (body.data && typeof body.data.url === 'string') {
                const rawUrl = body.data.url.trim();
                if (rawUrl && (!rawUrl.startsWith('/') || rawUrl.startsWith('//'))) {
                    throw new BadRequestError('Notification URL must be a safe relative path starting with /', 'INVALID_NOTIFICATION_URL');
                }
            }
            if (!pushService) {
                const created = await notificationsRepo.createNotification({
                    userId: body.targetUserId,
                    title: body.title,
                    body: body.body,
                    type: body.type,
                    data: body.data,
                });
                return sendSuccess(reply, { persistedCount: created.created ? 1 : 0, pushSentCount: 0 });
            }
            const result = await pushService.notifyUsers({
                recipientIds: [body.targetUserId],
                actorId: request.user!.id,
                title: body.title,
                body: body.body,
                type: body.type,
                data: body.data,
            });
            return sendSuccess(reply, result);
        },
    };
}

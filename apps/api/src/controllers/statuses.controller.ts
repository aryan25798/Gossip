import type { FastifyReply, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { NotFoundError, sendSuccess } from '../plugins/errorHandler.js';
import type { StatusesRepository } from '../repositories/statuses.repo.js';
import type { UsersRepository } from '../repositories/users.repo.js';

const CreateStatusSchema = z.object({
    type: z.enum(['text', 'image', 'video']),
    content: z.string().trim().min(1).max(2000),
    caption: z.string().max(500).optional().default(''),
    background: z.string().max(40).nullable().optional(),
});

const StatusParamSchema = z.object({
    statusId: z.string().uuid(),
});

export function createStatusesController(statusesRepo: StatusesRepository, usersRepo: UsersRepository) {
    return {
        async listFeed(request: FastifyRequest, reply: FastifyReply) {
            const userId = request.user!.id;
            const friendIds = await usersRepo.listAcceptedFriendIds(userId);
            const visibleUserIds = Array.from(new Set([userId, ...friendIds]));
            const statuses = await statusesRepo.listUnexpiredForUsers(visibleUserIds);
            return sendSuccess(reply, { statuses });
        },

        async create(request: FastifyRequest, reply: FastifyReply) {
            const body = CreateStatusSchema.parse(request.body);
            const status = await statusesRepo.createStatus(request.user!.id, body);
            return sendSuccess(reply, { status }, 201);
        },

        async remove(request: FastifyRequest, reply: FastifyReply) {
            const { statusId } = StatusParamSchema.parse(request.params);
            const deleted = await statusesRepo.deleteOwnStatus(statusId, request.user!.id);
            if (!deleted) {
                throw new NotFoundError('Status not found or not owned by current user');
            }
            return sendSuccess(reply, { deleted: true, id: statusId });
        },
    };
}

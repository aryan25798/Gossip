import type { FastifyReply, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { BadRequestError, ForbiddenError, NotFoundError, sendSuccess } from '../plugins/errorHandler.js';
import type { StatusesRepository, StatusViewerEntry } from '../repositories/statuses.repo.js';
import type { UsersRepository } from '../repositories/users.repo.js';

const CreateStatusSchema = z.object({
    type: z.enum(['text', 'image', 'video']),
    content: z.string().trim().min(1).max(2000),
    caption: z.string().max(500).optional().default(''),
    background: z.string().max(40).nullable().optional(),
    font: z.string().max(80).nullable().optional(),
    privacy: z.enum(['friends', 'only_me']).optional().default('friends'),
});

const ReactionSchema = z.object({
    emoji: z.string().trim().min(1).max(16),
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
            const rawStatuses = await statusesRepo.listUnexpiredForUsers(visibleUserIds);

            const statuses = rawStatuses
                .filter((row: Record<string, unknown>) => {
                    const isOwner = row.user_id === userId;
                    if (isOwner) return true;
                    return row.privacy !== 'only_me';
                })
                .map((row: Record<string, unknown>) => {
                    const rawViewers = Array.isArray(row.viewed_by) ? (row.viewed_by as StatusViewerEntry[]) : [];
                    const isOwner = row.user_id === userId;
                    return {
                        ...row,
                        viewed_by: isOwner ? rawViewers : undefined,
                        viewerHasViewed: isOwner ? true : rawViewers.some((v) => v.userId === userId),
                    };
                });

            return sendSuccess(reply, { statuses });
        },

        async create(request: FastifyRequest, reply: FastifyReply) {
            const body = CreateStatusSchema.parse(request.body);
            if (body.type === 'image' || body.type === 'video') {
                if (!/^https?:\/\//i.test(body.content)) {
                    throw new BadRequestError('Media status content must be a valid HTTP(S) URL', 'INVALID_MEDIA_URL');
                }
            }
            const status = await statusesRepo.createStatus(request.user!.id, body);
            return sendSuccess(reply, { status }, 201);
        },

        async react(request: FastifyRequest, reply: FastifyReply) {
            const userId = request.user!.id;
            const { statusId } = StatusParamSchema.parse(request.params);
            const { emoji } = ReactionSchema.parse(request.body);
            const existing = await statusesRepo.findById(statusId);
            if (!existing || new Date(String(existing.expires_at)).getTime() <= Date.now()) {
                throw new NotFoundError('Status not found or expired');
            }
            if (existing.user_id !== userId) {
                const friendIds = await usersRepo.listAcceptedFriendIds(userId);
                if (!friendIds.includes(String(existing.user_id))) {
                    throw new ForbiddenError('Only accepted friends can react to this status', 'NOT_FRIEND');
                }
            }
            const res = await statusesRepo.toggleReaction(statusId, userId, emoji);
            return sendSuccess(reply, res);
        },

        async recordView(request: FastifyRequest, reply: FastifyReply) {
            const userId = request.user!.id;
            const { statusId } = StatusParamSchema.parse(request.params);
            const existing = await statusesRepo.findById(statusId);
            if (!existing || new Date(String(existing.expires_at)).getTime() <= Date.now()) {
                throw new NotFoundError('Status not found or expired');
            }

            if (existing.user_id === userId) {
                return sendSuccess(reply, { recorded: false, selfView: true });
            }

            const friendIds = await usersRepo.listAcceptedFriendIds(userId);
            if (!friendIds.includes(String(existing.user_id))) {
                throw new ForbiddenError('Only accepted friends can view this status', 'NOT_FRIEND');
            }

            const viewerProfile = await usersRepo.findById(userId);
            const updatedViewers = await statusesRepo.recordView(statusId, {
                userId,
                displayName: viewerProfile?.displayName || 'Friend',
                photoURL: viewerProfile?.photoURL || null,
            });

            return sendSuccess(reply, { recorded: true, viewedByCount: updatedViewers.length });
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

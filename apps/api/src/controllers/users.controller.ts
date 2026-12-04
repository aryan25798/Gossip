import type { FastifyReply, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { sendSuccess } from '../plugins/errorHandler.js';
import type { UserService } from '../services/user.service.js';

const SearchQuerySchema = z.object({
    q: z.string().max(100).optional().default(''),
    limit: z.coerce.number().int().min(1).max(50).optional().default(20),
});

const UpdateProfileSchema = z.object({
    displayName: z.string().trim().min(1).max(80).optional(),
    aboutStatus: z.string().trim().max(240).optional(),
    avatarUrl: z.string().url().max(1000).nullable().optional(),
});

const LocationSchema = z.object({
    latitude: z.number().min(-90).max(90),
    longitude: z.number().min(-180).max(180),
    platform: z.string().max(100).optional(),
    userAgent: z.string().max(300).optional(),
});

export function createUsersController(userService: UserService) {
    return {
        async me(request: FastifyRequest, reply: FastifyReply) {
            const profile = await userService.getProfile(request.user!.id);
            return sendSuccess(reply, { user: profile });
        },

        async search(request: FastifyRequest, reply: FastifyReply) {
            const { q, limit } = SearchQuerySchema.parse(request.query);
            const users = await userService.searchUsers(q, request.user!.id, limit);
            return sendSuccess(reply, { users });
        },

        async updateProfile(request: FastifyRequest, reply: FastifyReply) {
            const body = UpdateProfileSchema.parse(request.body);
            const user = await userService.updateProfile(request.user!.id, body);
            return sendSuccess(reply, { user });
        },

        async updateLocation(request: FastifyRequest, reply: FastifyReply) {
            const body = LocationSchema.parse(request.body);
            const res = await userService.updateLocation(request.user!.id, body);
            return sendSuccess(reply, res);
        },
    };
}

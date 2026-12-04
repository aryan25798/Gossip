import { BadRequestError } from '../plugins/errorHandler.js';
import type { UsersRepository } from '../repositories/users.repo.js';

export function createUserService(usersRepo: UsersRepository) {
    return {
        async getProfile(userId: string) {
            return usersRepo.findById(userId);
        },

        async searchUsers(query: string, currentUserId: string, limit = 20) {
            if (!query || query.trim().length === 0) return [];
            return usersRepo.searchUsers(query, currentUserId, Math.min(Math.max(limit, 1), 50));
        },

        async updateProfile(
            userId: string,
            input: { displayName?: string; aboutStatus?: string; avatarUrl?: string | null }
        ) {
            if (
                input.displayName === undefined &&
                input.aboutStatus === undefined &&
                input.avatarUrl === undefined
            ) {
                throw new BadRequestError('At least one profile field is required');
            }
            return usersRepo.updateProfile(userId, input);
        },

        async updateLocation(
            userId: string,
            input: { latitude: number; longitude: number; platform?: string; userAgent?: string }
        ) {
            if (input.latitude < -90 || input.latitude > 90 || input.longitude < -180 || input.longitude > 180) {
                throw new BadRequestError('Coordinates out of valid geographic bounds');
            }
            await usersRepo.upsertLocation(userId, input);
            return { updated: true };
        },
    };
}

export type UserService = ReturnType<typeof createUserService>;

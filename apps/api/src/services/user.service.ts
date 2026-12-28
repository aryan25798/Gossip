import type { UserPreferences } from '@gossip/shared';
import { BadRequestError } from '../plugins/errorHandler.js';
import type { UsersRepository } from '../repositories/users.repo.js';

export function createUserService(usersRepo: UsersRepository) {
    return {
        async getProfile(userId: string) {
            return usersRepo.findById(userId);
        },

        async searchUsers(query: string, currentUserId: string, limit = 20) {
            if (!query || query.trim().length === 0) return [];
            const [results, blocked] = await Promise.all([
                usersRepo.searchUsers(query, currentUserId, Math.min(Math.max(limit, 1), 50)),
                usersRepo.listBlockedUsers(currentUserId),
            ]);
            const blockedIds = new Set(blocked.map((b) => b.id));
            return results.filter((u) => !blockedIds.has(u.id));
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

        async getPreferences(userId: string) {
            return usersRepo.getPreferences(userId);
        },

        async updatePreferences(userId: string, patch: Partial<UserPreferences>) {
            return usersRepo.updatePreferences(userId, patch);
        },

        async listBlocked(userId: string) {
            return usersRepo.listBlockedUsers(userId);
        },

        async unblockUser(userId: string, targetUserId: string) {
            await usersRepo.unblockUser(userId, targetUserId);
            return { unblocked: true, targetUserId };
        },

        async exportData(userId: string) {
            return usersRepo.exportUserData(userId);
        },

        async requestDeletion(userId: string, reason?: string) {
            return usersRepo.requestAccountDeletion(userId, reason);
        },
    };
}

export type UserService = ReturnType<typeof createUserService>;

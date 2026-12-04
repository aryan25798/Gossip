import type { FastifyRequest } from 'fastify';
import type { UserRole } from '@gossip/shared';
import { ForbiddenError, ServiceUnavailableError, UnauthorizedError } from '../plugins/errorHandler.js';
import type { SupabaseBackend } from '../plugins/supabase.js';

export interface AuthenticatedUser {
    id: string;
    uid: string;
    email: string;
    displayName: string;
    photoURL: string | null;
    role: UserRole;
    isBanned: boolean;
    isAdmin: boolean;
    superAdmin: boolean;
}

declare module 'fastify' {
    interface FastifyRequest {
        user?: AuthenticatedUser;
        accessToken?: string;
    }
}

export interface UserAuthLookup {
    id: string;
    email: string | null;
    display_name: string | null;
    avatar_url: string | null;
    role: string | null;
    is_banned: boolean | null;
}

export interface AuthDependencies {
    supabase: SupabaseBackend;
    findUserById(userId: string): Promise<UserAuthLookup | null>;
}

export function extractBearerToken(authorizationHeader: string | undefined): string | null {
    if (!authorizationHeader) return null;
    const match = /^Bearer\s+(.+)$/i.exec(authorizationHeader.trim());
    return match ? match[1].trim() : null;
}

export function buildAuthMiddleware(deps: AuthDependencies) {
    async function authenticate(request: FastifyRequest): Promise<void> {
        const token = extractBearerToken(request.headers.authorization);
        if (!token) {
            throw new UnauthorizedError('Missing or malformed Authorization Bearer token');
        }

        if (!deps.supabase.isConfigured) {
            throw new ServiceUnavailableError(
                'Authentication service is not configured on the server',
                'SUPABASE_UNCONFIGURED'
            );
        }

        const identity = await deps.supabase.verifyAccessToken(token);
        if (!identity?.id) {
            throw new UnauthorizedError('Invalid or expired session token', 'INVALID_TOKEN');
        }

        const dbUser = await deps.findUserById(identity.id);
        if (!dbUser) {
            throw new UnauthorizedError('User profile not provisioned', 'PROFILE_NOT_FOUND');
        }

        if (dbUser.is_banned) {
            throw new ForbiddenError('This account has been suspended by an administrator', 'ACCOUNT_BANNED');
        }

        const rawRole = dbUser.role;
        const role: UserRole =
            rawRole === 'superAdmin' || rawRole === 'admin' ? rawRole : 'user';

        request.accessToken = token;
        request.user = {
            id: dbUser.id,
            uid: dbUser.id,
            email: dbUser.email || identity.email || '',
            displayName: dbUser.display_name || identity.email || 'User',
            photoURL: dbUser.avatar_url || null,
            role,
            isBanned: Boolean(dbUser.is_banned),
            isAdmin: role === 'admin' || role === 'superAdmin',
            superAdmin: role === 'superAdmin',
        };
    }

    async function requireAdmin(request: FastifyRequest): Promise<void> {
        await authenticate(request);
        if (!request.user?.isAdmin) {
            throw new ForbiddenError('Administrator privileges required', 'ADMIN_REQUIRED');
        }
    }

    async function requireSuperAdmin(request: FastifyRequest): Promise<void> {
        await authenticate(request);
        if (!request.user?.superAdmin) {
            throw new ForbiddenError('Super administrator privileges required', 'SUPER_ADMIN_REQUIRED');
        }
    }

    return {
        authenticate,
        requireAdmin,
        requireSuperAdmin,
    };
}

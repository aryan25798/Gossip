import type { FastifyError, FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import type { ApiErrorEnvelope, ApiSuccessEnvelope } from '@gossip/shared';
import { ZodError } from 'zod';
import type { AppConfig } from '../config/env.js';

export class AppError extends Error {
    public readonly statusCode: number;
    public readonly code: string;
    public readonly details?: unknown;

    constructor(statusCode: number, code: string, message: string, details?: unknown) {
        super(message);
        this.name = 'AppError';
        this.statusCode = statusCode;
        this.code = code;
        this.details = details;
    }
}

export class BadRequestError extends AppError {
    constructor(message = 'Invalid request payload', code = 'BAD_REQUEST', details?: unknown) {
        super(400, code, message, details);
    }
}

export class UnauthorizedError extends AppError {
    constructor(message = 'Authentication required', code = 'UNAUTHORIZED') {
        super(401, code, message);
    }
}

export class ForbiddenError extends AppError {
    constructor(message = 'Access denied', code = 'FORBIDDEN') {
        super(403, code, message);
    }
}

export class NotFoundError extends AppError {
    constructor(message = 'Resource not found', code = 'NOT_FOUND') {
        super(404, code, message);
    }
}

export class ConflictError extends AppError {
    constructor(message = 'Resource conflict', code = 'CONFLICT') {
        super(409, code, message);
    }
}

export class ServiceUnavailableError extends AppError {
    constructor(message = 'Service temporarily unavailable', code = 'SERVICE_UNAVAILABLE', details?: unknown) {
        super(503, code, message, details);
    }
}

export function sendSuccess<T>(
    reply: FastifyReply,
    data: T,
    statusCode = 200,
    meta?: Record<string, unknown>
) {
    const payload: ApiSuccessEnvelope<T> = meta ? { ok: true, data, meta } : { ok: true, data };
    return reply.status(statusCode).send(payload);
}

export function formatErrorEnvelope(
    request: FastifyRequest,
    code: string,
    message: string,
    details?: unknown
): ApiErrorEnvelope {
    return {
        ok: false,
        error: {
            code,
            message,
            ...(details !== undefined ? { details } : {}),
            requestId: String(request.id),
        },
    };
}

export function registerErrorHandlers(app: FastifyInstance, config: AppConfig) {
    app.setNotFoundHandler((request, reply) => {
        return reply
            .status(404)
            .send(formatErrorEnvelope(request, 'ROUTE_NOT_FOUND', `Route ${request.method} ${request.url} not found`));
    });

    app.setErrorHandler((error: FastifyError | Error, request, reply) => {
        if (error instanceof AppError) {
            return reply
                .status(error.statusCode)
                .send(formatErrorEnvelope(request, error.code, error.message, error.details));
        }

        if (error instanceof ZodError) {
            const issues = error.issues.map((i) => ({
                path: i.path.join('.'),
                message: i.message,
            }));
            return reply
                .status(400)
                .send(formatErrorEnvelope(request, 'VALIDATION_ERROR', 'Request validation failed', issues));
        }

        const fastifyErr = error as FastifyError;
        if (fastifyErr.code === 'FST_REQ_FILE_TOO_LARGE') {
            return reply
                .status(413)
                .send(formatErrorEnvelope(request, 'PAYLOAD_TOO_LARGE', 'Uploaded file exceeds size limit'));
        }

        if (fastifyErr.statusCode === 429) {
            return reply
                .status(429)
                .send(formatErrorEnvelope(request, 'RATE_LIMITED', fastifyErr.message || 'Too many requests'));
        }

        if (fastifyErr.validation) {
            return reply
                .status(400)
                .send(formatErrorEnvelope(request, 'VALIDATION_ERROR', fastifyErr.message, fastifyErr.validation));
        }

        const statusCode = fastifyErr.statusCode && fastifyErr.statusCode >= 400 ? fastifyErr.statusCode : 500;
        if (statusCode >= 500) {
            request.log.error({ err: error }, 'Unhandled server error');
        } else {
            request.log.warn({ err: error }, 'Client request error');
        }

        const publicMessage =
            statusCode >= 500 && config.nodeEnv === 'production'
                ? 'An unexpected internal error occurred'
                : error.message || 'Request failed';

        return reply
            .status(statusCode)
            .send(formatErrorEnvelope(request, fastifyErr.code || 'INTERNAL_ERROR', publicMessage));
    });
}

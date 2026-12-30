import path from 'node:path';
import { v4 as uuidv4 } from 'uuid';
import { BadRequestError, ForbiddenError, ServiceUnavailableError } from '../plugins/errorHandler.js';
import type { SupabaseBackend } from '../plugins/supabase.js';
import type { ChatsRepository } from '../repositories/chats.repo.js';

const ALLOWED_MIME_TYPES = new Set([
    'image/jpeg',
    'image/png',
    'image/webp',
    'image/gif',
    'video/mp4',
    'video/webm',
    'video/quicktime',
    'audio/mpeg',
    'audio/mp4',
    'audio/ogg',
    'audio/wav',
    'audio/webm',
    'application/pdf',
    'text/plain',
    'application/msword',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    'application/vnd.ms-excel',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
]);

const MIME_EXTENSION_MAP: Record<string, string[]> = {
    'image/jpeg': ['.jpg', '.jpeg'],
    'image/png': ['.png'],
    'image/webp': ['.webp'],
    'image/gif': ['.gif'],
    'video/mp4': ['.mp4'],
    'video/webm': ['.webm'],
    'video/quicktime': ['.mov'],
    'audio/mpeg': ['.mp3'],
    'audio/mp4': ['.m4a', '.mp4'],
    'audio/ogg': ['.ogg'],
    'audio/wav': ['.wav'],
    'audio/webm': ['.webm'],
    'application/pdf': ['.pdf'],
    'text/plain': ['.txt'],
    'application/msword': ['.doc'],
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document': ['.docx'],
    'application/vnd.ms-excel': ['.xls'],
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': ['.xlsx'],
};

export function normalizeMimeType(raw: string): string {
    return (raw || '').split(';')[0].trim().toLowerCase();
}

export function sanitizeFilename(rawName: string): string {
    const base = path.basename(rawName || 'file')
        .replace(/[^a-zA-Z0-9._-]/g, '_')
        .replace(/^\.+/, '');
    return base.slice(0, 120) || 'upload.bin';
}

export function validateMagicBytes(buffer: Buffer, mimeType: string): boolean {
    const normalized = normalizeMimeType(mimeType);
    if (buffer.length < 4) {
        return normalized === 'text/plain';
    }

    switch (normalized) {
        case 'image/jpeg':
            return buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
        case 'image/png':
            return buffer[0] === 0x89 && buffer[1] === 0x50 && buffer[2] === 0x4e && buffer[3] === 0x47;
        case 'image/gif':
            return buffer.subarray(0, 4).toString('ascii') === 'GIF8';
        case 'image/webp':
            return (
                buffer.length >= 12 &&
                buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
                buffer.subarray(8, 12).toString('ascii') === 'WEBP'
            );
        case 'application/pdf':
            return buffer.subarray(0, 5).toString('ascii') === '%PDF-';
        default:
            return true;
    }
}

export function validateUploadMetadata(input: {
    fileName: string;
    mimeType: string;
    fileSize: number;
    maxBytes: number;
}) {
    const mimeType = normalizeMimeType(input.mimeType);
    if (!ALLOWED_MIME_TYPES.has(mimeType)) {
        throw new BadRequestError(
            `Unsupported or unsafe file MIME type: ${input.mimeType}`,
            'UNSUPPORTED_MEDIA_TYPE'
        );
    }

    if (input.fileSize <= 0) {
        throw new BadRequestError('Uploaded file cannot be empty', 'EMPTY_FILE');
    }

    if (input.fileSize > input.maxBytes) {
        throw new BadRequestError(
            `File exceeds maximum allowed limit (${Math.round(input.maxBytes / (1024 * 1024))}MB)`,
            'FILE_TOO_LARGE'
        );
    }

    const safeName = sanitizeFilename(input.fileName);
    const ext = path.extname(safeName).toLowerCase();
    const expectedExts = MIME_EXTENSION_MAP[mimeType] || [];
    if (ext && expectedExts.length > 0 && !expectedExts.includes(ext)) {
        throw new BadRequestError(
            `File extension "${ext}" does not match declared MIME type "${mimeType}"`,
            'MIME_EXTENSION_MISMATCH'
        );
    }

    return {
        safeName,
        resolvedExt: ext || expectedExts[0] || '.bin',
        normalizedMimeType: mimeType,
    };
}

export function createMediaService(deps: {
    supabase: SupabaseBackend;
    chatsRepo: ChatsRepository;
    maxUploadBytes: number;
}) {
    return {
        async prepareUploadDescriptor(input: {
            userId: string;
            fileName: string;
            mimeType: string;
            fileSize: number;
            conversationId?: string;
        }) {
            if (input.conversationId) {
                const role = await deps.chatsRepo.getParticipantRole(input.conversationId, input.userId);
                if (!role) {
                    throw new ForbiddenError('Not a participant in target conversation', 'NOT_CHAT_MEMBER');
                }
            }

            const { safeName, resolvedExt } = validateUploadMetadata({
                fileName: input.fileName,
                mimeType: input.mimeType,
                fileSize: input.fileSize,
                maxBytes: deps.maxUploadBytes,
            });

            const scope = input.conversationId ? `chats/${input.conversationId}` : `users/${input.userId}`;
            const objectKey = `${scope}/${uuidv4()}${resolvedExt}`;

            return {
                bucket: 'novachat-media',
                uploadUrl: '/api/v1/media/upload',
                key: objectKey,
                safeFileName: safeName,
                maxBytes: deps.maxUploadBytes,
            };
        },

        async uploadBuffer(input: {
            userId: string;
            fileName: string;
            mimeType: string;
            buffer: Buffer;
            conversationId?: string;
        }) {
            if (!deps.supabase.isConfigured) {
                throw new ServiceUnavailableError('Storage service is not configured', 'STORAGE_UNCONFIGURED');
            }

            if (input.conversationId) {
                const role = await deps.chatsRepo.getParticipantRole(input.conversationId, input.userId);
                if (!role) {
                    throw new ForbiddenError('Not a participant in target conversation', 'NOT_CHAT_MEMBER');
                }
            }

            const { safeName, resolvedExt, normalizedMimeType } = validateUploadMetadata({
                fileName: input.fileName,
                mimeType: input.mimeType,
                fileSize: input.buffer.length,
                maxBytes: deps.maxUploadBytes,
            });

            if (!validateMagicBytes(input.buffer, normalizedMimeType)) {
                throw new BadRequestError('File signature does not match declared MIME type', 'INVALID_FILE_SIGNATURE');
            }

            const scope = input.conversationId ? `chats/${input.conversationId}` : `users/${input.userId}`;
            const objectKey = `${scope}/${uuidv4()}${resolvedExt}`;
            const client = deps.supabase.getAdminClient();

            const { error } = await client.storage
                .from('novachat-media')
                .upload(objectKey, input.buffer, {
                    contentType: normalizedMimeType,
                    upsert: false,
                });

            if (error) {
                throw new ServiceUnavailableError(`Media upload failed: ${error.message}`, 'STORAGE_UPLOAD_FAILED');
            }

            const { data: publicUrlData } = client.storage.from('novachat-media').getPublicUrl(objectKey);

            return {
                url: publicUrlData.publicUrl,
                key: objectKey,
                fileName: safeName,
                mimeType: normalizedMimeType,
                size: input.buffer.length,
            };
        },
    };
}

export type MediaService = ReturnType<typeof createMediaService>;

import type { FastifyReply, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { BadRequestError, sendSuccess } from '../plugins/errorHandler.js';
import type { MediaService } from '../services/media.service.js';

const PresignedRequestSchema = z.object({
    fileName: z.string().trim().min(1).max(255),
    fileType: z.string().trim().min(3).max(120),
    fileSize: z.coerce.number().int().positive(),
    conversationId: z.string().uuid().optional(),
});

export function createMediaController(mediaService: MediaService) {
    return {
        async prepareDescriptor(request: FastifyRequest, reply: FastifyReply) {
            const body = PresignedRequestSchema.parse(request.body);
            const descriptor = await mediaService.prepareUploadDescriptor({
                userId: request.user!.id,
                fileName: body.fileName,
                mimeType: body.fileType,
                fileSize: body.fileSize,
                conversationId: body.conversationId,
            });
            return sendSuccess(reply, descriptor);
        },

        async upload(request: FastifyRequest, reply: FastifyReply) {
            const filePart = await request.file();
            if (!filePart) {
                throw new BadRequestError('Multipart file field is required', 'MISSING_FILE');
            }

            const conversationField = filePart.fields?.conversationId;
            let conversationId: string | undefined;
            if (conversationField && 'value' in conversationField && typeof conversationField.value === 'string') {
                const parsedId = z.string().uuid().safeParse(conversationField.value.trim());
                if (!parsedId.success) {
                    throw new BadRequestError('Invalid conversationId UUID', 'VALIDATION_ERROR');
                }
                conversationId = parsedId.data;
            }

            const buffer = await filePart.toBuffer();
            const uploaded = await mediaService.uploadBuffer({
                userId: request.user!.id,
                fileName: filePart.filename,
                mimeType: filePart.mimetype,
                buffer,
                conversationId,
            });

            return sendSuccess(reply, uploaded, 201);
        },
    };
}

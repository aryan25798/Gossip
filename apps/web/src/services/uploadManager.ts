import * as tus from 'tus-js-client';
import {
    MAX_FILE_SIZE_BYTES,
    DEFAULT_TUS_CHUNK_BYTES,
    SAFE_MEDIA_MIME_TYPES,
} from '@gossip/shared';
import { supabase, SUPABASE_URL, isSupabaseConfigured } from '../supabase';
import { apiRequest, isApiConfigured } from '../lib/apiClient';

export const MAX_FILE_SIZE = MAX_FILE_SIZE_BYTES;
export const DEFAULT_CHUNK_SIZE = DEFAULT_TUS_CHUNK_BYTES;
export const ALLOWED_MIME_TYPES = SAFE_MEDIA_MIME_TYPES;

export function normalizeMimeType(raw?: string | null): string {
    return (raw || '').split(';')[0].trim().toLowerCase();
}

export interface UploadProgressEvent {
    bytesUploaded: number;
    bytesTotal: number;
    percentage: number;
    uploadId: string;
}

export interface UploadResult {
    uploadId: string;
    publicUrl: string;
    path: string;
    bucket: string;
    size: number;
    mimeType: string;
    fileName: string;
}

export interface UploadResumableParams {
    file: File;
    bucket?: string;
    objectPath: string;
    conversationId?: string;
    onProgress?: (event: UploadProgressEvent) => void;
    signal?: AbortSignal | null;
    uploadId?: string | null;
}

interface ActiveUploadRecord {
    upload: tus.Upload;
    file: File;
    objectPath: string;
    bucket: string;
}

export class UploadManager {
    private activeUploads = new Map<string, ActiveUploadRecord>();

    validateFile(file: File | null | undefined): file is File {
        if (!file) throw new Error('No file provided for upload.');
        if (file.size > MAX_FILE_SIZE) {
            throw new Error(`File size (${(file.size / (1024 * 1024)).toFixed(1)}MB) exceeds maximum limit of 50MB.`);
        }
        if (file.size === 0) {
            throw new Error('Zero-byte empty files cannot be uploaded.');
        }
        const normalizedType = normalizeMimeType(file.type);
        if (normalizedType && !ALLOWED_MIME_TYPES.includes(normalizedType)) {
            throw new Error(`Unsupported or unsafe file type (${file.type}).`);
        }
        return true;
    }

    async uploadResumable({
        file,
        bucket = 'novachat-media',
        objectPath,
        conversationId,
        onProgress = () => {},
        signal = null,
        uploadId = null,
    }: UploadResumableParams): Promise<UploadResult> {
        if (!isSupabaseConfigured) {
            throw new Error('Supabase storage is not configured.');
        }
        this.validateFile(file);

        const id = uploadId || `upl_${Date.now()}_${Math.random().toString(36).substring(2, 9)}`;
        const session = (await supabase.auth.getSession()).data.session;
        const authToken = session?.access_token;
        if (!authToken) {
            throw new Error('Authentication required before uploading media.');
        }

        const contentType = normalizeMimeType(file.type) || 'application/octet-stream';

        if (isApiConfigured) {
            await apiRequest('/media/presigned-url', {
                method: 'POST',
                body: {
                    fileName: file.name,
                    fileType: contentType,
                    fileSize: file.size,
                    ...(conversationId ? { conversationId } : {}),
                },
            });
        }

        return new Promise<UploadResult>((resolve, reject) => {
            const upload = new tus.Upload(file, {
                endpoint: `${SUPABASE_URL}/storage/v1/upload/resumable`,
                retryDelays: [0, 1000, 3000, 5000, 10000],
                headers: {
                    authorization: `Bearer ${authToken}`,
                    'x-upsert': 'true',
                },
                uploadDataDuringCreation: true,
                removeFingerprintOnSuccess: true,
                metadata: {
                    bucketName: bucket,
                    objectName: objectPath,
                    contentType,
                    cacheControl: '3600',
                },
                chunkSize: DEFAULT_CHUNK_SIZE,
                onError: (error: Error) => {
                    this.activeUploads.delete(id);
                    reject(error);
                },
                onProgress: (bytesUploaded: number, bytesTotal: number) => {
                    const percentage = bytesTotal > 0 ? Math.min(100, Math.round((bytesUploaded / bytesTotal) * 100)) : 0;
                    onProgress({
                        bytesUploaded,
                        bytesTotal,
                        percentage,
                        uploadId: id,
                    });
                },
                onSuccess: () => {
                    this.activeUploads.delete(id);
                    const { data: { publicUrl } } = supabase.storage.from(bucket).getPublicUrl(objectPath);
                    resolve({
                        uploadId: id,
                        publicUrl,
                        path: objectPath,
                        bucket,
                        size: file.size,
                        mimeType: contentType,
                        fileName: file.name,
                    });
                },
            });

            this.activeUploads.set(id, {
                upload,
                file,
                objectPath,
                bucket,
            });

            if (signal) {
                signal.addEventListener('abort', () => {
                    upload.abort();
                    this.activeUploads.delete(id);
                    reject(new Error('Upload cancelled by user.'));
                });
            }

            upload
                .findPreviousUploads()
                .then((previousUploads) => {
                    if (previousUploads.length > 0) {
                        upload.resumeFromPreviousUpload(previousUploads[0]);
                    }
                    upload.start();
                })
                .catch(() => {
                    upload.start();
                });
        });
    }

    pauseUpload(uploadId: string): boolean {
        const item = this.activeUploads.get(uploadId);
        if (!item) return false;
        item.upload.abort(false);
        return true;
    }

    resumeUpload(uploadId: string): boolean {
        const item = this.activeUploads.get(uploadId);
        if (!item) return false;
        item.upload.start();
        return true;
    }

    cancelUpload(uploadId: string): boolean {
        const item = this.activeUploads.get(uploadId);
        if (item) {
            item.upload.abort(true);
            this.activeUploads.delete(uploadId);
            return true;
        }
        return false;
    }
}

export const uploadManager = new UploadManager();

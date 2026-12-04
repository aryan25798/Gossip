import React, { createContext, useContext, useState, useCallback, useMemo } from 'react';
import type { UploadEntry } from '@gossip/shared';
import { uploadManager, type UploadResult } from '../services/uploadManager';

interface UploadOptions {
    bucket?: string;
    onProgress?: (percentage: number) => void;
}

interface FileUploadContextValue {
    uploads: Record<string, UploadEntry>;
    startUpload: (
        file: File,
        objectPath: string,
        options?: UploadOptions
    ) => Promise<{ uploadId: string; result: UploadResult }>;
    pauseUpload: (uploadId: string) => void;
    resumeUpload: (uploadId: string) => void;
    cancelUpload: (uploadId: string) => boolean;
    clearCompleted: () => void;
}

const FileUploadContext = createContext<FileUploadContextValue>({
    uploads: {},
    startUpload: async () => {
        throw new Error('FileUploadProvider is not mounted');
    },
    pauseUpload: () => {},
    resumeUpload: () => {},
    cancelUpload: () => false,
    clearCompleted: () => {},
});

export function useFileUpload() {
    return useContext(FileUploadContext);
}

export const FileUploadProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
    const [uploads, setUploads] = useState<Record<string, UploadEntry>>({});

    const startUpload = useCallback(async (file: File, objectPath: string, options: UploadOptions = {}) => {
        const uploadId = `upl_${Date.now()}_${Math.random().toString(36).substring(2, 9)}`;

        setUploads((prev) => ({
            ...prev,
            [uploadId]: {
                id: uploadId,
                fileName: file.name,
                fileSize: file.size,
                progress: 0,
                status: 'uploading',
                error: null,
            },
        }));

        try {
            const result = await uploadManager.uploadResumable({
                file,
                objectPath,
                bucket: options.bucket || 'novachat-media',
                uploadId,
                onProgress: ({ percentage }) => {
                    setUploads((prev) => {
                        const existing = prev[uploadId];
                        if (!existing) return prev;
                        return {
                            ...prev,
                            [uploadId]: {
                                ...existing,
                                progress: percentage,
                                status: percentage >= 100 ? 'completing' : 'uploading',
                            },
                        };
                    });
                    if (options.onProgress) options.onProgress(percentage);
                },
            });

            setUploads((prev) => {
                const existing = prev[uploadId];
                if (!existing) return prev;
                return {
                    ...prev,
                    [uploadId]: {
                        ...existing,
                        progress: 100,
                        status: 'completed',
                        error: null,
                        publicUrl: result.publicUrl,
                    },
                };
            });

            return { uploadId, result };
        } catch (error: unknown) {
            const msg = error instanceof Error ? error.message : 'Upload failed';
            setUploads((prev) => {
                const existing = prev[uploadId];
                if (!existing) return prev;
                return {
                    ...prev,
                    [uploadId]: {
                        ...existing,
                        status: 'error',
                        error: msg,
                    },
                };
            });
            throw error;
        }
    }, []);

    const pauseUpload = useCallback((uploadId: string) => {
        if (uploadManager.pauseUpload(uploadId)) {
            setUploads((prev) => {
                const existing = prev[uploadId];
                if (!existing) return prev;
                return {
                    ...prev,
                    [uploadId]: { ...existing, status: 'paused' },
                };
            });
        }
    }, []);

    const resumeUpload = useCallback((uploadId: string) => {
        if (uploadManager.resumeUpload(uploadId)) {
            setUploads((prev) => {
                const existing = prev[uploadId];
                if (!existing) return prev;
                return {
                    ...prev,
                    [uploadId]: { ...existing, status: 'uploading' },
                };
            });
        }
    }, []);

    const cancelUpload = useCallback((uploadId: string) => {
        const cancelled = uploadManager.cancelUpload(uploadId);
        setUploads((prev) => {
            if (!prev[uploadId]) return prev;
            const next = { ...prev };
            delete next[uploadId];
            return next;
        });
        return cancelled;
    }, []);

    const clearCompleted = useCallback(() => {
        setUploads((prev) => {
            const next: Record<string, UploadEntry> = {};
            for (const [id, item] of Object.entries(prev)) {
                if (item.status !== 'completed' && item.status !== 'error') {
                    next[id] = item;
                }
            }
            return next;
        });
    }, []);

    const value = useMemo(
        () => ({
            uploads,
            startUpload,
            pauseUpload,
            resumeUpload,
            cancelUpload,
            clearCompleted,
        }),
        [uploads, startUpload, pauseUpload, resumeUpload, cancelUpload, clearCompleted]
    );

    return <FileUploadContext.Provider value={value}>{children}</FileUploadContext.Provider>;
};

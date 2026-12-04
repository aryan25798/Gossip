export const GEMINI_BOT_ID = 'gemini_bot_v1';
export const SYSTEM_USER_ID = 'system_admin';
export const MSG_CHAR_LIMIT = 2000;
export const UPLOAD_SIZE_LIMIT_MB = 50;
export const MAX_FILE_SIZE_BYTES = UPLOAD_SIZE_LIMIT_MB * 1024 * 1024;
export const DEFAULT_TUS_CHUNK_BYTES = 6 * 1024 * 1024;

export const ROLES = {
    USER: 'user',
    ADMIN: 'admin',
    SUPER_ADMIN: 'superAdmin',
} as const;

export const CHAT_TYPES = {
    DIRECT: 'direct',
    PRIVATE: 'private',
    GROUP: 'group',
    GEMINI: 'gemini',
} as const;

export const CALL_STATUS = {
    RINGING: 'ringing',
    CONNECTED: 'connected',
    ONGOING: 'ongoing',
    ENDED: 'ended',
    MISSED: 'missed',
    REJECTED: 'rejected',
    CANCELLED: 'cancelled',
} as const;

export const SAFE_MEDIA_MIME_TYPES: readonly string[] = [
    'image/jpeg',
    'image/png',
    'image/webp',
    'image/gif',
    'video/mp4',
    'video/webm',
    'video/quicktime',
    'video/x-msvideo',
    'audio/mpeg',
    'audio/mp3',
    'audio/wav',
    'audio/ogg',
    'audio/webm',
    'audio/m4a',
    'audio/x-m4a',
    'application/pdf',
    'application/msword',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    'application/vnd.ms-excel',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    'application/vnd.ms-powerpoint',
    'application/vnd.openxmlformats-officedocument.presentationml.presentation',
    'text/plain',
    'application/zip',
    'application/x-zip-compressed',
] as const;

export const AVATAR_MIME_TYPES: readonly string[] = [
    'image/jpeg',
    'image/png',
    'image/webp',
    'image/gif',
] as const;

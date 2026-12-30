export type UserRole = 'user' | 'admin' | 'superAdmin';
export type FriendStatus = 'none' | 'friend' | 'sent' | 'received' | 'blocked';
export type ConversationType = 'direct' | 'group' | 'gemini';
export type ParticipantRole = 'member' | 'admin' | 'owner';
export type MessageType = 'text' | 'image' | 'video' | 'audio' | 'document' | 'file' | 'system' | 'poll';

export interface PollOption {
    id: string;
    text: string;
    voteCount: number;
    voterIds?: string[];
}

export interface PollSummary {
    id: string;
    conversationId: string;
    messageId: string;
    createdBy: string;
    question: string;
    options: PollOption[];
    allowMultiple: boolean;
    isClosed: boolean;
    totalVotes: number;
    myVotes: string[];
    createdAt: string;
}
export type MessageStatus = 'pending' | 'sent' | 'delivered' | 'read' | 'deleted' | 'flagged';
export type UploadStatus = 'uploading' | 'paused' | 'retrying' | 'completing' | 'completed' | 'error';

export interface UserProfile {
    id: string;
    uid: string;
    email: string;
    displayName: string;
    photoURL: string | null;
    aboutStatus: string;
    role: UserRole;
    isBanned?: boolean;
    isAdmin: boolean;
    superAdmin: boolean;
    lastSeen?: string | null;
    claimsSettled?: boolean;
}

export interface ParticipantSummary {
    displayName: string;
    photoURL: string | null;
    about?: string | null;
    aboutStatus?: string | null;
    email?: string | null;
    role?: ParticipantRole;
}

export interface ChatSummary {
    id: string;
    type: ConversationType;
    name: string;
    chatName: string;
    displayName: string;
    title?: string | null;
    photoURL: string | null;
    lastMessage: string | { text?: string; isSoftDeleted?: boolean } | null;
    lastMessageTimestamp: string | null;
    unreadCount: number;
    isPinned: boolean;
    isMuted: boolean;
    isArchived: boolean;
    disappearingTtlSeconds?: number;
    aiEnabled?: boolean;
    currentUserRole: ParticipantRole;
    chatRole: Record<string, ParticipantRole>;
    participants: string[];
    participantDetails: Array<Record<string, unknown>>;
    participantInfo: Record<string, ParticipantSummary>;
    otherUser?: {
        uid: string;
        id: string;
        displayName: string;
        photoURL: string | null;
        aboutStatus?: string | null;
        isGroup?: boolean;
    } | null;
}

export interface MessageItem {
    id: string;
    clientMessageId?: string;
    conversationId: string;
    senderId: string;
    senderName?: string;
    senderPhoto?: string | null;
    text: string;
    content: string;
    type: MessageType;
    mediaUrl?: string | null;
    fileUrl?: string | null;
    imageUrl?: string | null;
    videoUrl?: string | null;
    audioUrl?: string | null;
    fileName?: string;
    fileSize?: number | null;
    fileType?: string | null;
    status: MessageStatus;
    reactions: Record<string, string>;
    replyTo?: {
        id?: string | null;
        senderId: string;
        senderName?: string;
        text?: string;
        type?: string;
        isStatusReply?: boolean;
    } | null;
    isEdited?: boolean;
    isDeleted?: boolean;
    isSoftDeleted?: boolean;
    isPinned?: boolean;
    pinnedAt?: string | null;
    pinnedBy?: string | null;
    isStarred?: boolean;
    deletedFor?: string[];
    expiresAt?: string | null;
    poll?: PollSummary | null;
    timestamp: string;
}

export type AiAssistMode = 'rewrite' | 'tone' | 'translate' | 'explain' | 'action_items' | 'draft_reply';

export interface UserPreferences {
    showLastSeen: 'everyone' | 'friends' | 'nobody';
    showOnlineStatus: boolean;
    readReceipts: boolean;
    aiSmartReplies: boolean;
    aiTone: string;
    enterToSend: boolean;
    notifyMessages: boolean;
    notifyCalls: boolean;
    notifyFriendRequests: boolean;
    notifyStatus: boolean;
    notificationSound: boolean;
}

export interface UploadEntry {
    id: string;
    fileName: string;
    fileSize: number;
    progress: number;
    status: UploadStatus;
    error: string | null;
    publicUrl?: string;
}

export interface PresenceSnapshot {
    state: 'online' | 'offline';
    last_changed: string | null;
}

export interface PaginatedResult<T> {
    items: T[];
    totalCount: number;
    page: number;
    pageSize: number;
    totalPages: number;
    hasMore?: boolean;
}

export interface ApiSuccessEnvelope<T> {
    ok: true;
    data: T;
    meta?: Record<string, unknown>;
}

export interface ApiErrorEnvelope {
    ok: false;
    error: {
        code: string;
        message: string;
        details?: unknown;
        requestId: string;
    };
}

export type ApiResponse<T> = ApiSuccessEnvelope<T> | ApiErrorEnvelope;

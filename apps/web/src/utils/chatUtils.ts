import { GEMINI_BOT_ID } from '../constants';

export const getChatId = (currentUserId: string, otherUserId: string): string | null => {
    if (!currentUserId || !otherUserId) return null;
    return [currentUserId, otherUserId].sort().join('_');
};

export const isGeminiChat = (chatId: string): boolean => {
    return chatId.startsWith('gemini_') || chatId === GEMINI_BOT_ID;
};

import { supabase } from "../supabase";
import { chatService } from "./chatService";

export const subscribeToUserChats = (userId, callback, _limitCount = 30) => {
    if (!userId) return () => {};

    let isSubscribed = true;
    let isConnected = false;
    let disconnectPollInterval = null;

    const loadChats = async () => {
        if (!isSubscribed) return;
        try {
            const chats = await chatService.getUserChats(userId);
            if (isSubscribed) {
                callback(chats);
            }
        } catch (err) {
            console.error("[chatListService] Error loading chats:", err);
        }
    };

    const startDisconnectPolling = () => {
        if (disconnectPollInterval || !isSubscribed) return;
        disconnectPollInterval = setInterval(() => {
            if (!isConnected && isSubscribed) {
                loadChats();
            }
        }, 6000);
    };

    const stopDisconnectPolling = () => {
        if (disconnectPollInterval) {
            clearInterval(disconnectPollInterval);
            disconnectPollInterval = null;
        }
    };

    let debounceTimer = null;
    const scheduleLoadChats = () => {
        if (debounceTimer) clearTimeout(debounceTimer);
        debounceTimer = setTimeout(() => {
            debounceTimer = null;
            if (isSubscribed) loadChats();
        }, 400);
    };

    const handleVisibilityChange = () => {
        if (typeof document !== 'undefined' && document.visibilityState === 'visible' && isSubscribed) {
            scheduleLoadChats();
        }
    };

    const handleOnline = () => {
        if (isSubscribed) {
            scheduleLoadChats();
        }
    };

    if (typeof document !== 'undefined') {
        document.addEventListener('visibilitychange', handleVisibilityChange);
    }
    if (typeof window !== 'undefined') {
        window.addEventListener('online', handleOnline);
    }

    // Initial load
    let hasInitialSubscribed = false;
    loadChats();

    // Realtime channel on conversation_participants, conversations, and messages
    const channel = supabase
        .channel(`user_chats_${userId}`)
        .on(
            'postgres_changes',
            {
                event: '*',
                schema: 'public',
                table: 'conversation_participants',
                filter: `user_id=eq.${userId}`
            },
            () => {
                scheduleLoadChats();
            }
        )
        .on(
            'postgres_changes',
            {
                event: 'UPDATE',
                schema: 'public',
                table: 'conversations'
            },
            () => {
                scheduleLoadChats();
            }
        )
        .on(
            'postgres_changes',
            {
                event: 'INSERT',
                schema: 'public',
                table: 'messages'
            },
            () => {
                scheduleLoadChats();
            }
        )
        .on(
            'broadcast',
            { event: 'chat_updated' },
            () => {
                scheduleLoadChats();
            }
        )
        .subscribe((status) => {
            if (status === 'SUBSCRIBED') {
                isConnected = true;
                stopDisconnectPolling();
                if (hasInitialSubscribed) {
                    scheduleLoadChats();
                } else {
                    hasInitialSubscribed = true;
                }
            } else if (status === 'CLOSED' || status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
                isConnected = false;
                startDisconnectPolling();
            }
        });

    return () => {
        isSubscribed = false;
        if (debounceTimer) clearTimeout(debounceTimer);
        stopDisconnectPolling();
        if (typeof document !== 'undefined') {
            document.removeEventListener('visibilitychange', handleVisibilityChange);
        }
        if (typeof window !== 'undefined') {
            window.removeEventListener('online', handleOnline);
        }
        supabase.removeChannel(channel);
    };
};

export const createPrivateChat = async (currentUser, otherUser) => {
    const currentUserId = currentUser.uid || currentUser.id;
    const targetUserId = otherUser.uid || otherUser.id;
    return await chatService.createDirectChat(currentUserId, targetUserId);
};

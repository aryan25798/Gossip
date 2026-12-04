import React, { createContext, useContext, useEffect, useCallback, useMemo } from 'react';
import type { PresenceSnapshot } from '@gossip/shared';
import { supabase } from '../supabase';
import { useAuth } from './AuthContext';
import { usePresenceStore } from '../stores/usePresenceStore';

interface PresenceContextValue {
    getUserPresence: (userId: string, callback: (snap: PresenceSnapshot) => void) => () => void;
    updateActiveChat: (chatId: string | null) => void;
    activeChatId: string | null;
    isOnline: boolean;
}

const PresenceContext = createContext<PresenceContextValue>({
    getUserPresence: () => () => {},
    updateActiveChat: () => {},
    activeChatId: null,
    isOnline: false,
});

export function usePresence() {
    return useContext(PresenceContext);
}

export const PresenceProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
    const { currentUser } = useAuth();
    const userId = currentUser?.uid || currentUser?.id;

    const activeChatId = usePresenceStore((s) => s.activeChatId);
    const setActiveChatId = usePresenceStore((s) => s.setActiveChatId);
    const setOnlineUsers = usePresenceStore((s) => s.setOnlineUsers);
    const addOnlineUser = usePresenceStore((s) => s.addOnlineUser);
    const removeOnlineUser = usePresenceStore((s) => s.removeOnlineUser);
    const resetPresence = usePresenceStore((s) => s.resetPresence);
    const isSelfOnline = usePresenceStore((s) => (userId ? s.onlineUsers.has(userId) : false));

    const updateActiveChat = useCallback(
        (chatId: string | null) => {
            setActiveChatId(chatId);
        },
        [setActiveChatId]
    );

    useEffect(() => {
        if (!userId) {
            resetPresence();
            return;
        }

        const room = supabase.channel('online_users', {
            config: {
                presence: {
                    key: userId,
                },
            },
        });

        room
            .on('presence', { event: 'sync' }, () => {
                const newState = room.presenceState();
                setOnlineUsers(new Set(Object.keys(newState)));
            })
            .on('presence', { event: 'join' }, ({ key }) => {
                if (key) addOnlineUser(key);
            })
            .on('presence', { event: 'leave' }, ({ key }) => {
                if (key) removeOnlineUser(key);
            })
            .subscribe(async (status) => {
                if (status === 'SUBSCRIBED') {
                    await room.track({
                        user_id: userId,
                        online_at: new Date().toISOString(),
                    });
                }
            });

        return () => {
            room.untrack();
            supabase.removeChannel(room);
        };
    }, [userId, setOnlineUsers, addOnlineUser, removeOnlineUser, resetPresence]);

    // Subscribe directly to target user's key in Zustand without causing global context churn
    const getUserPresence = useCallback((targetUserId: string, callback: (snap: PresenceSnapshot) => void) => {
        if (!targetUserId) return () => {};

        const emit = (online: boolean) => {
            callback({
                state: online ? 'online' : 'offline',
                last_changed: null,
            });
        };

        let prevOnline = usePresenceStore.getState().onlineUsers.has(targetUserId);
        emit(prevOnline);

        const unsub = usePresenceStore.subscribe((state) => {
            const nextOnline = state.onlineUsers.has(targetUserId);
            if (nextOnline !== prevOnline) {
                prevOnline = nextOnline;
                emit(nextOnline);
            }
        });

        return unsub;
    }, []);

    const value = useMemo(
        () => ({
            getUserPresence,
            updateActiveChat,
            activeChatId,
            isOnline: isSelfOnline,
        }),
        [getUserPresence, updateActiveChat, activeChatId, isSelfOnline]
    );

    return <PresenceContext.Provider value={value}>{children}</PresenceContext.Provider>;
};

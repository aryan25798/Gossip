import { create } from 'zustand';

interface PresenceState {
    onlineUsers: Set<string>;
    activeChatId: string | null;
    setOnlineUsers: (users: Set<string>) => void;
    addOnlineUser: (userId: string) => void;
    removeOnlineUser: (userId: string) => void;
    setActiveChatId: (chatId: string | null) => void;
    resetPresence: () => void;
}

export const usePresenceStore = create<PresenceState>((set) => ({
    onlineUsers: new Set<string>(),
    activeChatId: null,
    setOnlineUsers: (users) => set({ onlineUsers: users }),
    addOnlineUser: (userId) =>
        set((state) => {
            if (state.onlineUsers.has(userId)) return state;
            const next = new Set(state.onlineUsers);
            next.add(userId);
            return { onlineUsers: next };
        }),
    removeOnlineUser: (userId) =>
        set((state) => {
            if (!state.onlineUsers.has(userId)) return state;
            const next = new Set(state.onlineUsers);
            next.delete(userId);
            return { onlineUsers: next };
        }),
    setActiveChatId: (chatId) => set({ activeChatId: chatId || null }),
    resetPresence: () => set({ onlineUsers: new Set<string>(), activeChatId: null }),
}));

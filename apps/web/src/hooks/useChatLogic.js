import { useState, useEffect, useCallback, useMemo, useRef } from "react";
import { v4 as uuidv4 } from "uuid";
import {
    subscribeToMessages,
    subscribeToTyping,
    sendMessage,
    loadOlderMessages,
    resetChatUnreadCount,
    listPinnedMessages,
    listStarredMessages,
    pinMessage as apiPinMessage,
    starMessage as apiStarMessage,
    unstarMessage as apiUnstarMessage,
} from "../services/chatService";
import { getUsersByIds } from "../services/userService";

function getMillis(t) {
    if (!t) return 0;
    if (typeof t.toMillis === 'function') return t.toMillis();
    if (t instanceof Date) return t.getTime();
    if (typeof t === 'string') return new Date(t).getTime();
    if (t.seconds) return t.seconds * 1000;
    return Number(t) || 0;
}

export function useChatLogic(chat, currentUser) {
    const chatId = chat?.id;
    const userId = currentUser?.uid || currentUser?.id;

    const [messages, setMessages] = useState([]);
    const [historyMessages, setHistoryMessages] = useState([]);
    const [loading, setLoading] = useState(true);
    const [loadingHistory, setLoadingHistory] = useState(false);
    const [hasMoreMessages, setHasMoreMessages] = useState(false);
    const [serverResults, setServerResults] = useState([]);
    const [pendingQueue, setPendingQueue] = useState([]);
    const [typingUsers, setTypingUsers] = useState({});
    const [extraProfiles, setExtraProfiles] = useState({});
    const [pinnedMessages, setPinnedMessages] = useState([]);
    const [starredIds, setStarredIds] = useState(() => new Set());
    const [initialUnreadCount, setInitialUnreadCount] = useState(0);
    const fetchedIdsRef = useRef(new Set());
    const initialUnreadCapturedRef = useRef(null);

    // Reset state cleanly on conversation switch (in effect, never render phase)
    useEffect(() => {
        setMessages([]);
        setHistoryMessages([]);
        setPendingQueue([]);
        setHasMoreMessages(false);
        setLoading(Boolean(chatId && userId));
        setServerResults([]);
        setTypingUsers({});
        setExtraProfiles({});
        setPinnedMessages([]);
        setStarredIds(new Set());
        fetchedIdsRef.current.clear();
        initialUnreadCapturedRef.current = null;
        if (chatId && typeof chat?.unreadCount === 'number' && chat.unreadCount > 0) {
            setInitialUnreadCount(chat.unreadCount);
            initialUnreadCapturedRef.current = chat.unreadCount;
        } else {
            setInitialUnreadCount(0);
        }
    }, [chatId, userId]); // eslint-disable-line react-hooks/exhaustive-deps

    // 1. Message Subscription via Supabase Realtime
    useEffect(() => {
        if (!chatId || !userId) return;

        resetChatUnreadCount(chatId, userId);
        let isMounted = true;

        const unsubscribe = subscribeToMessages(chatId, userId, (newMessages) => {
            if (!isMounted) return;
            setMessages(newMessages);
            setLoading(false);
            setHasMoreMessages(newMessages.length >= 50);
        });

        // Load pinned and starred metadata (graceful if migration 0003 not applied yet)
        listPinnedMessages(chatId, userId).then((list) => {
            if (isMounted) setPinnedMessages(list);
        });
        listStarredMessages(chatId, userId).then((list) => {
            if (isMounted) setStarredIds(new Set(list.map((m) => m.id)));
        });

        return () => {
            isMounted = false;
            unsubscribe();
        };
    }, [chatId, userId]);

    // 2. Typing Indicator Subscription via Broadcast
    useEffect(() => {
        if (!chatId || !userId) return;
        const unsubscribe = subscribeToTyping(chatId, userId, (activeTypersMap) => {
            setTypingUsers(activeTypersMap || {});
        });
        return () => unsubscribe();
    }, [chatId, userId]);

    // 3. Pagination: Load older messages
    const handleLoadMore = useCallback(async () => {
        if (!chatId || loadingHistory || !hasMoreMessages) return;
        const oldestMessage = historyMessages.length > 0 ? historyMessages[0] : messages[0];
        if (!oldestMessage) return;

        setLoadingHistory(true);
        try {
            const olderMsgs = await loadOlderMessages(chatId, oldestMessage.timestamp, 30, userId);
            if (olderMsgs.length < 30) setHasMoreMessages(false);
            if (olderMsgs.length > 0) {
                setHistoryMessages((prev) => {
                    const seen = new Set(prev.map((m) => m.id));
                    const fresh = olderMsgs.filter((m) => !seen.has(m.id));
                    return [...fresh, ...prev];
                });
            }
        } finally {
            setLoadingHistory(false);
        }
    }, [chatId, userId, historyMessages, messages, loadingHistory, hasMoreMessages]);

    // 4. Send Message with Optimistic Queue, Failed Status & Retry
    const dispatchSend = useCallback(
        async (messageId, text, replyContext, metadata) => {
            try {
                const sentMsg = await sendMessage(chatId, currentUser, text, replyContext, messageId, metadata);
                setPendingQueue((prev) => prev.filter((m) => m.id !== messageId && m.clientMessageId !== messageId));
                if (sentMsg) {
                    setMessages((prev) => {
                        const exists = prev.some(
                            (m) => m.id === sentMsg.id || (m.clientMessageId && m.clientMessageId === sentMsg.clientMessageId)
                        );
                        if (exists) {
                            return prev.map((m) =>
                                m.id === sentMsg.id || (sentMsg.clientMessageId && m.clientMessageId === sentMsg.clientMessageId)
                                    ? sentMsg
                                    : m
                            );
                        }
                        return [...prev, sentMsg];
                    });
                }
                return sentMsg;
            } catch (err) {
                console.error("Send failed:", err);
                const errMsg = err?.message || "Failed to send";
                setPendingQueue((prev) =>
                    prev.map((m) =>
                        m.id === messageId || m.clientMessageId === messageId
                            ? { ...m, status: 'failed', error: errMsg }
                            : m
                    )
                );
                throw err;
            }
        },
        [chatId, currentUser]
    );

    const handleSendMessage = useCallback(
        async (text, replyContext, metadata) => {
            if (!chatId || !userId) return;
            const messageId = uuidv4();
            const optimisticMsg = {
                id: messageId,
                clientMessageId: messageId,
                text,
                content: text,
                senderId: userId,
                senderName: currentUser.displayName || currentUser.email,
                timestamp: new Date().toISOString(),
                status: 'pending',
                type: 'text',
                replyTo: replyContext || null,
                reactions: {},
                isOptimistic: true,
                _metadata: metadata,
            };

            setPendingQueue((prev) => [...prev, optimisticMsg]);
            return dispatchSend(messageId, text, replyContext, metadata);
        },
        [chatId, userId, currentUser, dispatchSend]
    );

    const retryMessage = useCallback(
        async (messageId) => {
            const target = pendingQueue.find((m) => m.id === messageId || m.clientMessageId === messageId);
            if (!target || target.type !== 'text') return;
            setPendingQueue((prev) =>
                prev.map((m) =>
                    m.id === messageId || m.clientMessageId === messageId
                        ? { ...m, status: 'pending', error: null, timestamp: new Date().toISOString() }
                        : m
                )
            );
            return dispatchSend(target.clientMessageId || target.id, target.text, target.replyTo, target._metadata);
        },
        [pendingQueue, dispatchSend]
    );

    const discardFailedMessage = useCallback((messageId) => {
        setPendingQueue((prev) => prev.filter((m) => m.id !== messageId && m.clientMessageId !== messageId));
    }, []);

    // Auto-retry failed text messages on network reconnect
    useEffect(() => {
        const handleOnline = () => {
            const failed = pendingQueue.filter((m) => m.status === 'failed' && m.type === 'text');
            for (const msg of failed) {
                retryMessage(msg.id).catch(() => {});
            }
        };
        window.addEventListener('online', handleOnline);
        return () => window.removeEventListener('online', handleOnline);
    }, [pendingQueue, retryMessage]);

    const addOptimisticMedia = useCallback((tempMsg) => {
        setPendingQueue((prev) => [...prev, { ...tempMsg, isOptimistic: true, status: 'pending' }]);
    }, []);

    const updateOptimisticMediaProgress = useCallback((tempId, progress) => {
        setPendingQueue((prev) =>
            prev.map((m) => (m.id === tempId ? { ...m, progress } : m))
        );
    }, []);

    const removeOptimisticMedia = useCallback((tempId) => {
        setPendingQueue((prev) => prev.filter((m) => m.id !== tempId));
    }, []);

    const handlePinMessage = useCallback(
        async (messageId, nextPinned) => {
            if (!chatId || !messageId) return { supported: false };
            const res = await apiPinMessage(chatId, messageId, nextPinned);
            if (res?.supported) {
                setMessages((prev) =>
                    prev.map((m) => (m.id === messageId ? { ...m, isPinned: nextPinned } : m))
                );
                const refreshed = await listPinnedMessages(chatId, userId);
                setPinnedMessages(refreshed);
            }
            return res;
        },
        [chatId, userId]
    );

    const handleToggleStar = useCallback(
        async (messageId) => {
            if (!chatId || !messageId) return { supported: false };
            const currentlyStarred = starredIds.has(messageId);
            const res = currentlyStarred
                ? await apiUnstarMessage(chatId, messageId)
                : await apiStarMessage(chatId, messageId);
            if (res?.supported) {
                setStarredIds((prev) => {
                    const next = new Set(prev);
                    if (currentlyStarred) next.delete(messageId);
                    else next.add(messageId);
                    return next;
                });
            }
            return res;
        },
        [chatId, starredIds]
    );

    const activePendingQueue = useMemo(() => {
        if (pendingQueue.length === 0) return pendingQueue;
        const dbKeys = new Set();
        for (const m of messages) {
            if (m.id) dbKeys.add(m.id);
            if (m.clientMessageId) dbKeys.add(m.clientMessageId);
        }
        return pendingQueue.filter((m) => !dbKeys.has(m.id) && !(m.clientMessageId && dbKeys.has(m.clientMessageId)));
    }, [messages, pendingQueue]);

    const sortedMessages = useMemo(() => {
        const uniqueMap = new Map();
        const process = (m) => {
            if (!m) return;
            const key = m.clientMessageId || m.id;
            uniqueMap.set(key, m);
        };
        if (serverResults?.length > 0) serverResults.forEach(process);
        historyMessages.forEach(process);
        messages.forEach(process);
        activePendingQueue.forEach(process);

        return Array.from(uniqueMap.values()).sort((a, b) => {
            const tA = getMillis(a.timestamp);
            const tB = getMillis(b.timestamp);
            return tA !== tB ? tA - tB : String(a.id || '').localeCompare(String(b.id || ''));
        });
    }, [messages, historyMessages, serverResults, activePendingQueue]);

    const profileMap = useMemo(() => {
        const map = new Map();
        if (userId) {
            map.set(userId, {
                displayName: currentUser?.displayName || currentUser?.email || 'You',
                photoURL: currentUser?.photoURL || null,
            });
        }
        if (chat?.otherUser?.uid || chat?.otherUser?.id) {
            const oid = chat.otherUser.uid || chat.otherUser.id;
            map.set(oid, {
                displayName: chat.otherUser.displayName || chat.name || 'User',
                photoURL: chat.otherUser.photoURL || chat.photoURL || null,
            });
        }
        if (chat?.participantInfo && typeof chat.participantInfo === 'object') {
            for (const [pid, info] of Object.entries(chat.participantInfo)) {
                if (info) {
                    map.set(pid, {
                        displayName: info.displayName || 'Unknown User',
                        photoURL: info.photoURL ?? null,
                    });
                }
            }
        }
        for (const [eid, info] of Object.entries(extraProfiles)) {
            if (info) map.set(eid, info);
        }
        return map;
    }, [userId, currentUser, chat?.otherUser, chat?.name, chat?.photoURL, chat?.participantInfo, extraProfiles]);

    useEffect(() => {
        const missing = new Set();
        for (const m of sortedMessages) {
            const sid = m?.senderId;
            if (!sid || sid === 'gemini-ai' || sid === 'system') continue;
            const known = profileMap.get(sid);
            if ((!known || !known.displayName) && (!m.senderName || m.senderName === 'User') && !fetchedIdsRef.current.has(sid)) {
                missing.add(sid);
                fetchedIdsRef.current.add(sid);
            }
        }
        if (missing.size === 0) return;

        let cancelled = false;
        getUsersByIds(Array.from(missing))
            .then((users) => {
                if (cancelled || !Array.isArray(users) || users.length === 0) return;
                setExtraProfiles((prev) => {
                    const next = { ...prev };
                    for (const u of users) {
                        const uid = u.id || u.uid;
                        if (uid) {
                            next[uid] = {
                                displayName: u.displayName || u.email || 'Unknown User',
                                photoURL: u.photoURL ?? null,
                            };
                        }
                    }
                    return next;
                });
            })
            .catch(() => {});
        return () => {
            cancelled = true;
        };
    }, [sortedMessages, profileMap]);

    const processMessages = useMemo(() => {
        const pinnedIdSet = new Set(pinnedMessages.map((p) => p.id));
        return sortedMessages.map((msg, i) => {
            const nextMsg = sortedMessages[i + 1];
            const prevMsg = sortedMessages[i - 1];
            const showTail = !nextMsg || nextMsg.senderId !== msg.senderId || nextMsg.type === 'call_log';
            const currDay = new Date(getMillis(msg.timestamp)).toDateString();
            const prevDay = prevMsg ? new Date(getMillis(prevMsg.timestamp)).toDateString() : null;
            const showDateSeparator = !prevMsg || currDay !== prevDay;
            const profile = msg.senderId ? profileMap.get(msg.senderId) : null;
            const cleanRawName = msg.senderName && msg.senderName !== 'User' ? msg.senderName : '';
            const resolvedName = profile?.displayName || cleanRawName || 'Unknown User';
            const resolvedPhoto = profile?.photoURL ?? msg.senderPhoto ?? null;
            return {
                ...msg,
                senderName: resolvedName,
                senderPhoto: resolvedPhoto,
                showTail,
                showDateSeparator,
                isPinned: Boolean(msg.isPinned || pinnedIdSet.has(msg.id)),
                isStarred: Boolean(starredIds.has(msg.id)),
            };
        });
    }, [sortedMessages, profileMap, pinnedMessages, starredIds]);

    const firstUnreadMessageId = useMemo(() => {
        if (!initialUnreadCount || processMessages.length === 0) return null;
        const incoming = processMessages.filter((m) => m.senderId !== userId && !m.isOptimistic);
        if (incoming.length === 0) return null;
        const idx = Math.max(0, incoming.length - initialUnreadCount);
        return incoming[idx]?.id || null;
    }, [initialUnreadCount, processMessages, userId]);

    return {
        messages: processMessages,
        loading,
        loadingHistory,
        hasMoreMessages,
        typingUsers,
        pinnedMessages,
        starredIds,
        initialUnreadCount,
        firstUnreadMessageId,
        handleLoadMore,
        handleSendMessage,
        retryMessage,
        discardFailedMessage,
        addOptimisticMedia,
        updateOptimisticMediaProgress,
        removeOptimisticMedia,
        handlePinMessage,
        handleToggleStar,
        setServerResults,
        setPendingQueue,
        pendingQueue: activePendingQueue,
        signalMessages: sortedMessages,
    };
}

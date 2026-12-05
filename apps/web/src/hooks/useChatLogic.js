import { useState, useEffect, useCallback, useMemo, useRef } from "react";
import { v4 as uuidv4 } from "uuid";
import {
    subscribeToMessages,
    subscribeToTyping,
    sendMessage,
    loadOlderMessages,
    resetChatUnreadCount,
} from "../services/chatService";
import { getUsersByIds } from "../services/userService";
import { preCacheMedia } from "../utils/mediaCache";

export function useChatLogic(chat, currentUser) {
    const chatId = chat?.id;
    const userId = currentUser?.uid || currentUser?.id;
    const chatKey = `${chatId || ''}:${userId || ''}`;

    const [prevChatKey, setPrevChatKey] = useState(chatKey);
    const [messages, setMessages] = useState([]);
    const [historyMessages, setHistoryMessages] = useState([]);
    const [loading, setLoading] = useState(true);
    const [loadingHistory, setLoadingHistory] = useState(false);
    const [hasMoreMessages, setHasMoreMessages] = useState(true);
    const [serverResults, setServerResults] = useState([]);
    const [pendingQueue, setPendingQueue] = useState([]);
    const [rtdbStatus, setRtdbStatus] = useState({});
    const [typingUsers, setTypingUsers] = useState({});
    const [extraProfiles, setExtraProfiles] = useState({});
    const fetchedIdsRef = useRef(new Set());

    if (chatKey !== prevChatKey) {
        setPrevChatKey(chatKey);
        setMessages([]);
        setHistoryMessages([]);
        setPendingQueue([]);
        setHasMoreMessages(true);
        setLoading(Boolean(chatId && userId));
        setServerResults([]);
        setRtdbStatus({});
        setTypingUsers({});
    }

    // 1. Message Subscription via Supabase Realtime
    useEffect(() => {
        if (!chatId || !userId) return;

        resetChatUnreadCount(chatId, userId);
        let isMounted = true;

        const unsubscribe = subscribeToMessages(chatId, userId, (newMessages) => {
            if (!isMounted) return;
            setMessages(newMessages);
            setLoading(false);
            setHasMoreMessages(newMessages.length >= 20);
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

        return () => {
            unsubscribe();
        };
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

    // 4. Send Message with Optimistic Queue & Client-ID Reconciliation
    const handleSendMessage = useCallback(async (text, replyContext, metadata) => {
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
            isOptimistic: true
        };

        setPendingQueue((prev) => [...prev, optimisticMsg]);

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
        } catch (err) {
            console.error("Send failed:", err);
            setPendingQueue((prev) => prev.filter((m) => m.id !== messageId));
            throw err;
        }
    }, [chatId, userId, currentUser]);

    // 5. Time/Ordering Utils & Optimistic Deduplication
    const getMillis = (t) => {
        if (!t) return 0;
        if (typeof t.toMillis === 'function') return t.toMillis();
        if (t instanceof Date) return t.getTime();
        if (typeof t === 'string') return new Date(t).getTime();
        if (t.seconds) return t.seconds * 1000;
        return Number(t) || 0;
    };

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
            if (info) {
                map.set(eid, info);
            }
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
            .catch(() => {
                // Keep graceful fallback
            });
        return () => {
            cancelled = true;
        };
    }, [sortedMessages, profileMap]);

    const processMessages = useMemo(() => {
        return sortedMessages.map((msg, i) => {
            const nextMsg = sortedMessages[i + 1];
            const showTail = !nextMsg || nextMsg.senderId !== msg.senderId || nextMsg.type === 'call_log';
            const profile = msg.senderId ? profileMap.get(msg.senderId) : null;
            const cleanRawName = msg.senderName && msg.senderName !== 'User' ? msg.senderName : '';
            const resolvedName = profile?.displayName || cleanRawName || 'Unknown User';
            const resolvedPhoto = profile?.photoURL ?? msg.senderPhoto ?? null;
            return {
                ...msg,
                senderName: resolvedName,
                senderPhoto: resolvedPhoto,
                showTail,
            };
        });
    }, [sortedMessages, profileMap]);

    // Media Pre-cache
    useEffect(() => {
        if (messages.length > 0) {
            const mediaUrls = messages
                .map((m) => m.mediaUrl || m.fileUrl || m.imageUrl || m.videoUrl)
                .filter((url) => !!url);
            if (mediaUrls.length > 0) {
                preCacheMedia(mediaUrls);
            }
        }
    }, [messages]);

    return {
        messages: processMessages,
        loading,
        loadingHistory,
        hasMoreMessages,
        rtdbStatus,
        typingUsers,
        handleLoadMore,
        handleSendMessage,
        setServerResults,
        setPendingQueue,
        pendingQueue: activePendingQueue,
        signalMessages: sortedMessages
    };
}

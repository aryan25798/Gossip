import { useState, useEffect, useCallback, useMemo } from "react";
import { v4 as uuidv4 } from "uuid";
import {
    subscribeToMessages,
    subscribeToTyping,
    sendMessage,
    loadOlderMessages,
    resetChatUnreadCount,
} from "../services/chatService";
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

    const processMessages = useMemo(() => {
        return sortedMessages.map((msg, i) => {
            const nextMsg = sortedMessages[i + 1];
            const showTail = !nextMsg || nextMsg.senderId !== msg.senderId || nextMsg.type === 'call_log';
            return { ...msg, showTail };
        });
    }, [sortedMessages]);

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

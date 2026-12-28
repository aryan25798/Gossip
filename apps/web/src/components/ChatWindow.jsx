import React, { useState, useEffect, useRef, useCallback, useMemo } from "react";
import { X, Search, ChevronUp, ChevronDown, Pin, Copy, Trash2, Lock, MessageSquare } from "lucide-react";
import { v4 as uuidv4 } from "uuid";
import toast from "react-hot-toast";
import { GEMINI_BOT_ID } from "../constants";


import { useAuth } from "../contexts/AuthContext";
import { useCall } from "../contexts/CallContext";
import { useVoiceCall } from "../contexts/VoiceCallContext";
import { useNavigate } from "react-router-dom";
import {
    sendMediaMessage,
    editMessage,
    deleteMessage,
    addReaction,
    forwardMessage,
    searchMessages,
    clearChat,
    hideChat,
    togglePinChat
} from "../services/chatService";
import { usePresence } from "../contexts/PresenceContext";
import { useChat } from "../contexts/ChatContext";
import { motion, AnimatePresence } from "framer-motion";
import { useFileUpload } from "../contexts/FileUploadContext";

import { useFriend } from "../contexts/FriendContext";
import { Button } from "./ui/Button";

// Modular Components
import ChatHeader from "./chat/ChatHeader";
import MessageList from "./chat/MessageList";
import MessageInput from "./chat/MessageInput";
import ContactInfoPanel from "./ContactInfoPanel";
import FullScreenMedia from "./FullScreenMedia";
import { preCacheMedia, purgeMemoryCache } from "../utils/mediaCache";
import MediaPreviewModal from "./chat/MediaPreviewModal";
import { useChatLogic } from "../hooks/useChatLogic";

export default function ChatWindow({ chat, setChat }) {
    const { currentUser } = useAuth();
    const {
        messages,
        loading,
        loadingHistory,
        hasMoreMessages,
        typingUsers,
        pinnedMessages,
        firstUnreadMessageId,
        handleLoadMore,
        handleSendMessage: sendTextMessage,
        retryMessage,
        discardFailedMessage,
        addOptimisticMedia,
        updateOptimisticMediaProgress,
        removeOptimisticMedia,
        handlePinMessage,
        handleToggleStar,
        setServerResults
    } = useChatLogic(chat, currentUser);
    const chatId = chat?.id;

    // UI State
    const [showContactInfo, setShowContactInfo] = useState(false);
    const [replyTo, setReplyTo] = useState(null);
    const [forwardTarget, setForwardTarget] = useState(null);
    const [forwarding, setForwarding] = useState(false);
    const [showSearch, setShowSearch] = useState(false);
    const [searchQuery, setSearchQuery] = useState("");
    const [activeMatchIndex, setActiveMatchIndex] = useState(0);
    const [highlightedMessageId, setHighlightedMessageId] = useState(null);
    const [activePinnedIndex, setActivePinnedIndex] = useState(0);
    const [selectedIds, setSelectedIds] = useState(() => new Set());

    // Media State
    const [activeMediaMessage, setActiveMediaMessage] = useState(null);
    const [stagedFile, setStagedFile] = useState(null);
    const [showMediaPreview, setShowMediaPreview] = useState(false);

    const { startCall: startVideoCall } = useCall();
    const { startCall: startVoiceCall } = useVoiceCall();
    const { getUserPresence, updateActiveChat } = usePresence();
    const { chats: availableChats, refreshChats } = useChat() || {};
    const navigate = useNavigate();

    const messagesEndRef = useRef(null);
    const messageListRef = useRef(null);
    const inputRef = useRef(null);
    const highlightTimerRef = useRef(null);

    const selectionMode = selectedIds.size > 0;

    // Reset transient UI state on chat switch
    useEffect(() => {
        setSelectedIds(new Set());
        setSearchQuery("");
        setShowSearch(false);
        setActiveMatchIndex(0);
        setHighlightedMessageId(null);
        setActivePinnedIndex(0);
        setReplyTo(null);
    }, [chatId]);

    // Non-destructive search matches across loaded + server messages
    const searchMatchIds = useMemo(() => {
        const q = searchQuery.trim().toLowerCase();
        if (!q) return [];
        return messages
            .filter(m => {
                const text = (m.textLower || m.text || m.fileName || "").toLowerCase();
                return text.includes(q);
            })
            .map(m => m.id);
    }, [messages, searchQuery]);

    const flashHighlight = useCallback((msgId) => {
        if (!msgId) return;
        setHighlightedMessageId(msgId);
        if (highlightTimerRef.current) clearTimeout(highlightTimerRef.current);
        highlightTimerRef.current = setTimeout(() => {
            setHighlightedMessageId((curr) => (curr === msgId ? null : curr));
        }, 2000);
    }, []);

    const jumpToMessage = useCallback((msgId) => {
        if (!msgId) return;
        const ok = messageListRef.current?.scrollToMessage?.(msgId);
        if (ok) flashHighlight(msgId);
    }, [flashHighlight]);

    useEffect(() => {
        setActiveMatchIndex(searchMatchIds.length > 0 ? searchMatchIds.length - 1 : 0);
    }, [searchQuery, searchMatchIds.length]);

    useEffect(() => {
        return () => {
            if (highlightTimerRef.current) clearTimeout(highlightTimerRef.current);
        };
    }, []);

    const handleSearchStep = useCallback((delta) => {
        if (searchMatchIds.length === 0) return;
        const nextIdx = (activeMatchIndex + delta + searchMatchIds.length) % searchMatchIds.length;
        setActiveMatchIndex(nextIdx);
        jumpToMessage(searchMatchIds[nextIdx]);
    }, [searchMatchIds, activeMatchIndex, jumpToMessage]);

    // Active Chat Reporting & Cleanup
    useEffect(() => {
        if (chat?.id) updateActiveChat(chat.id);

        return () => {
            updateActiveChat(null);
            purgeMemoryCache();
        };
    }, [chat?.id, updateActiveChat]);

    // Keyboard shortcuts: Ctrl/Cmd+F toggles search, Escape closes overlays
    useEffect(() => {
        if (!chatId) return;
        const onKeyDown = (e) => {
            if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'f') {
                e.preventDefault();
                setShowSearch(true);
            } else if (e.key === 'Escape') {
                if (forwardTarget) setForwardTarget(null);
                else if (selectedIds.size > 0) setSelectedIds(new Set());
                else if (showSearch) {
                    setShowSearch(false);
                    setSearchQuery("");
                }
            }
        };
        window.addEventListener('keydown', onKeyDown);
        return () => window.removeEventListener('keydown', onKeyDown);
    }, [chatId, forwardTarget, selectedIds.size, showSearch]);

    // Context & Presence
    const [presence, setPresence] = useState(null);
    const myUid = currentUser?.uid || currentUser?.id;
    const otherUid = chat?.participants?.find?.(uid => uid !== myUid) || (chat?.participants?.length === 1 ? chat.participants[0] : null);
    const otherUser = useMemo(() => {
        if (chat?.type === 'group') {
            return {
                displayName: chat.groupName || chat.title || chat.name || 'Group',
                photoURL: chat.groupImage || chat.photoURL || null,
                isGroup: true,
                uid: chat.id
            };
        }
        const isGemini = otherUid === GEMINI_BOT_ID || chat?.type === 'gemini';
        if (chat?.participantInfo && otherUid && chat.participantInfo[otherUid]) {
            return { uid: otherUid, ...chat.participantInfo[otherUid], isGemini };
        }
        const isSelf = otherUid === myUid;
        return {
            uid: otherUid,
            displayName: isGemini ? 'Gemini AI' : (isSelf ? 'You (Message yourself)' : (chat?.name || chat?.displayName || 'User')),
            photoURL: isGemini ? "https://uxwing.com/wp-content/themes/uxwing/download/brands-and-social-media/google-gemini-icon.png" : (chat?.photoURL || null),
            isGemini,
            isSelf
        };
    }, [chat, otherUid, myUid]);

    const handleBack = useCallback(() => {
        if (setChat) setChat(null);
        navigate('/');
    }, [setChat, navigate]);

    const handleSendMessageInternal = useCallback(async (text, replyContext) => {
        if (!text && !replyContext) return;
        try {
            const metadata = {
                type: chat.type,
                participants: chat.participants
            };
            await sendTextMessage(text, replyContext, metadata);
            setReplyTo(null);
        } catch {
            // Error handled in hook (failed message stays with Retry)
        }
    }, [sendTextMessage, chat]);

    // Presence Listener
    useEffect(() => {
        if (otherUid && !otherUser.isGroup && typeof getUserPresence === 'function') {
            const unsub = getUserPresence(otherUid, (data) => {
                setPresence(data);
            });
            return () => {
                if (typeof unsub === 'function') unsub();
            };
        }
    }, [otherUid, otherUser.isGroup, getUserPresence]);

    // Pre-cache images only (stream videos directly so HTTP Range requests work cleanly on mobile)
    useEffect(() => {
        if (messages.length > 0) {
            const mediaUrls = messages
                .filter(m => {
                    const t = m.type || m.mediaType || '';
                    const ft = m.fileType || '';
                    const fn = (m.fileName || '').toLowerCase();
                    const isVideo = t === 'video' || ft.startsWith('video/') || /\.(mp4|webm|ogg|mov|avi|mkv)$/i.test(fn);
                    return !isVideo;
                })
                .map(m => m.mediaUrl || m.fileUrl || m.imageUrl)
                .filter(url => !!url);
            if (mediaUrls.length > 0) {
                preCacheMedia(mediaUrls);
            }
        }
    }, [messages]);

    const handleDelete = useCallback(async (msgId, mode) => {
        if (!chatId) return;
        try {
            await deleteMessage(chatId, msgId, mode, myUid);
            toast.success(mode === 'everyone' ? 'Message deleted for everyone' : 'Message deleted');
        } catch (error) {
            console.error("Delete failed", error);
            toast.error(error.message || "Failed to delete message");
        }
    }, [chatId, myUid]);

    const handleEdit = useCallback(async (msgId, newText) => {
        if (!chatId) return;
        try {
            await editMessage(chatId, msgId, newText, myUid);
            toast.success('Message updated');
        } catch (error) {
            console.error("Edit failed", error);
            toast.error(error.message || "Failed to edit message");
            throw error;
        }
    }, [chatId, myUid]);

    const handleForward = useCallback((msg) => {
        if (!msg || msg.isSoftDeleted) return;
        setForwardTarget(msg);
    }, []);

    const handleForwardToChat = useCallback(async (targetChatId) => {
        if (!chatId || !forwardTarget || !targetChatId || forwarding) return;
        setForwarding(true);
        try {
            await forwardMessage(chatId, forwardTarget, targetChatId, currentUser);
            setForwardTarget(null);
            toast.success('Message forwarded');
            if (refreshChats) refreshChats();
        } catch (error) {
            console.error("Forward failed", error);
            toast.error(error.message || "Failed to forward message");
        } finally {
            setForwarding(false);
        }
    }, [chatId, forwardTarget, forwarding, currentUser, refreshChats]);

    const handleReact = useCallback(async (msgId, emoji) => {
        if (!chatId) return;
        try {
            await addReaction(chatId, msgId, emoji, myUid);
        } catch (error) {
            console.error("React failed", error);
            toast.error("Failed to react");
        }
    }, [chatId, myUid]);

    const handleToggleSelect = useCallback((msgId) => {
        setSelectedIds((prev) => {
            const next = new Set(prev);
            if (next.has(msgId)) next.delete(msgId);
            else next.add(msgId);
            return next;
        });
    }, []);

    const handleBulkCopy = useCallback(async () => {
        const chosen = messages.filter(m => selectedIds.has(m.id) && m.text);
        if (chosen.length === 0) {
            toast.error('No text messages selected');
            return;
        }
        try {
            await navigator.clipboard.writeText(chosen.map(m => m.text).join('\n'));
            toast.success(`Copied ${chosen.length} message${chosen.length === 1 ? '' : 's'}`);
            setSelectedIds(new Set());
        } catch {
            toast.error('Clipboard copy failed');
        }
    }, [messages, selectedIds]);

    const handleBulkDelete = useCallback(async () => {
        const ids = Array.from(selectedIds);
        if (!chatId || ids.length === 0) return;
        try {
            await Promise.all(ids.map(id => deleteMessage(chatId, id, 'me', myUid)));
            toast.success(`Deleted ${ids.length} message${ids.length === 1 ? '' : 's'}`);
            setSelectedIds(new Set());
        } catch (err) {
            toast.error(err?.message || 'Failed to delete selected messages');
        }
    }, [chatId, myUid, selectedIds]);

    const handleEditLastMessage = useCallback(() => {
        for (let i = messages.length - 1; i >= 0; i--) {
            const m = messages[i];
            if (m.senderId === myUid && !m.isSoftDeleted && m.type === 'text' && m.text) {
                const event = new CustomEvent('gossip:edit-message', { detail: { messageId: m.id } });
                window.dispatchEvent(event);
                return;
            }
        }
    }, [messages, myUid]);

    const { startUpload, cancelUpload } = useFileUpload();

    const handleCancelUpload = useCallback((uploadId) => {
        if (cancelUpload) cancelUpload(uploadId);
        if (removeOptimisticMedia) removeOptimisticMedia(uploadId);
    }, [cancelUpload, removeOptimisticMedia]);

    const handleFileUpload = useCallback((e) => {
        const file = e.target?.files?.[0];
        if (!file) return;
        setStagedFile(file);
        setShowMediaPreview(true);
        if (e.target) e.target.value = '';
    }, []);

    const uploadAndSendMedia = useCallback(async (file, caption = '') => {
        if (!chatId || !currentUser || !file) return;

        const ext = (file.name || 'dat').split('.').pop() || 'dat';
        const storagePath = `chat_media/${chatId}/${Date.now()}_${uuidv4()}.${ext}`;
        const previewUrl = (file.type?.startsWith('image/') || file.type?.startsWith('video/') || file.type?.startsWith('audio/'))
            ? URL.createObjectURL(file)
            : null;
        const tempId = addOptimisticMedia?.({ file, caption, previewUrl });

        try {
            const { result } = await startUpload(file, storagePath, {
                bucket: 'novachat-media',
                onProgress: (pct) => {
                    if (tempId) updateOptimisticMediaProgress?.(tempId, pct);
                }
            });

            await sendMediaMessage(chatId, currentUser, {
                url: result.publicUrl,
                fileName: result.fileName,
                fileSize: result.size,
                fileType: result.mimeType,
                caption: caption || ''
            });
            if (tempId) removeOptimisticMedia?.(tempId);
        } catch (e) {
            if (tempId) removeOptimisticMedia?.(tempId);
            console.error("Media send error:", e);
            toast.error(`Upload failed: ${e.message || 'Check your connection'}`);
        } finally {
            if (previewUrl) {
                try { URL.revokeObjectURL(previewUrl); } catch { /* ignore */ }
            }
        }
    }, [chatId, currentUser, startUpload, addOptimisticMedia, updateOptimisticMediaProgress, removeOptimisticMedia]);

    const handleSendStagedFile = useCallback(async (file, caption) => {
        setShowMediaPreview(false);
        setStagedFile(null);
        await uploadAndSendMedia(file, caption);
    }, [uploadAndSendMedia]);

    const handleVoiceNoteUpload = useCallback(async (blob, durationSec) => {
        if (!blob) return;
        const ext = blob.type?.includes('mp4') ? 'm4a' : 'webm';
        const file = new File([blob], `voice_${Date.now()}.${ext}`, { type: blob.type || 'audio/webm' });
        const caption = durationSec ? `Voice message (${Math.floor(durationSec)}s)` : '';
        await uploadAndSendMedia(file, caption);
    }, [uploadAndSendMedia]);

    const handleDeleteChat = useCallback(async () => {
        if (!chatId) return;
        try {
            await clearChat(chatId, myUid);
            toast.success('Chat cleared');
            if (refreshChats) await refreshChats();
            navigate('/');
        } catch (e) {
            console.error(e);
            toast.error('Failed to clear chat');
        }
    }, [chatId, myUid, refreshChats, navigate]);

    const handleTogglePin = useCallback(async () => {
        if (!chatId || !myUid) return;
        await togglePinChat(chatId, myUid, Boolean(chat?.isPinned));
        if (refreshChats) await refreshChats();
    }, [chatId, myUid, chat?.isPinned, refreshChats]);

    const handleHideChat = useCallback(async () => {
        if (!chatId || !myUid) return;
        const ok = await hideChat(chatId, myUid);
        if (ok) {
            if (refreshChats) await refreshChats();
            navigate('/');
        }
    }, [chatId, myUid, refreshChats, navigate]);

    // Helpers
    const formatLastSeen = (timestamp) => {
        if (!timestamp) return "";
        const date = new Date(timestamp);
        const now = new Date();
        const diff = now - date;
        if (diff < 60000) return "just now";
        if (diff < 3600000) return `${Math.floor(diff / 60000)}m ago`;
        return `at ${date.getHours()}:${date.getMinutes().toString().padStart(2, '0')}`;
    };

    const getStatusText = () => {
        if (otherUser.isGroup) return "click for group info";
        if (otherUser.isGemini) return "AI Assistant";
        if (Object.keys(typingUsers).length > 0) return "typing...";
        if (presence?.state === 'online') return "online";
        if (presence?.last_changed) return `last seen ${formatLastSeen(presence.last_changed)}`;
        return "offline";
    };

    const handleServerSearch = useCallback(async () => {
        if (!searchQuery.trim() || !chatId) return;
        const results = await searchMessages(chatId, searchQuery.trim());
        setServerResults(results);
        if (results.length === 0) toast('No older matches found');
        else toast.success(`Found ${results.length} match${results.length === 1 ? '' : 'es'}`);
    }, [searchQuery, chatId, setServerResults]);

    useEffect(() => {
        if (!searchQuery) setServerResults([]);
    }, [searchQuery, setServerResults]);

    const mediaMessages = useMemo(() => {
        return messages.filter(m => {
            const hasUrl = m.mediaUrl || m.fileUrl || m.imageUrl || m.videoUrl;
            const isMedia = m.type === 'image' || m.type === 'video' || (m.fileType && (m.fileType.startsWith('image/') || m.fileType.startsWith('video/')));
            return hasUrl && isMedia;
        });
    }, [messages]);

    const handleMediaClick = (msg) => setActiveMediaMessage(msg);

    const handleNextMedia = () => {
        if (!activeMediaMessage) return;
        const currentIndex = mediaMessages.findIndex(m => m.id === activeMediaMessage.id);
        if (currentIndex < mediaMessages.length - 1) setActiveMediaMessage(mediaMessages[currentIndex + 1]);
    };

    const handlePrevMedia = () => {
        if (!activeMediaMessage) return;
        const currentIndex = mediaMessages.findIndex(m => m.id === activeMediaMessage.id);
        if (currentIndex > 0) setActiveMediaMessage(mediaMessages[currentIndex - 1]);
    };

    const activeMediaIndex = activeMediaMessage ? mediaMessages.findIndex(m => m.id === activeMediaMessage.id) : -1;

    const getActiveMediaSrc = () => {
        if (!activeMediaMessage) return null;
        return activeMediaMessage.mediaUrl || activeMediaMessage.fileUrl || activeMediaMessage.imageUrl || activeMediaMessage.videoUrl;
    };

    const getActiveMediaType = () => {
        if (!activeMediaMessage) return 'image';
        if (activeMediaMessage.type === 'video' || activeMediaMessage.videoUrl || activeMediaMessage.fileType?.startsWith('video/')) return 'video';
        return 'image';
    };

    const { getFriendStatus, loading: friendsLoading } = useFriend() || {};
    const friendStatus = useMemo(() => {
        const targetId = otherUser?.uid || otherUser?.id;
        if (!targetId || otherUser?.isGroup || otherUser?.isGemini || otherUser?.isSelf || targetId === myUid) return 'friend';
        if (friendsLoading) return 'friend';
        return typeof getFriendStatus === 'function' ? getFriendStatus(targetId) : 'none';
    }, [otherUser, getFriendStatus, friendsLoading, myUid]);

    const canMessage = otherUser.isGroup || otherUser.isGemini || otherUser.isSelf || friendStatus === 'friend';

    const handleShowInfo = useCallback(() => setShowContactInfo(true), []);
    const handleToggleSearch = useCallback(() => setShowSearch(prev => !prev), []);

    if (!chat) {
        return (
            <div className="hidden md:flex flex-col items-center justify-center h-full bg-surface-elevated relative overflow-hidden">
                <div className="absolute top-[-10%] left-[-10%] w-[40%] h-[40%] bg-primary/5 rounded-full blur-[120px]" />
                <div className="absolute bottom-[-10%] right-[-10%] w-[40%] h-[40%] bg-primary/10 rounded-full blur-[120px]" />

                <motion.div
                    initial={{ opacity: 0, y: 20 }}
                    animate={{ opacity: 1, y: 0 }}
                    className="text-center max-w-md p-10 z-10"
                >
                    <div className="w-20 h-20 mx-auto mb-6 rounded-3xl gossip-brand-gradient flex items-center justify-center shadow-liquid-lg text-white">
                        <MessageSquare className="w-10 h-10" />
                    </div>
                    <h1 className="text-3xl font-bold text-text-1 mb-3 tracking-tight">Gossip</h1>
                    <p className="text-text-2 text-[15px] leading-relaxed mb-8">
                        Fast, private, and reliable messaging with voice, video calls, and AI tools built right in.
                    </p>
                    <Button
                        className="rounded-full px-8 shadow-premium"
                        onClick={() => navigate('/contacts')}
                    >
                        Start a conversation
                    </Button>
                </motion.div>

                <div className="absolute bottom-10 text-text-2/50 text-xs flex items-center gap-2 font-medium">
                    <Lock className="w-3.5 h-3.5 text-primary/70" /> Private &amp; secured with row-level access controls
                </div>
                <div className="absolute bottom-0 left-0 right-0 h-1 gossip-brand-gradient opacity-50" />
            </div>
        );
    }

    const activePinned = pinnedMessages && pinnedMessages.length > 0
        ? pinnedMessages[activePinnedIndex % pinnedMessages.length]
        : null;

    return (
        <div className="flex flex-col h-full bg-background relative overflow-hidden">
            <div className="absolute inset-0 opacity-[0.03] pointer-events-none z-0 bg-[url('https://user-images.githubusercontent.com/15075759/28719144-86dc0f70-73b1-11e7-911d-60d70fcded21.png')] bg-repeat" />

            <ChatHeader
                otherUser={otherUser}
                presence={presence}
                getStatusText={getStatusText}
                startVideoCall={startVideoCall}
                startVoiceCall={startVoiceCall}
                chat={chat}
                currentUserId={myUid}
                onBack={handleBack}
                onShowInfo={handleShowInfo}
                onToggleSearch={handleToggleSearch}
                showSearch={showSearch}
                onDeleteChat={handleDeleteChat}
                onTogglePin={handleTogglePin}
                onHideChat={handleHideChat}
                canMessage={canMessage}
            />

            {/* Bulk Selection Toolbar */}
            <AnimatePresence>
                {selectionMode && (
                    <motion.div
                        key="selection-bar"
                        initial={{ height: 0, opacity: 0 }}
                        animate={{ height: 'auto', opacity: 1 }}
                        exit={{ height: 0, opacity: 0 }}
                        className="glass px-4 py-2.5 border-b border-border/30 flex items-center justify-between z-30 shadow-sm"
                    >
                        <div className="flex items-center gap-3">
                            <Button
                                variant="ghost"
                                size="icon"
                                onClick={() => setSelectedIds(new Set())}
                                aria-label="Clear selection"
                                className="h-8 w-8 rounded-full"
                            >
                                <X className="w-4 h-4" />
                            </Button>
                            <span className="text-sm font-semibold text-text-1">
                                {selectedIds.size} selected
                            </span>
                        </div>
                        <div className="flex items-center gap-2">
                            <Button
                                variant="ghost"
                                size="sm"
                                onClick={handleBulkCopy}
                                className="gap-1.5 text-text-1"
                            >
                                <Copy className="w-4 h-4" /> Copy
                            </Button>
                            <Button
                                variant="ghost"
                                size="sm"
                                onClick={handleBulkDelete}
                                className="gap-1.5 text-red-500 hover:text-red-600 hover:bg-red-500/10"
                            >
                                <Trash2 className="w-4 h-4" /> Delete
                            </Button>
                        </div>
                    </motion.div>
                )}
            </AnimatePresence>

            {/* Pinned Message Banner */}
            <AnimatePresence>
                {activePinned && !selectionMode && (
                    <motion.div
                        key="pinned-banner"
                        initial={{ height: 0, opacity: 0 }}
                        animate={{ height: 'auto', opacity: 1 }}
                        exit={{ height: 0, opacity: 0 }}
                        className="glass px-4 py-2 border-b border-border/30 flex items-center gap-3 z-20 cursor-pointer hover:bg-surface-elevated/60 transition-colors"
                        onClick={() => {
                            jumpToMessage(activePinned.id);
                            if (pinnedMessages.length > 1) {
                                setActivePinnedIndex((i) => (i + 1) % pinnedMessages.length);
                            }
                        }}
                    >
                        <div className="w-1 h-8 rounded-full bg-primary shrink-0" />
                        <Pin className="w-3.5 h-3.5 text-primary shrink-0" />
                        <div className="flex-1 min-w-0">
                            <p className="text-[11px] font-semibold text-primary">
                                Pinned message{pinnedMessages.length > 1 ? ` (${(activePinnedIndex % pinnedMessages.length) + 1}/${pinnedMessages.length})` : ''}
                            </p>
                            <p className="text-xs text-text-1 truncate">
                                {activePinned.text || activePinned.fileName || 'Attachment'}
                            </p>
                        </div>
                        <button
                            type="button"
                            aria-label="Unpin message"
                            onClick={(e) => {
                                e.stopPropagation();
                                handlePinMessage?.(activePinned.id, false);
                            }}
                            className="p-1.5 rounded-full text-text-2 hover:text-text-1 hover:bg-surface"
                        >
                            <X className="w-3.5 h-3.5" />
                        </button>
                    </motion.div>
                )}
            </AnimatePresence>

            {/* Non-destructive Search Bar */}
            <AnimatePresence>
                {showSearch && (
                    <motion.div
                        key="search-bar"
                        className="glass px-3 py-2 md:px-4 md:py-2.5 border-b border-border/30 flex items-center gap-2 z-30 shadow-sm"
                        initial={{ height: 0, opacity: 0 }}
                        animate={{ height: 'auto', opacity: 1 }}
                        exit={{ height: 0, opacity: 0 }}
                    >
                        <div className="flex-1 bg-surface flex items-center px-3 rounded-xl shadow-sm border border-border/50 transition-all focus-within:border-primary/40">
                            <Search className="text-text-2 w-4 h-4 mr-2 shrink-0" />
                            <input
                                type="text"
                                name="search-messages"
                                id="search-messages"
                                placeholder="Search in conversation..."
                                value={searchQuery}
                                onChange={(e) => setSearchQuery(e.target.value)}
                                onKeyDown={(e) => {
                                    if (e.key === 'Enter') {
                                        e.preventDefault();
                                        handleSearchStep(e.shiftKey ? -1 : 1);
                                    }
                                }}
                                className="w-full py-2 bg-transparent border-none focus:outline-none text-sm text-text-1 placeholder:text-text-2/50"
                                autoFocus
                            />
                            {searchQuery && (
                                <div className="flex items-center gap-1">
                                    <span className="text-xs text-text-2 tabular-nums px-1.5">
                                        {searchMatchIds.length > 0 ? `${activeMatchIndex + 1}/${searchMatchIds.length}` : '0/0'}
                                    </span>
                                    <button
                                        type="button"
                                        aria-label="Previous match"
                                        onClick={() => handleSearchStep(-1)}
                                        disabled={searchMatchIds.length === 0}
                                        className="p-1 rounded hover:bg-surface-elevated text-text-2 disabled:opacity-40"
                                    >
                                        <ChevronUp className="w-4 h-4" />
                                    </button>
                                    <button
                                        type="button"
                                        aria-label="Next match"
                                        onClick={() => handleSearchStep(1)}
                                        disabled={searchMatchIds.length === 0}
                                        className="p-1 rounded hover:bg-surface-elevated text-text-2 disabled:opacity-40"
                                    >
                                        <ChevronDown className="w-4 h-4" />
                                    </button>
                                    <button
                                        type="button"
                                        onClick={handleServerSearch}
                                        className="ml-1 text-[11px] font-medium bg-primary/10 text-primary px-2 py-1 rounded-lg hover:bg-primary/20 transition-colors whitespace-nowrap"
                                    >
                                        Search older
                                    </button>
                                    <Button
                                        variant="ghost"
                                        size="icon"
                                        aria-label="Clear search"
                                        onClick={() => setSearchQuery("")}
                                        className="h-7 w-7 rounded-full hover:bg-surface-elevated"
                                    >
                                        <X className="w-3.5 h-3.5 text-text-2" />
                                    </Button>
                                </div>
                            )}
                        </div>
                        <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => { setShowSearch(false); setSearchQuery(""); }}
                            className="text-primary font-semibold px-3"
                        >
                            Done
                        </Button>
                    </motion.div>
                )}
            </AnimatePresence>

            <div className="flex-1 flex flex-col relative min-h-0" id="message-container">
                {hasMoreMessages && !loading && (
                    <div className="flex justify-center p-2 z-10">
                        <button
                            onClick={handleLoadMore}
                            disabled={loadingHistory}
                            className="text-xs bg-surface-elevated text-text-2 px-3 py-1 rounded-full shadow-sm hover:bg-surface border border-border/10 transition-colors disabled:opacity-50"
                        >
                            {loadingHistory ? "Loading..." : "Load Older Messages"}
                        </button>
                    </div>
                )}

                <MessageList
                    ref={messageListRef}
                    messages={messages}
                    chat={chat}
                    currentUser={currentUser}
                    handleDelete={handleDelete}
                    handleEdit={handleEdit}
                    handleForward={handleForward}
                    handleReact={handleReact}
                    handlePin={handlePinMessage}
                    handleToggleStar={handleToggleStar}
                    handleRetry={retryMessage}
                    handleDiscardFailed={discardFailedMessage}
                    setReplyTo={setReplyTo}
                    inputRef={inputRef}
                    messagesEndRef={messagesEndRef}
                    loading={loading}
                    onMediaClick={handleMediaClick}
                    onCancelUpload={handleCancelUpload}
                    handleLoadMore={handleLoadMore}
                    loadingHistory={loadingHistory}
                    hasMoreMessages={hasMoreMessages}
                    firstUnreadMessageId={firstUnreadMessageId}
                    searchQuery={searchQuery}
                    highlightedMessageId={highlightedMessageId}
                    selectedIds={selectedIds}
                    onToggleSelect={handleToggleSelect}
                    selectionMode={selectionMode}
                />
            </div>

            {!canMessage ? (
                <div className="p-4 bg-surface-elevated border-t border-border/30 text-center">
                    <p className="text-text-2 text-sm">
                        You are not friends with this user. <br className="sm:hidden" />
                        <button onClick={() => setShowContactInfo(true)} className="text-primary font-bold hover:underline">
                            Add to contacts
                        </button> to send messages.
                    </p>
                </div>
            ) : (
                <MessageInput
                    handleSendMessage={handleSendMessageInternal}
                    handleFileUpload={handleFileUpload}
                    handleVoiceNoteUpload={handleVoiceNoteUpload}
                    onEditLastMessage={handleEditLastMessage}
                    replyTo={replyTo}
                    setReplyTo={setReplyTo}
                    inputRef={inputRef}
                    chat={chat}
                    otherUser={otherUser}
                    messages={messages}
                    currentUser={currentUser}
                />
            )}

            <AnimatePresence>
                {showMediaPreview && stagedFile && (
                    <MediaPreviewModal
                        file={stagedFile}
                        onClose={() => { setShowMediaPreview(false); setStagedFile(null); }}
                        onSend={handleSendStagedFile}
                    />
                )}
            </AnimatePresence>

            <ContactInfoPanel
                user={otherUser}
                chat={chat}
                isOpen={showContactInfo}
                onClose={() => setShowContactInfo(false)}
            />

            {/* Media Viewer */}
            {activeMediaMessage && (
                <FullScreenMedia
                    src={getActiveMediaSrc()}
                    type={getActiveMediaType()}
                    fileName={activeMediaMessage.fileName}
                    onClose={() => setActiveMediaMessage(null)}
                    onNext={handleNextMedia}
                    onPrev={handlePrevMedia}
                    hasNext={activeMediaIndex < mediaMessages.length - 1}
                    hasPrev={activeMediaIndex > 0}
                />
            )}

            {/* Forward Message Modal */}
            {forwardTarget && (
                <div
                    className="fixed inset-0 z-[150] bg-black/50 backdrop-blur-sm flex items-center justify-center p-4"
                    onClick={() => !forwarding && setForwardTarget(null)}
                >
                    <div
                        className="w-full max-w-md rounded-3xl liquid-card overflow-hidden flex flex-col max-h-[75vh]"
                        onClick={(e) => e.stopPropagation()}
                    >
                        <div className="px-5 py-3.5 border-b border-border/40 flex items-center justify-between glass">
                            <h3 className="font-bold text-text-1 text-base">Forward message to</h3>
                            <Button
                                variant="ghost"
                                size="icon"
                                aria-label="Close forward modal"
                                onClick={() => setForwardTarget(null)}
                                disabled={forwarding}
                            >
                                <X className="w-4 h-4" />
                            </Button>
                        </div>
                        <div className="p-3 border-b border-border/30 bg-surface/50 text-xs text-text-2 truncate">
                            {forwardTarget.text || forwardTarget.fileName || 'Attachment'}
                        </div>
                        <div className="flex-1 overflow-y-auto divide-y divide-border/20">
                            {(availableChats || []).map((targetChat) => (
                                <button
                                    key={targetChat.id}
                                    disabled={forwarding}
                                    onClick={() => handleForwardToChat(targetChat.id)}
                                    className="w-full text-left px-4 py-3 hover:bg-surface flex items-center justify-between transition-colors disabled:opacity-50"
                                >
                                    <span className="font-medium text-sm text-text-1 truncate">
                                        {targetChat.displayName || targetChat.name || targetChat.title || 'Chat'}
                                    </span>
                                    <span className="text-xs text-primary font-semibold">
                                        {forwarding ? 'Sending...' : 'Send'}
                                    </span>
                                </button>
                            ))}
                            {(!availableChats || availableChats.length === 0) && (
                                <p className="text-center text-sm text-text-2 py-8">No conversations available</p>
                            )}
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
}

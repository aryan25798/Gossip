import React, { useState, useEffect, useRef, useCallback, useMemo } from "react";
import { FaTimes, FaSearch } from "react-icons/fa";
import { v4 as uuidv4 } from "uuid";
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
        rtdbStatus,
        typingUsers,
        handleLoadMore,
        handleSendMessage: sendTextMessage,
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
    const inputRef = useRef(null);

    // Filter Messages for Search
    const filteredMessages = useMemo(() => {
        if (!searchQuery) return messages;
        const lowerQuery = searchQuery.toLowerCase();
        return messages.filter(m => {
            const text = m.textLower || m.text?.toLowerCase() || "";
            return text.includes(lowerQuery);
        });
    }, [messages, searchQuery]);

    // Active Chat Reporting & Cleanup
    useEffect(() => {
        if (chat?.id) updateActiveChat(chat.id);

        // Cleanup function
        return () => {
            updateActiveChat(null);
            // PURGE MEMORY CACHE to prevent leaks from ObjectURLs
            purgeMemoryCache();
        };
    }, [chat?.id, updateActiveChat]);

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
            // Error handled in hook (pending removed)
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

    // Load More

    // Scroll Management - REMOVED: Virtuoso handles this natively. Manual scroll causes Fighting/Looping.
    // useEffect(() => {
    //     if (historyMessages.length === 0 && messages.length > 0) {
    //         scrollToBottom();
    //     }
    // }, [messages.length, historyMessages.length]);

    const handleDelete = useCallback(async (msgId, mode) => {
        if (!chatId) return;
        try {
            await deleteMessage(chatId, msgId, mode, myUid);
        } catch (error) {
            console.error("Delete failed", error);
            alert(error.message || "Failed to delete message");
        }
    }, [chatId, myUid]);

    const handleEdit = useCallback(async (msgId, newText) => {
        if (!chatId) return;
        try {
            await editMessage(chatId, msgId, newText, myUid);
        } catch (error) {
            console.error("Edit failed", error);
            alert(error.message || "Failed to edit message");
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
            if (refreshChats) refreshChats();
        } catch (error) {
            console.error("Forward failed", error);
            alert(error.message || "Failed to forward message");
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
        }
    }, [chatId, myUid]);

    const { startUpload, cancelUpload } = useFileUpload();

    const handleCancelUpload = useCallback((uploadId) => {
        if (cancelUpload) cancelUpload(uploadId);
    }, [cancelUpload]);

    const handleFileUpload = useCallback((e) => {
        const file = e.target?.files?.[0];
        if (!file) return;
        setStagedFile(file);
        setShowMediaPreview(true);
        if (e.target) e.target.value = '';
    }, []);

    const handleSendStagedFile = useCallback(async (file, caption) => {
        setShowMediaPreview(false);
        setStagedFile(null);

        if (!chatId || !currentUser) return;

        try {
            const ext = file.name.split('.').pop() || 'dat';
            const storagePath = `chat_media/${chatId}/${Date.now()}_${uuidv4()}.${ext}`;

            // Upload via TUS resumable upload manager with real progress
            const { result } = await startUpload(file, storagePath, {
                bucket: 'novachat-media'
            });

            // Once uploaded and verified, save message in PostgreSQL
            await sendMediaMessage(chatId, currentUser, {
                url: result.publicUrl,
                fileName: result.fileName,
                fileSize: result.size,
                fileType: result.mimeType,
                caption: caption || ''
            });
        } catch (e) {
            console.error("Media send error:", e);
            alert(`Upload failed: ${e.message || 'Check your connection'}`);
        }
    }, [chatId, currentUser, startUpload]);

    // NOTE: Real implementation of handleSendStagedFile should probably use FileUploadContext 
    // but for now we fixing the CRASH/LOOP. 
    // We'll leave handleSendStagedFile empty/log for safety if logic was external.
    // Actually, let's just add the MISSING handlers `handleDelete` etc.

    const handleDeleteChat = useCallback(async () => {
        if (!chatId) return;
        try {
            await clearChat(chatId, myUid);
            if (refreshChats) await refreshChats();
            navigate('/');
        } catch (e) {
            console.error(e);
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
        if (!searchQuery || !chatId) return;
        const results = await searchMessages(chatId, searchQuery);
        setServerResults(results);
    }, [searchQuery, chatId, setServerResults]);
    useEffect(() => {
        if (!searchQuery) setServerResults([]);
    }, [searchQuery, setServerResults]);

    // Prune pending messages when they appear in real lists

    const mediaMessages = useMemo(() => {
        return filteredMessages.filter(m => {
            const hasUrl = m.mediaUrl || m.fileUrl || m.imageUrl || m.videoUrl;
            const isMedia = m.type === 'image' || m.type === 'video' || (m.fileType && (m.fileType.startsWith('image/') || m.fileType.startsWith('video/')));
            return hasUrl && isMedia;
        });
    }, [filteredMessages]);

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
                    <div className="relative mb-10 inline-block">
                        <img src="https://static.whatsapp.net/rsrc.php/v3/y6/r/wa669ae5y9Z.png" alt="WhatsApp Web" className="w-72 mx-auto opacity-80 drop-shadow-2xl" />
                        <div className="absolute inset-0 bg-primary/10 rounded-full blur-2xl -z-10" />
                    </div>
                    <h1 className="text-3xl font-bold text-text-1 mb-4 tracking-tight">WhatsClone Web</h1>
                    <p className="text-text-2 text-[15px] leading-relaxed mb-8">
                        Experience the next generation of messaging. Secure, fast, and beautifully designed for your desktop.
                    </p>
                    <Button
                        className="rounded-full px-8 shadow-premium"
                        onClick={() => navigate('/contacts')}
                    >
                        Start a conversation
                    </Button>
                </motion.div>

                <div className="absolute bottom-10 text-text-2/40 text-xs flex items-center gap-2 font-medium">
                    <span className="text-primary/60">🔒</span> End-to-end encrypted
                </div>
                <div className="absolute bottom-0 left-0 right-0 h-1.5 bg-primary/30" />
            </div>
        );
    }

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

            <AnimatePresence>
                {showSearch && (
                    <motion.div
                        key="search-bar"
                        className="glass px-3 py-2 md:px-4 md:py-3 border-b border-border/30 flex items-center gap-2 md:gap-3 z-30 shadow-sm"
                        initial={{ height: 0, opacity: 0 }}
                        animate={{ height: 'auto', opacity: 1 }}
                        exit={{ height: 0, opacity: 0 }}
                    >
                        <div className="flex-1 bg-surface flex items-center px-3 md:px-4 rounded-xl shadow-sm border border-border/50 transition-all focus-within:border-primary/30">
                            <FaSearch className="text-text-2 text-sm mr-2 md:mr-3" />
                            <input
                                type="text"
                                name="search-messages"
                                id="search-messages"
                                placeholder="Filter messages..."
                                value={searchQuery}
                                onChange={(e) => setSearchQuery(e.target.value)}
                                className="w-full py-2 md:py-2.5 bg-transparent border-none focus:outline-none text-base text-text-1 placeholder:text-text-2/50"
                                autoFocus
                            />
                            {searchQuery && (
                                <div className="flex items-center">
                                    <button
                                        onClick={handleServerSearch}
                                        className="mr-2 text-xs bg-primary/10 text-primary px-2 py-1 rounded hover:bg-primary/20 transition-colors whitespace-nowrap"
                                    >
                                        Search Server
                                    </button>
                                    <Button
                                        variant="ghost"
                                        size="icon"
                                        onClick={() => setSearchQuery("")}
                                        className="h-8 w-8 rounded-full hover:bg-surface-elevated"
                                    >
                                        <FaTimes className="text-text-2" />
                                    </Button>
                                </div>
                            )}
                        </div>
                        <Button variant="ghost" onClick={() => { setShowSearch(false); setSearchQuery(""); }} className="text-primary font-bold px-3">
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
                    messages={filteredMessages}
                    chat={chat}
                    currentUser={currentUser}
                    handleDelete={handleDelete}
                    handleEdit={handleEdit}
                    handleForward={handleForward}
                    handleReact={handleReact}
                    setReplyTo={setReplyTo}
                    inputRef={inputRef}
                    messagesEndRef={messagesEndRef}
                    loading={loading}
                    onMediaClick={handleMediaClick}
                    rtdbStatus={rtdbStatus}
                    onCancelUpload={handleCancelUpload}
                    handleLoadMore={handleLoadMore}
                    loadingHistory={loadingHistory}
                    hasMoreMessages={hasMoreMessages}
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
                    replyTo={replyTo}
                    setReplyTo={setReplyTo}
                    inputRef={inputRef}
                    chat={chat}
                    otherUser={otherUser}
                    messages={filteredMessages}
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

            <AnimatePresence>
                {showContactInfo && (
                    <motion.div
                        initial={{ x: '100%' }}
                        animate={{ x: 0 }}
                        exit={{ x: '100%' }}
                        transition={{ type: 'spring', damping: 25, stiffness: 200 }}
                        className="absolute top-0 right-0 h-full w-full md:w-[420px] z-[100] bg-surface border-l border-border/50 shadow-2xl"
                    >
                        <ContactInfoPanel user={otherUser} chat={chat} isOpen={true} onClose={() => setShowContactInfo(false)} />
                    </motion.div>
                )}
            </AnimatePresence>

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
                    className="fixed inset-0 z-[120] bg-black/50 backdrop-blur-sm flex items-center justify-center p-4"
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
                                onClick={() => setForwardTarget(null)}
                                disabled={forwarding}
                            >
                                <FaTimes />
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

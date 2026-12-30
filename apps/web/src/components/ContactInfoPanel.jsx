import React, { useState, useEffect, useMemo } from 'react';
import { createPortal } from 'react-dom';
import { useNavigate } from 'react-router-dom';
import toast from 'react-hot-toast';
import { summarizeChat, assistWithAi, AiUnconfiguredError } from '../services/AIAgentService';
import { X as FaTimes, Bell as FaBell, BellOff as FaBellSlash, Trash2 as FaTrash, ChevronRight as FaChevronRight, Star as FaStar, Shield as FaShieldAlt, FileText as FaFileAlt, ExternalLink as FaExternalLinkAlt, Mail as FaEnvelope, Ban as FaBan, ArrowLeft as FaArrowLeft, Phone as FaPhone, UserMinus as FaUserMinus, UserPlus as FaUserPlus, UserCog as FaUserClock, UserCheck as FaUserCheck, LogOut as FaSignOutAlt, Search as FaSearch, Timer, Bot } from 'lucide-react';
import { motion, AnimatePresence } from 'framer-motion';
import { supabase } from '../supabase';
import { clearChat, hideChat, toggleMuteChat, listStarredMessages, unstarMessage, setDisappearingTtl, setGroupAiEnabled } from '../services/chatService';
import { useAuth } from '../contexts/AuthContext';
import { useFriend } from '../contexts/FriendContext';
import { useChat } from '../contexts/ChatContext';
import { Button } from './ui/Button';
import { Avatar } from './ui/Avatar';
import { ConfirmModal } from './ui/ConfirmModal';
import { cn } from '../lib/utils';
import { format } from 'date-fns';
import { exitGroup, removeGroupParticipant, promoteToAdmin, dismissAdmin } from '../services/groupService';

export default function ContactInfoPanel({ user, chat, onClose, isOpen }) {
    const navigate = useNavigate();
    const { currentUser } = useAuth();
    const {
        getFriendStatus,
        unfriend,
        sendRequest,
        cancelRequest,
        acceptRequest,
        rejectRequest,
        blockedUsers,
        blockUser,
        unblockUser,
        actionLoading
    } = useFriend();
    const [mediaItems, setMediaItems] = useState({ media: [], links: [], docs: [] });
    const [showMediaTabs, setShowMediaTabs] = useState(false);
    const [showStarred, setShowStarred] = useState(false);
    const [starredMessages, setStarredMessages] = useState([]);
    const [loadingStarred, setLoadingStarred] = useState(false);
    const [participantQuery, setParticipantQuery] = useState('');
    const [mediaTab, setMediaTab] = useState('media');
    const [lightboxItem, setLightboxItem] = useState(null);
    const [confirmState, setConfirmState] = useState(null);
    const [confirmLoading, setConfirmLoading] = useState(false);

    // State for full user profile (to get email/about if missing in props)
    const [fullUser, setFullUser] = useState(user);
    const [showFullProfilePic, setShowFullProfilePic] = useState(false);

    useEffect(() => {
        setFullUser(user); // Reset on prop change

        async function fetchFullProfile() {
            const targetId = user?.uid || user?.id;
            if (targetId && !user.isGroup) {
                try {
                    const { data: userProfile } = await supabase
                        .from('users')
                        .select('*')
                        .eq('id', targetId)
                        .maybeSingle();

                    if (userProfile) {
                        setFullUser(prev => ({
                            ...prev,
                            ...userProfile,
                            displayName: userProfile.display_name,
                            photoURL: userProfile.avatar_url,
                            about: userProfile.about_status
                        }));
                    }
                } catch (e) {
                    console.error("Failed to fetch full user profile", e);
                }
            }
        }
        fetchFullProfile();
    }, [user]);

    const { refreshChats } = useChat() || {};
    const myUid = currentUser?.uid || currentUser?.id;
    const [isMuted, setIsMuted] = useState(Boolean(chat?.isMuted));
    const [disappearingTtl, setDisappearingTtlState] = useState(Number(chat?.disappearingTtlSeconds || 0));
    const [groupAiEnabled, setGroupAiEnabledState] = useState(Boolean(chat?.aiEnabled));
    const [togglingGroupAi, setTogglingGroupAi] = useState(false);

    useEffect(() => {
        setIsMuted(Boolean(chat?.isMuted));
        setDisappearingTtlState(Number(chat?.disappearingTtlSeconds || 0));
        setGroupAiEnabledState(Boolean(chat?.aiEnabled));
    }, [chat?.id, chat?.isMuted, chat?.disappearingTtlSeconds, chat?.aiEnabled]);

    const handleToggleGroupAi = async () => {
        if (!chat?.id || togglingGroupAi) return;
        const next = !groupAiEnabled;
        setTogglingGroupAi(true);
        setGroupAiEnabledState(next);
        try {
            const res = await setGroupAiEnabled(chat.id, next);
            if (!res?.supported) {
                setGroupAiEnabledState(!next);
                toast.error('Run migration 0007 in Supabase to enable Group AI.');
                return;
            }
            toast.success(next ? 'Gossip AI enabled for this group' : 'Gossip AI disabled for this group');
            refreshChats?.();
        } catch (err) {
            setGroupAiEnabledState(!next);
            toast.error(err?.message || 'Unable to update Group AI setting');
        } finally {
            setTogglingGroupAi(false);
        }
    };

    const handleDisappearingChange = async (nextTtl) => {
        if (!chat?.id) return;
        const prev = disappearingTtl;
        setDisappearingTtlState(nextTtl);
        try {
            const res = await setDisappearingTtl(chat.id, nextTtl);
            if (!res?.supported) {
                setDisappearingTtlState(prev);
                toast.error('Run migration 0006 in Supabase to enable disappearing messages.');
                return;
            }
            toast.success(nextTtl === 0 ? 'Disappearing messages turned off' : 'Disappearing messages updated');
            refreshChats?.();
        } catch (err) {
            setDisappearingTtlState(prev);
            toast.error(err?.message || 'Unable to update disappearing messages');
        }
    };

    const [allMessages, setAllMessages] = useState([]);
    const [summary, setSummary] = useState('');
    const [summaryError, setSummaryError] = useState('');
    const [isSummarizing, setIsSummarizing] = useState(false);

    useEffect(() => {
        if (!chat?.id || !isOpen) return;

        let isMounted = true;
        const fetchMedia = async () => {
            const { data: messages } = await supabase
                .from('messages')
                .select('*')
                .eq('conversation_id', chat.id)
                .order('created_at', { ascending: false })
                .limit(200);

            if (!isMounted || !messages) return;

            const items = { media: [], links: [], docs: [] };
            const msgs = [];
            const urlRegex = /(https?:\/\/[^\s]+)/g;

            messages.forEach(m => {
                const meta = m.media_metadata || {};
                const data = {
                    id: m.id,
                    text: m.content,
                    type: m.message_type,
                    fileUrl: m.media_url,
                    mediaUrl: m.media_url,
                    imageUrl: m.message_type === 'image' ? m.media_url : undefined,
                    videoUrl: m.message_type === 'video' ? m.media_url : undefined,
                    fileName: meta.fileName || m.file_name,
                    fileSize: meta.fileSize || m.file_size,
                    fileType: meta.mimeType || m.mime_type,
                    timestamp: m.created_at
                };
                msgs.push(data);
                if (data.type === 'image' || data.type === 'video') {
                    items.media.push(data);
                } else if (data.type === 'file' || data.type === 'pdf') {
                    items.docs.push(data);
                } else if (data.text && data.text.match(urlRegex)) {
                    const linksMatched = data.text.match(urlRegex);
                    linksMatched.forEach(link => {
                        items.links.push({ ...data, url: link });
                    });
                }
            });

            setMediaItems(items);
            setAllMessages(msgs);
        };

        fetchMedia();

        return () => {
            isMounted = false;
        };
    }, [chat?.id, isOpen]);

    const handleSummarize = async (mode = 'summary') => {
        if (allMessages.length === 0) return;
        setIsSummarizing(true);
        setSummaryError('');
        try {
            const scoped = allMessages.slice(0, 30).reverse();
            const result =
                mode === 'action_items'
                    ? await assistWithAi({ mode: 'action_items', conversationId: chat?.id, messages: scoped })
                    : await summarizeChat(scoped);
            setSummary(result);
        } catch (err) {
            if (err instanceof AiUnconfiguredError || err?.code === 'AI_UNCONFIGURED') {
                setSummaryError(err.message);
            } else {
                setSummaryError(err?.message || 'Unable to generate summary.');
            }
        } finally {
            setIsSummarizing(false);
        }
    };

    const handleToggleMute = async () => {
        if (!chat?.id) return;
        try {
            const next = !isMuted;
            setIsMuted(next);
            await toggleMuteChat(chat.id, myUid, isMuted);
            if (typeof refreshChats === 'function') await refreshChats();
        } catch (err) {
            console.error("Mute toggle failed:", err);
            setIsMuted(isMuted);
        }
    };

    const runConfirmAction = async (fn) => {
        setConfirmLoading(true);
        try {
            await fn();
        } finally {
            setConfirmLoading(false);
            setConfirmState(null);
        }
    };

    const handleOpenStarred = async () => {
        if (!chat?.id) return;
        setShowStarred(true);
        setLoadingStarred(true);
        try {
            const list = await listStarredMessages(chat.id);
            setStarredMessages(Array.isArray(list) ? list : []);
        } catch {
            setStarredMessages([]);
            toast.error('Failed to load starred messages');
        } finally {
            setLoadingStarred(false);
        }
    };

    const handleUnstar = async (messageId) => {
        if (!chat?.id) return;
        try {
            await unstarMessage(chat.id, messageId);
            setStarredMessages((prev) => prev.filter((m) => m.id !== messageId));
            toast.success('Removed from starred');
        } catch {
            toast.error('Failed to unstar message');
        }
    };

    const filteredParticipants = useMemo(() => {
        const list = chat?.participants || [];
        const q = participantQuery.trim().toLowerCase();
        if (!q) return list;
        return list.filter((uid) => {
            const info = chat?.participantInfo?.[uid] || {};
            const name = uid === myUid ? 'you' : (info.displayName || '').toLowerCase();
            return name.includes(q);
        });
    }, [chat?.participants, chat?.participantInfo, participantQuery, myUid]);

    const handleClearChat = () => {
        if (!chat?.id) return;
        setConfirmState({
            title: 'Clear chat history',
            message: 'Are you sure you want to clear all messages in this chat for you?',
            confirmText: 'Clear Chat',
            isDestructive: true,
            onConfirm: () => runConfirmAction(async () => {
                try {
                    await clearChat(chat.id, myUid);
                    setAllMessages([]);
                    setMediaItems({ media: [], links: [], docs: [] });
                    if (typeof refreshChats === 'function') await refreshChats();
                    toast.success('Chat cleared');
                } catch (err) {
                    console.error("Error clearing chat:", err);
                    toast.error('Failed to clear chat');
                }
            })
        });
    };

    const targetUserId = user?.uid || user?.id;
    const isBlocked = blockedUsers?.includes(targetUserId);
    const friendStatus = targetUserId ? getFriendStatus(targetUserId) : 'none';

    const handleBlockToggle = () => {
        if (!targetUserId || !myUid) return;
        const action = isBlocked ? "unblock" : "block";
        setConfirmState({
            title: isBlocked ? 'Unblock user' : 'Block user',
            message: `Are you sure you want to ${action} ${fullUser.displayName || 'this user'}?`,
            confirmText: isBlocked ? 'Unblock' : 'Block',
            isDestructive: !isBlocked,
            onConfirm: () => runConfirmAction(async () => {
                try {
                    if (isBlocked) {
                        await unblockUser(targetUserId);
                        toast.success('User unblocked');
                    } else {
                        await blockUser(targetUserId);
                        toast.success('User blocked');
                    }
                } catch (err) {
                    console.error(`Failed to ${action} user:`, err);
                    toast.error(`Failed to ${action} user. Please try again.`);
                }
            })
        });
    };

    const handleFriendAction = async () => {
        if (!targetUserId || actionLoading) return;
        try {
            if (friendStatus === 'friend') {
                setConfirmState({
                    title: 'Remove friend',
                    message: `Remove ${fullUser.displayName || 'this user'} from your friends?`,
                    confirmText: 'Remove',
                    isDestructive: true,
                    onConfirm: () => runConfirmAction(async () => {
                        try {
                            await unfriend(targetUserId);
                            toast.success('Friend removed');
                        } catch (err) {
                            toast.error(err.message || 'Failed to remove friend');
                        }
                    })
                });
            } else if (friendStatus === 'sent') {
                await cancelRequest(targetUserId);
                toast.success('Request cancelled');
            } else if (friendStatus === 'received') {
                await acceptRequest(targetUserId);
                toast.success('Friend request accepted');
            } else if (friendStatus === 'blocked') {
                await unblockUser(targetUserId);
                toast.success('User unblocked');
            } else {
                await sendRequest(targetUserId);
                toast.success('Friend request sent');
            }
        } catch (err) {
            toast.error(err.message || 'Action failed. Please try again.');
        }
    };

    const friendButtonConfig = {
        friend: { icon: FaUserMinus, label: 'Unfriend', color: 'text-orange-500', bg: 'bg-orange-500/10', hoverBg: 'hover:bg-orange-500/20' },
        sent: { icon: FaUserClock, label: 'Cancel Request', color: 'text-yellow-500', bg: 'bg-yellow-500/10', hoverBg: 'hover:bg-yellow-500/20' },
        received: { icon: FaUserCheck, label: 'Accept Request', color: 'text-green-500', bg: 'bg-green-500/10', hoverBg: 'hover:bg-green-500/20' },
        blocked: { icon: FaBan, label: 'Unblock User', color: 'text-red-500', bg: 'bg-red-500/10', hoverBg: 'hover:bg-red-500/20' },
        none: { icon: FaUserPlus, label: 'Add Friend', color: 'text-blue-500', bg: 'bg-blue-500/10', hoverBg: 'hover:bg-blue-500/20' }
    };
    const friendBtn = friendButtonConfig[friendStatus] || friendButtonConfig.none;

    const isGroup = Boolean(user?.isGroup || chat?.type === 'group');
    const currentRole = chat?.currentUserRole || (myUid ? chat?.chatRole?.[myUid] : undefined);
    const amIAdmin = isGroup && (currentRole === 'admin' || currentRole === 'owner');

    const handleExitGroup = () => {
        if (!myUid) return;
        setConfirmState({
            title: 'Exit group',
            message: 'Are you sure you want to exit this group?',
            confirmText: 'Exit Group',
            isDestructive: true,
            onConfirm: () => runConfirmAction(async () => {
                try {
                    await exitGroup(chat.id, myUid);
                    toast.success('Left group');
                    if (typeof refreshChats === 'function') await refreshChats();
                    onClose();
                    navigate('/');
                } catch (err) {
                    console.error("Failed to exit group:", err);
                    toast.error("Failed to exit group.");
                }
            })
        });
    };

    const handleRemoveUser = (targetId) => {
        if (!myUid) return;
        setConfirmState({
            title: 'Remove participant',
            message: 'Remove this participant from the group?',
            confirmText: 'Remove',
            isDestructive: true,
            onConfirm: () => runConfirmAction(async () => {
                try {
                    await removeGroupParticipant(chat.id, myUid, targetId);
                    if (typeof refreshChats === 'function') await refreshChats();
                    toast.success('Participant removed');
                } catch (err) {
                    console.error(err);
                    toast.error('Failed to remove participant');
                }
            })
        });
    };

    const handlePromote = async (targetId) => {
        if (!myUid) return;
        try {
            await promoteToAdmin(chat.id, myUid, targetId);
            if (typeof refreshChats === 'function') await refreshChats();
            toast.success('Promoted to admin');
        } catch (err) {
            console.error(err);
            toast.error('Failed to promote participant');
        }
    };

    const handleDismiss = async (targetId) => {
        if (!myUid) return;
        try {
            await dismissAdmin(chat.id, myUid, targetId);
            if (typeof refreshChats === 'function') await refreshChats();
            toast.success('Admin role dismissed');
        } catch (err) {
            console.error(err);
            toast.error('Failed to dismiss admin');
        }
    };

    const handleDeleteChat = () => {
        if (!chat?.id || !myUid) return;
        setConfirmState({
            title: 'Delete chat',
            message: 'This will clear and hide this conversation from your chat list. Other participants keep their history.',
            confirmText: 'Delete Chat',
            isDestructive: true,
            onConfirm: () => runConfirmAction(async () => {
                try {
                    await clearChat(chat.id, myUid);
                    await hideChat(chat.id, myUid);
                    if (typeof refreshChats === 'function') await refreshChats();
                    toast.success('Chat deleted');
                    onClose();
                    navigate('/');
                } catch (err) {
                    console.error("Error deleting chat:", err);
                    toast.error("Failed to delete chat.");
                }
            })
        });
    };

    if (!user || !fullUser) return null;

    const totalCount = mediaItems.media.length + mediaItems.links.length + mediaItems.docs.length;

    const panelContent = (
        <AnimatePresence mode="wait">
            {isOpen && (
                <>
                    {/* Backdrop */}
                    <motion.div
                        key="contact-backdrop"
                        initial={{ opacity: 0 }}
                        animate={{ opacity: 1 }}
                        exit={{ opacity: 0 }}
                        className="fixed inset-0 bg-black/50 z-[110] backdrop-blur-sm"
                        onClick={onClose}
                    />

                    <motion.div
                        key="contact-panel"
                        className="fixed inset-y-0 right-0 w-full sm:w-[400px] md:w-[420px] max-w-full h-[100dvh] flex flex-col glass border-l border-border/50 z-[120] shadow-liquid-lg overflow-hidden"
                        initial={{ x: '100%' }}
                        animate={{ x: 0 }}
                        exit={{ x: '100%' }}
                        transition={{ type: 'spring', damping: 30, stiffness: 300 }}
                    >
                        {/* Header — safe area for mobile notch */}
                        <div className="min-h-[56px] sm:min-h-[70px] px-3 sm:px-4 pt-[env(safe-area-inset-top,16px)] lg:pt-0 flex items-center gap-3 sm:gap-4 bg-surface-elevated/50 border-b border-border/50 shrink-0">
                            <Button variant="ghost" size="icon" onClick={onClose} className="h-9 w-9 sm:h-10 sm:w-10 text-text-2 hover:text-text-1 rounded-full bg-surface-elevated/50">
                                <FaTimes className="text-lg sm:text-xl" />
                            </Button>
                            <h3 className="text-[15px] sm:text-[17px] font-semibold text-text-1">Contact Info</h3>
                        </div>

                        <div className="flex-1 overflow-y-auto custom-scrollbar">
                            {/* Hero Profile Section */}
                            <div className="bg-surface-elevated/30 pb-5 sm:pb-6 pt-6 sm:pt-10 flex flex-col items-center border-b border-border/30 px-4">
                                <motion.div
                                    initial={{ scale: 0.5, opacity: 0 }}
                                    animate={{ scale: 1, opacity: 1 }}
                                    className="relative group cursor-pointer mb-4 sm:mb-5"
                                    onClick={() => setShowFullProfilePic(true)}
                                >
                                    <Avatar
                                        src={fullUser.photoURL}
                                        alt={fullUser.displayName}
                                        size="xl"
                                        className="w-28 h-28 sm:w-40 sm:h-40 ring-4 ring-surface shadow-2xl group-hover:scale-105 transition-transform duration-300"
                                    />
                                    <div className="absolute inset-0 bg-black/20 rounded-full opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center">
                                        <FaExternalLinkAlt className="text-white drop-shadow-md" />
                                    </div>
                                </motion.div>
                                <h2 className="text-[20px] sm:text-[24px] font-bold text-text-1 mb-1 text-center truncate max-w-full">{fullUser.displayName || 'Unknown User'}</h2>
                                <p className="text-text-2 text-[14px] sm:text-[16px]">{fullUser.phoneNumber || ''}</p>
                            </div>

                            <div className="p-2 space-y-2 pb-[env(safe-area-inset-bottom,8px)]">
                                {/* Privacy: Only show details if friends, group, or self */}
                                {(friendStatus === 'friend' || user.isGroup || user.uid === currentUser?.uid) ? (
                                    <>
                                        {/* Email & About Section */}
                                        <div className="bg-surface-elevated/50 rounded-2xl p-4 shadow-sm border border-border/30">
                                            <div className="mb-4">
                                                <h4 className="text-[13px] font-medium text-text-2 mb-1">
                                                    {fullUser.email ? 'Email' : 'Phone'}
                                                </h4>
                                                <div className="text-[15px] text-text-1 flex items-center gap-3 min-w-0">
                                                    <span className="truncate break-all">{fullUser.email || fullUser.phoneNumber || 'No contact info'}</span>
                                                    {fullUser.email ? <FaEnvelope className="text-text-2 text-xs shrink-0" /> : <FaPhone className="text-text-2 text-xs shrink-0" />}
                                                </div>
                                            </div>

                                            <div className="h-px bg-border/30 my-3" />

                                            <div>
                                                <div className="flex flex-wrap justify-between items-center gap-2 mb-1">
                                                    <h4 className="text-[13px] font-medium text-text-2">About</h4>
                                                    {!isSummarizing && allMessages.length > 0 && (
                                                        <div className="flex items-center gap-2">
                                                            <button
                                                                type="button"
                                                                onClick={() => handleSummarize('summary')}
                                                                className="text-[10px] text-primary hover:underline font-bold uppercase tracking-wider"
                                                            >
                                                                {summary ? 'Re-summarize' : `Summarize (${Math.min(allMessages.length, 30)})`}
                                                            </button>
                                                            <button
                                                                type="button"
                                                                onClick={() => handleSummarize('action_items')}
                                                                className="text-[10px] text-text-2 hover:text-primary hover:underline font-semibold uppercase tracking-wider"
                                                            >
                                                                Action items
                                                            </button>
                                                        </div>
                                                    )}
                                                </div>

                                                {isSummarizing ? (
                                                    <div className="text-xs text-primary animate-pulse py-2">Generating insights...</div>
                                                ) : summaryError ? (
                                                    <div className="bg-amber-500/10 rounded-lg p-3 border border-amber-500/20 mt-2 relative text-xs text-amber-600 dark:text-amber-400">
                                                        <button onClick={() => setSummaryError('')} className="float-right ml-2 opacity-70 hover:opacity-100">
                                                            <FaTimes size={10} />
                                                        </button>
                                                        {summaryError}
                                                    </div>
                                                ) : summary ? (
                                                    <div className="bg-primary/5 rounded-lg p-3 border border-primary/10 mt-2 relative group">
                                                        <button onClick={() => setSummary('')} className="absolute top-2 right-2 text-text-2 hover:text-red-500 opacity-0 group-hover:opacity-100 transition-opacity">
                                                            <FaTimes size={10} />
                                                        </button>
                                                        <div className="prose prose-sm dark:prose-invert text-[13px] leading-relaxed text-text-1">
                                                            {summary}
                                                        </div>
                                                    </div>
                                                ) : (
                                                    <p className="text-[15px] text-text-1 leading-relaxed">{fullUser.about || 'Hey there! I am using Gossip.'}</p>
                                                )}
                                            </div>
                                        </div>

                                        {/* Media Section */}
                                        <button
                                            className="w-full bg-surface-elevated/50 rounded-2xl p-4 shadow-sm border border-border/30 hover:bg-surface-elevated/80 transition-all flex items-center justify-between group"
                                            onClick={() => setShowMediaTabs(true)}
                                        >
                                            <div className="flex flex-col items-start gap-2">
                                                <span className="text-[15px] font-medium text-text-1">Media, links and docs</span>
                                                <span className="text-[13px] text-text-2">{totalCount} items</span>
                                            </div>
                                            <div className="flex items-center gap-2">
                                                <div className="flex -space-x-2 mr-2">
                                                    {mediaItems.media.slice(0, 3).map(m => (
                                                        <div key={m.id} className="w-10 h-10 rounded-lg border-2 border-surface overflow-hidden bg-black/20">
                                                            {m.type === 'image' ? <img src={m.mediaUrl} className="w-full h-full object-cover" /> : <div className="w-full h-full bg-gray-800" />}
                                                        </div>
                                                    ))}
                                                </div>
                                                <FaChevronRight className="text-text-2 text-xs group-hover:translate-x-1 transition-transform" />
                                            </div>
                                        </button>
                                    </>
                                ) : (
                                    <div className="bg-surface-elevated/30 rounded-2xl p-6 text-center border border-border/30">
                                        <FaShieldAlt className="w-8 h-8 mx-auto text-text-2/50 mb-3" />
                                        <p className="text-text-2 text-sm">Add this user to contacts to see their info and media.</p>
                                    </div>
                                )}

                                {/* Actions */}
                                <div className="bg-surface-elevated/50 rounded-2xl overflow-hidden shadow-sm border border-border/30">
                                    {/* Friend Action Button */}
                                    {targetUserId && targetUserId !== myUid && !user.isGroup && (
                                        friendStatus === 'received' ? (
                                            <div className="flex items-center border-b border-border/30">
                                                <button
                                                    className="flex-1 flex items-center justify-center gap-2 p-3.5 sm:p-4 text-green-500 hover:bg-green-500/10 transition-colors font-medium text-[14px] sm:text-[15px] border-r border-border/30 cursor-pointer disabled:opacity-50"
                                                    onClick={handleFriendAction}
                                                    disabled={!!actionLoading}
                                                >
                                                    <FaUserCheck className="w-4 h-4" />
                                                    <span>{actionLoading ? 'Accepting...' : 'Accept Request'}</span>
                                                </button>
                                                <button
                                                    className="flex-1 flex items-center justify-center gap-2 p-3.5 sm:p-4 text-red-500 hover:bg-red-500/10 transition-colors font-medium text-[14px] sm:text-[15px] cursor-pointer disabled:opacity-50"
                                                    onClick={async () => {
                                                        try {
                                                            await rejectRequest(targetUserId);
                                                        } catch (err) {
                                                            toast.error(err.message || 'Reject failed.');
                                                        }
                                                    }}
                                                    disabled={!!actionLoading}
                                                >
                                                    <FaTimes className="w-4 h-4" />
                                                    <span>Reject</span>
                                                </button>
                                            </div>
                                        ) : (
                                            <button
                                                className={cn(
                                                    "w-full flex items-center gap-3 sm:gap-4 p-3 sm:p-4 transition-colors border-b border-border/30 group cursor-pointer disabled:opacity-50",
                                                    friendBtn.color, friendBtn.hoverBg
                                                )}
                                                onClick={handleFriendAction}
                                                disabled={!!actionLoading}
                                            >
                                                <div className={cn(
                                                    "w-8 h-8 rounded-full flex items-center justify-center transition-colors",
                                                    friendBtn.bg, `group-hover:${friendBtn.bg}`
                                                )}>
                                                    {actionLoading ? (
                                                        <div className="w-4 h-4 border-2 border-current border-t-transparent rounded-full animate-spin" />
                                                    ) : (
                                                        <friendBtn.icon />
                                                    )}
                                                </div>
                                                <span className="text-[14px] sm:text-[15px] font-medium">
                                                    {actionLoading ? 'Updating...' : friendBtn.label}
                                                </span>
                                            </button>
                                        )
                                    )}

                                    <button
                                        className="w-full flex items-center justify-between p-3 sm:p-4 hover:bg-surface-elevated transition-colors border-b border-border/30 cursor-pointer"
                                        onClick={handleOpenStarred}
                                    >
                                        <div className="flex items-center gap-3 sm:gap-4">
                                            <div className="w-8 h-8 rounded-full bg-surface flex items-center justify-center text-text-2">
                                                <FaStar />
                                            </div>
                                            <span className="text-text-1 text-[14px] sm:text-[15px]">Starred Messages</span>
                                        </div>
                                        <FaChevronRight className="text-text-2 text-xs" />
                                    </button>

                                    <div className="w-full flex items-center justify-between p-3 sm:p-4 border-b border-border/30 gap-3">
                                        <div className="flex items-center gap-3 sm:gap-4 min-w-0">
                                            <div className="w-8 h-8 rounded-full bg-surface flex items-center justify-center text-text-2 shrink-0">
                                                <Timer className="w-4 h-4" />
                                            </div>
                                            <div className="min-w-0">
                                                <span className="text-text-1 text-[14px] sm:text-[15px] block">Disappearing Messages</span>
                                                <span className="text-[11px] text-text-2 block">Auto-delete new messages after</span>
                                            </div>
                                        </div>
                                        <select
                                            aria-label="Disappearing messages duration"
                                            value={disappearingTtl}
                                            onChange={(e) => handleDisappearingChange(Number(e.target.value))}
                                            className="px-2.5 py-1.5 rounded-xl bg-surface-elevated border border-border text-xs text-text-1 focus:outline-none focus:ring-2 focus:ring-primary/40"
                                        >
                                            <option value={0}>Off</option>
                                            <option value={86400}>24 hours</option>
                                            <option value={604800}>7 days</option>
                                            <option value={2592000}>30 days</option>
                                        </select>
                                    </div>

                                    <button className="w-full flex items-center justify-between p-3 sm:p-4 hover:bg-surface-elevated transition-colors border-b border-border/30 cursor-pointer" onClick={handleToggleMute}>
                                        <div className="flex items-center gap-3 sm:gap-4">
                                            <div className="w-8 h-8 rounded-full bg-surface flex items-center justify-center text-text-2">
                                                {isMuted ? <FaBellSlash /> : <FaBell />}
                                            </div>
                                            <span className="text-text-1 text-[14px] sm:text-[15px]">{isMuted ? 'Unmute' : 'Mute'} notifications</span>
                                        </div>
                                        <div className={cn("w-9 h-5 rounded-full relative transition-colors", isMuted ? "bg-primary" : "bg-border")}>
                                            <div className={cn("w-3.5 h-3.5 bg-white rounded-full absolute top-0.5 transition-all shadow-sm", isMuted ? "left-5" : "left-0.5")} />
                                        </div>
                                    </button>

                                    <button className="w-full flex items-center gap-3 sm:gap-4 p-3 sm:p-4 hover:bg-red-500/10 transition-colors text-red-500 border-b border-border/30 group cursor-pointer" onClick={handleClearChat}>
                                        <div className="w-8 h-8 rounded-full bg-red-500/10 flex items-center justify-center group-hover:bg-red-500 group-hover:text-white transition-colors">
                                            <FaTrash />
                                        </div>
                                        <span className="text-[14px] sm:text-[15px] font-medium">Clear Chat</span>
                                    </button>

                                    <button className="w-full flex items-center gap-3 sm:gap-4 p-3 sm:p-4 hover:bg-red-500/10 transition-colors text-red-500 border-b border-border/30 group cursor-pointer" onClick={handleBlockToggle}>
                                        <div className="w-8 h-8 rounded-full bg-red-500/10 flex items-center justify-center group-hover:bg-red-500 group-hover:text-white transition-colors">
                                            <FaBan />
                                        </div>
                                        <span className="text-[14px] sm:text-[15px] font-medium">{isBlocked ? 'Unblock User' : 'Block User'}</span>
                                    </button>

                                    {!isGroup && (
                                        <button className="w-full flex items-center gap-3 sm:gap-4 p-3 sm:p-4 hover:bg-red-500/10 transition-colors text-red-500 group cursor-pointer" onClick={handleDeleteChat}>
                                            <div className="w-8 h-8 rounded-full bg-red-500/10 flex items-center justify-center group-hover:bg-red-500 group-hover:text-white transition-colors">
                                                <FaTrash />
                                            </div>
                                            <span className="text-[14px] sm:text-[15px] font-medium">Delete Chat</span>
                                        </button>
                                    )}
                                </div>

                                {/* Group Specific Actions */}
                                {isGroup && (
                                    <>
                                        {/* Group AI Opt-in Toggle */}
                                        <div className="bg-surface-elevated/50 rounded-2xl p-4 shadow-sm border border-border/30 mt-3 space-y-2">
                                            <div className="flex items-center justify-between gap-3">
                                                <div className="flex items-center gap-3 min-w-0">
                                                    <div className="w-8 h-8 rounded-full bg-primary/12 text-primary flex items-center justify-center shrink-0">
                                                        <Bot className="w-4 h-4" />
                                                    </div>
                                                    <div className="min-w-0">
                                                        <span className="text-text-1 text-[14px] font-medium block">Gossip AI in Group</span>
                                                        <span className="text-[11px] text-text-2 block">
                                                            {groupAiEnabled ? 'Enabled — members can use @Gossip AI' : 'Disabled — private group only'}
                                                        </span>
                                                    </div>
                                                </div>
                                                {amIAdmin && (
                                                    <button
                                                        type="button"
                                                        role="switch"
                                                        aria-checked={groupAiEnabled}
                                                        aria-label="Toggle Gossip AI in group"
                                                        disabled={togglingGroupAi}
                                                        onClick={handleToggleGroupAi}
                                                        className={cn(
                                                            'w-10 h-5 rounded-full relative transition-colors shrink-0 disabled:opacity-50',
                                                            groupAiEnabled ? 'bg-primary' : 'bg-border'
                                                        )}
                                                    >
                                                        <span
                                                            className={cn(
                                                                'w-3.5 h-3.5 bg-white rounded-full absolute top-0.5 transition-all shadow-sm',
                                                                groupAiEnabled ? 'left-[22px]' : 'left-0.5'
                                                            )}
                                                        />
                                                    </button>
                                                )}
                                            </div>
                                            <p className="text-[11px] text-text-2 leading-relaxed">
                                                AI only processes recent group context when a member explicitly invokes <span className="font-mono text-text-1">@Gossip AI</span> and never uses personal memory.
                                            </p>
                                        </div>

                                        {/* Participants List */}
                                        <div className="bg-surface-elevated/50 rounded-2xl p-4 shadow-sm border border-border/30 mt-4">
                                            <div className="flex items-center justify-between gap-2 mb-3">
                                                <h4 className="text-[13px] font-medium text-text-2 shrink-0">{chat.participants?.length || 0} participants</h4>
                                                <div className="relative flex-1 max-w-[180px]">
                                                    <FaSearch className="text-text-2 text-[10px] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                                                    <input
                                                        type="text"
                                                        value={participantQuery}
                                                        onChange={(e) => setParticipantQuery(e.target.value)}
                                                        placeholder="Search..."
                                                        aria-label="Search group participants"
                                                        className="w-full pl-7 pr-2 py-1 text-xs rounded-lg bg-surface border border-border/40 text-text-1 focus:outline-none focus:border-primary/50"
                                                    />
                                                </div>
                                            </div>

                                            <div className="max-h-[300px] overflow-y-auto custom-scrollbar space-y-3">
                                                {filteredParticipants.map(uid => {
                                                    const pInfo = chat.participantInfo?.[uid] || {};
                                                    const pRole = chat.chatRole?.[uid] || 'member';
                                                    const isParticipantAdmin = pRole === 'admin' || pRole === 'owner';
                                                    const isMe = uid === myUid;
                                                    const pName = isMe ? "You" : (pInfo.displayName || "Unknown");

                                                    return (
                                                        <div key={uid} className="flex items-center gap-3 group relative">
                                                            <Avatar src={pInfo.photoURL} alt={pName} size="md" className="w-10 h-10" />
                                                            <div className="flex-1 min-w-0">
                                                                <div className="flex justify-between items-center">
                                                                    <h5 className="text-[14px] font-medium text-text-1 truncate">{pName}</h5>
                                                                    {isParticipantAdmin && (
                                                                        <span className="text-[10px] text-primary border border-primary/20 bg-primary/5 px-1.5 py-0.5 rounded ml-2">
                                                                            {pRole === 'owner' ? 'Group Owner' : 'Group Admin'}
                                                                        </span>
                                                                    )}
                                                                </div>
                                                                <p className="text-[12px] text-text-2 truncate">{pInfo.about || "Hey there! I am using Gossip."}</p>
                                                            </div>

                                                            {/* Admin Actions Overlay */}
                                                            {amIAdmin && !isMe && pRole !== 'owner' && (
                                                                <div className="absolute right-0 top-0 bottom-0 bg-surface-elevated/95 px-2 flex items-center gap-2 opacity-0 group-hover:opacity-100 transition-opacity rounded-l-lg shadow-sm border-l border-border/50">
                                                                    {!isParticipantAdmin ? (
                                                                        <button
                                                                            onClick={() => handlePromote(uid)}
                                                                            className="text-[10px] bg-green-500/10 text-green-600 px-2 py-1 rounded hover:bg-green-500/20"
                                                                            title="Make Group Admin"
                                                                        >
                                                                            Make Admin
                                                                        </button>
                                                                    ) : (
                                                                        <button
                                                                            onClick={() => handleDismiss(uid)}
                                                                            className="text-[10px] bg-yellow-500/10 text-yellow-600 px-2 py-1 rounded hover:bg-yellow-500/20"
                                                                            title="Dismiss as Admin"
                                                                        >
                                                                            Dismiss
                                                                        </button>
                                                                    )}
                                                                    <button
                                                                        onClick={() => handleRemoveUser(uid)}
                                                                        className="text-[10px] bg-red-500/10 text-red-600 px-2 py-1 rounded hover:bg-red-500/20"
                                                                        title="Remove from Group"
                                                                    >
                                                                        Remove
                                                                    </button>
                                                                </div>
                                                            )}
                                                        </div>
                                                    );
                                                })}
                                            </div>
                                        </div>

                                        <button className="w-full flex items-center gap-3 sm:gap-4 p-3 sm:p-4 hover:bg-red-500/10 transition-colors text-red-500 border-b border-border/30 group mt-4 rounded-2xl bg-surface-elevated/50 shadow-sm border-t border-border/30" onClick={handleExitGroup}>
                                            <div className="w-8 h-8 rounded-full bg-red-500/10 flex items-center justify-center group-hover:bg-red-500 group-hover:text-white transition-colors">
                                                <FaSignOutAlt className="ml-0.5" />
                                            </div>
                                            <span className="text-[14px] sm:text-[15px] font-medium">Exit Group</span>
                                        </button>
                                    </>
                                )}
                            </div>
                        </div>
                    </motion.div>

                    {/* Starred Messages Slide-over */}
                    <AnimatePresence>
                        {showStarred && (
                            <motion.div
                                initial={{ x: '100%' }}
                                animate={{ x: 0 }}
                                exit={{ x: '100%' }}
                                transition={{ type: 'spring', damping: 25, stiffness: 200 }}
                                className="fixed inset-0 z-[130] flex flex-col bg-surface overflow-hidden"
                            >
                                <div className="h-16 px-4 flex items-center gap-4 bg-surface-elevated/80 backdrop-blur-md border-b border-border/50 shrink-0">
                                    <Button variant="ghost" size="icon" onClick={() => setShowStarred(false)} className="text-text-2 hover:text-text-1" aria-label="Back">
                                        <FaArrowLeft />
                                    </Button>
                                    <h3 className="text-[16px] font-medium text-text-1">Starred Messages</h3>
                                </div>
                                <div className="flex-1 overflow-y-auto p-4 space-y-2.5">
                                    {loadingStarred ? (
                                        <div className="flex items-center justify-center py-12 text-sm text-text-2">Loading starred messages...</div>
                                    ) : starredMessages.length === 0 ? (
                                        <div className="flex flex-col items-center justify-center py-16 text-center text-text-2">
                                            <FaStar className="w-8 h-8 mb-3 opacity-30" />
                                            <p className="text-sm font-medium text-text-1">No starred messages yet</p>
                                            <p className="text-xs mt-1">Star important messages to find them quickly here.</p>
                                        </div>
                                    ) : (
                                        starredMessages.map((m) => (
                                            <div key={m.id} className="p-3.5 rounded-xl bg-surface-elevated/60 border border-border/30 flex items-start justify-between gap-3">
                                                <div className="min-w-0 flex-1">
                                                    <p className="text-xs font-semibold text-primary truncate">{m.senderName || 'Participant'}</p>
                                                    <p className="text-sm text-text-1 mt-1 whitespace-pre-wrap break-words">{m.text || m.fileName || 'Attachment'}</p>
                                                    {m.timestamp && (
                                                        <p className="text-[11px] text-text-2 mt-1.5">
                                                            {format(new Date(m.timestamp), 'MMM d, yyyy h:mm a')}
                                                        </p>
                                                    )}
                                                </div>
                                                <button
                                                    type="button"
                                                    onClick={() => handleUnstar(m.id)}
                                                    aria-label="Unstar message"
                                                    className="p-1.5 rounded-full text-amber-500 hover:bg-amber-500/10 shrink-0"
                                                >
                                                    <FaStar className="w-3.5 h-3.5" />
                                                </button>
                                            </div>
                                        ))
                                    )}
                                </div>
                            </motion.div>
                        )}
                    </AnimatePresence>

                    {/* Media Tabs Slide-over — Full overlay on all devices */}
                    <AnimatePresence>
                        {showMediaTabs && (
                            <motion.div
                                initial={{ x: '100%' }}
                                animate={{ x: 0 }}
                                exit={{ x: '100%' }}
                                transition={{ type: 'spring', damping: 25, stiffness: 200 }}
                                className="fixed inset-0 z-[130] flex flex-col bg-surface overflow-hidden"
                            >
                                <div className="h-16 px-4 flex items-center gap-4 bg-surface-elevated/80 backdrop-blur-md border-b border-border/50 shrink-0">
                                    <Button variant="ghost" size="icon" onClick={() => setShowMediaTabs(false)} className="text-text-2 hover:text-text-1">
                                        <FaArrowLeft />
                                    </Button>
                                    <h3 className="text-[16px] font-medium text-text-1">Media, Links and Docs</h3>
                                </div>

                                <div className="flex-1 overflow-y-auto">
                                    {/* Tab Buttons with counts */}
                                    <div className="flex border-b border-border/30 sticky top-0 bg-surface z-10">
                                        {['media', 'docs', 'links'].map(tab => (
                                            <button
                                                key={tab}
                                                onClick={() => setMediaTab(tab)}
                                                className={cn(
                                                    "flex-1 py-3 text-sm font-medium capitalize transition-colors relative text-center",
                                                    mediaTab === tab ? "text-primary" : "text-text-2 hover:text-text-1"
                                                )}
                                            >
                                                {tab} ({mediaItems[tab]?.length || 0})
                                                {mediaTab === tab && (
                                                    <motion.div layoutId="mediaActiveTab" className="absolute bottom-0 left-0 right-0 h-0.5 bg-primary" />
                                                )}
                                            </button>
                                        ))}
                                    </div>

                                    <div className="p-4">
                                        {mediaTab === 'media' && (
                                            <div className="grid grid-cols-3 gap-1.5">
                                                {mediaItems.media.map(m => {
                                                    const src = m.mediaUrl || m.imageUrl || m.fileUrl;
                                                    return (
                                                        <div
                                                            key={m.id}
                                                            className="aspect-square relative group overflow-hidden rounded-md bg-surface-elevated cursor-pointer hover:opacity-90 transition-opacity"
                                                            onClick={() => setLightboxItem(m)}
                                                        >
                                                            {m.type === 'video' ? (
                                                                <>
                                                                    <video src={m.videoUrl || m.fileUrl} className="w-full h-full object-cover" preload="metadata" />
                                                                    <div className="absolute inset-0 flex items-center justify-center bg-black/20">
                                                                        <div className="w-8 h-8 rounded-full bg-white/80 flex items-center justify-center">
                                                                            <div className="w-0 h-0 border-t-[6px] border-b-[6px] border-l-[10px] border-t-transparent border-b-transparent border-l-black/70 ml-1" />
                                                                        </div>
                                                                    </div>
                                                                </>
                                                            ) : (
                                                                <img src={src} alt="media" className="w-full h-full object-cover" loading="lazy" />
                                                            )}
                                                        </div>
                                                    );
                                                })}
                                                {mediaItems.media.length === 0 && (
                                                    <div className="col-span-3 text-center py-12">
                                                        <p className="text-text-2 text-sm">No media shared yet</p>
                                                    </div>
                                                )}
                                            </div>
                                        )}

                                        {mediaTab === 'docs' && (
                                            <div className="space-y-2">
                                                {mediaItems.docs.map(m => {
                                                    const docUrl = m.fileUrl || m.mediaUrl;
                                                    return (
                                                        <a
                                                            key={m.id}
                                                            href={docUrl}
                                                            target="_blank"
                                                            rel="noopener noreferrer"
                                                            download={m.fileName}
                                                            className="flex items-center gap-3 p-3 rounded-lg bg-surface-elevated/50 border border-border/30 hover:bg-surface-elevated transition-colors cursor-pointer group"
                                                        >
                                                            <div className="w-10 h-10 rounded-lg bg-red-500/10 flex items-center justify-center text-red-500 group-hover:bg-red-500/20 transition-colors">
                                                                <FaFileAlt />
                                                            </div>
                                                            <div className="flex-1 min-w-0">
                                                                <p className="text-sm font-medium text-text-1 truncate">{m.fileName || 'Document'}</p>
                                                                <p className="text-xs text-text-2">{m.fileSize ? (m.fileSize / 1024 / 1024).toFixed(2) + ' MB' : 'Unknown size'}</p>
                                                            </div>
                                                            <FaExternalLinkAlt className="text-text-2 text-xs opacity-0 group-hover:opacity-100 transition-opacity" />
                                                        </a>
                                                    );
                                                })}
                                                {mediaItems.docs.length === 0 && (
                                                    <div className="text-center py-12">
                                                        <p className="text-text-2 text-sm">No documents shared yet</p>
                                                    </div>
                                                )}
                                            </div>
                                        )}

                                        {mediaTab === 'links' && (
                                            <div className="space-y-2">
                                                {mediaItems.links.map((m, idx) => {
                                                    const parsed = m.timestamp?.toDate
                                                        ? m.timestamp.toDate()
                                                        : (m.timestamp ? new Date(m.timestamp) : null);
                                                    const ts = parsed && !isNaN(parsed.getTime()) ? parsed : null;
                                                    return (
                                                        <a
                                                            key={`${m.id}-${idx}`}
                                                            href={m.url}
                                                            target="_blank"
                                                            rel="noopener noreferrer"
                                                            className="block p-3 rounded-lg bg-surface-elevated/50 border border-border/30 hover:bg-surface-elevated transition-colors group"
                                                        >
                                                            <div className="flex items-center gap-2">
                                                                <FaExternalLinkAlt className="text-primary text-xs shrink-0" />
                                                                <span className="text-primary text-sm hover:underline break-all">{m.url}</span>
                                                            </div>
                                                            {ts && <p className="text-xs text-text-2 mt-1.5 ml-5">{format(ts, 'MMM d, yyyy')}</p>}
                                                        </a>
                                                    );
                                                })}
                                                {mediaItems.links.length === 0 && (
                                                    <div className="text-center py-12">
                                                        <p className="text-text-2 text-sm">No links shared yet</p>
                                                    </div>
                                                )}
                                            </div>
                                        )}
                                    </div>
                                </div>
                            </motion.div>
                        )}
                    </AnimatePresence>

                    {/* Media Lightbox */}
                    <AnimatePresence>
                        {lightboxItem && (
                            <motion.div
                                initial={{ opacity: 0 }}
                                animate={{ opacity: 1 }}
                                exit={{ opacity: 0 }}
                                className="fixed inset-0 z-[140] bg-black/95 backdrop-blur-md flex flex-col"
                                onClick={() => setLightboxItem(null)}
                            >
                                <div className="h-14 px-4 flex items-center justify-between shrink-0">
                                    <p className="text-white/70 text-sm">
                                        {(() => {
                                            const parsed = lightboxItem.timestamp?.toDate
                                                ? lightboxItem.timestamp.toDate()
                                                : (lightboxItem.timestamp ? new Date(lightboxItem.timestamp) : null);
                                            return parsed && !isNaN(parsed.getTime())
                                                ? format(parsed, 'MMM d, yyyy h:mm a')
                                                : '';
                                        })()}
                                    </p>
                                    <Button
                                        variant="ghost"
                                        size="icon"
                                        onClick={() => setLightboxItem(null)}
                                        className="text-white/70 hover:text-white"
                                    >
                                        <FaTimes className="text-xl" />
                                    </Button>
                                </div>
                                <div className="flex-1 flex items-center justify-center p-4" onClick={e => e.stopPropagation()}>
                                    {lightboxItem.type === 'video' ? (
                                        <video
                                            src={lightboxItem.videoUrl || lightboxItem.fileUrl}
                                            controls
                                            autoPlay
                                            className="max-w-full max-h-full object-contain rounded-lg"
                                        />
                                    ) : (
                                        <img
                                            src={lightboxItem.mediaUrl || lightboxItem.imageUrl || lightboxItem.fileUrl}
                                            alt="Full size"
                                            className="max-w-full max-h-full object-contain rounded-lg"
                                        />
                                    )}
                                </div>
                            </motion.div>
                        )}
                    </AnimatePresence>

                    {/* Full Screen Profile Pic Modal */}
                    <AnimatePresence>
                        {showFullProfilePic && (
                            <motion.div
                                initial={{ opacity: 0 }}
                                animate={{ opacity: 1 }}
                                exit={{ opacity: 0 }}
                                className="fixed inset-0 z-[140] bg-black/90 backdrop-blur-md flex items-center justify-center p-4"
                                onClick={() => setShowFullProfilePic(false)}
                            >
                                <motion.div
                                    initial={{ scale: 0.8, opacity: 0 }}
                                    animate={{ scale: 1, opacity: 1 }}
                                    exit={{ scale: 0.8, opacity: 0 }}
                                    className="relative max-w-4xl max-h-[90vh] w-full h-full flex items-center justify-center"
                                    onClick={(e) => e.stopPropagation()}
                                >
                                    <img
                                        src={fullUser.photoURL || 'https://via.placeholder.com/400'}
                                        alt={fullUser.displayName}
                                        className="max-w-full max-h-full object-contain rounded-lg shadow-2xl"
                                    />
                                    <div className="absolute top-0 right-0 p-4">
                                        <Button
                                            variant="ghost"
                                            size="icon"
                                            onClick={() => setShowFullProfilePic(false)}
                                            className="text-white/70 hover:text-white bg-black/20 hover:bg-black/40 rounded-full"
                                        >
                                            <FaTimes className="text-2xl" />
                                        </Button>
                                    </div>
                                </motion.div>
                            </motion.div>
                        )}
                    </AnimatePresence>
                    <ConfirmModal
                        isOpen={Boolean(confirmState)}
                        title={confirmState?.title || 'Confirm'}
                        message={confirmState?.message || ''}
                        confirmText={confirmState?.confirmText || 'Confirm'}
                        isDestructive={Boolean(confirmState?.isDestructive)}
                        loading={confirmLoading}
                        onConfirm={() => confirmState?.onConfirm?.()}
                        onCancel={() => !confirmLoading && setConfirmState(null)}
                    />
                </>
            )}
        </AnimatePresence>
    );

    return typeof document !== 'undefined' ? createPortal(panelContent, document.body) : panelContent;
}

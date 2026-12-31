import React, { useState, useEffect, useCallback, useRef } from 'react';
import toast from 'react-hot-toast';
import { adminService } from '../../services/adminService';
import { useAuth } from '../../contexts/AuthContext';
import { Pagination } from '../ui/Pagination';
import { ConfirmModal } from '../ui/ConfirmModal';
import { Avatar } from '../ui/Avatar';
import { VideoPlayer } from '../ui/VideoPlayer';
import { downloadMedia } from '../../utils/downloadHelper';
import { format } from 'date-fns';
import {
    ShieldCheck, Trash2, Search, MessageSquare, Users,
    RefreshCw, Download, FileText, Lock, UserMinus,
    ArrowLeft, Copy, Check, AlertTriangle, X, ChevronLeft, ChevronRight
} from 'lucide-react';

const MESSAGES_PAGE_SIZE = 30;

export const ConversationModeration = () => {
    const { currentUser } = useAuth();
    const isSuperAdmin = Boolean(currentUser?.superAdmin || currentUser?.role === 'superAdmin');

    const [chats, setChats] = useState([]);
    const [chatsLoading, setChatsLoading] = useState(true);
    const [chatsError, setChatsError] = useState(null);
    const [chatsPage, setChatsPage] = useState(1);
    const [chatsPageSize] = useState(15);
    const [chatsTotal, setChatsTotal] = useState(0);
    const [searchInput, setSearchInput] = useState('');
    const [debouncedSearch, setDebouncedSearch] = useState('');
    const [typeFilter, setTypeFilter] = useState('group'); // 'group' | 'direct' | 'all'

    const [selectedChat, setSelectedChat] = useState(null);
    const [copiedId, setCopiedId] = useState(false);

    const [inspectionReason, setInspectionReason] = useState('');
    const [activeReason, setActiveReason] = useState('');
    const [activeChat, setActiveChat] = useState(null);
    const [messages, setMessages] = useState([]);
    const [messagesPage, setMessagesPage] = useState(1);
    const [messagesTotal, setMessagesTotal] = useState(0);
    const [messagesLoading, setMessagesLoading] = useState(false);
    const [messagesError, setMessagesError] = useState(null);

    const chatsSeqRef = useRef(0);
    const messagesSeqRef = useRef(0);

    const [confirmModal, setConfirmModal] = useState({
        isOpen: false,
        title: '',
        message: '',
        confirmText: 'Confirm',
        isDestructive: false,
        requirePhrase: null,
        requireReason: false,
        onConfirm: () => {},
    });

    // Debounce search input
    useEffect(() => {
        const timer = setTimeout(() => {
            setDebouncedSearch(searchInput.trim());
            setChatsPage(1);
        }, 350);
        return () => clearTimeout(timer);
    }, [searchInput]);

    const fetchChats = useCallback(async () => {
        const seq = ++chatsSeqRef.current;
        setChatsLoading(true);
        setChatsError(null);
        try {
            const res = await adminService.getAllChatsPaginated({
                page: chatsPage,
                pageSize: chatsPageSize,
                search: debouncedSearch,
                type: typeFilter,
            });
            if (seq !== chatsSeqRef.current) return;
            const list = Array.isArray(res.chats) ? res.chats : [];
            const total = Number(res.totalCount || 0);
            setChats(list);
            setChatsTotal(total);
            if (list.length === 0 && total > 0 && chatsPage > 1) {
                setChatsPage((p) => Math.max(1, p - 1));
            }
        } catch (err) {
            if (seq !== chatsSeqRef.current) return;
            setChatsError(err.message || 'Failed to load conversations.');
        } finally {
            if (seq === chatsSeqRef.current) setChatsLoading(false);
        }
    }, [chatsPage, chatsPageSize, debouncedSearch, typeFilter]);

    useEffect(() => {
        fetchChats();
    }, [fetchChats]);

    const loadAuditedMessages = useCallback(async (chatId, reason, pageNum) => {
        const seq = ++messagesSeqRef.current;
        setMessagesLoading(true);
        setMessagesError(null);
        try {
            const res = await adminService.getChatMessagesPaginated(chatId, {
                page: pageNum,
                pageSize: MESSAGES_PAGE_SIZE,
                reason,
            });
            if (seq !== messagesSeqRef.current) return;
            setActiveChat(res);
            setMessages(Array.isArray(res.messages) ? res.messages : []);
            setMessagesTotal(Number(res.totalCount || 0));
            setMessagesPage(pageNum);
            return true;
        } catch (err) {
            if (seq !== messagesSeqRef.current) return false;
            setMessagesError(err.message || 'Unable to load conversation messages.');
            return false;
        } finally {
            if (seq === messagesSeqRef.current) setMessagesLoading(false);
        }
    }, []);

    const handleSelectChat = (chat) => {
        setSelectedChat(chat);
        setActiveChat(null);
        setMessages([]);
        setMessagesPage(1);
        setMessagesTotal(0);
        setMessagesError(null);
        setInspectionReason('');
        setActiveReason('');
    };

    const handleAuditedInspect = async (e) => {
        e?.preventDefault();
        if (!selectedChat) return;
        const cleanReason = inspectionReason.trim();
        if (cleanReason.length < 3) {
            toast.error('Enter a moderation reason (at least 3 characters).');
            return;
        }
        const ok = await loadAuditedMessages(selectedChat.id, cleanReason, 1);
        if (ok) {
            setActiveReason(cleanReason);
            toast.success('Audit reason recorded.');
        }
    };

    const handleCopyId = async () => {
        if (!selectedChat?.id) return;
        try {
            await navigator.clipboard.writeText(selectedChat.id);
            setCopiedId(true);
            setTimeout(() => setCopiedId(false), 1500);
        } catch {
            toast.error('Unable to copy ID');
        }
    };

    const handleDeleteMessage = (messageId) => {
        setConfirmModal({
            isOpen: true,
            title: 'Delete Message',
            message: 'This will permanently delete the selected message from the conversation.',
            confirmText: 'Delete Message',
            isDestructive: true,
            requireReason: true,
            onConfirm: async (reason) => {
                setConfirmModal((prev) => ({ ...prev, isOpen: false }));
                try {
                    await adminService.hardDeleteMessage(messageId, currentUser, reason);
                    setMessages((prev) => prev.filter((m) => m.id !== messageId));
                    setMessagesTotal((t) => Math.max(0, t - 1));
                    toast.success('Message deleted');
                } catch (err) {
                    toast.error('Delete failed: ' + err.message);
                }
            },
        });
    };

    const handleRemoveMember = (chatId, member) => {
        setConfirmModal({
            isOpen: true,
            title: 'Remove Group Member',
            message: `Remove ${member.display_name || member.email || 'this user'} from this group?`,
            confirmText: 'Remove Member',
            isDestructive: true,
            requireReason: true,
            onConfirm: async (reason) => {
                setConfirmModal((prev) => ({ ...prev, isOpen: false }));
                try {
                    await adminService.removeGroupMember(chatId, member.id, reason);
                    toast.success('Member removed');
                    fetchChats();
                    setSelectedChat((prev) =>
                        prev
                            ? {
                                  ...prev,
                                  participantDetails: (prev.participantDetails || []).filter((p) => p.id !== member.id),
                              }
                            : prev
                    );
                } catch (err) {
                    toast.error('Failed to remove member: ' + err.message);
                }
            },
        });
    };

    const handleDeleteConversation = (chatId) => {
        setConfirmModal({
            isOpen: true,
            title: 'Delete Conversation',
            message: 'Permanently delete this conversation and all associated messages? This action cannot be undone.',
            confirmText: 'Delete Conversation',
            isDestructive: true,
            requirePhrase: 'DELETE',
            requireReason: true,
            onConfirm: async (reason) => {
                setConfirmModal((prev) => ({ ...prev, isOpen: false }));
                try {
                    await adminService.hardDeleteChat(chatId, currentUser, reason);
                    toast.success('Conversation deleted');
                    setSelectedChat(null);
                    setActiveChat(null);
                    setMessages([]);
                    fetchChats();
                } catch (err) {
                    toast.error('Failed to delete conversation: ' + err.message);
                }
            },
        });
    };

    const getSenderLabel = (msg) => {
        if (msg.senderName && msg.senderName !== 'Unknown user') return msg.senderName;
        const found = (activeChat?.participants || selectedChat?.participantDetails || []).find(
            (p) => p.id === msg.senderId
        );
        return found?.display_name || found?.email || 'Deleted user';
    };

    const getChatLabel = (chat) =>
        chat.title ||
        (chat.participantDetails || [])
            .map((p) => p?.display_name || p?.email)
            .filter(Boolean)
            .join(', ') ||
        'Untitled conversation';

    const messagesTotalPages = Math.max(1, Math.ceil(messagesTotal / MESSAGES_PAGE_SIZE));

    return (
        <div className="flex flex-col lg:flex-row h-full w-full bg-background overflow-hidden min-h-0">
            {/* Master List: full width on < lg when no chat selected; fixed sidebar column on lg+ */}
            <aside
                className={`${
                    selectedChat ? 'hidden lg:flex' : 'flex'
                } w-full lg:w-80 xl:w-[350px] lg:border-r border-border bg-surface flex-col h-full shrink-0 min-h-0 overflow-hidden`}
            >
                <div className="p-3.5 sm:p-4 border-b border-border space-y-3 shrink-0">
                    <div className="flex items-center justify-between gap-2">
                        <div className="min-w-0">
                            <h2 className="text-sm font-semibold text-text-1 truncate">Conversations &amp; Groups</h2>
                            <p className="text-[11px] text-text-2 truncate">
                                {chatsTotal.toLocaleString()} record{chatsTotal === 1 ? '' : 's'} · Audited access
                            </p>
                        </div>
                        <button
                            type="button"
                            onClick={fetchChats}
                            disabled={chatsLoading}
                            aria-label="Refresh conversations"
                            className="p-1.5 rounded-lg text-text-2 hover:text-text-1 hover:bg-surface-elevated transition-colors shrink-0"
                        >
                            <RefreshCw size={15} className={chatsLoading ? 'animate-spin' : ''} />
                        </button>
                    </div>

                    <div className="flex gap-1 bg-background p-1 rounded-xl border border-border text-xs">
                        {[
                            { id: 'group', label: 'Groups' },
                            { id: 'direct', label: 'Direct' },
                            { id: 'all', label: 'All' },
                        ].map((t) => (
                            <button
                                key={t.id}
                                type="button"
                                onClick={() => {
                                    setTypeFilter(t.id);
                                    setChatsPage(1);
                                }}
                                className={`flex-1 py-1.5 rounded-lg font-medium transition-colors ${
                                    typeFilter === t.id
                                        ? 'bg-primary text-primary-foreground'
                                        : 'text-text-2 hover:text-text-1'
                                }`}
                            >
                                {t.label}
                            </button>
                        ))}
                    </div>

                    <div className="relative">
                        <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-text-2 pointer-events-none" />
                        <input
                            type="text"
                            aria-label="Search conversations"
                            value={searchInput}
                            onChange={(e) => setSearchInput(e.target.value)}
                            placeholder="Search title, member, or ID..."
                            className="w-full pl-9 pr-8 py-2 text-xs bg-background border border-border rounded-xl text-text-1 placeholder:text-text-2/70 focus:outline-none focus:ring-2 focus:ring-primary/40"
                        />
                        {searchInput && (
                            <button
                                type="button"
                                aria-label="Clear search"
                                onClick={() => setSearchInput('')}
                                className="absolute right-2 top-1/2 -translate-y-1/2 p-1 rounded-md text-text-2 hover:text-text-1"
                            >
                                <X size={13} />
                            </button>
                        )}
                    </div>
                </div>

                <div className="flex-1 overflow-y-auto divide-y divide-border min-h-0 custom-scrollbar">
                    {chatsError ? (
                        <div className="p-6 text-center space-y-2.5">
                            <AlertTriangle size={22} className="mx-auto text-destructive" />
                            <p className="text-xs text-text-2">{chatsError}</p>
                            <button
                                type="button"
                                onClick={fetchChats}
                                className="px-3 py-1.5 rounded-lg bg-primary text-primary-foreground text-xs font-medium"
                            >
                                Retry
                            </button>
                        </div>
                    ) : chatsLoading && chats.length === 0 ? (
                        <div className="p-4 space-y-2.5">
                            {[1, 2, 3, 4].map((i) => (
                                <div key={i} className="h-14 rounded-xl bg-surface-elevated animate-pulse" />
                            ))}
                        </div>
                    ) : chats.length === 0 ? (
                        <div className="p-8 text-center text-xs text-text-2">
                            No {typeFilter === 'all' ? 'conversations' : `${typeFilter} chats`} match your filter.
                        </div>
                    ) : (
                        chats.map((chat) => {
                            const isSelected = selectedChat?.id === chat.id;
                            const label = getChatLabel(chat);
                            return (
                                <button
                                    key={chat.id}
                                    type="button"
                                    onClick={() => handleSelectChat(chat)}
                                    className={`w-full text-left px-3.5 py-3 flex items-start gap-3 transition-colors ${
                                        isSelected ? 'bg-primary/10' : 'hover:bg-surface-elevated'
                                    }`}
                                >
                                    <div className={`p-2 rounded-xl shrink-0 mt-0.5 ${isSelected ? 'bg-primary/15 text-primary' : 'bg-surface-elevated text-text-2'}`}>
                                        {chat.type === 'group' ? <Users size={14} /> : <MessageSquare size={14} />}
                                    </div>
                                    <div className="min-w-0 flex-1">
                                        <div className="flex items-center justify-between gap-2">
                                            <span className="text-xs font-semibold text-text-1 truncate">{label}</span>
                                            <span className="text-[10px] uppercase font-medium text-text-2 shrink-0">{chat.type}</span>
                                        </div>
                                        <div className="flex items-center justify-between gap-2 mt-0.5 text-[11px] text-text-2">
                                            <span className="truncate">
                                                {chat.participantDetails?.length || 0} participant{(chat.participantDetails?.length || 0) === 1 ? '' : 's'}
                                            </span>
                                            {chat.lastMessageTimestamp && (
                                                <span className="text-[10px] shrink-0">
                                                    {format(new Date(chat.lastMessageTimestamp), 'MMM d')}
                                                </span>
                                            )}
                                        </div>
                                    </div>
                                </button>
                            );
                        })
                    )}
                </div>

                <Pagination
                    compact
                    page={chatsPage}
                    pageSize={chatsPageSize}
                    totalCount={chatsTotal}
                    onPageChange={setChatsPage}
                    loading={chatsLoading}
                />
            </aside>

            {/* Detail Workspace */}
            <section
                className={`${
                    selectedChat ? 'flex' : 'hidden lg:flex'
                } flex-1 flex-col overflow-hidden bg-background min-w-0 min-h-0 h-full`}
            >
                {!selectedChat ? (
                    <div className="flex-1 flex flex-col items-center justify-center p-8 text-center">
                        <div className="p-3 rounded-2xl bg-surface border border-border text-text-2 mb-3">
                            <Lock size={22} />
                        </div>
                        <h3 className="text-sm font-semibold text-text-1">Privacy-Scoped Moderation</h3>
                        <p className="text-xs text-text-2 max-w-sm mt-1">
                            Select a conversation or group to manage members or perform a justified, audit-logged message review.
                        </p>
                    </div>
                ) : (
                    <div className="flex-1 flex flex-col overflow-hidden min-h-0">
                        {/* Detail Header */}
                        <div className="p-3.5 sm:p-4 border-b border-border bg-surface flex flex-col sm:flex-row sm:items-center justify-between gap-3 shrink-0">
                            <div className="flex items-start gap-2.5 min-w-0">
                                <button
                                    type="button"
                                    onClick={() => setSelectedChat(null)}
                                    aria-label="Back to conversations"
                                    className="lg:hidden p-1.5 rounded-lg bg-surface-elevated text-text-1 hover:bg-border/50 shrink-0 mt-0.5"
                                >
                                    <ArrowLeft size={16} />
                                </button>
                                <div className="min-w-0">
                                    <div className="flex items-center gap-2 flex-wrap">
                                        <h3 className="text-sm font-semibold text-text-1 truncate max-w-[260px] sm:max-w-md">
                                            {getChatLabel(selectedChat)}
                                        </h3>
                                        <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold uppercase bg-surface-elevated border border-border text-text-2 shrink-0">
                                            {selectedChat.type}
                                        </span>
                                    </div>
                                    <div className="flex items-center gap-1.5 mt-0.5 min-w-0">
                                        <span className="text-[11px] font-mono text-text-2 break-all truncate">
                                            ID: {selectedChat.id}
                                        </span>
                                        <button
                                            type="button"
                                            onClick={handleCopyId}
                                            aria-label="Copy conversation ID"
                                            title="Copy ID"
                                            className="p-1 rounded text-text-2 hover:text-text-1 hover:bg-surface-elevated shrink-0"
                                        >
                                            {copiedId ? <Check size={12} className="text-success" /> : <Copy size={12} />}
                                        </button>
                                    </div>
                                </div>
                            </div>
                            {isSuperAdmin && (
                                <button
                                    type="button"
                                    onClick={() => handleDeleteConversation(selectedChat.id)}
                                    className="self-start sm:self-center inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-medium bg-destructive/10 text-destructive hover:bg-destructive/20 transition-colors shrink-0"
                                >
                                    <Trash2 size={14} />
                                    <span>Delete Conversation</span>
                                </button>
                            )}
                        </div>

                        <div className="flex-1 overflow-y-auto p-3.5 sm:p-5 space-y-5 min-h-0 custom-scrollbar">
                            {/* Participants */}
                            <div className="bg-surface border border-border rounded-2xl p-3.5 sm:p-4">
                                <h4 className="text-xs font-semibold text-text-1 mb-3 flex items-center gap-2">
                                    <Users size={14} className="text-text-2" />
                                    <span>Participants ({selectedChat.participantDetails?.length || 0})</span>
                                </h4>
                                <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-2">
                                    {(selectedChat.participantDetails || []).map((member) => (
                                        <div
                                            key={member.id}
                                            className="flex items-center justify-between gap-2 p-2.5 rounded-xl bg-background border border-border min-w-0"
                                        >
                                            <div className="flex items-center gap-2.5 min-w-0">
                                                <Avatar
                                                    src={member.avatar_url}
                                                    alt={member.display_name}
                                                    fallback={(member.display_name || member.email || '?')[0]}
                                                    size="sm"
                                                />
                                                <div className="min-w-0">
                                                    <p className="text-xs font-medium text-text-1 truncate">
                                                        {member.display_name || member.email || 'Deleted user'}
                                                    </p>
                                                    <p className="text-[10px] text-text-2 uppercase truncate">{member.role || 'member'}</p>
                                                </div>
                                            </div>
                                            {selectedChat.type === 'group' && (
                                                <button
                                                    type="button"
                                                    onClick={() => handleRemoveMember(selectedChat.id, member)}
                                                    aria-label={`Remove ${member.display_name || member.email || 'member'}`}
                                                    title="Remove member"
                                                    className="p-1.5 rounded-lg text-text-2 hover:text-destructive hover:bg-destructive/10 transition-colors shrink-0"
                                                >
                                                    <UserMinus size={14} />
                                                </button>
                                            )}
                                        </div>
                                    ))}
                                </div>
                            </div>

                            {/* Audited Message Inspection Gate */}
                            {!activeChat ? (
                                <form onSubmit={handleAuditedInspect} className="bg-surface border border-border rounded-2xl p-4 sm:p-5 space-y-3">
                                    <div className="flex items-start gap-3">
                                        <div className="p-2 rounded-xl bg-primary/10 text-primary shrink-0">
                                            <ShieldCheck size={18} />
                                        </div>
                                        <div className="min-w-0">
                                            <h4 className="text-sm font-semibold text-text-1">Audited Message Review</h4>
                                            <p className="text-xs text-text-2 mt-0.5 leading-relaxed">
                                                Messages remain hidden until you provide a moderation justification. Every review is recorded in the immutable audit log.
                                            </p>
                                        </div>
                                    </div>
                                    {messagesError && (
                                        <p className="text-xs text-destructive bg-destructive/10 px-3 py-2 rounded-xl">
                                            {messagesError}
                                        </p>
                                    )}
                                    <div className="flex flex-col sm:flex-row gap-2">
                                        <input
                                            type="text"
                                            aria-label="Moderation justification"
                                            value={inspectionReason}
                                            onChange={(e) => setInspectionReason(e.target.value)}
                                            placeholder="e.g. Investigating abuse report #1234"
                                            className="flex-1 px-3 py-2 text-xs bg-background border border-border rounded-xl text-text-1 focus:outline-none focus:ring-2 focus:ring-primary/40"
                                        />
                                        <button
                                            type="submit"
                                            disabled={messagesLoading || inspectionReason.trim().length < 3}
                                            className="px-4 py-2 rounded-xl bg-primary text-primary-foreground text-xs font-semibold disabled:opacity-40 shrink-0"
                                        >
                                            {messagesLoading ? 'Loading...' : 'Log Reason & View'}
                                        </button>
                                    </div>
                                </form>
                            ) : (
                                <div className="space-y-3">
                                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs text-text-2">
                                        <span>
                                            {messagesTotal.toLocaleString()} message{messagesTotal === 1 ? '' : 's'} · Page {messagesPage} of {messagesTotalPages}
                                        </span>
                                        <span className="font-mono text-[11px] truncate max-w-full sm:max-w-xs">
                                            Reason: {activeReason}
                                        </span>
                                    </div>

                                    {messagesError && (
                                        <div className="p-3 rounded-xl bg-destructive/10 text-destructive text-xs flex items-center justify-between gap-2">
                                            <span>{messagesError}</span>
                                            <button
                                                type="button"
                                                onClick={() => loadAuditedMessages(selectedChat.id, activeReason, messagesPage)}
                                                className="font-semibold underline shrink-0"
                                            >
                                                Retry
                                            </button>
                                        </div>
                                    )}

                                    {messagesLoading ? (
                                        <div className="space-y-2">
                                            {[1, 2, 3].map((i) => (
                                                <div key={i} className="h-14 rounded-xl bg-surface border border-border animate-pulse" />
                                            ))}
                                        </div>
                                    ) : messages.length === 0 ? (
                                        <div className="bg-surface border border-border rounded-2xl p-8 text-center text-xs text-text-2">
                                            No messages on this page.
                                        </div>
                                    ) : (
                                        <div className="space-y-2">
                                            {messages.map((msg) => (
                                                <div
                                                    key={msg.id}
                                                    className="bg-surface border border-border rounded-xl p-3 flex items-start gap-2.5 min-w-0"
                                                >
                                                    <Avatar
                                                        src={msg.senderPhoto}
                                                        alt={getSenderLabel(msg)}
                                                        fallback={getSenderLabel(msg)[0]}
                                                        size="sm"
                                                    />
                                                    <div className="flex-1 min-w-0">
                                                        <div className="flex items-center justify-between gap-2">
                                                            <span className="text-xs font-semibold text-text-1 truncate">{getSenderLabel(msg)}</span>
                                                            <span className="text-[10px] text-text-2 shrink-0">
                                                                {msg.timestamp ? format(new Date(msg.timestamp), 'MMM d, HH:mm') : '—'}
                                                            </span>
                                                        </div>
                                                        {msg.text && (
                                                            <p className="text-xs text-text-1 mt-0.5 whitespace-pre-wrap break-words">{msg.text}</p>
                                                        )}
                                                        {msg.fileUrl && msg.type === 'image' && (
                                                            <img
                                                                src={msg.fileUrl}
                                                                alt="Attachment"
                                                                className="mt-2 max-w-[220px] sm:max-w-xs w-full rounded-lg border border-border"
                                                            />
                                                        )}
                                                        {msg.fileUrl && msg.type === 'video' && (
                                                            <div className="mt-2 max-w-sm">
                                                                <VideoPlayer src={msg.fileUrl} />
                                                            </div>
                                                        )}
                                                        {msg.fileUrl && msg.type !== 'image' && msg.type !== 'video' && (
                                                            <button
                                                                type="button"
                                                                onClick={() => downloadMedia(msg.fileUrl, msg.text || 'attachment')}
                                                                className="mt-2 inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-surface-elevated border border-border text-xs text-text-1"
                                                            >
                                                                <FileText size={13} />
                                                                <span>Attachment</span>
                                                                <Download size={12} />
                                                            </button>
                                                        )}
                                                    </div>
                                                    <button
                                                        type="button"
                                                        onClick={() => handleDeleteMessage(msg.id)}
                                                        aria-label="Delete message"
                                                        title="Delete message"
                                                        className="p-1.5 rounded-lg text-text-2 hover:text-destructive hover:bg-destructive/10 transition-colors shrink-0"
                                                    >
                                                        <Trash2 size={14} />
                                                    </button>
                                                </div>
                                            ))}
                                        </div>
                                    )}

                                    {messagesTotalPages > 1 && (
                                        <div className="flex items-center justify-end gap-2 pt-1">
                                            <button
                                                type="button"
                                                disabled={messagesPage <= 1 || messagesLoading}
                                                onClick={() => loadAuditedMessages(selectedChat.id, activeReason, messagesPage - 1)}
                                                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-border bg-surface text-xs text-text-1 disabled:opacity-40"
                                            >
                                                <ChevronLeft size={14} /> Older
                                            </button>
                                            <button
                                                type="button"
                                                disabled={messagesPage >= messagesTotalPages || messagesLoading}
                                                onClick={() => loadAuditedMessages(selectedChat.id, activeReason, messagesPage + 1)}
                                                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-border bg-surface text-xs text-text-1 disabled:opacity-40"
                                            >
                                                Newer <ChevronRight size={14} />
                                            </button>
                                        </div>
                                    )}
                                </div>
                            )}
                        </div>
                    </div>
                )}
            </section>

            <ConfirmModal
                isOpen={confirmModal.isOpen}
                title={confirmModal.title}
                message={confirmModal.message}
                confirmText={confirmModal.confirmText}
                isDestructive={confirmModal.isDestructive}
                requirePhrase={confirmModal.requirePhrase}
                requireReason={confirmModal.requireReason}
                onConfirm={confirmModal.onConfirm}
                onCancel={() => setConfirmModal((prev) => ({ ...prev, isOpen: false }))}
            />
        </div>
    );
};

export default ConversationModeration;

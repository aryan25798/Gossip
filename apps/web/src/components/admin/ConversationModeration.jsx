import React, { useState, useEffect, useCallback } from 'react';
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
    RefreshCw, Download, FileText, Lock, UserMinus
} from 'lucide-react';

export const ConversationModeration = () => {
    const { currentUser } = useAuth();
    const isSuperAdmin = Boolean(currentUser?.superAdmin || currentUser?.role === 'superAdmin');

    const [chats, setChats] = useState([]);
    const [chatsLoading, setChatsLoading] = useState(true);
    const [chatsPage, setChatsPage] = useState(1);
    const [chatsPageSize] = useState(15);
    const [chatsTotal, setChatsTotal] = useState(0);
    const [searchChat, setSearchChat] = useState('');
    const [typeFilter, setTypeFilter] = useState('group'); // 'group' | 'direct' | 'all'

    const [selectedChat, setSelectedChat] = useState(null);
    const [inspectionReason, setInspectionReason] = useState('');
    const [activeChat, setActiveChat] = useState(null);
    const [messages, setMessages] = useState([]);
    const [messagesLoading, setMessagesLoading] = useState(false);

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

    const fetchChats = useCallback(async () => {
        setChatsLoading(true);
        try {
            const res = await adminService.getAllChatsPaginated({
                page: chatsPage,
                pageSize: chatsPageSize,
                search: searchChat,
                type: typeFilter,
            });
            setChats(res.chats);
            setChatsTotal(res.totalCount);
        } catch (err) {
            toast.error('Failed to load conversations: ' + (err.message || 'Unknown error'));
        } finally {
            setChatsLoading(false);
        }
    }, [chatsPage, chatsPageSize, searchChat, typeFilter]);

    useEffect(() => {
        fetchChats();
    }, [fetchChats]);

    const handleSelectChat = (chat) => {
        setSelectedChat(chat);
        setActiveChat(null);
        setMessages([]);
        setInspectionReason('');
    };

    const handleAuditedInspect = async (e) => {
        e?.preventDefault();
        if (!selectedChat) return;
        const cleanReason = inspectionReason.trim();
        if (cleanReason.length < 3) {
            toast.error('Enter a moderation reason (at least 3 characters) to inspect messages.');
            return;
        }
        setMessagesLoading(true);
        try {
            const res = await adminService.getChatMessagesPaginated(selectedChat.id, {
                page: 1,
                pageSize: 50,
                reason: cleanReason,
            });
            setActiveChat(res);
            setMessages(res.messages);
            toast.success('Audit reason recorded.');
        } catch (err) {
            toast.error(err.message || 'Unable to inspect conversation');
        } finally {
            setMessagesLoading(false);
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
        return found?.display_name || found?.email || 'Unknown user';
    };

    return (
        <div className="flex flex-col lg:flex-row h-full bg-background overflow-hidden">
            {/* Left Directory */}
            <aside className="w-full lg:w-80 xl:w-96 border-b lg:border-b-0 lg:border-r border-border bg-surface flex flex-col max-h-[45%] lg:max-h-full shrink-0">
                <div className="p-4 border-b border-border space-y-3">
                    <div className="flex items-center justify-between">
                        <div>
                            <h2 className="text-sm font-semibold text-text-1">Conversations &amp; Groups</h2>
                            <p className="text-[11px] text-text-2">{chatsTotal} records · Audited access only</p>
                        </div>
                        <button
                            type="button"
                            onClick={fetchChats}
                            aria-label="Refresh conversations"
                            className="p-1.5 rounded-lg text-text-2 hover:text-text-1 hover:bg-surface-elevated"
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
                        <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-text-2" />
                        <input
                            type="text"
                            value={searchChat}
                            onChange={(e) => {
                                setSearchChat(e.target.value);
                                setChatsPage(1);
                            }}
                            placeholder="Filter by title..."
                            className="w-full pl-9 pr-3 py-2 text-xs bg-background border border-border rounded-xl text-text-1 focus:outline-none focus:ring-2 focus:ring-primary/40"
                        />
                    </div>
                </div>

                <div className="flex-1 overflow-y-auto divide-y divide-border">
                    {chatsLoading && chats.length === 0 ? (
                        <div className="p-8 text-center text-xs text-text-2">Loading conversations...</div>
                    ) : chats.length === 0 ? (
                        <div className="p-8 text-center text-xs text-text-2">No conversations found.</div>
                    ) : (
                        chats.map((chat) => {
                            const isSelected = selectedChat?.id === chat.id;
                            const label =
                                chat.title ||
                                (chat.participantDetails || []).map((p) => p?.display_name || p?.email).filter(Boolean).join(', ') ||
                                'Untitled conversation';
                            return (
                                <button
                                    key={chat.id}
                                    type="button"
                                    onClick={() => handleSelectChat(chat)}
                                    className={`w-full text-left px-4 py-3 flex items-start gap-3 transition-colors ${
                                        isSelected ? 'bg-primary/10' : 'hover:bg-surface-elevated'
                                    }`}
                                >
                                    <div className="p-2 rounded-xl bg-surface-elevated text-text-2 shrink-0 mt-0.5">
                                        {chat.type === 'group' ? <Users size={15} /> : <MessageSquare size={15} />}
                                    </div>
                                    <div className="min-w-0 flex-1">
                                        <div className="flex items-center justify-between gap-2">
                                            <span className="text-xs font-semibold text-text-1 truncate">{label}</span>
                                            <span className="text-[10px] uppercase font-medium text-text-2 shrink-0">{chat.type}</span>
                                        </div>
                                        <p className="text-[11px] text-text-2 mt-0.5 truncate">
                                            {chat.participantDetails?.length || 0} participant(s)
                                        </p>
                                    </div>
                                </button>
                            );
                        })
                    )}
                </div>

                <div className="border-t border-border p-2">
                    <Pagination
                        currentPage={chatsPage}
                        totalItems={chatsTotal}
                        pageSize={chatsPageSize}
                        onPageChange={setChatsPage}
                    />
                </div>
            </aside>

            {/* Right Workspace */}
            <section className="flex-1 flex flex-col overflow-hidden bg-background">
                {!selectedChat ? (
                    <div className="flex-1 flex flex-col items-center justify-center p-8 text-center">
                        <div className="p-3 rounded-2xl bg-surface border border-border text-text-2 mb-3">
                            <Lock size={22} />
                        </div>
                        <h3 className="text-sm font-semibold text-text-1">Privacy-Scoped Moderation</h3>
                        <p className="text-xs text-text-2 max-w-sm mt-1">
                            Select a group or conversation to manage members or perform a justified, audit-logged message review.
                        </p>
                    </div>
                ) : (
                    <div className="flex-1 flex flex-col overflow-hidden">
                        {/* Header */}
                        <div className="p-4 border-b border-border bg-surface flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                            <div className="min-w-0">
                                <div className="flex items-center gap-2">
                                    <h3 className="text-sm font-semibold text-text-1 truncate">
                                        {selectedChat.title || 'Direct Conversation'}
                                    </h3>
                                    <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold uppercase bg-surface-elevated text-text-2">
                                        {selectedChat.type}
                                    </span>
                                </div>
                                <p className="text-[11px] font-mono text-text-2 mt-0.5 truncate">ID: {selectedChat.id}</p>
                            </div>
                            {isSuperAdmin && (
                                <button
                                    type="button"
                                    onClick={() => handleDeleteConversation(selectedChat.id)}
                                    className="self-start sm:self-center inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-medium bg-destructive/10 text-destructive hover:bg-destructive/20 transition-colors"
                                >
                                    <Trash2 size={14} />
                                    <span>Delete Conversation</span>
                                </button>
                            )}
                        </div>

                        <div className="flex-1 overflow-y-auto p-4 sm:p-6 space-y-6">
                            {/* Group / Participant Directory */}
                            <div className="bg-surface border border-border rounded-2xl p-4">
                                <h4 className="text-xs font-semibold text-text-1 mb-3 flex items-center gap-2">
                                    <Users size={14} className="text-text-2" />
                                    <span>Participants ({selectedChat.participantDetails?.length || 0})</span>
                                </h4>
                                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                                    {(selectedChat.participantDetails || []).map((member) => (
                                        <div
                                            key={member.id}
                                            className="flex items-center justify-between gap-2 p-2.5 rounded-xl bg-background border border-border"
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
                                                        {member.display_name || member.email || 'Unknown user'}
                                                    </p>
                                                    <p className="text-[10px] text-text-2 uppercase">{member.role || 'member'}</p>
                                                </div>
                                            </div>
                                            {selectedChat.type === 'group' && (
                                                <button
                                                    type="button"
                                                    onClick={() => handleRemoveMember(selectedChat.id, member)}
                                                    title="Remove member"
                                                    className="p-1.5 rounded-lg text-text-2 hover:text-destructive hover:bg-destructive/10 transition-colors"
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
                                <form onSubmit={handleAuditedInspect} className="bg-surface border border-border rounded-2xl p-5 space-y-3">
                                    <div className="flex items-start gap-3">
                                        <div className="p-2 rounded-xl bg-primary/10 text-primary shrink-0">
                                            <ShieldCheck size={18} />
                                        </div>
                                        <div>
                                            <h4 className="text-sm font-semibold text-text-1">Audited Message Review</h4>
                                            <p className="text-xs text-text-2 mt-0.5">
                                                Messages remain hidden until you provide a moderation justification. Every review is permanently recorded in the audit log.
                                            </p>
                                        </div>
                                    </div>
                                    <input
                                        type="text"
                                        value={inspectionReason}
                                        onChange={(e) => setInspectionReason(e.target.value)}
                                        placeholder="e.g. Investigating abuse report #1234"
                                        className="w-full px-3 py-2 text-xs bg-background border border-border rounded-xl text-text-1 focus:outline-none focus:ring-2 focus:ring-primary/40"
                                    />
                                    <button
                                        type="submit"
                                        disabled={messagesLoading || inspectionReason.trim().length < 3}
                                        className="px-4 py-2 rounded-xl bg-primary text-primary-foreground text-xs font-semibold disabled:opacity-40"
                                    >
                                        {messagesLoading ? 'Loading...' : 'Log Reason & View Messages'}
                                    </button>
                                </form>
                            ) : (
                                <div className="space-y-3">
                                    <div className="flex items-center justify-between text-xs text-text-2">
                                        <span>Showing {messages.length} recent message(s) (audit logged)</span>
                                        <span className="font-mono">Reason: {inspectionReason}</span>
                                    </div>
                                    {messages.length === 0 ? (
                                        <div className="bg-surface border border-border rounded-2xl p-8 text-center text-xs text-text-2">
                                            No messages in this conversation.
                                        </div>
                                    ) : (
                                        messages.map((msg) => (
                                            <div
                                                key={msg.id}
                                                className="bg-surface border border-border rounded-2xl p-4 flex items-start gap-3"
                                            >
                                                <Avatar
                                                    src={msg.senderPhoto}
                                                    alt={getSenderLabel(msg)}
                                                    fallback={getSenderLabel(msg)[0]}
                                                    size="sm"
                                                />
                                                <div className="flex-1 min-w-0">
                                                    <div className="flex items-center justify-between gap-2">
                                                        <span className="text-xs font-semibold text-text-1">{getSenderLabel(msg)}</span>
                                                        <span className="text-[10px] text-text-2">
                                                            {msg.timestamp ? format(new Date(msg.timestamp), 'MMM d, HH:mm') : '—'}
                                                        </span>
                                                    </div>
                                                    {msg.text && (
                                                        <p className="text-xs text-text-1 mt-1 whitespace-pre-wrap break-words">{msg.text}</p>
                                                    )}
                                                    {msg.fileUrl && msg.type === 'image' && (
                                                        <img
                                                            src={msg.fileUrl}
                                                            alt="Attachment"
                                                            className="mt-2 max-w-xs rounded-xl border border-border"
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
                                                            className="mt-2 inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-surface-elevated text-xs text-text-1"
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
                                                    title="Delete message"
                                                    className="p-1.5 rounded-lg text-text-2 hover:text-destructive hover:bg-destructive/10 transition-colors"
                                                >
                                                    <Trash2 size={14} />
                                                </button>
                                            </div>
                                        ))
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

import React, { useState, memo } from 'react';
import {
    Check,
    CheckCheck,
    ChevronDown,
    Reply,
    Copy,
    Phone,
    Video,
    Trash2,
    Download,
    Pencil,
    Forward,
    Clock,
    Pin,
    Star,
    RotateCcw,
    AlertCircle,
    CheckSquare,
    Square,
    Languages,
    X,
    Loader2,
    Bot,
} from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import toast from 'react-hot-toast';
import { assistWithAi, analyzeImageWithAi } from '../services/AIAgentService';
import { cn } from '../lib/utils';
import { format } from 'date-fns';
import { GEMINI_BOT_ID } from '../constants';
import { Avatar } from './ui/Avatar';
import { motion, AnimatePresence } from 'framer-motion';
import MessageBubble from './chat/MessageBubble';

const REACTION_EMOJIS = ['👍', '❤️', '😂', '😮', '😢', '👏'];

const Message = memo(
    ({
        message,
        chat,
        isOwn,
        onDelete,
        onEdit,
        onForward,
        onReply,
        onReact,
        onPin,
        onToggleStar,
        onRetry,
        onDiscardFailed,
        onMediaClick,
        onJumpToMessage,
        showTail,
        currentStatus,
        onCancelUpload,
        searchQuery,
        selectionMode,
        isSelected,
        onToggleSelect,
    }) => {
        const navigate = useNavigate();
        const [showMenu, setShowMenu] = useState(false);
        const [isEditing, setIsEditing] = useState(false);
        const [editDraft, setEditDraft] = useState(message.text || '');
        const [savingEdit, setSavingEdit] = useState(false);
        const [translation, setTranslation] = useState(null);
        const [translating, setTranslating] = useState(false);
        const [targetLang, setTargetLang] = useState('English');
        const [imageAnalysis, setImageAnalysis] = useState(null);
        const [analyzingImage, setAnalyzingImage] = useState(false);

        const imageUrlForAi =
            message.type === 'image' || message.mediaType === 'image' || message.fileType?.startsWith('image/')
                ? message.imageUrl || message.mediaUrl || message.fileUrl
                : null;

        const handleAnalyzeImage = async () => {
            if (!imageUrlForAi || analyzingImage) return;
            setShowMenu(false);
            setAnalyzingImage(true);
            try {
                const res = await analyzeImageWithAi({
                    imageUrl: imageUrlForAi,
                    conversationId: message.conversationId || chat?.id,
                });
                setImageAnalysis(res.analysis || 'No description returned.');
            } catch (err) {
                toast.error(err?.message || 'Image analysis unavailable');
            } finally {
                setAnalyzingImage(false);
            }
        };

        const handleTranslate = async (lang = targetLang) => {
            if (!message.text || translating) return;
            setShowMenu(false);
            setTranslating(true);
            try {
                const translated = await assistWithAi({
                    mode: 'translate',
                    text: message.text,
                    targetLanguage: lang,
                    conversationId: message.conversationId || chat?.id,
                });
                setTargetLang(lang);
                setTranslation(translated);
            } catch (err) {
                toast.error(err?.message || 'Translation unavailable');
            } finally {
                setTranslating(false);
            }
        };

        const effectiveStatus = currentStatus || message.status;
        const isRead = effectiveStatus === 'read' || message.read;
        const isDelivered = effectiveStatus === 'delivered' || message.delivered;
        const isFailed = effectiveStatus === 'failed';

        const formatTime = (timestamp) => {
            if (!timestamp) return '';
            try {
                const date = timestamp.toDate ? timestamp.toDate() : new Date(timestamp);
                if (isNaN(date.getTime())) return '';
                return format(date, 'HH:mm');
            } catch {
                return '';
            }
        };

        const handleCopy = () => {
            if (message.text) {
                navigator.clipboard.writeText(message.text).then(() => toast.success('Copied'));
            }
            setShowMenu(false);
        };

        const handleReply = () => {
            onReply?.(message);
            setShowMenu(false);
        };

        const handleStartEdit = () => {
            setEditDraft(message.text || '');
            setIsEditing(true);
            setShowMenu(false);
        };

        const handleSaveEdit = async (e) => {
            if (e) e.preventDefault();
            const trimmed = editDraft.trim();
            if (!trimmed || !onEdit || savingEdit) return;
            setSavingEdit(true);
            try {
                await onEdit(message.id, trimmed);
                setIsEditing(false);
            } catch (err) {
                console.error('Failed to edit message:', err);
                toast.error(err?.message || 'Failed to edit message.');
            } finally {
                setSavingEdit(false);
            }
        };

        const handleEmojiClick = (emoji) => {
            onReact?.(message.id, emoji);
            setShowMenu(false);
        };

        const handleDownload = async (e) => {
            e.stopPropagation();
            const url = message.mediaUrl || message.fileUrl || message.imageUrl || message.videoUrl;
            if (!url) return;
            try {
                const response = await fetch(url);
                const blob = await response.blob();
                const blobUrl = window.URL.createObjectURL(blob);
                const link = document.createElement('a');
                link.href = blobUrl;
                link.download = message.fileName || `download_${Date.now()}`;
                document.body.appendChild(link);
                link.click();
                document.body.removeChild(link);
                window.URL.revokeObjectURL(blobUrl);
            } catch (error) {
                console.error('Download failed:', error);
                toast.error('Download failed.');
            }
        };

        const uniqueReactions = [...new Set(Object.values(message.reactions || {}))].slice(0, 3);
        const reactionCount = Object.keys(message.reactions || {}).length;

        const participantProfile = message.senderId ? chat?.participantInfo?.[message.senderId] : null;
        const peerFallback =
            chat?.otherUser?.uid === message.senderId || chat?.otherUser?.id === message.senderId
                ? chat.otherUser
                : null;
        const resolvedSenderName =
            (message.senderName && message.senderName !== 'User' ? message.senderName : '') ||
            participantProfile?.displayName ||
            peerFallback?.displayName ||
            'Unknown User';
        const resolvedSenderPhoto =
            message.senderPhoto || participantProfile?.photoURL || peerFallback?.photoURL || null;

        const isMediaBubble =
            message.type === 'image' ||
            message.type === 'video' ||
            Boolean(message.imageUrl || message.videoUrl) ||
            message.mediaType === 'image' ||
            message.mediaType === 'video' ||
            Boolean(message.fileType?.startsWith('image/') || message.fileType?.startsWith('video/'));

        const canJumpToReply = Boolean(message.replyTo?.id && !message.replyTo?.isStatusReply && onJumpToMessage);

        return (
            <div
                id={`msg-${message.id}`}
                className={cn(
                    'flex flex-col w-full relative mb-1 min-h-[38px]',
                    isOwn ? 'items-end' : 'items-start',
                    showTail ? 'mt-2' : ''
                )}
            >
                <div className={cn('flex w-full group/row items-end', isOwn ? 'justify-end' : 'justify-start')}>
                    {selectionMode && (
                        <button
                            type="button"
                            onClick={() => onToggleSelect?.(message.id)}
                            aria-label={isSelected ? 'Deselect message' : 'Select message'}
                            className="mr-2 mb-2 text-primary shrink-0"
                        >
                            {isSelected ? <CheckSquare className="w-5 h-5" /> : <Square className="w-5 h-5 text-text-2" />}
                        </button>
                    )}

                    {!isOwn && !chat?.isPrivate && message.senderId !== GEMINI_BOT_ID && showTail && (
                        <div className="mr-2 mb-1 shrink-0">
                            <Avatar src={resolvedSenderPhoto} alt={resolvedSenderName} size="sm" />
                        </div>
                    )}

                    {!isOwn && !chat?.isPrivate && message.senderId !== GEMINI_BOT_ID && !showTail && (
                        <div className="w-[32px] mr-2 shrink-0" />
                    )}

                    <div
                        className={cn(
                            'relative max-w-[85%] sm:max-w-[75%] md:max-w-[68%] min-w-[84px] group cursor-pointer lg:cursor-default transition-colors duration-150',
                            isFailed
                                ? 'bg-rose-600 text-white shadow-sm'
                                : isOwn
                                ? 'gossip-brand-gradient text-white shadow-liquid'
                                : 'bg-surface-elevated/95 dark:bg-surface-elevated/90 border border-border/50 text-text-1 shadow-sm',
                            isOwn
                                ? showTail
                                    ? 'rounded-[20px] rounded-br-[6px]'
                                    : 'rounded-[20px]'
                                : showTail
                                ? 'rounded-[20px] rounded-bl-[6px]'
                                : 'rounded-[20px]',
                            isMediaBubble ? 'p-1.5' : 'px-3 py-1.5',
                            'text-[14.2px] leading-[19.5px]',
                            reactionCount > 0 && 'mb-2.5'
                        )}
                        onClick={() => {
                            if (selectionMode) {
                                onToggleSelect?.(message.id);
                                return;
                            }
                            if (!message.isOptimistic) setShowMenu((s) => !s);
                        }}
                    >
                        {/* Menu Button */}
                        {!message.isOptimistic && !selectionMode && (
                            <button
                                type="button"
                                aria-label="Message actions"
                                className={cn(
                                    'absolute top-1 right-1 z-20 p-1 opacity-0 group-hover:opacity-100 transition-opacity rounded-full',
                                    isOwn ? 'hover:bg-black/15 text-white/85' : 'hover:bg-surface text-text-2',
                                    showMenu && 'opacity-100'
                                )}
                                onClick={(e) => {
                                    e.stopPropagation();
                                    setShowMenu((s) => !s);
                                }}
                            >
                                <ChevronDown className="w-3.5 h-3.5" />
                            </button>
                        )}

                        {/* Dropdown Context Menu */}
                        <AnimatePresence>
                            {showMenu && (
                                <>
                                    <div className="fixed inset-0 z-40" onClick={(e) => { e.stopPropagation(); setShowMenu(false); }} />
                                    <motion.div
                                        initial={{ opacity: 0, scale: 0.95, y: -6 }}
                                        animate={{ opacity: 1, scale: 1, y: 0 }}
                                        exit={{ opacity: 0, scale: 0.95, y: -6 }}
                                        className={cn(
                                            'absolute top-8 liquid-card py-1.5 z-50 w-52 overflow-hidden',
                                            isOwn ? 'right-0 origin-top-right' : 'left-0 origin-top-left'
                                        )}
                                        onClick={(e) => e.stopPropagation()}
                                    >
                                        <div className="flex gap-1.5 justify-center px-2 py-1.5 mb-1 border-b border-border/40">
                                            {REACTION_EMOJIS.map((emoji) => (
                                                <button
                                                    key={emoji}
                                                    type="button"
                                                    onClick={() => handleEmojiClick(emoji)}
                                                    className="text-[18px] hover:scale-125 transition-transform active:scale-95"
                                                >
                                                    {emoji}
                                                </button>
                                            ))}
                                        </div>
                                        <button type="button" onClick={handleReply} className="w-full text-left px-3.5 py-2 hover:bg-surface-elevated flex items-center gap-2.5 text-[13px] text-text-1 font-medium">
                                            <Reply className="text-text-2 w-3.5 h-3.5" /> Reply
                                        </button>
                                        {onForward && !message.isSoftDeleted && (
                                            <button type="button" onClick={() => { onForward(message); setShowMenu(false); }} className="w-full text-left px-3.5 py-2 hover:bg-surface-elevated flex items-center gap-2.5 text-[13px] text-text-1 font-medium">
                                                <Forward className="text-text-2 w-3.5 h-3.5" /> Forward
                                            </button>
                                        )}
                                        {onPin && !message.isSoftDeleted && (
                                            <button type="button" onClick={() => { onPin(message.id, !message.isPinned); setShowMenu(false); }} className="w-full text-left px-3.5 py-2 hover:bg-surface-elevated flex items-center gap-2.5 text-[13px] text-text-1 font-medium">
                                                <Pin className="text-text-2 w-3.5 h-3.5" /> {message.isPinned ? 'Unpin' : 'Pin message'}
                                            </button>
                                        )}
                                        {onToggleStar && !message.isSoftDeleted && (
                                            <button type="button" onClick={() => { onToggleStar(message.id); setShowMenu(false); }} className="w-full text-left px-3.5 py-2 hover:bg-surface-elevated flex items-center gap-2.5 text-[13px] text-text-1 font-medium">
                                                <Star className={cn('w-3.5 h-3.5', message.isStarred ? 'text-amber-400 fill-amber-400' : 'text-text-2')} /> {message.isStarred ? 'Unstar' : 'Star message'}
                                            </button>
                                        )}
                                        {isOwn && onEdit && !message.isSoftDeleted && message.type === 'text' && (
                                            <button type="button" onClick={handleStartEdit} className="w-full text-left px-3.5 py-2 hover:bg-surface-elevated flex items-center gap-2.5 text-[13px] text-text-1 font-medium">
                                                <Pencil className="text-text-2 w-3.5 h-3.5" /> Edit
                                            </button>
                                        )}
                                        {onToggleSelect && (
                                            <button type="button" onClick={() => { onToggleSelect(message.id); setShowMenu(false); }} className="w-full text-left px-3.5 py-2 hover:bg-surface-elevated flex items-center gap-2.5 text-[13px] text-text-1 font-medium">
                                                <CheckSquare className="text-text-2 w-3.5 h-3.5" /> Select
                                            </button>
                                        )}
                                        <button type="button" onClick={handleCopy} className="w-full text-left px-3.5 py-2 hover:bg-surface-elevated flex items-center gap-2.5 text-[13px] text-text-1 font-medium">
                                            <Copy className="text-text-2 w-3.5 h-3.5" /> Copy
                                        </button>
                                        {!message.isSoftDeleted && message.type === 'text' && message.text && (
                                            <button
                                                type="button"
                                                onClick={() => handleTranslate(targetLang)}
                                                className="w-full text-left px-3.5 py-2 hover:bg-surface-elevated flex items-center gap-2.5 text-[13px] text-text-1 font-medium"
                                            >
                                                <Languages className="text-text-2 w-3.5 h-3.5" /> Translate
                                            </button>
                                        )}
                                        {!message.isSoftDeleted && message.type === 'text' && message.text && (
                                            <button
                                                type="button"
                                                onClick={() => {
                                                    setShowMenu(false);
                                                    navigate(`/ai?q=${encodeURIComponent(`Explain or help me respond to this message:\n\n"${message.text}"`)}`);
                                                }}
                                                className="w-full text-left px-3.5 py-2 hover:bg-surface-elevated flex items-center gap-2.5 text-[13px] text-text-1 font-medium"
                                            >
                                                <Bot className="text-text-2 w-3.5 h-3.5" /> Ask Gossip AI
                                            </button>
                                        )}
                                        {!message.isSoftDeleted && imageUrlForAi && (
                                            <button
                                                type="button"
                                                onClick={handleAnalyzeImage}
                                                className="w-full text-left px-3.5 py-2 hover:bg-surface-elevated flex items-center gap-2.5 text-[13px] text-text-1 font-medium"
                                            >
                                                <Bot className="text-text-2 w-3.5 h-3.5" /> Ask AI about image
                                            </button>
                                        )}
                                        {(message.mediaUrl || message.fileUrl || message.imageUrl || message.videoUrl) && (
                                            <button type="button" onClick={handleDownload} className="w-full text-left px-3.5 py-2 hover:bg-surface-elevated flex items-center gap-2.5 text-[13px] text-text-1 font-medium">
                                                <Download className="text-text-2 w-3.5 h-3.5" /> Download
                                            </button>
                                        )}
                                        <div className="h-px bg-border/40 my-1 mx-2" />
                                        <button type="button" onClick={() => { onDelete(message.id, 'me'); setShowMenu(false); }} className="w-full text-left px-3.5 py-2 hover:bg-surface-elevated flex items-center gap-2.5 text-[13px] text-text-1 font-medium">
                                            <Trash2 className="text-text-2 w-3.5 h-3.5" /> Delete for me
                                        </button>
                                        {isOwn && (
                                            <button type="button" onClick={() => { onDelete(message.id, 'everyone'); setShowMenu(false); }} className="w-full text-left px-3.5 py-2 hover:bg-rose-500/10 flex items-center gap-2.5 text-[13px] text-rose-500 font-medium">
                                                <Trash2 className="w-3.5 h-3.5" /> Delete for everyone
                                            </button>
                                        )}
                                    </motion.div>
                                </>
                            )}
                        </AnimatePresence>

                        {/* Quoted Reply Preview */}
                        {message.replyTo && (
                            <div
                                onClick={(e) => {
                                    if (canJumpToReply) {
                                        e.stopPropagation();
                                        onJumpToMessage(message.replyTo.id);
                                    }
                                }}
                                className={cn(
                                    'mb-1.5 rounded-xl overflow-hidden border-l-[3px] p-2 transition-colors',
                                    isOwn ? 'bg-black/15 border-white/60' : 'bg-surface border-primary/60',
                                    canJumpToReply && 'cursor-pointer hover:opacity-85'
                                )}
                            >
                                <div className={cn('text-[11px] font-bold mb-0.5 truncate', isOwn ? 'text-white' : 'text-primary')}>
                                    {message.replyTo.senderName || 'Unknown'}
                                </div>
                                <div className={cn('text-[12px] truncate', isOwn ? 'text-white/85' : 'text-text-2')}>
                                    {message.replyTo.text || 'Message'}
                                </div>
                            </div>
                        )}

                        {/* Bubble Content */}
                        <div className="flex flex-col">
                            {!isOwn && message.senderId !== GEMINI_BOT_ID && !chat?.isPrivate && (
                                <div className="text-[12px] font-bold text-primary mb-0.5 tracking-tight px-1">{resolvedSenderName}</div>
                            )}

                            {message.type === 'call_log' ? (
                                <div className="flex items-center gap-3 p-1 px-2">
                                    <div className={cn('rounded-full p-2.5 shadow-sm', isOwn ? 'bg-white/20' : 'bg-surface')}>
                                        {message.status === 'missed' ? <Phone className="w-4 h-4 text-rose-500" /> : <Video className="w-4 h-4 text-primary" />}
                                    </div>
                                    <div className="flex flex-col">
                                        <span className="text-[14px] font-semibold">{message.text}</span>
                                        <span className={cn('text-[11px]', isOwn ? 'text-white/75' : 'text-text-2')}>{formatTime(message.timestamp)}</span>
                                    </div>
                                </div>
                            ) : message.isSoftDeleted ? (
                                <div className={cn('italic flex items-center gap-2 text-[13px] py-0.5 px-1 opacity-75', isOwn ? 'text-white' : 'text-text-2')}>
                                    <Trash2 className="w-3 h-3" />
                                    <span>This message was deleted</span>
                                </div>
                            ) : isEditing ? (
                                <form onSubmit={handleSaveEdit} onClick={(e) => e.stopPropagation()} className="flex flex-col gap-2 py-1 px-1 min-w-[210px]">
                                    <input
                                        type="text"
                                        value={editDraft}
                                        onChange={(e) => setEditDraft(e.target.value)}
                                        onKeyDown={(e) => {
                                            if (e.key === 'Escape') setIsEditing(false);
                                        }}
                                        autoFocus
                                        className="w-full px-2.5 py-1.5 rounded-lg bg-surface text-text-1 border border-border/50 text-sm focus:outline-none focus:ring-2 focus:ring-primary/50"
                                    />
                                    <div className="flex justify-end gap-2 text-xs">
                                        <button type="button" onClick={() => setIsEditing(false)} className="px-2.5 py-1 rounded-lg bg-black/15 hover:opacity-80">
                                            Cancel
                                        </button>
                                        <button type="submit" disabled={!editDraft.trim() || savingEdit} className="px-3 py-1 rounded-lg bg-white text-primary font-semibold disabled:opacity-50">
                                            {savingEdit ? 'Saving...' : 'Save'}
                                        </button>
                                    </div>
                                </form>
                            ) : (
                                <MessageBubble
                                    message={message}
                                    isOwn={isOwn}
                                    onMediaClick={onMediaClick}
                                    onCancelUpload={onCancelUpload}
                                    searchQuery={searchQuery}
                                />
                            )}

                            {(translating || translation) && !message.isSoftDeleted && (
                                <div
                                    onClick={(e) => e.stopPropagation()}
                                    className={cn(
                                        'mt-1.5 px-2.5 py-2 rounded-xl border text-xs space-y-1.5',
                                        isOwn
                                            ? 'bg-black/15 border-white/25 text-white'
                                            : 'bg-surface border-border text-text-1'
                                    )}
                                >
                                    <div className="flex items-center justify-between gap-2 text-[10px] opacity-85">
                                        <span className="inline-flex items-center gap-1 font-semibold">
                                            <Languages className="w-3 h-3" />
                                            {translating ? 'Translating...' : targetLang}
                                        </span>
                                        <div className="flex items-center gap-1.5">
                                            <select
                                                aria-label="Translation language"
                                                value={targetLang}
                                                disabled={translating}
                                                onChange={(e) => handleTranslate(e.target.value)}
                                                className="bg-transparent border border-current/25 rounded px-1 py-0.5 text-[10px] focus:outline-none"
                                            >
                                                {['English', 'Hindi', 'Spanish', 'French', 'German'].map((l) => (
                                                    <option key={l} value={l} className="text-slate-900">{l}</option>
                                                ))}
                                            </select>
                                            <button
                                                type="button"
                                                aria-label="Dismiss translation"
                                                onClick={() => setTranslation(null)}
                                                className="hover:opacity-75"
                                            >
                                                <X className="w-3 h-3" />
                                            </button>
                                        </div>
                                    </div>
                                    {translating ? (
                                        <div className="flex items-center gap-1.5 opacity-80">
                                            <Loader2 className="w-3 h-3 animate-spin" />
                                            <span>Working...</span>
                                        </div>
                                    ) : (
                                        <p className="leading-relaxed whitespace-pre-wrap break-words">{translation}</p>
                                    )}
                                </div>
                            )}

                            {(analyzingImage || imageAnalysis) && !message.isSoftDeleted && (
                                <div
                                    onClick={(e) => e.stopPropagation()}
                                    className={cn(
                                        'mt-1.5 px-2.5 py-2 rounded-xl border text-xs space-y-1',
                                        isOwn
                                            ? 'bg-black/15 border-white/25 text-white'
                                            : 'bg-surface border-border text-text-1'
                                    )}
                                >
                                    <div className="flex items-center justify-between gap-2 text-[10px] opacity-85">
                                        <span className="inline-flex items-center gap-1 font-semibold">
                                            <Bot className="w-3 h-3" />
                                            {analyzingImage ? 'Analyzing image...' : 'Image analysis'}
                                        </span>
                                        <button
                                            type="button"
                                            aria-label="Dismiss image analysis"
                                            onClick={() => setImageAnalysis(null)}
                                            className="hover:opacity-75"
                                        >
                                            <X className="w-3 h-3" />
                                        </button>
                                    </div>
                                    {analyzingImage ? (
                                        <div className="flex items-center gap-1.5 opacity-80">
                                            <Loader2 className="w-3 h-3 animate-spin" />
                                            <span>Analyzing...</span>
                                        </div>
                                    ) : (
                                        <p className="leading-relaxed whitespace-pre-wrap break-words">{imageAnalysis}</p>
                                    )}
                                </div>
                            )}

                            {/* Timestamp, Pin/Star indicators & Status */}
                            <div className="flex items-center gap-1 self-end mt-0.5 min-w-[60px] justify-end px-1">
                                {message.isPinned && !message.isSoftDeleted && (
                                    <Pin className={cn('w-2.5 h-2.5', isOwn ? 'text-white/80' : 'text-primary')} title="Pinned message" />
                                )}
                                {message.isStarred && !message.isSoftDeleted && (
                                    <Star className={cn('w-2.5 h-2.5 fill-amber-300 text-amber-300')} title="Starred message" />
                                )}
                                {message.isEdited && !message.isSoftDeleted && (
                                    <span className={cn('text-[10px] italic mr-0.5', isOwn ? 'text-white/75' : 'text-text-2')}>edited</span>
                                )}
                                <span className={cn('text-[10.5px] font-medium min-w-fit', isOwn ? 'text-white/80' : 'text-text-2')}>
                                    {formatTime(message.timestamp)}
                                </span>
                                {isOwn && (
                                    <span className={cn('inline-flex items-center', isRead ? 'text-sky-200' : 'text-white/75')}>
                                        {isFailed ? (
                                            <AlertCircle className="w-3.5 h-3.5 text-white" />
                                        ) : effectiveStatus === 'pending' ? (
                                            <Clock className="w-3 h-3" />
                                        ) : isRead || isDelivered ? (
                                            <CheckCheck className="w-3.5 h-3.5" />
                                        ) : (
                                            <Check className="w-3.5 h-3.5" />
                                        )}
                                    </span>
                                )}
                            </div>
                        </div>

                        {/* Clickable Reactions Pill */}
                        {reactionCount > 0 && (
                            <div
                                className={cn(
                                    'absolute -bottom-3 z-30 bg-surface rounded-full px-2 py-0.5 shadow-sm border border-border/60 flex items-center gap-1 cursor-pointer hover:scale-105 transition-transform',
                                    isOwn ? 'left-1.5' : 'right-1.5'
                                )}
                            >
                                {uniqueReactions.map((r) => (
                                    <button
                                        key={r}
                                        type="button"
                                        onClick={(e) => {
                                            e.stopPropagation();
                                            onReact?.(message.id, r);
                                        }}
                                        className="text-[12px] leading-none hover:scale-125 transition-transform"
                                    >
                                        {r}
                                    </button>
                                ))}
                                {reactionCount > 1 && <span className="text-[10px] text-text-1 font-bold pl-0.5">{reactionCount}</span>}
                            </div>
                        )}
                    </div>
                </div>

                {/* Failed Message Retry Bar */}
                {isFailed && isOwn && (
                    <div className="flex items-center gap-2 mt-1 mr-1 text-[11px]">
                        <span className="text-rose-500 font-medium">Failed to send</span>
                        {onRetry && (
                            <button
                                type="button"
                                onClick={() => onRetry(message.id)}
                                className="inline-flex items-center gap-1 text-primary font-semibold hover:underline"
                            >
                                <RotateCcw className="w-3 h-3" /> Retry
                            </button>
                        )}
                        {onDiscardFailed && (
                            <button
                                type="button"
                                onClick={() => onDiscardFailed(message.id)}
                                className="text-text-2 hover:text-rose-500"
                            >
                                Remove
                            </button>
                        )}
                    </div>
                )}
            </div>
        );
    }
);

export default Message;

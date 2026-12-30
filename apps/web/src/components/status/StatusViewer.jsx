import React, { useState, useEffect, useRef } from "react";
import { createPortal } from "react-dom";
import { motion } from "framer-motion";
import { X as IoClose, ChevronLeft as IoChevronBack, Send as IoPaperPlane, VolumeX as IoVolumeMute, Volume2 as IoVolumeHigh, ChevronUp as IoChevronUp, Eye as IoEyeOutline, Trash2 as IoTrashOutline, MoreVertical as FaEllipsisV } from "lucide-react";
import { Avatar } from "../ui/Avatar";
import { formatDistanceToNow } from "date-fns";
import { useAuth } from "../../contexts/AuthContext";
import { useStatus } from "../../contexts/StatusContext";
import { replyToStatus, reactToStatus } from "../../services/statusService";
import { ConfirmModal } from "../ui/ConfirmModal";
import toast from "react-hot-toast";

const QUICK_REACTIONS = ['❤️', '😂', '😮', '👏', '🔥', '👍'];

const toSafeDate = (ts) => {
    if (!ts) return new Date();
    if (typeof ts.toDate === 'function') {
        const d = ts.toDate();
        return d instanceof Date && !isNaN(d.getTime()) ? d : new Date();
    }
    const d = new Date(ts);
    return isNaN(d.getTime()) ? new Date() : d;
};

const StatusViewer = ({ statusGroup, onClose, allStatuses = [] }) => {
    const { currentUser } = useAuth();
    const { markViewed, deleteStatus } = useStatus();
    const [currentGroup, setCurrentGroup] = useState(statusGroup);
    const [currentIndex, setCurrentIndex] = useState(0);
    const [isPaused, setIsPaused] = useState(false);
    const [replyText, setReplyText] = useState("");
    const [replyStatus, setReplyStatus] = useState(null);
    const [showMenu, setShowMenu] = useState(false);
    const [muted, setMuted] = useState(false);
    const [showViewers, setShowViewers] = useState(false);
    const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
    const [deleting, setDeleting] = useState(false);
    const replyInputRef = useRef(null);
    const pressStartRef = useRef(0);

    const currentStatus = currentGroup?.statuses[currentIndex];
    const isOwnStatus = currentGroup?.user?.uid === (currentUser?.uid || currentUser?.id);
    const viewers = Array.isArray(currentStatus?.viewedBy) ? currentStatus.viewedBy : [];

    // Mark as viewed when watching a friend's status
    useEffect(() => {
        if (!currentStatus || !currentUser || isOwnStatus) return;
        markViewed(currentStatus.id);
    }, [currentStatus, currentUser, isOwnStatus, markViewed]);

    const videoRef = useRef(null);
    const [duration, setDuration] = useState(5000);
    const [progressPct, setProgressPct] = useState(0);

    // Sync if statusGroup prop changes
    useEffect(() => {
        setCurrentGroup(statusGroup);
        setCurrentIndex(0);
    }, [statusGroup]);

    // Timer Logic - Determine duration per status
    useEffect(() => {
        if (!currentStatus) return;

        let currentDuration = 5000;
        if (currentStatus.type === 'video') {
            currentDuration = videoRef.current?.duration ? videoRef.current.duration * 1000 : 15000;
        }
        setDuration(currentDuration);
        setProgressPct(0);
    }, [currentStatus]);

    const handleNext = React.useCallback(() => {
        if (currentIndex < currentGroup.statuses.length - 1) {
            setCurrentIndex(prev => prev + 1);
            setProgressPct(0);
        } else {
            // Check if there is a next group in allStatuses
            if (allStatuses.length > 0) {
                const currentGroupIndex = allStatuses.findIndex(g => g.user.uid === currentGroup.user.uid);
                if (currentGroupIndex !== -1 && currentGroupIndex < allStatuses.length - 1) {
                    setCurrentGroup(allStatuses[currentGroupIndex + 1]);
                    setCurrentIndex(0);
                    setProgressPct(0);
                    return;
                }
            }
            onClose();
        }
    }, [currentIndex, currentGroup, allStatuses, onClose]);

    // Reliable JS progress timer (unaffected by prefers-reduced-motion CSS overrides)
    useEffect(() => {
        if (!currentStatus || isPaused || showMenu || showViewers) return;
        const safeDuration = Math.max(duration || 5000, 1000);
        const tickMs = 50;
        const step = (tickMs / safeDuration) * 100;

        const timer = setInterval(() => {
            setProgressPct((prev) => {
                const next = prev + step;
                if (next >= 100) {
                    clearInterval(timer);
                    setTimeout(() => handleNext(), 0);
                    return 100;
                }
                return next;
            });
        }, tickMs);

        return () => clearInterval(timer);
    }, [currentStatus, duration, isPaused, showMenu, showViewers, handleNext]);

    const handlePrev = React.useCallback(() => {
        if (currentIndex > 0) {
            setCurrentIndex(prev => prev - 1);
            setProgressPct(0);
        } else {
            // Check previous group
            if (allStatuses.length > 0) {
                const currentGroupIndex = allStatuses.findIndex(g => g.user.uid === currentGroup.user.uid);
                if (currentGroupIndex > 0) {
                    const prevGroup = allStatuses[currentGroupIndex - 1];
                    setCurrentGroup(prevGroup);
                    setCurrentIndex(prevGroup.statuses.length - 1);
                    setProgressPct(0);
                    return;
                }
            }
        }
    }, [currentIndex, currentGroup, allStatuses]);

    // Keyboard navigation (ArrowLeft / ArrowRight / Space / Escape)
    useEffect(() => {
        const onKeyDown = (e) => {
            const tag = e.target?.tagName;
            if (tag === 'INPUT' || tag === 'TEXTAREA') {
                if (e.key === 'Escape') e.target.blur();
                return;
            }
            if (e.key === 'ArrowRight') handleNext();
            else if (e.key === 'ArrowLeft') handlePrev();
            else if (e.key === ' ') {
                e.preventDefault();
                setIsPaused((p) => !p);
            } else if (e.key === 'Escape') {
                onClose();
            }
        };
        window.addEventListener('keydown', onKeyDown);
        return () => window.removeEventListener('keydown', onKeyDown);
    }, [handleNext, handlePrev, onClose]);

    const handleQuickReact = async (emoji) => {
        if (!currentStatus?.id) return;
        try {
            await reactToStatus(currentStatus.id, emoji);
            toast.success(`Reacted ${emoji}`);
        } catch {
            toast.error('Failed to send reaction');
        }
    };

    const handleReply = async (e) => {
        e.preventDefault();
        if (!replyText.trim()) return;
        setIsPaused(true);
        try {
            const ok = await replyToStatus(currentUser, currentGroup.user, currentStatus, replyText);
            if (!ok) {
                throw new Error("Could not deliver status reply.");
            }
            setReplyText("");
            setReplyStatus({ ok: true, text: "Reply sent!" });
            setTimeout(() => setReplyStatus(null), 2500);
            toast.success("Reply sent!");
        } catch (err) {
            console.error("[StatusViewer] Reply failed:", err);
            const msg = err?.message || "Failed to send reply.";
            setReplyStatus({ ok: false, text: msg });
            toast.error(msg);
        } finally {
            setIsPaused(false);
        }
    };

    // Desktop Sidebar Selection
    const handleSelectGroup = (group) => {
        setCurrentGroup(group);
        setCurrentIndex(0);
    };

    if (!currentStatus) return null;

    const viewerContent = (
        <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-[9999] flex bg-[#070b14]"
        >
                {/* DESKTOP SIDEBAR (Hidden on mobile) */}
                <div className="hidden md:flex w-[340px] glass border-r border-border/40 flex-col overflow-y-auto">
                    <div className="p-4 border-b border-border/40">
                        <div className="flex items-center gap-3">
                            <span className="text-xl font-bold text-text-1">Status</span>
                        </div>
                    </div>
                    <div className="flex-1 overflow-y-auto p-2 space-y-1">
                        {allStatuses.map((group) => (
                            <div
                                key={group.user.uid}
                                className={`flex items-center gap-3 p-3 rounded-2xl cursor-pointer transition-colors ${currentGroup.user.uid === group.user.uid ? 'bg-primary/15 border border-primary/25' : 'hover:bg-surface-elevated/60'}`}
                                onClick={() => handleSelectGroup(group)}
                            >
                                <Avatar src={group.user.photoURL} className={`w-12 h-12 ring-2 ${currentGroup.user.uid === group.user.uid ? 'ring-primary' : 'ring-transparent'}`} />
                                <div className="flex-1 min-w-0">
                                    <h3 className="font-semibold text-text-1 truncate">{group.user.displayName}</h3>
                                    <p className="text-xs text-text-2">
                                        {formatDistanceToNow(toSafeDate(group.statuses[group.statuses.length - 1].timestamp))}
                                    </p>
                                </div>
                            </div>
                        ))}
                    </div>
                </div>

                {/* MAIN VIEWER AREA */}
                <div className="flex-1 relative bg-black flex flex-col items-center justify-center h-full">
                    {/* Close / Back Button */}
                    <button className="absolute top-4 right-4 z-50 text-white p-2 hover:bg-white/10 rounded-full md:hidden" onClick={onClose}>
                        <IoClose className="w-8 h-8" />
                    </button>
                    <button className="absolute top-4 right-4 z-50 text-white p-2 hover:bg-white/10 rounded-full hidden md:block" onClick={onClose}>
                        <IoClose className="w-6 h-6" />
                    </button>

                    {/* Progress Bar Container */}
                    <div className="absolute top-2 w-full max-w-2xl px-2 flex gap-1 z-40">
                        {currentGroup.statuses.map((_, idx) => (
                            <div key={idx} className="h-1 flex-1 bg-white/30 rounded-full overflow-hidden">
                                <div
                                    className="h-full bg-white rounded-full transition-[width] duration-75 linear"
                                    style={{
                                        width: idx < currentIndex ? '100%' : idx === currentIndex ? `${progressPct}%` : '0%',
                                    }}
                                />
                            </div>
                        ))}
                    </div>

                    {/* Header Info */}
                    <div className="absolute top-6 w-full max-w-2xl px-4 flex items-center justify-between z-40 text-white">
                        <div className="flex items-center gap-3">
                            <button className="md:hidden" onClick={onClose}><IoChevronBack className="w-6 h-6" /></button>
                            <Avatar src={currentGroup.user.photoURL} className="w-10 h-10 border border-white/20" />
                            <div className="flex flex-col">
                                <span className="font-semibold text-sm">{currentGroup.user.displayName}</span>
                                <span className="text-xs text-white/70">
                                    {currentStatus.timestamp ? formatDistanceToNow(toSafeDate(currentStatus.timestamp)) : 'Just now'}
                                </span>
                            </div>
                        </div>
                        <div className="relative">
                            <button onClick={() => setShowMenu(!showMenu)} className="p-2 hover:bg-white/10 rounded-full">
                                <FaEllipsisV />
                            </button>
                            {showMenu && (
                                <div className="absolute right-0 top-10 glass text-text-1 py-2 rounded-2xl shadow-liquid-lg w-44 z-50">
                                    <button
                                        className="w-full text-left px-4 py-2 hover:bg-surface-elevated flex items-center gap-2 text-sm"
                                        onClick={() => { setMuted(!muted); setShowMenu(false); }}
                                    >
                                        {muted ? <IoVolumeHigh /> : <IoVolumeMute />}
                                        {muted ? "Unmute" : "Mute"}
                                    </button>
                                    {isOwnStatus && (
                                        <button
                                            className="w-full text-left px-4 py-2 hover:bg-surface-elevated text-red-400 flex items-center gap-2 text-sm"
                                            onClick={() => {
                                                setShowMenu(false);
                                                setIsPaused(true);
                                                setShowDeleteConfirm(true);
                                            }}
                                        >
                                            <IoTrashOutline />
                                            Delete status
                                        </button>
                                    )}
                                </div>
                            )}
                        </div>
                    </div>

                    {/* Media Content */}
                    <div className="w-full h-full flex items-center justify-center relative bg-black">
                        {/* Navigation Click Areas with hold-vs-click guard */}
                        <div
                            className="absolute left-0 top-0 w-1/3 h-[85%] z-30 cursor-pointer"
                            onMouseDown={() => { pressStartRef.current = Date.now(); setIsPaused(true); }}
                            onMouseUp={() => {
                                const held = Date.now() - pressStartRef.current;
                                setIsPaused(false);
                                if (held < 250) handlePrev();
                            }}
                            onTouchStart={() => { pressStartRef.current = Date.now(); setIsPaused(true); }}
                            onTouchEnd={() => {
                                const held = Date.now() - pressStartRef.current;
                                setIsPaused(false);
                                if (held < 250) handlePrev();
                            }}
                        />
                        <div
                            className="absolute right-0 top-0 w-1/3 h-[85%] z-30 cursor-pointer"
                            onMouseDown={() => { pressStartRef.current = Date.now(); setIsPaused(true); }}
                            onMouseUp={() => {
                                const held = Date.now() - pressStartRef.current;
                                setIsPaused(false);
                                if (held < 250) handleNext();
                            }}
                            onTouchStart={() => { pressStartRef.current = Date.now(); setIsPaused(true); }}
                            onTouchEnd={() => {
                                const held = Date.now() - pressStartRef.current;
                                setIsPaused(false);
                                if (held < 250) handleNext();
                            }}
                        />

                        {currentStatus.type === 'text' ? (
                            <div
                                className="w-full h-full flex items-center justify-center text-center p-8 text-white font-bold text-2xl md:text-4xl"
                                style={{ backgroundColor: currentStatus.background || '#000000', fontFamily: currentStatus.font || 'sans-serif' }}
                            >
                                {currentStatus.content}
                            </div>
                        ) : currentStatus.type === 'video' ? (
                            <video
                                ref={videoRef}
                                src={currentStatus.content}
                                className="max-h-full max-w-full object-contain"
                                autoPlay={!isPaused}
                                playsInline
                                webkit-playsinline="true"
                                muted={muted}
                                onLoadedMetadata={(e) => setDuration((e.target.duration || 5) * 1000)}
                            />
                        ) : (
                            <img
                                src={currentStatus.content}
                                className="max-h-full max-w-full object-contain"
                                alt="Status"
                            />
                        )}

                        {/* Caption Overlay */}
                        {currentStatus.caption && (
                            <div className="absolute bottom-20 md:bottom-24 w-full text-center p-2 bg-black/40 backdrop-blur-sm">
                                <p className="text-white text-base">{currentStatus.caption}</p>
                            </div>
                        )}
                    </div>

                    {/* Footer / Reply (friend) OR Viewers Eye Bar (own status) */}
                    {isOwnStatus ? (
                        <div className="absolute bottom-0 w-full z-40 p-4 bg-gradient-to-t from-black/80 to-transparent flex flex-col items-center">
                            <button
                                type="button"
                                onClick={() => {
                                    const next = !showViewers;
                                    setShowViewers(next);
                                    setIsPaused(next);
                                }}
                                className="flex items-center gap-2 px-4 py-2 rounded-full bg-white/10 hover:bg-white/20 text-white text-sm font-medium backdrop-blur-sm transition-colors"
                            >
                                <IoEyeOutline className="w-5 h-5" />
                                <span>{viewers.length}</span>
                                <IoChevronUp className={`w-4 h-4 transition-transform ${showViewers ? 'rotate-180' : ''}`} />
                            </button>

                            {showViewers && (
                                <div className="mt-3 w-full max-w-md bg-[#111b21] border border-white/10 rounded-2xl p-4 text-white max-h-64 overflow-y-auto shadow-2xl">
                                    <div className="flex items-center justify-between pb-2 mb-2 border-b border-white/10">
                                        <span className="text-sm font-semibold">Viewed by {viewers.length}</span>
                                        <button
                                            type="button"
                                            onClick={() => {
                                                setShowViewers(false);
                                                setIsPaused(false);
                                            }}
                                            className="text-xs text-white/60 hover:text-white"
                                        >
                                            Close
                                        </button>
                                    </div>
                                    {viewers.length === 0 ? (
                                        <p className="text-xs text-white/50 py-3 text-center">No views yet</p>
                                    ) : (
                                        <div className="space-y-2">
                                            {viewers.map((v) => (
                                                <div key={v.userId} className="flex items-center gap-3 py-1">
                                                    <Avatar src={v.photoURL} className="w-8 h-8" />
                                                    <div className="flex-1 min-w-0">
                                                        <p className="text-sm font-medium truncate">{v.displayName || 'Friend'}</p>
                                                        <p className="text-xs text-white/50">
                                                            {v.viewedAt ? `${formatDistanceToNow(toSafeDate(v.viewedAt))} ago` : 'Recently'}
                                                        </p>
                                                    </div>
                                                </div>
                                            ))}
                                        </div>
                                    )}
                                </div>
                            )}
                        </div>
                    ) : (
                        <div className="absolute bottom-0 w-full z-40 p-4 bg-gradient-to-t from-black/80 to-transparent flex justify-center">
                            <form
                                onSubmit={handleReply}
                                className="w-full max-w-2xl flex flex-col items-center gap-2"
                            >
                                <div className="flex items-center justify-center gap-2 w-full">
                                    {QUICK_REACTIONS.map((emoji) => (
                                        <button
                                            key={emoji}
                                            type="button"
                                            onClick={() => handleQuickReact(emoji)}
                                            className="w-9 h-9 rounded-full bg-white/10 hover:bg-white/25 hover:scale-110 transition-all text-lg flex items-center justify-center"
                                            aria-label={`React ${emoji}`}
                                        >
                                            {emoji}
                                        </button>
                                    ))}
                                    <button
                                        type="button"
                                        aria-label="Focus reply input"
                                        onClick={() => replyInputRef.current?.focus()}
                                        className="ml-1 text-white/70 hover:text-white p-1"
                                    >
                                        <IoChevronUp className="text-xl" />
                                    </button>
                                </div>
                                <div className="w-full flex items-center gap-2 relative">
                                    {replyStatus && (
                                        <div className={`absolute -top-11 left-1/2 -translate-x-1/2 px-4 py-1.5 rounded-full text-xs font-semibold shadow-lg ${replyStatus.ok ? 'bg-emerald-500 text-white' : 'bg-rose-500 text-white'}`}>
                                            {replyStatus.text}
                                        </div>
                                    )}
                                    <input
                                        ref={replyInputRef}
                                        type="text"
                                        placeholder="Type a reply..."
                                        className="reply-input w-full bg-[#202c33] text-white rounded-full px-6 py-3 border border-[#8696a0] focus:border-whatsapp-teal outline-none transition-colors placeholder:text-[#8696a0]"
                                        value={replyText}
                                        onChange={(e) => setReplyText(e.target.value)}
                                        onFocus={() => setIsPaused(true)}
                                        onBlur={() => setIsPaused(false)}
                                    />
                                    {replyText.trim() && (
                                        <button type="submit" aria-label="Send reply" className="gossip-brand-gradient p-3 rounded-full text-white shadow-liquid hover:brightness-110 transition-all">
                                            <IoPaperPlane />
                                        </button>
                                    )}
                                </div>
                            </form>
                        </div>
                    )}
                </div>

                <ConfirmModal
                    isOpen={showDeleteConfirm}
                    title="Delete status"
                    message="Are you sure you want to delete this status update?"
                    confirmText="Delete"
                    isDestructive
                    loading={deleting}
                    onCancel={() => {
                        setShowDeleteConfirm(false);
                        setIsPaused(false);
                    }}
                    onConfirm={async () => {
                        setDeleting(true);
                        try {
                            await deleteStatus(currentStatus.id);
                            toast.success('Status deleted');
                            setShowDeleteConfirm(false);
                            onClose();
                        } catch {
                            toast.error('Failed to delete status');
                        } finally {
                            setDeleting(false);
                        }
                    }}
                />
        </motion.div>
    );

    return typeof document !== 'undefined' ? createPortal(viewerContent, document.body) : viewerContent;
};

export default StatusViewer;

import React, { useState } from "react";
import { Phone, Video, Search, MoreVertical, ArrowLeft, Info, Pin, Archive, Flag, Trash2, X, Timer, Bot } from "lucide-react";
import toast from "react-hot-toast";
import { Avatar } from "../ui/Avatar";
import { Button } from "../ui/Button";
import { Dialog } from "../ui/Dialog";
import { ConfirmModal } from "../ui/ConfirmModal";
import { cn } from "../../lib/utils";
import { submitChatReport } from "../../services/chatService";
import { GEMINI_BOT_ID } from "../../constants";

export function ChatHeader({
    otherUser,
    presence,
    getStatusText,
    startVideoCall,
    startVoiceCall,
    chat,
    currentUserId,
    onBack,
    onShowInfo,
    onToggleSearch,
    showSearch,
    onDeleteChat,
    onTogglePin,
    onHideChat,
    canMessage = true,
}) {
    const [showHeaderMenu, setShowHeaderMenu] = useState(false);
    const [showReportDialog, setShowReportDialog] = useState(false);
    const [reportReason, setReportReason] = useState("");
    const [submittingReport, setSubmittingReport] = useState(false);
    const [showClearConfirm, setShowClearConfirm] = useState(false);
    const isGemini = otherUser.uid === GEMINI_BOT_ID;

    const handleSubmitReport = async (e) => {
        e.preventDefault();
        if (!reportReason.trim() || submittingReport) return;
        setSubmittingReport(true);
        try {
            await submitChatReport(chat?.id, {
                reporterId: currentUserId,
                reportedUserId: otherUser?.uid || otherUser?.id,
                conversationId: chat?.id,
                reason: reportReason.trim(),
                category: "inappropriate",
            });
            toast.success("Report submitted for review. Thank you.");
            setReportReason("");
            setShowReportDialog(false);
        } catch (err) {
            toast.error(`Report failed: ${err?.message || "Please try again"}`);
        } finally {
            setSubmittingReport(false);
        }
    };

    return (
        <>
            <div className="h-[62px] md:h-[72px] px-2.5 md:px-5 flex justify-between items-center glass border-b border-border/40 z-20 shrink-0 sticky top-0 transition-all">
                <div className="flex items-center gap-2 md:gap-3.5 cursor-pointer overflow-hidden flex-1 group min-w-0" onClick={onShowInfo}>
                    <button
                        type="button"
                        aria-label="Back to chats"
                        className="md:hidden text-text-2 hover:bg-surface-elevated active:bg-surface-elevated rounded-xl shrink-0 transition-colors min-w-[36px] min-h-[36px] w-9 h-9 flex items-center justify-center"
                        onClick={(e) => {
                            e.stopPropagation();
                            onBack();
                        }}
                    >
                        <ArrowLeft className="w-5 h-5" />
                    </button>
                    <div className="relative shrink-0">
                        <Avatar
                            src={otherUser.photoURL}
                            alt={otherUser.displayName}
                            size="md"
                            className="h-9 w-9 md:h-11 md:w-11 shrink-0 transition-transform group-hover:scale-105 shadow-sm"
                        />
                    </div>
                    <div className="flex flex-col justify-center min-w-0">
                        <h3 className="font-semibold text-text-1 text-[14px] md:text-[16px] leading-tight truncate group-hover:text-primary transition-colors flex items-center gap-1.5">
                            <span className="truncate">{otherUser.displayName}</span>
                            {Number(chat?.disappearingTtlSeconds || 0) > 0 && (
                                <span
                                    title="Disappearing messages enabled"
                                    className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-full bg-primary/12 text-primary text-[10px] font-semibold shrink-0"
                                >
                                    <Timer className="w-3 h-3" />
                                    {chat.disappearingTtlSeconds === 86400
                                        ? '24h'
                                        : chat.disappearingTtlSeconds === 604800
                                        ? '7d'
                                        : '30d'}
                                </span>
                            )}
                            {chat?.type === 'group' && chat?.aiEnabled && (
                                <span
                                    title="Gossip AI enabled in this group"
                                    className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-full bg-primary/12 text-primary text-[10px] font-semibold shrink-0"
                                >
                                    <Bot className="w-3 h-3" />
                                    AI enabled
                                </span>
                            )}
                        </h3>
                        <p
                            className={cn(
                                "text-[11px] md:text-[12px] leading-tight truncate transition-colors max-w-[140px] xs:max-w-[180px] md:max-w-none",
                                presence?.state === "online" ? "text-primary font-semibold" : "text-text-2"
                            )}
                        >
                            {getStatusText()}
                        </p>
                    </div>
                </div>

                <div className="flex items-center gap-0.5 md:gap-1.5 text-text-2 shrink-0">
                    {!isGemini && (
                        <>
                            <Button
                                variant="ghost"
                                size="icon"
                                title="Video Call"
                                aria-label="Video Call"
                                data-testid="video-call-btn"
                                className="rounded-xl hover:text-text-1 w-9 h-9 md:w-10 md:h-10 disabled:opacity-30"
                                onClick={() => startVideoCall?.(otherUser, "video", chat.id)}
                                disabled={!canMessage}
                            >
                                <Video className="w-[18px] h-[18px]" />
                            </Button>
                            <Button
                                variant="ghost"
                                size="icon"
                                title="Voice Call"
                                aria-label="Voice Call"
                                data-testid="voice-call-btn"
                                className="rounded-xl hover:text-text-1 w-9 h-9 md:w-10 md:h-10 disabled:opacity-30"
                                onClick={() => startVoiceCall?.(otherUser, chat.id)}
                                disabled={!canMessage}
                            >
                                <Phone className="w-[17px] h-[17px]" />
                            </Button>
                        </>
                    )}

                    <div className="h-5 w-px bg-border/50 mx-1 hidden md:block" />

                    <Button
                        variant="ghost"
                        size="icon"
                        aria-label="Search messages"
                        title="Search messages (Ctrl+F)"
                        className={cn(
                            "rounded-xl transition-colors w-9 h-9 md:w-10 md:h-10 hidden md:inline-flex",
                            showSearch ? "text-primary bg-primary/10" : "hover:text-text-1"
                        )}
                        onClick={onToggleSearch}
                    >
                        <Search className="w-[17px] h-[17px]" />
                    </Button>

                    <div className="relative">
                        <Button
                            variant="ghost"
                            size="icon"
                            aria-label="Chat options"
                            className={cn(
                                "rounded-xl transition-colors w-9 h-9 md:w-10 md:h-10",
                                showHeaderMenu ? "bg-surface-elevated text-text-1" : "hover:text-text-1"
                            )}
                            onClick={() => setShowHeaderMenu(!showHeaderMenu)}
                        >
                            <MoreVertical className="w-[18px] h-[18px]" />
                        </Button>

                        {showHeaderMenu && (
                            <>
                                <div className="fixed inset-0 z-30" onClick={() => setShowHeaderMenu(false)} />
                                <div className="absolute top-12 right-0 w-56 liquid-card p-1.5 z-50 animate-in fade-in zoom-in-95 origin-top-right">
                                    <button
                                        type="button"
                                        className="w-full flex items-center gap-2.5 text-left px-3 py-2.5 rounded-xl text-[13.5px] text-text-1 hover:bg-surface-elevated font-medium"
                                        onClick={() => {
                                            onShowInfo();
                                            setShowHeaderMenu(false);
                                        }}
                                    >
                                        <Info className="w-4 h-4 text-text-2" /> Contact info
                                    </button>
                                    <button
                                        type="button"
                                        className="w-full flex items-center gap-2.5 text-left px-3 py-2.5 rounded-xl text-[13.5px] text-text-1 hover:bg-surface-elevated font-medium md:hidden"
                                        onClick={() => {
                                            onToggleSearch();
                                            setShowHeaderMenu(false);
                                        }}
                                    >
                                        <Search className="w-4 h-4 text-text-2" /> Search messages
                                    </button>
                                    <button
                                        type="button"
                                        className="w-full flex items-center gap-2.5 text-left px-3 py-2.5 rounded-xl text-[13.5px] text-text-1 hover:bg-surface-elevated font-medium"
                                        onClick={() => {
                                            setShowHeaderMenu(false);
                                            onBack?.();
                                        }}
                                    >
                                        <X className="w-4 h-4 text-text-2" /> Close chat
                                    </button>
                                    {onTogglePin && (
                                        <button
                                            type="button"
                                            className="w-full flex items-center gap-2.5 text-left px-3 py-2.5 rounded-xl text-[13.5px] text-text-1 hover:bg-surface-elevated font-medium"
                                            onClick={() => {
                                                setShowHeaderMenu(false);
                                                onTogglePin();
                                            }}
                                        >
                                            <Pin className="w-4 h-4 text-text-2" /> {chat?.isPinned ? "Unpin chat" : "Pin chat"}
                                        </button>
                                    )}
                                    {onHideChat && (
                                        <button
                                            type="button"
                                            className="w-full flex items-center gap-2.5 text-left px-3 py-2.5 rounded-xl text-[13.5px] text-text-1 hover:bg-surface-elevated font-medium"
                                            onClick={() => {
                                                setShowHeaderMenu(false);
                                                onHideChat();
                                            }}
                                        >
                                            <Archive className="w-4 h-4 text-text-2" /> {chat?.isArchived ? "Unarchive chat" : "Archive chat"}
                                        </button>
                                    )}
                                    <button
                                        type="button"
                                        className="w-full flex items-center gap-2.5 text-left px-3 py-2.5 rounded-xl text-[13.5px] text-amber-600 dark:text-amber-400 hover:bg-amber-500/10 font-medium"
                                        onClick={() => {
                                            setShowHeaderMenu(false);
                                            setShowReportDialog(true);
                                        }}
                                    >
                                        <Flag className="w-4 h-4" /> Report conversation
                                    </button>
                                    <div className="h-px bg-border/50 my-1 mx-2" />
                                    <button
                                        type="button"
                                        className="w-full flex items-center gap-2.5 text-left px-3 py-2.5 rounded-xl text-[13.5px] text-rose-500 hover:bg-rose-500/10 font-medium"
                                        onClick={() => {
                                            setShowHeaderMenu(false);
                                            setShowClearConfirm(true);
                                        }}
                                    >
                                        <Trash2 className="w-4 h-4" /> Clear chat history
                                    </button>
                                </div>
                            </>
                        )}
                    </div>
                </div>
            </div>

            <Dialog
                open={showReportDialog}
                onClose={() => setShowReportDialog(false)}
                title="Report Conversation"
                description="Tell our moderation team why you are reporting this conversation."
                maxWidthClass="max-w-md"
            >
                <form onSubmit={handleSubmitReport} className="p-5 space-y-4">
                    <textarea
                        rows={4}
                        value={reportReason}
                        onChange={(e) => setReportReason(e.target.value)}
                        placeholder="Describe the issue (spam, harassment, inappropriate content)..."
                        className="w-full rounded-2xl border border-border/60 bg-surface-elevated/70 p-3 text-sm text-text-1 focus:outline-none focus:ring-2 focus:ring-primary/40 resize-none"
                        required
                    />
                    <div className="flex justify-end gap-2">
                        <Button type="button" variant="ghost" onClick={() => setShowReportDialog(false)}>
                            Cancel
                        </Button>
                        <Button type="submit" disabled={!reportReason.trim() || submittingReport} variant="destructive">
                            {submittingReport ? "Submitting..." : "Submit Report"}
                        </Button>
                    </div>
                </form>
            </Dialog>

            <ConfirmModal
                isOpen={showClearConfirm}
                title="Clear Chat History"
                description="This clears all messages in this conversation for your account. Other participants keep their copies."
                confirmText="Clear Chat"
                variant="danger"
                onCancel={() => setShowClearConfirm(false)}
                onConfirm={() => {
                    setShowClearConfirm(false);
                    onDeleteChat?.();
                }}
            />
        </>
    );
}

export const MemoizedChatHeader = React.memo(ChatHeader);
export default MemoizedChatHeader;

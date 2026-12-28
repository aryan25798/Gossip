import React, { useEffect, useRef, useState, useCallback, useMemo, forwardRef, useImperativeHandle } from "react";
import { Virtuoso } from "react-virtuoso";
import { ChevronDown, MessageCircle } from "lucide-react";
import { format, isToday, isYesterday } from "date-fns";
import Message from "../Message";
import { MessageSkeleton } from "../ui/Skeleton";

function formatDateBadge(ts) {
    if (!ts) return "";
    const d = ts.toDate ? ts.toDate() : new Date(ts);
    if (isNaN(d.getTime())) return "";
    if (isToday(d)) return "Today";
    if (isYesterday(d)) return "Yesterday";
    return format(d, "MMM d, yyyy");
}

const EmptyFooter = () => <div className="h-4 w-full invisible" />;

export const MessageList = forwardRef(function MessageList(
    {
        messages,
        chat,
        currentUser,
        handleDelete,
        handleEdit,
        handleForward,
        handleReact,
        handlePin,
        handleToggleStar,
        handleRetry,
        handleDiscardFailed,
        setReplyTo,
        inputRef,
        loading,
        onMediaClick,
        onCancelUpload,
        handleLoadMore,
        loadingHistory,
        hasMoreMessages,
        firstUnreadMessageId,
        searchQuery,
        highlightedMessageId,
        selectedIds,
        onToggleSelect,
        selectionMode,
    },
    ref
) {
    const virtuosoRef = useRef(null);
    const didInitialScrollRef = useRef(false);
    const prevChatIdRef = useRef(chat?.id);
    const [isAtBottom, setIsAtBottom] = useState(true);
    const [newWhileScrolled, setNewWhileScrolled] = useState(0);
    const prevLengthRef = useRef(messages.length);

    // Reset initial scroll state on chat switch
    useEffect(() => {
        if (prevChatIdRef.current !== chat?.id) {
            prevChatIdRef.current = chat?.id;
            didInitialScrollRef.current = false;
            prevLengthRef.current = 0;
            queueMicrotask(() => {
                setIsAtBottom(true);
                setNewWhileScrolled(0);
            });
        }
    }, [chat?.id]);

    useEffect(() => {
        if (!didInitialScrollRef.current && messages.length > 0 && virtuosoRef.current) {
            virtuosoRef.current.scrollToIndex({ index: messages.length - 1, align: "end" });
            didInitialScrollRef.current = true;
            prevLengthRef.current = messages.length;
            return;
        }
        if (messages.length > prevLengthRef.current && !isAtBottom) {
            setNewWhileScrolled((n) => n + (messages.length - prevLengthRef.current));
        }
        prevLengthRef.current = messages.length;
    }, [messages.length, isAtBottom]);

    const scrollToBottom = useCallback(() => {
        if (virtuosoRef.current && messages.length > 0) {
            virtuosoRef.current.scrollToIndex({ index: messages.length - 1, align: "end", behavior: "smooth" });
            setNewWhileScrolled(0);
        }
    }, [messages.length]);

    const scrollToMessage = useCallback(
        (messageId) => {
            if (!messageId || !virtuosoRef.current) return false;
            const idx = messages.findIndex((m) => m.id === messageId);
            if (idx === -1) return false;
            virtuosoRef.current.scrollToIndex({ index: idx, align: "center", behavior: "smooth" });
            return true;
        },
        [messages]
    );

    useImperativeHandle(ref, () => ({ scrollToBottom, scrollToMessage }), [scrollToBottom, scrollToMessage]);

    const onReplyStable = useCallback(
        (m) => {
            setReplyTo?.(m);
            inputRef?.current?.focus();
        },
        [setReplyTo, inputRef]
    );

    const contextValue = useMemo(
        () => ({
            chat,
            currentUserId: currentUser?.uid || currentUser?.id,
            handleDelete,
            handleEdit,
            handleForward,
            handleReact,
            handlePin,
            handleToggleStar,
            handleRetry,
            handleDiscardFailed,
            onReply: onReplyStable,
            onMediaClick,
            onCancelUpload,
            firstUnreadMessageId,
            searchQuery,
            highlightedMessageId,
            selectedIds,
            onToggleSelect,
            selectionMode,
            scrollToMessage,
        }),
        [
            chat,
            currentUser?.uid,
            currentUser?.id,
            handleDelete,
            handleEdit,
            handleForward,
            handleReact,
            handlePin,
            handleToggleStar,
            handleRetry,
            handleDiscardFailed,
            onReplyStable,
            onMediaClick,
            onCancelUpload,
            firstUnreadMessageId,
            searchQuery,
            highlightedMessageId,
            selectedIds,
            onToggleSelect,
            selectionMode,
            scrollToMessage,
        ]
    );

    const itemContent = useCallback((index, msg, ctx) => {
        if (!msg) return null;
        const isUnreadMarker = Boolean(ctx.firstUnreadMessageId && msg.id === ctx.firstUnreadMessageId);
        const isHighlighted = Boolean(ctx.highlightedMessageId && msg.id === ctx.highlightedMessageId);
        const isSelected = Boolean(ctx.selectedIds && ctx.selectedIds.has(msg.id));

        return (
            <div className="px-3 md:px-[6%] lg:px-[10%] py-0.5">
                {msg.showDateSeparator && (
                    <div className="flex justify-center my-3 select-none">
                        <span className="px-3 py-1 rounded-full text-[11px] font-semibold bg-surface-elevated/90 border border-border/50 text-text-2 shadow-sm">
                            {formatDateBadge(msg.timestamp)}
                        </span>
                    </div>
                )}
                {isUnreadMarker && (
                    <div className="flex items-center gap-3 my-3 select-none">
                        <div className="flex-1 h-px bg-primary/40" />
                        <span className="px-3 py-0.5 rounded-full text-[11px] font-bold bg-primary/15 text-primary border border-primary/30">
                            Unread Messages
                        </span>
                        <div className="flex-1 h-px bg-primary/40" />
                    </div>
                )}
                <div
                    className={
                        isHighlighted
                            ? "rounded-2xl ring-2 ring-primary/60 bg-primary/10 transition-colors duration-500 px-1"
                            : isSelected
                            ? "rounded-2xl bg-primary/12 px-1 transition-colors"
                            : ""
                    }
                >
                    <Message
                        message={msg}
                        chat={ctx.chat}
                        isOwn={msg.senderId === ctx.currentUserId}
                        showTail={msg.showTail}
                        onDelete={ctx.handleDelete}
                        onEdit={ctx.handleEdit}
                        onForward={ctx.handleForward}
                        onReact={ctx.handleReact}
                        onPin={ctx.handlePin}
                        onToggleStar={ctx.handleToggleStar}
                        onRetry={ctx.handleRetry}
                        onDiscardFailed={ctx.handleDiscardFailed}
                        onReply={ctx.onReply}
                        onMediaClick={ctx.onMediaClick}
                        onCancelUpload={ctx.onCancelUpload}
                        onJumpToMessage={ctx.scrollToMessage}
                        searchQuery={ctx.searchQuery}
                        selectionMode={ctx.selectionMode}
                        isSelected={isSelected}
                        onToggleSelect={ctx.onToggleSelect}
                    />
                </div>
            </div>
        );
    }, []);

    const virtuosoComponents = useMemo(
        () => ({
            Footer: EmptyFooter,
            Header: () =>
                loadingHistory ? (
                    <div className="py-2.5 flex justify-center items-center gap-2 text-xs text-text-2 bg-surface/30">
                        <div className="w-4 h-4 border-2 border-primary border-t-transparent rounded-full animate-spin" />
                        <span>Loading older messages...</span>
                    </div>
                ) : (
                    <div className="h-2 w-full invisible" />
                ),
        }),
        [loadingHistory]
    );

    if (loading) {
        return (
            <div className="flex-1 relative w-full overflow-hidden bg-transparent">
                <div className="absolute inset-0 overflow-y-auto custom-scrollbar">
                    <MessageSkeleton />
                </div>
            </div>
        );
    }

    return (
        <div className="flex-1 w-full h-full relative bg-transparent overflow-hidden min-h-0">
            {messages.length === 0 ? (
                <div className="flex flex-col items-center justify-center h-full text-text-2 gap-3 p-6 text-center">
                    <div className="w-14 h-14 rounded-3xl bg-primary/10 text-primary flex items-center justify-center">
                        <MessageCircle className="w-6 h-6" />
                    </div>
                    <div>
                        <p className="text-sm font-semibold text-text-1">No messages yet</p>
                        <p className="text-xs text-text-2 mt-0.5">Send a message to start the conversation.</p>
                    </div>
                </div>
            ) : (
                <Virtuoso
                    ref={virtuosoRef}
                    style={{ height: "100%", width: "100%" }}
                    data={messages}
                    computeItemKey={(index, msg) => msg?.id || msg?.clientMessageId || `msg-${index}`}
                    context={contextValue}
                    itemContent={itemContent}
                    initialTopMostItemIndex={messages.length > 0 ? messages.length - 1 : 0}
                    followOutput={(atBottom) => (atBottom ? "auto" : false)}
                    atBottomStateChange={(atBottom) => {
                        setIsAtBottom(atBottom);
                        if (atBottom) setNewWhileScrolled(0);
                    }}
                    alignToBottom={true}
                    defaultItemHeight={72}
                    increaseViewportBy={{ top: 800, bottom: 800 }}
                    atBottomThreshold={160}
                    startReached={hasMoreMessages && !loadingHistory && !searchQuery && handleLoadMore ? handleLoadMore : undefined}
                    components={virtuosoComponents}
                />
            )}

            {/* Floating Scroll to Bottom button */}
            {!isAtBottom && messages.length > 0 && (
                <button
                    type="button"
                    onClick={scrollToBottom}
                    aria-label="Scroll to latest message"
                    className="absolute bottom-4 right-4 z-30 h-10 w-10 rounded-full glass border border-border/60 shadow-liquid flex items-center justify-center text-text-1 hover:scale-105 active:scale-95 transition-all"
                >
                    <ChevronDown className="w-5 h-5" />
                    {newWhileScrolled > 0 && (
                        <span className="absolute -top-1.5 -right-1.5 min-w-[18px] h-[18px] px-1 rounded-full gossip-brand-gradient text-white text-[10px] font-bold flex items-center justify-center shadow">
                            {newWhileScrolled > 99 ? "99+" : newWhileScrolled}
                        </span>
                    )}
                </button>
            )}
        </div>
    );
});

export const MemoizedMessageList = React.memo(MessageList);
export default MemoizedMessageList;

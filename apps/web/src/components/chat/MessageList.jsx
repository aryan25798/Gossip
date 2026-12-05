import React, { useEffect, useRef } from "react";
import { Virtuoso } from "react-virtuoso";
import Message from "../Message";
import { MessageSkeleton } from "../ui/Skeleton";

export function MessageList({
    messages,
    chat,
    currentUser,
    handleDelete,
    handleEdit,
    handleForward,
    handleReact,
    setReplyTo,
    inputRef,
    messagesEndRef: _messagesEndRef,
    loading,
    onMediaClick,
    rtdbStatus,
    onCancelUpload,
    handleLoadMore,
    loadingHistory,
    hasMoreMessages
}) {
    const virtuosoRef = useRef(null);
    const didInitialScrollRef = useRef(false);

    // Virtuoso handles 'followOutput' automatically when data length changes.
    // We only need a manual scroll for initial jump if alignToBottom isn't perfect.
    useEffect(() => {
        if (!didInitialScrollRef.current && messages.length > 0 && virtuosoRef.current) {
            virtuosoRef.current.scrollToIndex({ index: messages.length - 1, align: "end" });
            didInitialScrollRef.current = true;
        }
    }, [messages.length]);

    // Stable context for Virtuoso to avoid regenerating itemContent
    const contextValue = React.useMemo(() => ({
        chat,
        currentUser,
        handleDelete,
        handleEdit,
        handleForward,
        handleReact,
        setReplyTo,
        inputRef,
        onMediaClick,
        rtdbStatus,
        onCancelUpload
    }), [chat, currentUser, handleDelete, handleEdit, handleForward, handleReact, setReplyTo, inputRef, onMediaClick, rtdbStatus, onCancelUpload]);

    const itemContent = React.useCallback((index, msg, ctx) => {
        if (!msg) return null;

        return (
            <div className="px-4 md:px-[8%] lg:px-[12%] py-0.5">
                <Message
                    message={msg}
                    chat={ctx.chat}
                    isOwn={msg.senderId === (ctx.currentUser?.uid || ctx.currentUser?.id)}
                    showTail={msg.showTail}
                    onDelete={ctx.handleDelete}
                    onEdit={ctx.handleEdit}
                    onForward={ctx.handleForward}
                    onReact={ctx.handleReact}
                    onReply={(m) => {
                        ctx.setReplyTo(m);
                        ctx.inputRef.current?.focus();
                    }}
                    onMediaClick={ctx.onMediaClick}
                    showBlueTicks={true}
                    currentStatus={ctx.rtdbStatus?.[msg.id]}
                    onCancelUpload={ctx.onCancelUpload}
                />
            </div>
        );
    }, []);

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
                <div className="flex items-center justify-center h-full text-zinc-500">
                    No messages yet. Say hi!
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
                    followOutput={(isAtBottom) => isAtBottom ? "auto" : false}
                    alignToBottom={true}
                    defaultItemHeight={72}
                    increaseViewportBy={200}
                    atBottomThreshold={200}
                    overscan={{ main: 200, reverse: 200 }}
                    startReached={hasMoreMessages && !loadingHistory && handleLoadMore ? handleLoadMore : undefined}
                    components={{
                        Footer: () => <div className="h-4 w-full invisible" />,
                        Header: () => loadingHistory ? (
                            <div className="py-2.5 flex justify-center items-center gap-2 text-xs text-text-2 bg-surface/30">
                                <div className="w-4 h-4 border-2 border-primary border-t-transparent rounded-full animate-spin" />
                                <span>Loading older messages...</span>
                            </div>
                        ) : <div className="h-2 w-full invisible" />
                    }}
                />
            )}
        </div>
    );
}

export const MemoizedMessageList = React.memo(MessageList);
export default MemoizedMessageList;

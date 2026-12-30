import React, { memo } from "react";
import { Avatar } from "./ui/Avatar";
import { cn } from "../lib/utils";
import { format, isToday, isYesterday, differenceInDays } from "date-fns";
import { Link, useParams } from "react-router-dom";
import { motion } from "framer-motion";
import { BellOff, Ban, Pin } from "lucide-react";

function formatChatTime(date) {
    if (!date) return "";
    if (isToday(date)) return format(date, "HH:mm");
    if (isYesterday(date)) return "Yesterday";
    if (differenceInDays(new Date(), date) < 7) return format(date, "EEE");
    return format(date, "dd/MM/yy");
}

const ChatListItem = memo(({ chat, currentUserId, isActive: isActiveProp }) => {
    const params = useParams();
    const isActive = typeof isActiveProp === "boolean" ? isActiveProp : params.id === chat.id;

    const otherUserId = chat.participants?.find((uid) => uid !== currentUserId);
    const userInfo =
        chat.participantInfo?.[otherUserId] ||
        chat.participantDetails?.find((u) => (u.id || u.uid) === otherUserId);

    const resolvedChatName =
        chat.name && chat.name !== "Direct Chat" && chat.name !== "User"
            ? chat.name
            : chat.displayName || null;
    const resolvedUserName =
        userInfo?.displayName && userInfo.displayName !== "User"
            ? userInfo.displayName
            : userInfo?.display_name || null;

    const isMuted = typeof chat.isMuted === "boolean" ? chat.isMuted : Boolean(chat.mutedBy?.[currentUserId]);
    const isPinned = Boolean(chat.isPinned);
    const unreadCount =
        typeof chat.unreadCount === "number" ? chat.unreadCount : chat.unreadCount?.[currentUserId] ?? 0;

    const displayInfo = {
        name:
            chat.type === "group"
                ? chat.groupName || chat.title || chat.name || "Group"
                : resolvedUserName || resolvedChatName || "User",
        photo:
            chat.type === "group"
                ? chat.photoURL || chat.groupImage
                : userInfo?.photoURL || userInfo?.avatar_url || chat.photoURL || chat.avatar_url,
        id: chat.id,
    };

    const lastMessageDate = React.useMemo(() => {
        const t = chat.lastMessageTimestamp;
        if (!t) return null;
        if (t instanceof Date) return t;
        if (typeof t === "string") {
            const d = new Date(t);
            return isNaN(d.getTime()) ? null : d;
        }
        if (typeof t === "number") return new Date(t);
        if (typeof t.toDate === "function") return t.toDate();
        if (t.seconds) return new Date(t.seconds * 1000);
        return null;
    }, [chat.lastMessageTimestamp]);

    const draftText = React.useMemo(() => {
        if (isActive || !chat.id) return "";
        try {
            return localStorage.getItem(`gossip_draft_${chat.id}`) || "";
        } catch {
            return "";
        }
    }, [chat.id, isActive]);

    return (
        <motion.div initial={false} className="px-2 py-0.5">
            <Link
                to={`/c/${chat.id}`}
                className={cn(
                    "group flex items-center gap-3 px-3 py-2.5 rounded-2xl transition-colors duration-150 cursor-pointer relative min-h-[68px]",
                    isActive
                        ? "bg-primary/10 dark:bg-primary/15 border border-primary/20"
                        : "hover:bg-surface-elevated/75 border border-transparent"
                )}
            >
                {isActive && (
                    <motion.div
                        layoutId="active-bar"
                        className="absolute left-1 top-3 bottom-3 w-[3px] rounded-full bg-primary"
                    />
                )}

                <Avatar src={displayInfo.photo} alt={displayInfo.name} size="lg" className="shrink-0" />

                <div className="flex-1 min-w-0">
                    <div className="flex justify-between items-baseline mb-0.5 gap-2">
                        <h3
                            className={cn(
                                "font-semibold text-[14.5px] truncate transition-colors",
                                isActive ? "text-primary" : "text-text-1"
                            )}
                        >
                            {displayInfo.name}
                        </h3>
                        <span
                            className={cn(
                                "text-[11px] whitespace-nowrap font-medium shrink-0",
                                unreadCount > 0 ? "text-primary font-semibold" : "text-text-2"
                            )}
                        >
                            {formatChatTime(lastMessageDate)}
                        </span>
                    </div>

                    <div className="flex justify-between items-center text-left gap-2">
                        <p className="text-[13px] text-text-2 truncate max-w-full flex items-center gap-1.5 font-normal">
                            {isMuted && <BellOff className="w-3.5 h-3.5 opacity-60 shrink-0" title="Muted" />}
                            {draftText ? (
                                <span className="truncate">
                                    <span className="font-medium text-primary">Draft: </span>
                                    <span className="opacity-85">{draftText}</span>
                                </span>
                            ) : chat.lastMessage?.isSoftDeleted ? (
                                <span className="truncate italic opacity-75 inline-flex items-center gap-1">
                                    <Ban className="w-3 h-3 shrink-0" /> This message was deleted
                                </span>
                            ) : (
                                <span className="truncate opacity-85">
                                    {chat.lastMessage && typeof chat.lastMessage === "object"
                                        ? chat.lastMessage.text
                                        : chat.lastMessage || "Start a conversation"}
                                </span>
                            )}
                        </p>

                        <div className="flex items-center gap-1.5 shrink-0">
                            {isPinned && <Pin className="w-3.5 h-3.5 text-text-2/60" title="Pinned chat" />}
                            {unreadCount > 0 && (
                                <span className="bg-primary text-primary-foreground min-w-[20px] h-5 rounded-full flex items-center justify-center text-[10px] font-bold px-1.5">
                                    {unreadCount > 99 ? "99+" : unreadCount}
                                </span>
                            )}
                        </div>
                    </div>
                </div>
            </Link>
        </motion.div>
    );
});

export default ChatListItem;

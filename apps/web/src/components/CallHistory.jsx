import React, { useState, useEffect } from "react";
import { keepPreviousData, useQuery, useQueryClient } from "@tanstack/react-query";
import { Phone, Video, ArrowDownLeft, ArrowUpRight, PhoneMissed } from "lucide-react";
import { supabase } from "../supabase";
import { useAuth } from "../contexts/AuthContext";
import { useCall } from "../contexts/CallContext";
import { callApi } from "../services/callApiService";
import { Avatar } from "./ui/Avatar";
import { Button } from "./ui/Button";
import { Pagination } from "./ui/Pagination";
import { format } from "date-fns";

export default function CallHistory() {
    const [page, setPage] = useState(1);
    const [pageSize, setPageSize] = useState(15);
    const [filter, setFilter] = useState("all");

    const { currentUser } = useAuth();
    const { startCall } = useCall();
    const queryClient = useQueryClient();
    const userId = currentUser?.uid || currentUser?.id;

    // Live refresh whenever a call row is inserted or updated
    useEffect(() => {
        if (!userId) return;
        const invalidate = () => {
            void queryClient.invalidateQueries({ queryKey: ["calls", userId] });
        };
        const ch = supabase
            .channel(`call_history_${userId}`)
            .on("postgres_changes", { event: "*", schema: "public", table: "calls", filter: `caller_id=eq.${userId}` }, invalidate)
            .on("postgres_changes", { event: "*", schema: "public", table: "calls", filter: `receiver_id=eq.${userId}` }, invalidate)
            .subscribe();
        return () => {
            supabase.removeChannel(ch);
        };
    }, [userId, queryClient]);

    const { data: callData, isLoading: loading } = useQuery({
        queryKey: ["calls", userId, page, pageSize, filter],
        enabled: Boolean(userId),
        placeholderData: keepPreviousData,
        queryFn: async () => {
            if (callApi.isConfigured) {
                try {
                    const res = await callApi.getCallHistory({ page, pageSize, filter });
                    const items = (res?.calls || []).map((c) => ({
                        id: c.id,
                        direction: c.callerId === userId ? "outgoing" : "incoming",
                        type: c.type || "voice",
                        callerId: c.callerId,
                        receiverId: c.receiverId,
                        callerName: c.callerName || "User",
                        receiverName: c.receiverName || "User",
                        callerPhoto: c.callerPhoto,
                        receiverPhoto: c.receiverPhoto,
                        status: String(c.status || "ended").toLowerCase(),
                        endReason: c.endReason || null,
                        duration: Number(c.duration || 0),
                        timestamp: c.createdAt,
                    }));
                    return { items, totalCount: Number(res?.totalCount || items.length) };
                } catch {
                    // Fallback cleanly to Supabase query
                }
            }

            const from = (page - 1) * pageSize;
            const to = from + pageSize - 1;
            let q = supabase
                .from("calls")
                .select("*", { count: "exact" })
                .or(`caller_id.eq.${userId},receiver_id.eq.${userId}`);

            if (filter === "missed") {
                q = q.in("status", ["missed", "rejected", "cancelled", "busy", "failed"]);
            }

            const { data, count, error } = await q.order("created_at", { ascending: false }).range(from, to);
            if (error) throw error;

            const items = (data || []).map((item) => ({
                id: item.id,
                direction: item.caller_id === userId ? "outgoing" : "incoming",
                type: item.type || "voice",
                callerId: item.caller_id,
                receiverId: item.receiver_id,
                callerName: item.caller_name || "User",
                receiverName: item.receiver_name || "User",
                callerPhoto: item.caller_photo,
                receiverPhoto: item.receiver_photo,
                status: String(item.status || "ended").toLowerCase(),
                endReason: item.end_reason || null,
                duration: Number(item.duration || 0),
                timestamp: item.created_at,
            }));

            return { items, totalCount: count || 0 };
        },
    });

    const history = callData?.items || [];
    const totalCount = callData?.totalCount || 0;

    const formatCallTime = (ts) => {
        if (!ts) return "";
        const date = new Date(ts);
        const now = new Date();
        if (date.toDateString() === now.toDateString()) {
            return format(date, "HH:mm");
        }
        return format(date, "MMM d, HH:mm");
    };

    const formatDuration = (seconds) => {
        if (!seconds) return "";
        const mins = Math.floor(seconds / 60);
        const secs = seconds % 60;
        if (mins > 0) return `${mins}m ${secs}s`;
        return `${secs}s`;
    };

    const handleCallAction = (item, type) => {
        const otherUser =
            item.direction === "outgoing"
                ? { uid: item.receiverId, id: item.receiverId, displayName: item.receiverName || "User", photoURL: item.receiverPhoto }
                : { uid: item.callerId, id: item.callerId, displayName: item.callerName || "User", photoURL: item.callerPhoto };

        startCall(otherUser, type);
    };

    if (loading && !callData) {
        return (
            <div className="flex-1 p-6 space-y-3">
                {[1, 2, 3, 4, 5].map((i) => (
                    <div key={i} className="h-16 bg-surface-elevated/60 rounded-xl animate-pulse" />
                ))}
            </div>
        );
    }

    return (
        <div className="flex-1 flex flex-col h-full overflow-hidden">
            {/* Filter Pills */}
            <div className="px-4 pt-3 pb-2 flex items-center gap-2 shrink-0">
                {["all", "missed"].map((tab) => (
                    <button
                        key={tab}
                        type="button"
                        onClick={() => {
                            setFilter(tab);
                            setPage(1);
                        }}
                        className={`px-3.5 py-1.5 rounded-full text-xs font-semibold capitalize transition-colors ${
                            filter === tab
                                ? "bg-primary text-white shadow-sm"
                                : "bg-surface-elevated text-text-2 hover:text-text-1"
                        }`}
                    >
                        {tab === "all" ? "All Calls" : "Missed"}
                    </button>
                ))}
            </div>

            {history.length === 0 ? (
                <div className="flex-1 flex flex-col items-center justify-center p-8 text-center text-text-2">
                    <div className="bg-surface-elevated p-4 rounded-2xl mb-4">
                        {filter === "missed" ? <PhoneMissed className="w-8 h-8 opacity-50" /> : <Phone className="w-8 h-8 opacity-50" />}
                    </div>
                    <p className="font-medium text-text-1">{filter === "missed" ? "No missed calls" : "No recent calls"}</p>
                    <p className="text-xs mt-1">{filter === "missed" ? "You're all caught up." : "Start a call from your contacts list."}</p>
                </div>
            ) : (
                <div className="flex-1 overflow-y-auto custom-scrollbar p-2">
                    <div className="max-w-3xl mx-auto w-full">
                        {history.map((item) => {
                            const isMissed = item.status === "missed" || (item.status === "ringing" && item.direction === "incoming");
                            const isRejected = item.status === "rejected";
                            const isCancelled = item.status === "cancelled";
                            const isBusy = item.status === "busy";
                            const isFailed = item.status === "failed";
                            const isAlert = isMissed || isRejected || isCancelled || isBusy || isFailed;
                            const isOutgoing = item.direction === "outgoing";
                            const otherName = isOutgoing ? item.receiverName : item.callerName;
                            const otherPhoto = isOutgoing ? item.receiverPhoto : item.callerPhoto;
                            const badgeLabel = isMissed
                                ? "Missed"
                                : isRejected
                                    ? "Declined"
                                    : isCancelled
                                        ? "Cancelled"
                                        : isBusy
                                            ? "Busy"
                                            : isFailed
                                                ? "Failed"
                                                : null;

                            return (
                                <div
                                    key={item.id}
                                    className="flex items-center gap-4 p-3 hover:bg-surface-elevated transition-all rounded-xl cursor-pointer group mb-1 border border-transparent hover:border-border/30 hover:shadow-sm"
                                >
                                    <Avatar src={otherPhoto} alt={otherName} size="md" />
                                    <div className="flex-1 min-w-0">
                                        <div className="flex items-center gap-2 flex-wrap">
                                            <h4 className={`font-semibold text-sm truncate ${isAlert ? "text-rose-500" : "text-text-1"}`}>
                                                {otherName}
                                            </h4>
                                            {badgeLabel && (
                                                <span className="text-[10px] px-1.5 py-0.5 rounded bg-rose-500/10 text-rose-500 font-bold uppercase tracking-wider">
                                                    {badgeLabel}
                                                </span>
                                            )}
                                            <span className="text-[10px] px-1.5 py-0.5 rounded bg-surface-elevated text-text-2 font-medium capitalize">
                                                {item.type === "video" ? "Video" : "Voice"}
                                            </span>
                                        </div>
                                        <div className="flex items-center gap-2 text-xs text-text-2 mt-0.5">
                                            {isOutgoing ? (
                                                <ArrowUpRight className={isAlert ? "text-rose-500 shrink-0" : "text-emerald-500 shrink-0"} size={13} />
                                            ) : (
                                                <ArrowDownLeft className={isAlert ? "text-rose-500 shrink-0" : "text-emerald-500 shrink-0"} size={13} />
                                            )}
                                            <span>{isOutgoing ? "Outgoing" : "Incoming"}</span>
                                            <span>•</span>
                                            <span>{formatCallTime(item.timestamp)}</span>
                                            {item.duration > 0 && (
                                                <>
                                                    <span>•</span>
                                                    <span>{formatDuration(item.duration)}</span>
                                                </>
                                            )}
                                        </div>
                                    </div>
                                    <div className="flex items-center gap-1 opacity-100 md:opacity-80 md:group-hover:opacity-100 transition-opacity">
                                        <Button
                                            size="icon"
                                            variant="ghost"
                                            className="h-9 w-9 text-text-2 hover:text-emerald-500 hover:bg-emerald-500/10"
                                            onClick={(e) => {
                                                e.stopPropagation();
                                                handleCallAction(item, "voice");
                                            }}
                                            title="Audio Call"
                                            aria-label={`Audio call ${otherName}`}
                                        >
                                            <Phone size={15} />
                                        </Button>
                                        <Button
                                            size="icon"
                                            variant="ghost"
                                            className="h-9 w-9 text-text-2 hover:text-indigo-500 hover:bg-indigo-500/10"
                                            onClick={(e) => {
                                                e.stopPropagation();
                                                handleCallAction(item, "video");
                                            }}
                                            title="Video Call"
                                            aria-label={`Video call ${otherName}`}
                                        >
                                            <Video size={16} />
                                        </Button>
                                    </div>
                                </div>
                            );
                        })}
                    </div>
                </div>
            )}

            {totalCount > pageSize && (
                <Pagination
                    page={page}
                    pageSize={pageSize}
                    totalCount={totalCount}
                    onPageChange={setPage}
                    onPageSizeChange={setPageSize}
                    loading={loading}
                />
            )}
        </div>
    );
}

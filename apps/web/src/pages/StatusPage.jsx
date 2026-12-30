import React, { useState } from "react";
import { Link } from "react-router-dom";
import { ArrowLeft as IoArrowBack, Plus as IoAdd, Camera as IoCamera, Pencil as IoPencil, ChevronDown as IoChevronDown, ChevronUp as IoChevronUp } from "lucide-react";
import { useStatus } from "../contexts/StatusContext";
import { Avatar } from "../components/ui/Avatar";
import StatusViewer from "../components/status/StatusViewer";
import StatusCreator from "../components/status/StatusCreator";
import { formatDistanceToNow } from "date-fns";

// Safe timestamp extractor — handles Firestore Timestamps, Dates, ISO strings, and raw numbers
const safeDate = (ts) => {
    if (!ts) return new Date();
    if (typeof ts.toDate === 'function') return ts.toDate();
    if (ts instanceof Date) return ts;
    if (typeof ts === 'number' || typeof ts === 'string') return new Date(ts);
    return new Date();
};

const StatusPage = () => {
    const { statuses, myStatus, viewedIds, loading, refreshStatuses } = useStatus();
    const [viewingGroup, setViewingGroup] = useState(null);
    const [showCreator, setShowCreator] = useState(false);
    const [creatorMode, setCreatorMode] = useState('text');
    const [showMuted, setShowMuted] = useState(false);
    const [showViewed, setShowViewed] = useState(true);

    const openCreator = (mode = 'text') => {
        setCreatorMode(mode);
        setShowCreator(true);
    };

    // Filter Logic — guarded against undefined IDs
    const recentUpdates = statuses.filter(group => {
        if (!group?.statuses?.length) return false;
        return group.statuses.some(s => s?.id && !viewedIds.has(s.id));
    });

    const viewedUpdates = statuses.filter(group => {
        if (!group?.statuses?.length) return false;
        return group.statuses.every(s => s?.id && viewedIds.has(s.id));
    });

    return (
        <div className="flex flex-col h-full bg-surface/50 relative max-w-full overflow-hidden">
            {/* Header */}
            <div className="flex items-center justify-between px-4 md:px-6 py-3.5 glass border-b border-border/40 shrink-0 z-20">
                <div className="flex items-center gap-3">
                    <Link to="/" className="md:hidden text-text-1 hover:bg-surface-elevated p-2 rounded-xl transition-colors" aria-label="Back to chats">
                        <IoArrowBack className="w-5 h-5" />
                    </Link>
                    <div>
                        <h1 className="text-lg md:text-xl font-bold text-text-1 leading-tight">Status</h1>
                        <p className="text-xs text-text-2">Friends-only 24h updates</p>
                    </div>
                </div>
                <button
                    type="button"
                    onClick={() => openCreator('text')}
                    className="hidden sm:inline-flex items-center gap-1.5 px-3.5 py-2 rounded-2xl gossip-brand-gradient text-white text-xs font-semibold shadow-liquid hover:brightness-110 transition-all"
                >
                    <IoAdd className="w-4 h-4" /> New Status
                </button>
            </div>

            <div className="flex-1 overflow-y-auto custom-scrollbar pb-24 max-w-4xl w-full mx-auto px-2 sm:px-4 pt-3 space-y-3">
                {/* My Status */}
                <div className="liquid-card p-3.5 md:p-4 flex items-center gap-4 cursor-pointer hover:border-primary/30 transition-all" onClick={() => myStatus ? setViewingGroup(myStatus) : openCreator('text')}>
                    <div className="relative">
                        <Avatar src={myStatus?.user?.photoURL} size="lg" className={myStatus ? "ring-2 ring-primary ring-offset-2 ring-offset-surface" : ""} />
                        {!myStatus && (
                            <div className="absolute -bottom-0.5 -right-0.5 gossip-brand-gradient text-white rounded-full p-1 border-2 border-surface shadow-sm">
                                <IoAdd className="w-3 h-3" />
                            </div>
                        )}
                    </div>
                    <div className="flex-1 min-w-0">
                        <h3 className="font-semibold text-text-1">My Status</h3>
                        <p className="text-xs md:text-sm text-text-2 truncate">
                            {myStatus
                                ? `${myStatus.statuses.length} ${myStatus.statuses.length === 1 ? 'update' : 'updates'} · ${formatDistanceToNow(safeDate(myStatus.statuses[myStatus.statuses.length - 1]?.timestamp))} ago`
                                : "Tap to add status update"}
                        </p>
                    </div>
                    {myStatus && (
                        <button
                            type="button"
                            onClick={(e) => {
                                e.stopPropagation();
                                setShowCreator(true);
                            }}
                            title="Add status update"
                            className="p-2.5 rounded-xl bg-primary/10 hover:bg-primary/20 text-primary transition-colors"
                        >
                            <IoAdd className="w-5 h-5" />
                        </button>
                    )}
                </div>

                <div className="px-2 pt-2 text-[11px] font-bold text-text-2 uppercase tracking-wider">
                    Recent updates
                </div>

                {/* Recent Updates */}
                {loading && statuses.length === 0 ? (
                    <div className="liquid-card p-4 space-y-3">
                        {[1, 2, 3].map((i) => (
                            <div key={i} className="flex items-center gap-3 animate-pulse">
                                <div className="w-12 h-12 rounded-full bg-surface-elevated" />
                                <div className="flex-1 space-y-2">
                                    <div className="h-3.5 w-32 bg-surface-elevated rounded" />
                                    <div className="h-3 w-20 bg-surface-elevated rounded" />
                                </div>
                            </div>
                        ))}
                    </div>
                ) : recentUpdates.length === 0 ? (
                    <div className="liquid-card p-6 text-center text-text-2 text-sm italic">
                        No new updates
                    </div>
                ) : (
                    <div className="liquid-card divide-y divide-border/30 overflow-hidden">
                        {recentUpdates.map((group) => (
                            <div
                                key={group.user.uid}
                                className="p-3.5 md:p-4 flex items-center gap-4 cursor-pointer hover:bg-surface-elevated/70 transition-colors"
                                onClick={() => setViewingGroup(group)}
                            >
                                <div className="relative">
                                    <Avatar src={group.user.photoURL} size="lg" className="ring-2 ring-primary ring-offset-2 ring-offset-surface" />
                                </div>
                                <div className="flex-1 min-w-0">
                                    <h3 className="font-semibold text-text-1 truncate">{group.user.displayName}</h3>
                                    <p className="text-xs md:text-sm text-text-2">
                                        {formatDistanceToNow(safeDate(group.statuses[group.statuses.length - 1]?.timestamp))}
                                    </p>
                                </div>
                            </div>
                        ))}
                    </div>
                )}

                {/* Viewed Updates (Accordion) */}
                {viewedUpdates.length > 0 && (
                    <div className="mt-2">
                        <div
                            className="flex items-center justify-between px-4 py-3 cursor-pointer hover:bg-muted/50 bg-muted/10"
                            onClick={() => setShowViewed(!showViewed)}
                        >
                            <span className="text-sm font-bold text-muted-foreground uppercase">Viewed updates</span>
                            {showViewed ? <IoChevronUp className="text-muted-foreground" /> : <IoChevronDown className="text-muted-foreground" />}
                        </div>

                        {showViewed && viewedUpdates.map((group) => (
                            <div
                                key={group.user.uid}
                                className="p-4 flex items-center gap-4 cursor-pointer hover:bg-muted transition-colors opacity-75"
                                onClick={() => setViewingGroup(group)}
                            >
                                <div className="relative">
                                    {/* Gray Ring for Viewed */}
                                    <Avatar src={group.user.photoURL} size="lg" className="border-2 border-border p-[2px]" />
                                </div>
                                <div className="flex-1">
                                    <h3 className="font-semibold text-foreground">{group.user.displayName}</h3>
                                    <p className="text-sm text-muted-foreground">
                                        {formatDistanceToNow(safeDate(group.statuses[group.statuses.length - 1]?.timestamp))}
                                    </p>
                                </div>
                            </div>
                        ))}
                    </div>
                )}

                {/* Muted Updates (Accordion) */}
                <div className="mt-4 border-t border-border/50">
                    <div
                        className="flex items-center justify-between px-4 py-3 cursor-pointer hover:bg-muted/50"
                        onClick={() => setShowMuted(!showMuted)}
                    >
                        <span className="text-sm font-bold text-muted-foreground uppercase">Muted updates</span>
                        {showMuted ? <IoChevronUp className="text-muted-foreground" /> : <IoChevronDown className="text-muted-foreground" />}
                    </div>
                    {showMuted && (
                        <div className="px-4 py-2 text-center text-sm text-muted-foreground">
                            No muted updates
                        </div>
                    )}
                </div>
            </div>

            {/* Floating Action Buttons */}
            <div className="fixed sm:absolute bottom-24 sm:bottom-6 right-5 sm:right-6 flex flex-col gap-3 z-30">
                <button className="glass text-text-1 p-3 rounded-2xl shadow-liquid hover:scale-105 active:scale-95 transition-all" onClick={() => openCreator('text')} aria-label="Text status">
                    <IoPencil className="w-5 h-5" />
                </button>
                <button className="gossip-brand-gradient text-white p-4 rounded-[20px] shadow-liquid-lg hover:brightness-110 active:scale-95 transition-all" onClick={() => openCreator('media')} aria-label="Media status">
                    <IoCamera className="w-6 h-6" />
                </button>
            </div>

            {/* Status Viewer Overlay */}
            {viewingGroup && (
                <StatusViewer
                    statusGroup={viewingGroup}
                    allStatuses={statuses} // Pass all statuses for navigation/sidebar
                    onClose={() => setViewingGroup(null)}
                />
            )}

            {/* Status Creator Modal */}
            {showCreator && (
                <StatusCreator
                    initialMode={creatorMode}
                    onClose={() => setShowCreator(false)}
                    onSuccess={async () => {
                        await refreshStatuses();
                        setShowCreator(false);
                    }}
                />
            )}
        </div>
    );
};

export default StatusPage;

import React, { useState, useEffect, useCallback, useRef, useMemo } from "react";
import { Link, useNavigate } from "react-router-dom";
import { MessageCircle } from "lucide-react";
import { ArrowLeft as IoArrowBack, Check as IoCheckmark, X as IoClose, UserPlus as IoPersonAdd, Users as IoPeopleOutline, Globe as IoPlanetOutline, Phone as BsTelephone, Video as BsCameraVideo, Search as BsSearch } from "lucide-react";
import { Avatar } from "../components/ui/Avatar";
import { Input } from "../components/ui/Input";
import { Button } from "../components/ui/Button";
import { useCall } from "../contexts/CallContext";
import { useFriend } from "../contexts/FriendContext";
import { useAuth } from "../contexts/AuthContext";
import { getPagedUsers, searchUsersPaged, getUsersByIds } from "../services/userService";
import { Virtuoso } from "react-virtuoso";
import { chatService } from "../services/chatService";

const ContactsPage = () => {
    const navigate = useNavigate();
    const { startCall } = useCall();
    const { currentUser } = useAuth();
    const currentUid = currentUser?.uid || currentUser?.id;
    const { sendRequest, cancelRequest, acceptRequest, rejectRequest, getFriendStatus, incomingRequests, friends } = useFriend();

    const [searchTerm, setSearchTerm] = useState("");
    const [searchResults, setSearchResults] = useState([]);
    const [searchLastDoc, setSearchLastDoc] = useState(null);
    const [searchHasMore, setSearchHasMore] = useState(false);
    const [loading, setLoading] = useState(false);
    const [view, setView] = useState('friends'); // 'friends', 'discover', or 'requests'

    // Pagination state for Discover
    const [globalUsers, setGlobalUsers] = useState([]);
    const [lastDoc, setLastDoc] = useState(null);
    const [hasMore, setHasMore] = useState(true);
    const [loadingMore, setLoadingMore] = useState(false);

    // Friend details fetch
    const [friendUsers, setFriendUsers] = useState([]);
    const friendCacheRef = useRef(new Map());

    useEffect(() => {
        const fetchFriendDetails = async () => {
            if (friends.length === 0) {
                setFriendUsers([]);
                return;
            }

            // 1. Immediately show cached friends (Zero-Wait)
            const initiallyResolved = friends.map(fid => friendCacheRef.current.get(fid)).filter(Boolean);
            setFriendUsers(initiallyResolved);

            const uncachedIds = friends.filter(fid => !friendCacheRef.current.has(fid));
            if (uncachedIds.length === 0) return;

            // 2. Parallelized Fetching (Ultra-Lightning)
            // Instead of waiting for one chunk to finish, we trigger all fetches simultaneously.
            const CHUNK_SIZE = 10;
            const chunks = [];
            for (let i = 0; i < uncachedIds.length; i += CHUNK_SIZE) {
                chunks.push(uncachedIds.slice(i, i + CHUNK_SIZE));
            }

            try {
                // Fetch ALL chunks in parallel
                const chunkResults = await Promise.all(
                    chunks.map(chunk => getUsersByIds(chunk))
                );

                // Update Cache
                chunkResults.flat().forEach(user => {
                    if (user && user.id) friendCacheRef.current.set(user.id, user);
                });

                // Final sync to UI
                setFriendUsers(friends.map(fid => friendCacheRef.current.get(fid)).filter(Boolean));
            } catch (e) {
                console.error("[Contacts] Parallel fetch failed:", e);
            }
        };
        fetchFriendDetails();
    }, [friends]);

    const loadInitialGlobalUsers = useCallback(async () => {
        if (!currentUid) return;
        setLoading(true);
        const { users, lastDoc: newLastDoc } = await getPagedUsers(null, 20, currentUid);
        setGlobalUsers(users);
        setLastDoc(newLastDoc);
        setHasMore(users.length === 20);
        setLoading(false);
    }, [currentUid]);

    // Initial load for Discover
    useEffect(() => {
        if (view === 'discover' && globalUsers.length === 0) {
            loadInitialGlobalUsers();
        }
    }, [view, globalUsers.length, loadInitialGlobalUsers]);

    const loadMoreGlobalUsers = async () => {
        if (loadingMore || !hasMore || !!searchTerm || !currentUid) return;
        setLoadingMore(true);
        const { users, lastDoc: newLastDoc } = await getPagedUsers(lastDoc, 20, currentUid);
        if (users.length > 0) {
            setGlobalUsers(prev => [...prev, ...users]);
            setLastDoc(newLastDoc);
            setHasMore(users.length === 20);
        } else {
            setHasMore(false);
        }
        setLoadingMore(false);
    };

    // Handle Search (Discover runs server search; Friends filters locally)
    useEffect(() => {
        if (view !== 'discover') {
            setSearchResults([]);
            setSearchLastDoc(null);
            setSearchHasMore(false);
            return;
        }
        const delayDebounce = setTimeout(async () => {
            if (searchTerm.trim().length > 0 && currentUid) {
                setLoading(true);
                try {
                    const { users, lastDoc: newLastDoc } = await searchUsersPaged(searchTerm, currentUid, null, 20);
                    setSearchResults(users);
                    setSearchLastDoc(newLastDoc);
                    setSearchHasMore(users.length === 20);
                } catch (error) {
                    console.error("Error searching:", error);
                } finally {
                    setLoading(false);
                }
            } else {
                setSearchResults([]);
                setSearchLastDoc(null);
                setSearchHasMore(false);
            }
        }, 300);
        return () => clearTimeout(delayDebounce);
    }, [searchTerm, currentUid, view]);

    const loadMoreSearchResults = async () => {
        if (loadingMore || !searchHasMore || !searchTerm || !currentUid) return;
        setLoadingMore(true);
        try {
            const { users, lastDoc: newLastDoc } = await searchUsersPaged(searchTerm, currentUid, searchLastDoc, 20);
            if (users.length > 0) {
                setSearchResults(prev => [...prev, ...users]);
                setSearchLastDoc(newLastDoc);
                setSearchHasMore(users.length === 20);
            } else {
                setSearchHasMore(false);
            }
        } catch (error) {
            console.error("Error loading more search results:", error);
        } finally {
            setLoadingMore(false);
        }
    };

    const handleCall = (e, contact, type) => {
        e.stopPropagation();
        e.preventDefault();
        startCall({
            uid: contact.id,
            displayName: contact.displayName || contact.name || "User",
            photoURL: contact.photoURL
        }, type);
    };



    const renderContactItem = (index, contact) => {
        if (!contact) return null;
        const status = getFriendStatus(contact.id);
        const isFriend = status === 'friend';
        const isSent = status === 'sent';
        const isReceived = status === 'received';

        const handleContactClick = async (e) => {
            if (!isFriend) {
                e.preventDefault();
                return;
            }
            e.preventDefault();
            const currentUid = currentUser?.uid || currentUser?.id;
            try {
                const directConvId = await chatService.createDirectChat(currentUid, contact.id);
                if (directConvId) {
                    navigate(`/c/${directConvId}`);
                    return;
                }
            } catch (err) {
                console.error("[ContactsPage] Error opening direct chat:", err);
            }
            navigate(`/c/${contact.id}`);
        };

        return (
            <div className="relative group border-b border-border/10 last:border-0 bg-surface hover:bg-surface-elevated transition-all duration-200">
                <div className="flex items-center gap-4 p-4">
                    <Link
                        to={`/c/${contact.id}`}
                        onClick={handleContactClick}
                        className={`flex items-center gap-4 flex-1 min-w-0 ${isFriend ? 'cursor-pointer' : 'cursor-default'}`}
                    >
                        <div className="relative">
                            <Avatar src={contact.photoURL} alt={contact.displayName} size="lg" className="border border-border/20 shadow-sm" />
                            {/* Online Status Indicator */}
                            {contact.isOnline && <span className="absolute bottom-0 right-0 w-3.5 h-3.5 bg-green-500 border-2 border-surface rounded-full shadow-sm"></span>}
                        </div>

                        <div className="flex-1 min-w-0 flex flex-col justify-center">
                            <div className="flex items-center gap-2">
                                <h3 className="font-bold text-text-1 truncate text-[16px] leading-snug">{contact.displayName || contact.name || "Unknown"}</h3>
                                {isFriend && <span className="bg-primary/10 text-primary text-[10px] px-1.5 py-0.5 rounded font-bold uppercase tracking-wider">Friend</span>}
                            </div>

                            {/* NEW: Show Email for better identification */}
                            {contact.email && (
                                <p className="text-xs text-text-2/70 truncate font-mono">{contact.email}</p>
                            )}

                            {/* NEW: Show About/Bio */}
                            <p className="text-sm text-text-2/80 truncate mt-0.5">
                                {contact.about || contact.bio || "Hey there! I am using Gossip."}
                            </p>
                        </div>
                    </Link>

                    <div className="flex items-center gap-2 shrink-0">
                        {isFriend ? (
                            <div className="flex gap-1 opacity-100 md:opacity-0 md:group-hover:opacity-100 transition-opacity">
                                <button className="p-2.5 text-primary bg-primary/5 hover:bg-primary/10 rounded-full transition-colors" onClick={(e) => handleCall(e, contact, 'audio')} title="Audio Call" aria-label="Audio call"><BsTelephone className="w-4 h-4 sm:w-5 sm:h-5" /></button>
                                <button className="p-2.5 text-primary bg-primary/5 hover:bg-primary/10 rounded-full transition-colors" onClick={(e) => handleCall(e, contact, 'video')} title="Video Call" aria-label="Video call"><BsCameraVideo className="w-4 h-4 sm:w-5 sm:h-5" /></button>
                                <Link to={`/c/${contact.id}`} onClick={handleContactClick} className="p-2.5 text-primary bg-primary/5 hover:bg-primary/10 rounded-full transition-colors" title="Message" aria-label="Send message"><MessageCircle className="w-4 h-4 sm:w-5 sm:h-5" /></Link>
                            </div>
                        ) : isSent ? (
                            <button
                                type="button"
                                onClick={(e) => { e.stopPropagation(); cancelRequest?.(contact.id); }}
                                title="Click to cancel request"
                                className="flex items-center gap-2 text-xs font-bold text-text-2 bg-surface-elevated hover:bg-rose-500/10 hover:text-rose-500 pl-3 pr-4 py-2 rounded-full border border-border/50 transition-colors shadow-sm"
                            >
                                <span className="relative flex h-2 w-2">
                                    <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-yellow-400 opacity-75"></span>
                                    <span className="relative inline-flex rounded-full h-2 w-2 bg-yellow-500"></span>
                                </span>
                                CANCEL
                            </button>
                        ) : isReceived ? (
                            <button onClick={() => setView('requests')} className="flex items-center gap-1 text-xs font-bold text-white bg-primary px-4 py-2 rounded-full hover:bg-primary-dark transition-all shadow-md active:scale-95">
                                RESPOND
                            </button>
                        ) : (
                            <Button
                                size="sm"
                                className="bg-surface-elevated hover:bg-primary hover:text-white text-text-1 border border-border/50 h-9 px-5 rounded-full text-xs font-bold shadow-sm hover:shadow-md transition-all flex items-center gap-2"
                                onClick={(e) => { e.stopPropagation(); sendRequest(contact.id); }}
                            >
                                <IoPersonAdd className="w-4 h-4" /> ADD FRIEND
                            </Button>
                        )}
                    </div>
                </div>
            </div>
        );
    };

    const displayData = useMemo(() => {
        if (view === 'friends') {
            const q = searchTerm.trim().toLowerCase();
            if (!q) return friendUsers;
            return friendUsers.filter((u) =>
                (u.displayName || u.name || '').toLowerCase().includes(q) ||
                (u.email || '').toLowerCase().includes(q)
            );
        }
        if (view === 'discover') {
            return searchTerm.trim() ? searchResults : globalUsers;
        }
        return [];
    }, [view, searchTerm, friendUsers, searchResults, globalUsers]);

    return (
        <div className="flex flex-col h-full bg-surface/50 relative max-w-full overflow-hidden">
            {/* Header */}
            <div className="glass px-4 md:px-6 py-3.5 flex items-center gap-4 border-b border-border/40 shrink-0 z-20">
                <Link to="/" className="md:hidden text-text-1 hover:bg-surface-elevated p-2 rounded-xl transition-colors" aria-label="Back to chats">
                    <IoArrowBack />
                </Link>
                <div className="flex flex-col">
                    <h1 className="text-lg md:text-xl font-bold text-text-1 leading-tight">
                        {view === 'friends' ? 'My Friends' : view === 'discover' ? 'Discover People' : 'Friend Requests'}
                    </h1>
                    <p className="text-xs text-text-2">
                        {searchTerm ? `${searchResults.length} results` : view === 'friends' ? `${friendUsers.length} contacts` : view === 'discover' ? 'Global Directory' : `${incomingRequests.length} pending`}
                    </p>
                </div>
            </div>

            {/* View Switcher Tabs */}
            <div className="flex glass px-3 md:px-6 py-2 gap-2 z-10 shrink-0 border-b border-border/40">
                <button className={`flex-1 py-2.5 rounded-2xl text-xs font-bold uppercase transition-all flex items-center justify-center gap-2 ${view === 'friends' ? 'gossip-brand-gradient text-white shadow-liquid' : 'text-text-2 hover:bg-surface-elevated/70'}`} onClick={() => setView('friends')}>
                    <IoPeopleOutline className="text-base" /> Friends
                </button>
                <button className={`flex-1 py-2.5 rounded-2xl text-xs font-bold uppercase transition-all flex items-center justify-center gap-2 ${view === 'discover' ? 'gossip-brand-gradient text-white shadow-liquid' : 'text-text-2 hover:bg-surface-elevated/70'}`} onClick={() => setView('discover')}>
                    <IoPlanetOutline className="text-base" /> Discover
                </button>
                <button className={`flex-1 py-2.5 rounded-2xl text-xs font-bold uppercase transition-all flex items-center justify-center gap-2 ${view === 'requests' ? 'gossip-brand-gradient text-white shadow-liquid' : 'text-text-2 hover:bg-surface-elevated/70'}`} onClick={() => setView('requests')}>
                    Requests {incomingRequests.length > 0 && <span className="bg-rose-500 text-white text-[10px] px-1.5 py-0.5 rounded-full font-bold ml-1">{incomingRequests.length}</span>}
                </button>
            </div>

            {/* Search Bar (Only for Friends/Discover) */}
            {view !== 'requests' && (
                <div className="p-3 bg-surface z-10 border-b border-border/30 space-y-3">
                    <div className="relative group">
                        <span className="absolute left-3 top-1/2 -translate-y-1/2 text-text-2 group-focus-within:text-primary transition-colors"><BsSearch className="w-4 h-4" /></span>
                        <Input placeholder={view === 'friends' ? "Search your friends..." : "Find new people globally..."} value={searchTerm} onChange={(e) => setSearchTerm(e.target.value)} className="pl-10 h-10 bg-surface-elevated border-none placeholder:text-text-2/60 focus-visible:ring-1 focus-visible:ring-primary/50 rounded-xl text-sm transition-all" />
                    </div>
                </div>
            )}

            {/* List Content */}
            <div style={{ flex: '1 1 auto', minHeight: "400px", height: '100%' }} className="bg-surface relative overflow-hidden">
                {loading && displayData.length === 0 ? (
                    <div className="flex flex-col items-center justify-center h-full text-text-2 animate-pulse gap-3">
                        <div className="w-12 h-12 rounded-full border-4 border-primary/20 border-t-primary animate-spin" />
                        <p className="text-sm font-medium">Fetching users...</p>
                    </div>
                ) : view === 'requests' ? (
                    <div className="h-full overflow-y-auto custom-scrollbar">
                        {incomingRequests.length === 0 ? (
                            <div className="flex flex-col items-center justify-center h-full opacity-60 text-text-2 gap-2">
                                <IoPersonAdd className="w-12 h-12 stroke-1" />
                                <p className="text-sm">No pending requests</p>
                            </div>
                        ) : (
                            incomingRequests.map(req => (
                                <div key={req.id} className="flex items-center gap-4 p-4 hover:bg-surface-elevated transition-colors border-b border-border/30">
                                    <Avatar src={req.fromPhoto} size="lg" />
                                    <div className="flex-1 min-w-0"><h3 className="font-bold text-text-1 truncate text-base">{req.fromName || "Unknown User"}</h3><p className="text-sm text-text-2">Sent you a friend request</p></div>
                                    <div className="flex gap-2">
                                        <button onClick={() => acceptRequest(req)} className="p-2 bg-primary/10 text-primary rounded-full hover:bg-primary/20 transition-colors"><IoCheckmark className="w-5 h-5" /></button>
                                        <button onClick={() => rejectRequest(req.id)} className="p-2 bg-surface-elevated text-text-2 rounded-full hover:bg-red-50 hover:text-red-500 transition-colors"><IoClose className="w-5 h-5" /></button>
                                    </div>
                                </div>
                            ))
                        )}
                    </div>
                ) : (
                    <Virtuoso
                        data={displayData}
                        totalCount={displayData.length}
                        initialItemCount={Math.min(displayData.length, 12)}
                        endReached={() => {
                            if (searchTerm) {
                                loadMoreSearchResults();
                            } else if (view === 'discover') {
                                loadMoreGlobalUsers();
                            }
                        }}
                        itemContent={renderContactItem}
                        increaseViewportBy={500}
                        style={{ height: '100%', width: '100%' }}
                        defaultItemHeight={80}
                        className="custom-scrollbar"
                        components={{
                            Footer: () => (
                                (loadingMore || (view === 'discover' && hasMore && !searchTerm) || (searchTerm && searchHasMore)) ? (
                                    <div className="p-4 text-center text-text-2 text-xs flex items-center justify-center gap-2">
                                        <div className="w-4 h-4 rounded-full border-2 border-primary/20 border-t-primary animate-spin" />
                                        Loading more...
                                    </div>
                                ) : displayData.length > 0 && !hasMore && !searchHasMore ? (
                                    <div className="p-10 text-center text-text-2 text-xs opacity-50 font-medium italic">You've reached the end of the list.</div>
                                ) : null
                            ),
                            EmptyPlaceholder: () => (
                                <div className="flex flex-col items-center justify-center h-full text-center text-text-2 p-10 gap-3 opacity-60">
                                    <IoPeopleOutline className="w-16 h-16 stroke-1" />
                                    <p className="text-sm">No one here yet. Try a different search!</p>
                                </div>
                            )
                        }}
                    />
                )}
            </div>
        </div>
    );
};

export default ContactsPage;

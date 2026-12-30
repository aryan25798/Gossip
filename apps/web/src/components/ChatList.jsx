import React, { useEffect, useState, useMemo, useRef } from "react";
import { ChatListSkeleton } from "./ui/Skeleton";
import ChatListItem from "./ChatListItem";
import { useAuth } from "../contexts/AuthContext";
import { Avatar } from "./ui/Avatar";
import { Link, useNavigate, useParams } from "react-router-dom";
import { searchUsersPaged } from "../services/userService";
import { chatService, listArchivedChats, searchGlobalMessages } from "../services/chatService";
import { useFriend } from "../contexts/FriendContext";
import { useChat } from "../contexts/ChatContext";
import { UserPlus as IoPersonAdd } from "lucide-react";
import { Virtuoso } from "react-virtuoso";
import { cn } from "../lib/utils";
import { MessageSquare, Archive, Bot } from "lucide-react";

const SearchAction = React.memo(({ userId }) => {
    const { getFriendStatus, sendRequest } = useFriend();
    const status = getFriendStatus(userId);

    if (status === 'friend') return <span className="text-[10px] font-bold text-whatsapp-teal bg-whatsapp-teal/10 px-2 py-1 rounded">FRIEND</span>;
    if (status === 'sent') return <span className="text-[10px] font-bold text-text-2 bg-muted px-2 py-1 rounded">SENT</span>;
    if (status === 'received') return <span className="text-[10px] font-bold text-primary bg-primary/10 px-2 py-1 rounded">PENDING</span>;

    return (
        <button
            onClick={(e) => {
                e.preventDefault();
                e.stopPropagation();
                sendRequest(userId);
            }}
            aria-label="Add friend"
            className="p-2 bg-primary/10 text-primary rounded-full hover:bg-primary/20 transition-colors"
        >
            <IoPersonAdd className="w-4 h-4" />
        </button>
    );
});

const ChatList = React.memo(({ searchTerm, showArchived = false }) => {
    const { currentUser } = useAuth();
    const currentUid = currentUser?.uid || currentUser?.id;
    const navigate = useNavigate();
    const { chatId: activeChatId } = useParams();
    const { chats, loading } = useChat();

    // Archived chats state
    const [archivedChats, setArchivedChats] = useState([]);
    const [loadingArchived, setLoadingArchived] = useState(false);

    useEffect(() => {
        if (!showArchived || !currentUid) return;
        let cancelled = false;
        setLoadingArchived(true);
        listArchivedChats(currentUid)
            .then((rows) => {
                if (!cancelled) setArchivedChats(Array.isArray(rows) ? rows : []);
            })
            .catch(() => {
                if (!cancelled) setArchivedChats([]);
            })
            .finally(() => {
                if (!cancelled) setLoadingArchived(false);
            });
        return () => {
            cancelled = true;
        };
    }, [showArchived, currentUid]);

    // Handler to directly resolve or create direct chat with selected user
    const handleOpenDirectChat = async (e, targetUserId) => {
        e.preventDefault();
        try {
            const directConvId = await chatService.createDirectChat(currentUid, targetUserId);
            if (directConvId) {
                navigate(`/c/${directConvId}`);
                return;
            }
        } catch (err) {
            console.error("[ChatList] Error creating direct chat:", err);
        }
        navigate(`/c/${targetUserId}`);
    };

    // Local search state
    const [searchResults, setSearchResults] = useState([]);
    const [messageResults, setMessageResults] = useState([]);
    const [searchLastDoc, setSearchLastDoc] = useState(null);
    const [searchHasMore, setSearchHasMore] = useState(false);
    const [searching, setSearching] = useState(false);
    const [loadingMoreSearch, setLoadingMoreSearch] = useState(false);
    const searchReqIdRef = useRef(0);

    const sourceChats = showArchived ? archivedChats : chats;

    // Filter existing chats locally
    const filteredChats = useMemo(() => {
        let result = sourceChats;

        if (searchTerm && searchTerm.trim()) {
            const lowerTerm = searchTerm.toLowerCase().trim();
            result = result.filter(chat => {
                const chatName = (chat.name || chat.chatName || chat.displayName || chat.title || '').toLowerCase();
                const participantNames = (chat.participantNames || []).map(n => (n || '').toLowerCase());
                const infoNames = Object.values(chat.participantInfo || chat.participantDetails || {})
                    .map(p => (p?.displayName || p?.name || '').toLowerCase());
                return (
                    chatName.includes(lowerTerm) ||
                    participantNames.some(n => n.includes(lowerTerm)) ||
                    infoNames.some(n => n.includes(lowerTerm))
                );
            });
        }

        return result;
    }, [sourceChats, searchTerm]);

    useEffect(() => {
        const trimmed = searchTerm?.trim() || '';
        if (trimmed.length < 2 || !currentUid) {
            setSearchResults([]);
            setMessageResults([]);
            setSearchLastDoc(null);
            setSearchHasMore(false);
            setSearching(false);
            return;
        }

        const reqId = ++searchReqIdRef.current;
        const timeout = setTimeout(async () => {
            setSearching(true);
            try {
                const [usersRes, msgRes] = await Promise.allSettled([
                    searchUsersPaged(trimmed, currentUid, null, 15),
                    searchGlobalMessages(trimmed, 20),
                ]);
                if (reqId !== searchReqIdRef.current) return;

                if (usersRes.status === 'fulfilled') {
                    const { users, lastDoc: newLastDoc } = usersRes.value || { users: [], lastDoc: null };
                    setSearchResults(users || []);
                    setSearchLastDoc(newLastDoc);
                    setSearchHasMore((users || []).length === 15);
                } else {
                    setSearchResults([]);
                    setSearchHasMore(false);
                }

                if (msgRes.status === 'fulfilled') {
                    setMessageResults(Array.isArray(msgRes.value) ? msgRes.value : []);
                } else {
                    setMessageResults([]);
                }
            } catch (e) {
                if (reqId === searchReqIdRef.current) {
                    console.error("Search error:", e);
                }
            } finally {
                if (reqId === searchReqIdRef.current) {
                    setSearching(false);
                }
            }
        }, 400);
        return () => clearTimeout(timeout);
    }, [searchTerm, currentUid]);

    const loadMoreSearchResults = async () => {
        if (loadingMoreSearch || !searchHasMore || !searchTerm || !currentUid) return;

        setLoadingMoreSearch(true);
        const reqId = searchReqIdRef.current;
        try {
            const { users, lastDoc: newLastDoc } = await searchUsersPaged(searchTerm, currentUid, searchLastDoc, 15);
            if (reqId !== searchReqIdRef.current) return;
            if (users.length > 0) {
                setSearchResults(prev => [...prev, ...users]);
                setSearchLastDoc(newLastDoc);
                setSearchHasMore(users.length === 15);
            } else {
                setSearchHasMore(false);
            }
        } catch (e) {
            console.error("Load more search error:", e);
        } finally {
            setLoadingMoreSearch(false);
        }
    };

    if (showArchived ? loadingArchived : loading) {
        return <ChatListSkeleton />;
    }

    if (showArchived && archivedChats.length === 0 && !searchTerm) {
        return (
            <div className="flex flex-col items-center justify-center h-full p-6 text-center text-text-2">
                <div className="w-12 h-12 rounded-2xl bg-surface-elevated flex items-center justify-center mb-3 text-text-2/60">
                    <Archive className="w-6 h-6" />
                </div>
                <p className="font-medium text-text-1">No archived chats</p>
                <p className="text-xs mt-1 text-text-2">Archived conversations will appear here.</p>
            </div>
        );
    }

    if (!showArchived && chats.length === 0 && !searching && !searchTerm) {
        return (
            <div className="flex flex-col items-center justify-center h-full p-4 text-center text-muted-foreground">
                <p>No chats yet.</p>
                <p className="text-sm">Start a new conversation from contacts.</p>
            </div>
        );
    }

    // When searching: show combined results in a virtualized list
    if (searching || (searchTerm && searchTerm.trim())) {
        // Deduplicate: Exclude users from searchResults ONLY if they already have a 1:1 DM
        const directPeerIds = new Set(
            chats
                .filter(c => c.type !== 'group')
                .flatMap(c => c.participants || [])
                .filter(uid => uid !== currentUid)
        );

        const uniquePeopleResults = showArchived ? [] : searchResults.filter(u => !directPeerIds.has(u.id));
        const chatLookup = new Map(chats.map(c => [c.id, c]));

        const trimmedQ = (searchTerm || '').trim();
        const combinedResults = [
            ...(trimmedQ.length >= 2 ? [{ type: 'ask_ai', query: trimmedQ }] : []),
            ...(filteredChats.length > 0 ? [{ type: 'header', label: showArchived ? 'Archived Chats' : 'Chats' }, ...filteredChats] : []),
            ...(uniquePeopleResults.length > 0 ? [{ type: 'header', label: 'People' }, ...uniquePeopleResults.map(u => ({ ...u, _itemType: 'person' }))] : []),
            ...(!showArchived && messageResults.length > 0 ? [{ type: 'header', label: 'Messages' }, ...messageResults.map(m => ({ ...m, _itemType: 'message' }))] : []),
        ];

        return (
            <div style={{ flex: '1 1 auto', minHeight: "300px", height: '100%' }} className="w-full h-full relative overflow-hidden">
                <Virtuoso
                    data={combinedResults}
                    style={{ height: '100%', width: '100%' }}
                    totalCount={combinedResults.length}
                    initialItemCount={Math.min(combinedResults.length, 12)}
                    endReached={loadMoreSearchResults}
                    computeItemKey={(index, item) => {
                        if (item.type === 'ask_ai') return 'ask-gossip-ai';
                        if (item.type === 'header') return `header-${item.label}`;
                        if (item._itemType === 'message') return `msg-${item.id || index}`;
                        if (item._itemType === 'person') return `person-${item.id}`;
                        return item.id || `item-${index}`;
                    }}
                    increaseViewportBy={300}
                    defaultItemHeight={72}
                    className="flex-1 custom-scrollbar"
                    itemContent={(index, item) => {
                        if (!item) return null;

                        if (item.type === 'ask_ai') {
                            return (
                                <button
                                    type="button"
                                    onClick={() => navigate(`/ai?q=${encodeURIComponent(item.query)}`)}
                                    className="w-full text-left flex items-center gap-3 px-4 py-3 bg-primary/5 hover:bg-primary/10 transition-colors border-b border-border/40"
                                >
                                    <div className="w-9 h-9 rounded-xl bg-primary/12 text-primary flex items-center justify-center shrink-0">
                                        <Bot className="w-4 h-4" />
                                    </div>
                                    <div className="flex-1 min-w-0">
                                        <p className="text-xs font-semibold text-primary truncate">Ask Gossip AI</p>
                                        <p className="text-[11px] text-text-2 truncate">
                                            &ldquo;{item.query}&rdquo; · Only this question is shared
                                        </p>
                                    </div>
                                </button>
                            );
                        }

                        if (item.type === 'header') {
                            return (
                                <div className={cn(
                                    "px-4 py-2 text-[11px] font-bold tracking-wider uppercase sticky top-0 glass z-20",
                                    item.label === 'People' ? "text-primary" : "text-text-2"
                                )}>
                                    {item.label}
                                </div>
                            );
                        }

                        if (item._itemType === 'message') {
                            const convId = item.conversationId || item.conversation_id;
                            const parentChat = chatLookup.get(convId);
                            const chatTitle = parentChat?.displayName || parentChat?.name || parentChat?.title || item.conversationName || 'Conversation';
                            const snippet = item.text || item.content || '';
                            return (
                                <button
                                    type="button"
                                    onClick={() => convId && navigate(`/c/${convId}`)}
                                    className="w-full text-left flex items-start gap-3 px-4 py-3 hover:bg-surface-elevated/70 transition-colors border-b border-border/20"
                                >
                                    <div className="w-9 h-9 rounded-xl bg-primary/10 text-primary flex items-center justify-center shrink-0 mt-0.5">
                                        <MessageSquare className="w-4 h-4" />
                                    </div>
                                    <div className="flex-1 min-w-0">
                                        <p className="text-xs font-semibold text-text-1 truncate">{chatTitle}</p>
                                        <p className="text-xs text-text-2 line-clamp-2 mt-0.5">{snippet}</p>
                                    </div>
                                </button>
                            );
                        }

                        // Active Chat Item
                        if (item._itemType !== 'person' && (item.participants || item.lastMessage)) {
                            return (
                                <ChatListItem
                                    key={item.id}
                                    chat={item}
                                    currentUserId={currentUid}
                                    isActive={activeChatId === item.id}
                                />
                            );
                        }

                        // User Search Result (Search mode)
                        return (
                            <div className="relative group mx-2 my-1 rounded-2xl border border-transparent hover:border-border/50 bg-transparent hover:bg-surface-elevated/70 transition-all duration-200">
                                <Link
                                    to={`/c/${item.id}`}
                                    onClick={(e) => handleOpenDirectChat(e, item.id)}
                                    key={item.id}
                                    className="flex items-center gap-3.5 p-3 flex-1 min-w-0 cursor-pointer"
                                >
                                    <Avatar src={item.photoURL} alt={item.displayName} size="lg" />
                                    <div className="flex-1 min-w-0">
                                        <h3 className="font-semibold text-text-1 truncate">{item.displayName || "Unknown User"}</h3>
                                        <p className="text-xs text-text-2 truncate">{item.email || "Click to start chatting"}</p>
                                    </div>
                                </Link>
                                <div className="absolute right-3 top-1/2 -translate-y-1/2 z-30">
                                    <SearchAction userId={item.id} />
                                </div>
                            </div>
                        );
                    }}
                    components={{
                        EmptyPlaceholder: () => (
                            !searching && <div className="p-4 text-center text-muted-foreground">No results found.</div>
                        ),
                        Footer: () => (
                            <div className="p-4 flex flex-col items-center justify-center gap-2 text-xs text-muted-foreground border-t border-border/10">
                                {searching || loadingMoreSearch ? (
                                    <>
                                        <div className="w-3 h-3 rounded-full border-2 border-primary/20 border-t-primary animate-spin" />
                                        {searching ? "Searching..." : "Loading more results..."}
                                    </>
                                ) : (
                                    combinedResults.length === 0 ? (
                                        <p>No results found for "{searchTerm}"</p>
                                    ) : !searchHasMore && (
                                        <p className="opacity-50 italic">End of search results</p>
                                    )
                                )}
                            </div>
                        )
                    }}
                />
            </div>
        );
    }

    return (
        <div style={{ flex: '1 1 auto', minHeight: "300px", height: '100%' }} className="h-full w-full relative overflow-hidden flex flex-col">
            {!showArchived && (
                <Link
                    to="/ai"
                    className="mx-2 mt-1 mb-0.5 flex items-center gap-3 px-3 py-2.5 rounded-2xl hover:bg-surface-elevated transition-colors border border-transparent hover:border-border/50 shrink-0"
                >
                    <div className="w-11 h-11 rounded-full bg-primary/12 text-primary flex items-center justify-center shrink-0">
                        <Bot className="w-5 h-5" strokeWidth={1.8} />
                    </div>
                    <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-1.5">
                            <span className="font-semibold text-[14.5px] text-text-1 truncate">Gossip AI</span>
                            <span className="px-1.5 py-0.5 rounded text-[9px] font-semibold bg-surface-elevated text-text-2 border border-border">AI</span>
                        </div>
                        <p className="text-[12.5px] text-text-2 truncate">Ask anything, translate, or draft replies</p>
                    </div>
                </Link>
            )}
            <Virtuoso
                data={sourceChats}
                useWindowScroll={false}
                totalCount={sourceChats.length}
                initialItemCount={Math.min(sourceChats.length, 12)}
                computeItemKey={(index, chat) => chat.id}
                increaseViewportBy={300}
                style={{ height: '100%', width: '100%' }}
                defaultItemHeight={72}
                itemContent={(index, chat) => {
                    if (!chat || !currentUid) return null;
                    return (
                        <ChatListItem
                            key={chat.id}
                            chat={chat}
                            currentUserId={currentUid}
                            isActive={activeChatId === chat.id}
                        />
                    );
                }}
                components={{
                    Header: () => <div className="h-2" />,
                    Footer: () => <div className="h-4" />,
                }}
                className="flex-1 custom-scrollbar"
            />
        </div>
    );
});

export default ChatList;

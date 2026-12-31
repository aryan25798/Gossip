import React, { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import toast from "react-hot-toast";
import ChatList from "./ChatList";
import { Button } from "./ui/Button";
import { Input } from "./ui/Input";
import { GossipLogo } from "./ui/LiquidIcon";
import { Bot, Bookmark, Sun, Moon, MoreVertical, Search, MessageSquarePlus, Disc, Users, Settings, LogOut, Bell, Archive, X, ShieldCheck } from "lucide-react";
import { useAuth } from "../contexts/AuthContext";
import { useTheme } from "../contexts/ThemeContext";
import { useNotification } from "../contexts/NotificationContext";
import { createDirectChat } from "../services/chatService";
import NotificationDrawer from "./NotificationDrawer";
import CreateGroupModal from "./CreateGroupModal";
import { cn } from "../lib/utils";

const Sidebar = React.memo(() => {
    const navigate = useNavigate();
    const { currentUser, logout } = useAuth();
    const { resolvedTheme, toggleTheme } = useTheme();
    const { unreadCount } = useNotification();
    const [showMenu, setShowMenu] = useState(false);
    const [showGroupModal, setShowGroupModal] = useState(false);
    const [showNotifications, setShowNotifications] = useState(false);
    const [showArchived, setShowArchived] = useState(false);
    const [searchTerm, setSearchTerm] = useState("");
    const isAdmin = Boolean(
        currentUser &&
        (currentUser.role === "admin" ||
            currentUser.role === "superAdmin" ||
            currentUser.isAdmin ||
            currentUser.superAdmin)
    );

    const handleOpenSavedMessages = async () => {
        const uid = currentUser?.id || currentUser?.uid;
        if (!uid) return;
        setShowMenu(false);
        try {
            const chatId = await createDirectChat(uid, uid);
            if (chatId) navigate(`/c/${chatId}`);
        } catch (err) {
            toast.error("Unable to open Saved Messages: " + (err?.message || "Please try again."));
        }
    };

    const handleLogout = async () => {
        try {
            await logout();
        } catch (error) {
            console.error("Failed to log out", error);
        }
    };

    const handleOpenAiAssistant = () => {
        if (!currentUser) return;
        navigate('/ai');
    };

    return (
        <div className="flex flex-col h-full bg-transparent relative transition-all duration-300">
            {/* Desktop & Tablet Header */}
            <div className="hidden md:flex h-[72px] px-5 items-center justify-between border-b border-border/50 dark:border-white/10 z-20 shrink-0">
                <div className="flex items-center gap-2.5">
                    <h1 className="text-2xl font-extrabold text-foreground tracking-tight">Chats</h1>
                </div>
                <div className="flex items-center gap-1 text-text-2 relative shrink-0">
                    <Link to="/status">
                        <Button variant="ghost" size="icon" className="rounded-xl" title="Status" aria-label="Status">
                            <Disc className="w-[18px] h-[18px]" />
                        </Button>
                    </Link>
                    <Link to="/contacts">
                        <Button variant="ghost" size="icon" className="rounded-xl" title="New Chat" aria-label="New Chat">
                            <MessageSquarePlus className="w-[18px] h-[18px]" />
                        </Button>
                    </Link>
                    <Button
                        variant="ghost"
                        size="icon"
                        className="rounded-xl text-primary hover:text-primary"
                        title="Ask Gossip AI"
                        aria-label="Ask Gossip AI"
                        onClick={handleOpenAiAssistant}
                    >
                        <Bot className="w-[18px] h-[18px]" strokeWidth={1.8} />
                    </Button>
                    <Button
                        variant="ghost"
                        size="icon"
                        className={cn("rounded-xl", showMenu && "bg-surface-elevated text-text-1")}
                        title="Menu"
                        aria-label="Menu"
                        onClick={() => setShowMenu(!showMenu)}
                    >
                        <MoreVertical className="w-[18px] h-[18px]" />
                    </Button>
                </div>
            </div>

            {/* Mobile Header */}
            <div className="md:hidden h-16 px-4 flex items-center justify-between border-b border-border/50 dark:border-white/10 glass shrink-0">
                <div className="flex items-center gap-2.5">
                    <GossipLogo size={32} />
                    <h1 className="text-xl font-extrabold tracking-tight gossip-gradient-text">Gossip</h1>
                </div>
                <div className="flex items-center gap-1 relative">
                    <Button
                        variant="ghost"
                        size="icon"
                        className="rounded-xl relative"
                        title="Notifications"
                        aria-label="Notifications"
                        onClick={() => setShowNotifications(true)}
                    >
                        <Bell className="w-[18px] h-[18px]" />
                        {unreadCount > 0 && (
                            <span className="absolute top-1 right-1 flex h-3.5 min-w-[14px] px-0.5 items-center justify-center rounded-full bg-rose-500 text-[9px] font-bold text-white">
                                {unreadCount > 99 ? "99+" : unreadCount}
                            </span>
                        )}
                    </Button>
                    <Button
                        variant="ghost"
                        size="icon"
                        className="rounded-xl text-primary"
                        title="Ask Gossip AI"
                        aria-label="Ask Gossip AI"
                        onClick={handleOpenAiAssistant}
                    >
                        <Bot className="w-[18px] h-[18px]" strokeWidth={1.8} />
                    </Button>
                    <Button
                        variant="ghost"
                        size="icon"
                        className="rounded-xl"
                        title="Toggle Theme"
                        aria-label="Toggle Theme"
                        onClick={toggleTheme}
                    >
                        {resolvedTheme === "dark" ? <Sun className="w-[18px] h-[18px] text-amber-400" /> : <Moon className="w-[18px] h-[18px]" />}
                    </Button>
                    <Link to="/contacts">
                        <Button variant="ghost" size="icon" className="rounded-xl" title="New Chat" aria-label="New Chat">
                            <MessageSquarePlus className="w-[18px] h-[18px]" />
                        </Button>
                    </Link>
                    <Button
                        variant="ghost"
                        size="icon"
                        className="rounded-xl"
                        title="Menu"
                        aria-label="Menu"
                        onClick={() => setShowMenu(!showMenu)}
                    >
                        <MoreVertical className="w-[18px] h-[18px]" />
                    </Button>
                </div>
            </div>

            {/* Dropdown Menu */}
            {showMenu && (
                <>
                    <div className="fixed inset-0 z-[100]" onClick={() => setShowMenu(false)} />
                    <div className="absolute top-[64px] right-4 w-56 liquid-card p-1.5 z-[101] animate-in fade-in zoom-in-95 duration-200 origin-top-right">
                        <button
                            className="w-full flex items-center gap-2.5 text-left px-3.5 py-2.5 rounded-xl text-[14px] text-text-1 hover:bg-surface-elevated transition-colors font-medium"
                            onClick={() => {
                                setShowGroupModal(true);
                                setShowMenu(false);
                            }}
                        >
                            <Users className="w-4 h-4 text-primary" />
                            <span>New group</span>
                        </button>
                        <button
                            className="w-full flex items-center gap-2.5 text-left px-3.5 py-2.5 rounded-xl text-[14px] text-text-1 hover:bg-surface-elevated transition-colors font-medium"
                            onClick={handleOpenSavedMessages}
                        >
                            <Bookmark className="w-4 h-4 text-primary" />
                            <span>Saved Messages</span>
                        </button>
                        <Link
                            to="/profile"
                            className="flex items-center gap-2.5 w-full text-left px-3.5 py-2.5 rounded-xl text-[14px] text-text-1 hover:bg-surface-elevated transition-colors font-medium"
                            onClick={() => setShowMenu(false)}
                        >
                            <Settings className="w-4 h-4 text-text-2" />
                            <span>Profile &amp; Settings</span>
                        </Link>
                        {isAdmin && (
                            <Link
                                to="/admin"
                                className="flex items-center gap-2.5 w-full text-left px-3.5 py-2.5 rounded-xl text-[14px] text-primary hover:bg-primary/10 transition-colors font-semibold"
                                onClick={() => setShowMenu(false)}
                            >
                                <ShieldCheck className="w-4 h-4" />
                                <span>Admin Control Panel</span>
                            </Link>
                        )}
                        <div className="h-px bg-border/60 my-1 mx-2" />
                        <button
                            className="w-full flex items-center gap-2.5 text-left px-3.5 py-2.5 rounded-xl text-[14px] text-rose-500 hover:bg-rose-500/10 transition-colors font-medium"
                            onClick={handleLogout}
                        >
                            <LogOut className="w-4 h-4" />
                            <span>Log out</span>
                        </button>
                    </div>
                </>
            )}

            {/* Search Bar */}
            <div className="px-4 py-3 border-b border-border/40 dark:border-white/5 z-10 space-y-2">
                <div className="relative group">
                    <span className="absolute left-3.5 top-1/2 -translate-y-1/2 text-text-2 group-focus-within:text-primary z-10 transition-colors">
                        <Search className="h-4 w-4" />
                    </span>
                    <Input
                        name="search-chats"
                        id="search-chats"
                        placeholder="Search chats, messages, or people..."
                        className="pl-10 pr-9 h-10 bg-surface-elevated/75 border-border/60 focus:border-primary/40 text-[14px]"
                        value={searchTerm}
                        onChange={(e) => setSearchTerm(e.target.value)}
                    />
                    {searchTerm && (
                        <button
                            type="button"
                            aria-label="Clear search"
                            onClick={() => setSearchTerm("")}
                            className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 rounded-lg text-text-2 hover:text-text-1 hover:bg-surface"
                        >
                            <X className="w-3.5 h-3.5" />
                        </button>
                    )}
                </div>
                <div className="flex items-center gap-1.5">
                    <button
                        type="button"
                        onClick={() => setShowArchived(false)}
                        className={cn(
                            "px-3 py-1 rounded-full text-[11px] font-semibold transition-colors",
                            !showArchived ? "bg-primary/15 text-primary" : "text-text-2 hover:bg-surface-elevated"
                        )}
                    >
                        All Chats
                    </button>
                    <button
                        type="button"
                        onClick={() => setShowArchived(true)}
                        className={cn(
                            "inline-flex items-center gap-1 px-3 py-1 rounded-full text-[11px] font-semibold transition-colors",
                            showArchived ? "bg-primary/15 text-primary" : "text-text-2 hover:bg-surface-elevated"
                        )}
                    >
                        <Archive className="w-3 h-3" />
                        Archived
                    </button>
                </div>
            </div>

            {/* Chat List */}
            <div className="flex-1 min-h-0 h-full">
                <ChatList searchTerm={searchTerm} showArchived={showArchived} />
            </div>

            {/* Modals & Drawers */}
            <NotificationDrawer open={showNotifications} onClose={() => setShowNotifications(false)} />
            {showGroupModal && (
                <div className="fixed inset-0 z-[9999] flex items-center justify-center bg-black/50 backdrop-blur-sm p-4 animate-in fade-in duration-200">
                    <div className="w-full max-w-md animate-in slide-in-from-bottom-4 duration-300">
                        <CreateGroupModal onClose={() => setShowGroupModal(false)} />
                    </div>
                </div>
            )}
        </div>
    );
});

export default Sidebar;

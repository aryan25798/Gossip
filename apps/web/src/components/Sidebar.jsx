import React, { useState } from "react";
import { Link } from "react-router-dom";
import ChatList from "./ChatList";
import { Button } from "./ui/Button";
import { Input } from "./ui/Input";
import { GossipLogo } from "./ui/LiquidIcon";
import { Sparkles, Sun, Moon, MoreVertical, Search, MessageSquarePlus, Disc, Users, Settings, LogOut } from "lucide-react";
import { useAuth } from "../contexts/AuthContext";
import { useTheme } from "../contexts/ThemeContext";
import CreateGroupModal from "./CreateGroupModal";
import AiAssistantModal from "./AiAssistantModal";
import { cn } from "../lib/utils";

const Sidebar = React.memo(() => {
    const { currentUser, logout } = useAuth();
    const { theme, toggleTheme } = useTheme();
    const [showMenu, setShowMenu] = useState(false);
    const [showGroupModal, setShowGroupModal] = useState(false);
    const [showAiModal, setShowAiModal] = useState(false);
    const [searchTerm, setSearchTerm] = useState("");

    const handleLogout = async () => {
        try {
            await logout();
        } catch (error) {
            console.error("Failed to log out", error);
        }
    };

    const handleOpenAiAssistant = () => {
        if (!currentUser) return;
        setShowAiModal(true);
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
                        <Sparkles className="w-[18px] h-[18px]" />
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
                        className="rounded-xl text-primary"
                        title="Ask Gossip AI"
                        aria-label="Ask Gossip AI"
                        onClick={handleOpenAiAssistant}
                    >
                        <Sparkles className="w-[18px] h-[18px]" />
                    </Button>
                    <Button
                        variant="ghost"
                        size="icon"
                        className="rounded-xl"
                        title="Toggle Theme"
                        aria-label="Toggle Theme"
                        onClick={toggleTheme}
                    >
                        {theme === "dark" ? <Sun className="w-[18px] h-[18px] text-amber-400" /> : <Moon className="w-[18px] h-[18px]" />}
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
                        <Link
                            to="/profile"
                            className="flex items-center gap-2.5 w-full text-left px-3.5 py-2.5 rounded-xl text-[14px] text-text-1 hover:bg-surface-elevated transition-colors font-medium"
                            onClick={() => setShowMenu(false)}
                        >
                            <Settings className="w-4 h-4 text-text-2" />
                            <span>Profile &amp; Settings</span>
                        </Link>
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
            <div className="px-4 py-3 border-b border-border/40 dark:border-white/5 z-10">
                <div className="relative group">
                    <span className="absolute left-3.5 top-1/2 -translate-y-1/2 text-text-2 group-focus-within:text-primary z-10 transition-colors">
                        <Search className="h-4 w-4" />
                    </span>
                    <Input
                        name="search-chats"
                        id="search-chats"
                        placeholder="Search chats or people..."
                        className="pl-10 h-10 bg-surface-elevated/75 border-border/60 focus:border-primary/40 text-[14px]"
                        value={searchTerm}
                        onChange={(e) => setSearchTerm(e.target.value)}
                    />
                </div>
            </div>

            {/* Chat List */}
            <div className="flex-1 min-h-0 h-full">
                <ChatList searchTerm={searchTerm} />
            </div>

            {/* Modals */}
            {showGroupModal && (
                <div className="fixed inset-0 z-[9999] flex items-center justify-center bg-black/50 backdrop-blur-sm p-4 animate-in fade-in duration-200">
                    <div className="w-full max-w-md animate-in slide-in-from-bottom-4 duration-300">
                        <CreateGroupModal onClose={() => setShowGroupModal(false)} />
                    </div>
                </div>
            )}
            {showAiModal && <AiAssistantModal onClose={() => setShowAiModal(false)} />}
        </div>
    );
});

export default Sidebar;

import React, { useState } from "react";
import { Link, useLocation } from "react-router-dom";
import { MessageCircle, Disc, Phone, Users, Settings, Sun, Moon, Bell } from "lucide-react";
import { cn } from "../lib/utils";
import { Avatar } from "./ui/Avatar";
import { GossipLogo, LiquidIcon } from "./ui/LiquidIcon";
import { NotificationDrawer } from "./NotificationDrawer";
import { useAuth } from "../contexts/AuthContext";
import { useTheme } from "../contexts/ThemeContext";
import { useNotification } from "../contexts/NotificationContext";

const NavRail = () => {
    const location = useLocation();
    const { currentUser } = useAuth();
    const { resolvedTheme, toggleTheme } = useTheme();
    const { unreadCount } = useNotification();
    const [showNotifications, setShowNotifications] = useState(false);

    const isProfileActive = location.pathname.startsWith("/profile");
    const isSettingsActive = location.pathname.startsWith("/settings");
    const navItems = [
        { icon: MessageCircle, label: "Chats", path: "/", tone: "emerald" },
        { icon: Disc, label: "Status", path: "/status", tone: "violet" },
        { icon: Phone, label: "Calls", path: "/calls", tone: "ocean" },
        { icon: Users, label: "Contacts", path: "/contacts", tone: "amber" },
    ];

    return (
        <>
            <nav
                aria-label="Primary Navigation"
                className="hidden md:flex flex-col items-center w-[76px] h-full bg-surface/80 dark:bg-surface/70 backdrop-blur-2xl border-r border-border/60 dark:border-white/10 pt-5 pb-4 z-40 shrink-0"
            >
                <Link to="/" className="mb-6 group transition-transform hover:scale-105 active:scale-95" title="Gossip Home">
                    <GossipLogo size={42} />
                </Link>

                <div className="flex-1 flex flex-col items-center gap-3 w-full px-3">
                    {navItems.map((item) => {
                        const isActive =
                            (item.path === "/" && (location.pathname === "/" || location.pathname.startsWith("/c/"))) ||
                            (item.path !== "/" && location.pathname.startsWith(item.path));
                        const IconComp = item.icon;
                        return (
                            <Link
                                key={item.label}
                                to={item.path}
                                title={item.label}
                                aria-label={item.label}
                                className="relative flex items-center justify-center w-full"
                            >
                                {isActive ? (
                                    <LiquidIcon tone={item.tone} size="md">
                                        <IconComp className="w-5 h-5" />
                                    </LiquidIcon>
                                ) : (
                                    <span className="flex items-center justify-center w-11 h-11 rounded-[15px] text-text-2 hover:bg-surface-elevated hover:text-text-1 transition-all duration-200">
                                        <IconComp className="w-5 h-5" />
                                    </span>
                                )}
                            </Link>
                        );
                    })}
                </div>

                <div className="mt-auto flex flex-col items-center gap-2.5 px-3 w-full">
                    <button
                        type="button"
                        onClick={() => setShowNotifications(true)}
                        title="Notifications"
                        aria-label="Notifications"
                        className="relative flex items-center justify-center w-11 h-11 rounded-[15px] text-text-2 hover:bg-surface-elevated hover:text-text-1 transition-all"
                    >
                        <Bell className="w-5 h-5" />
                        {unreadCount > 0 && (
                            <span className="absolute top-1.5 right-1.5 flex h-4 min-w-[16px] px-1 items-center justify-center rounded-full bg-rose-500 text-[9px] font-bold text-white shadow ring-2 ring-surface">
                                {unreadCount > 99 ? "99+" : unreadCount}
                            </span>
                        )}
                    </button>

                    <button
                        type="button"
                        onClick={toggleTheme}
                        title={resolvedTheme === "dark" ? "Switch to Light Mode" : "Switch to Dark Mode"}
                        aria-label="Toggle Theme"
                        className="flex items-center justify-center w-11 h-11 rounded-[15px] text-text-2 hover:bg-surface-elevated hover:text-text-1 transition-all"
                    >
                        {resolvedTheme === "dark" ? <Sun className="w-5 h-5 text-amber-400" /> : <Moon className="w-5 h-5" />}
                    </button>

                    <Link
                        to="/profile"
                        title="Profile"
                        aria-label="Profile"
                        className="relative group"
                    >
                        <Avatar
                            src={currentUser?.photoURL}
                            alt={currentUser?.displayName || "Profile"}
                            size="md"
                            className={cn(
                                "border-2 transition-transform group-hover:scale-105",
                                isProfileActive ? "border-primary ring-2 ring-primary/30" : "border-surface"
                            )}
                        />
                    </Link>

                    <Link
                        to="/settings"
                        title="Settings"
                        aria-label="Settings"
                        className={cn(
                            "flex items-center justify-center w-10 h-10 rounded-xl transition-all",
                            isSettingsActive
                                ? "bg-primary/15 text-primary"
                                : "text-text-2 hover:text-text-1 hover:bg-surface-elevated"
                        )}
                    >
                        <Settings className="w-[18px] h-[18px]" />
                    </Link>
                </div>
            </nav>

            <NotificationDrawer open={showNotifications} onClose={() => setShowNotifications(false)} />
        </>
    );
};

export default NavRail;

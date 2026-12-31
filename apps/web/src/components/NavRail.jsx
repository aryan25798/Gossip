import React, { useState } from "react";
import { Link, useLocation } from "react-router-dom";
import { MessageCircle, Disc, Phone, Users, Bot, Settings, Sun, Moon, Bell, ShieldCheck } from "lucide-react";
import { cn } from "../lib/utils";
import { Avatar } from "./ui/Avatar";
import { GossipLogo } from "./ui/LiquidIcon";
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
    const isAdmin = Boolean(
        currentUser &&
        (currentUser.role === "admin" ||
            currentUser.role === "superAdmin" ||
            currentUser.isAdmin ||
            currentUser.superAdmin)
    );
    const navItems = [
        { icon: MessageCircle, label: "Chats", path: "/" },
        { icon: Disc, label: "Status", path: "/status" },
        { icon: Phone, label: "Calls", path: "/calls" },
        { icon: Users, label: "Contacts", path: "/contacts" },
        { icon: Bot, label: "Gossip AI", path: "/ai" },
    ];

    return (
        <>
            <nav
                aria-label="Primary Navigation"
                className="hidden md:flex flex-col items-center w-[72px] h-full bg-surface border-r border-border pt-5 pb-4 z-40 shrink-0"
            >
                <Link to="/" className="mb-6 transition-opacity hover:opacity-90" title="Gossip Home">
                    <GossipLogo size={38} />
                </Link>

                <div className="flex-1 flex flex-col items-center gap-2 w-full px-3">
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
                                className={cn(
                                    "relative flex items-center justify-center w-11 h-11 rounded-xl transition-colors duration-150",
                                    isActive
                                        ? "bg-primary/12 text-primary font-medium"
                                        : "text-text-2 hover:bg-surface-elevated hover:text-text-1"
                                )}
                            >
                                {isActive && (
                                    <span
                                        aria-hidden="true"
                                        className="absolute left-0 top-2.5 bottom-2.5 w-[3px] rounded-r-full bg-primary"
                                    />
                                )}
                                <IconComp className="w-5 h-5" strokeWidth={1.8} />
                            </Link>
                        );
                    })}
                </div>

                <div className="mt-auto flex flex-col items-center gap-2 px-3 w-full">
                    {isAdmin && (
                        <Link
                            to="/admin"
                            title="Admin Control Panel"
                            aria-label="Admin Control Panel"
                            className="flex items-center justify-center w-10 h-10 rounded-xl bg-primary/12 text-primary hover:bg-primary hover:text-primary-foreground transition-colors"
                        >
                            <ShieldCheck className="w-[18px] h-[18px]" strokeWidth={1.8} />
                        </Link>
                    )}
                    <button
                        type="button"
                        onClick={() => setShowNotifications(true)}
                        title="Notifications"
                        aria-label="Notifications"
                        className="relative flex items-center justify-center w-10 h-10 rounded-xl text-text-2 hover:bg-surface-elevated hover:text-text-1 transition-colors"
                    >
                        <Bell className="w-[18px] h-[18px]" strokeWidth={1.8} />
                        {unreadCount > 0 && (
                            <span className="absolute top-1 right-1 flex h-4 min-w-[16px] px-1 items-center justify-center rounded-full bg-destructive text-[9px] font-bold text-white ring-2 ring-surface">
                                {unreadCount > 99 ? "99+" : unreadCount}
                            </span>
                        )}
                    </button>

                    <button
                        type="button"
                        onClick={toggleTheme}
                        title={resolvedTheme === "dark" ? "Switch to Light Mode" : "Switch to Dark Mode"}
                        aria-label="Toggle Theme"
                        className="flex items-center justify-center w-10 h-10 rounded-xl text-text-2 hover:bg-surface-elevated hover:text-text-1 transition-colors"
                    >
                        {resolvedTheme === "dark"
                            ? <Sun className="w-[18px] h-[18px] text-warning" strokeWidth={1.8} />
                            : <Moon className="w-[18px] h-[18px]" strokeWidth={1.8} />}
                    </button>

                    <Link
                        to="/profile"
                        title="Profile"
                        aria-label="Profile"
                        className="my-0.5"
                    >
                        <Avatar
                            src={currentUser?.photoURL}
                            alt={currentUser?.displayName || "Profile"}
                            size="md"
                            className={cn(
                                "border-2 transition-colors",
                                isProfileActive ? "border-primary" : "border-border"
                            )}
                        />
                    </Link>

                    <Link
                        to="/settings"
                        title="Settings"
                        aria-label="Settings"
                        className={cn(
                            "flex items-center justify-center w-10 h-10 rounded-xl transition-colors",
                            isSettingsActive
                                ? "bg-primary/12 text-primary"
                                : "text-text-2 hover:text-text-1 hover:bg-surface-elevated"
                        )}
                    >
                        <Settings className="w-[18px] h-[18px]" strokeWidth={1.8} />
                    </Link>
                </div>
            </nav>

            <NotificationDrawer open={showNotifications} onClose={() => setShowNotifications(false)} />
        </>
    );
};

export default NavRail;

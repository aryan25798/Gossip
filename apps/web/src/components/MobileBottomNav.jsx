import React from "react";
import { Link, useLocation } from "react-router-dom";
import { MessageCircle, Disc, Phone, Users, Settings } from "lucide-react";
import { cn } from "../lib/utils";
import { motion } from "framer-motion";
import { useNotification } from "../contexts/NotificationContext";

const MobileBottomNav = () => {
    const location = useLocation();
    const { unreadCount } = useNotification();

    const navItems = [
        { icon: MessageCircle, label: "Chats", path: "/" },
        { icon: Disc, label: "Status", path: "/status" },
        { icon: Phone, label: "Calls", path: "/calls" },
        { icon: Users, label: "Contacts", path: "/contacts" },
        { icon: Settings, label: "Settings", path: "/settings" },
    ];

    return (
        <nav
            aria-label="Mobile Navigation"
            className="md:hidden fixed bottom-0 left-0 right-0 h-20 px-2 pb-safe z-50 pointer-events-none flex items-center justify-center"
        >
            <div className="pointer-events-auto w-full h-16 rounded-[24px] glass flex justify-around items-center px-1.5">
                {navItems.map((item) => {
                    const isActive =
                        (item.path === "/" && location.pathname === "/") ||
                        (item.path === "/settings" && (location.pathname.startsWith("/settings") || location.pathname.startsWith("/profile"))) ||
                        (item.path !== "/" && item.path !== "/settings" && location.pathname.startsWith(item.path));
                    const IconComp = item.icon;
                    return (
                        <Link
                            key={item.label}
                            to={item.path}
                            className={cn(
                                "relative flex flex-col items-center justify-center flex-1 h-12 rounded-2xl transition-colors active:scale-95 min-w-0",
                                isActive ? "text-primary" : "text-text-2 hover:text-text-1"
                            )}
                        >
                            {isActive && (
                                <motion.div
                                    layoutId="mobileNavLiquidPill"
                                    className="absolute inset-x-1 inset-y-0.5 rounded-2xl bg-primary/12 dark:bg-primary/20 border border-primary/20 -z-10"
                                    transition={{ type: "spring", stiffness: 360, damping: 28 }}
                                />
                            )}
                            <div className="relative">
                                <IconComp className={cn("w-5 h-5 transition-transform", isActive && "scale-105")} />
                                {item.label === "Settings" && unreadCount > 0 && (
                                    <span className="absolute -top-1.5 -right-2 flex h-4 min-w-[16px] px-1 items-center justify-center rounded-full bg-rose-500 text-[9px] font-bold text-white shadow ring-1 ring-surface">
                                        {unreadCount > 99 ? "99+" : unreadCount}
                                    </span>
                                )}
                            </div>
                            <span className={cn("text-[10px] mt-0.5 font-semibold truncate max-w-full px-0.5", isActive ? "opacity-100" : "opacity-75")}>
                                {item.label}
                            </span>
                        </Link>
                    );
                })}
            </div>
        </nav>
    );
};

export default MobileBottomNav;

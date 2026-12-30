import React from "react";
import { Outlet, useLocation } from "react-router-dom";
import Sidebar from "../components/Sidebar";
import MobileBottomNav from "../components/MobileBottomNav";
import { cn } from "../lib/utils";
import NavRail from "../components/NavRail";
import { useMediaQuery } from "../hooks/useMediaQuery";
import UploadProgress from "../components/chat/UploadProgress";

const MainLayout = () => {
    const location = useLocation();
    const isMobile = useMediaQuery("(max-width: 767px)");
    const isTablet = useMediaQuery("(min-width: 768px) and (max-width: 1024px)");
    const isDesktop = useMediaQuery("(min-width: 1025px)");

    const isChatActive = location.pathname.startsWith("/c/") || location.pathname.startsWith("/chat/") || location.pathname.startsWith("/ai");
    const isRoot = location.pathname === "/";

    const showSidebar = !isMobile || isRoot;
    const showContent = !isMobile || !isRoot;

    return (
        <div className="flex h-[100dvh] w-full overflow-hidden bg-background text-text-1 font-sans antialiased selection:bg-primary/20 relative">

            {/* Nav Rail - Tablet & Desktop */}
            {!isMobile && <NavRail />}

            {/* Application Shell */}
            <div
                className={cn(
                    "flex-1 flex overflow-hidden relative transition-all duration-300 min-w-0",
                    isDesktop ? "p-2.5 gap-2.5 max-w-[1920px] mx-auto" : "w-full h-full"
                )}
            >
                {/* Sidebar Pane (Chat List) */}
                <aside
                    className={cn(
                        "flex-col relative z-30 shrink-0 h-full transition-all duration-300 overflow-hidden",
                        isDesktop && "rounded-[26px] border border-border/70 dark:border-white/10 shadow-premium bg-surface/85 backdrop-blur-xl",
                        !isDesktop && "border-r border-border/60 bg-surface-elevated/90",
                        isMobile
                            ? showSidebar
                                ? "w-full flex pb-20"
                                : "hidden"
                            : isTablet
                            ? "w-[310px] flex"
                            : "w-[380px] xl:w-[420px] flex"
                    )}
                >
                    <Sidebar />
                </aside>

                {/* Main Content Area */}
                {showContent && (
                    <main
                        className={cn(
                            "flex-1 flex flex-col relative min-w-0 overflow-hidden h-full",
                            isDesktop
                                ? "rounded-[26px] border border-border/70 dark:border-white/10 shadow-premium bg-surface/90 backdrop-blur-xl"
                                : "bg-surface"
                        )}
                    >
                        <div className="pointer-events-none absolute inset-0 -z-10 bg-gradient-to-br from-teal-500/[0.03] via-transparent to-blue-500/[0.04] dark:from-teal-400/[0.04] dark:to-indigo-500/[0.06]" />

                        <div
                            className={cn(
                                "flex-1 flex flex-col overflow-hidden relative w-full h-full min-w-0",
                                isMobile && !isChatActive && "pb-20"
                            )}
                        >
                            <Outlet />
                        </div>

                        <UploadProgress />
                    </main>
                )}
            </div>

            {/* Mobile Bottom Navigation */}
            {isMobile && !isChatActive && <MobileBottomNav />}
        </div>
    );
};

export default MainLayout;

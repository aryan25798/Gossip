import React, { useState, useEffect } from 'react';
import toast from 'react-hot-toast';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useAuth } from '../contexts/AuthContext';
import { useTheme } from '../contexts/ThemeContext';
import ErrorBoundary from '../components/ErrorBoundary';
import AdminOverview from '../components/admin/AdminOverview';
import UserRegistry from '../components/admin/UserRegistry';
import UserDossier from '../components/admin/UserDossier';
import ModerationQueue from '../components/admin/ModerationQueue';
import ConversationModeration from '../components/admin/ConversationModeration';
import Announcements from '../components/admin/Announcements';
import GodMap from '../components/admin/GodMap';
import AdminAuditLogs from '../components/admin/AdminAuditLogs';
import CallingDiagnostics from '../components/admin/CallingDiagnostics';
import AiOperations from '../components/admin/AiOperations';
import { Avatar } from '../components/ui/Avatar';
import { GossipLogo } from '../components/ui/LiquidIcon';
import {
    LayoutDashboard, Users, ShieldAlert, MessageSquare, Megaphone,
    MapPin, FileText, LogOut, Menu, X, ChevronRight, MessageCircle,
    PanelLeftClose, PanelLeftOpen, Activity, Bot, Sun, Moon
} from 'lucide-react';

export const AdminDashboard = () => {
    const [searchParams, setSearchParams] = useSearchParams();
    const activeTab = searchParams.get('tab') || 'overview';
    const [selectedUserDossier, setSelectedUserDossier] = useState(null);
    const [registryRefreshKey, setRegistryRefreshKey] = useState(0);
    const [isSidebarCollapsed, setIsSidebarCollapsed] = useState(false);
    const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);

    const navigate = useNavigate();
    const { logout, currentUser } = useAuth();
    const { resolvedTheme, toggleTheme } = useTheme();

    const isAuthorizedAdmin = Boolean(
        currentUser &&
        (currentUser.role === 'admin' || currentUser.role === 'superAdmin' || !!currentUser.isAdmin || !!currentUser.superAdmin)
    );

    useEffect(() => {
        if (currentUser && !isAuthorizedAdmin) {
            navigate('/', { replace: true });
        }
    }, [currentUser, isAuthorizedAdmin, navigate]);

    useEffect(() => {
        if (!isMobileMenuOpen) return;
        const onKeyDown = (e) => {
            if (e.key === 'Escape') setIsMobileMenuOpen(false);
        };
        document.addEventListener('keydown', onKeyDown);
        return () => document.removeEventListener('keydown', onKeyDown);
    }, [isMobileMenuOpen]);

    if (!isAuthorizedAdmin) {
        return null;
    }

    const setActiveTab = (tab) => {
        setSearchParams({ tab });
        setIsMobileMenuOpen(false);
    };

    const handleLogout = async () => {
        try {
            await logout();
            navigate('/login');
        } catch {
            toast.error('Failed to log out');
        }
    };

    const navItems = [
        { id: 'overview', label: 'Overview', icon: LayoutDashboard },
        { id: 'diagnostics', label: 'Calling & Realtime', icon: Activity },
        { id: 'ai', label: 'AI Operations', icon: Bot },
        { id: 'registry', label: 'User Registry', icon: Users },
        { id: 'moderation', label: 'Moderation Queue', icon: ShieldAlert },
        { id: 'conversations', label: 'Conversations & Groups', icon: MessageSquare },
        { id: 'announcements', label: 'Announcements', icon: Megaphone },
        { id: 'locations', label: 'Locations', icon: MapPin },
        { id: 'audit', label: 'Audit Log', icon: FileText },
    ];

    const currentTabObj = navItems.find((item) => item.id === activeTab) || navItems[0];

    return (
        <div className="flex h-[100dvh] w-full bg-background text-text-1 font-sans overflow-hidden">
            {/* Mobile Drawer Backdrop */}
            {isMobileMenuOpen && (
                <div
                    className="fixed inset-0 z-40 bg-black/50 backdrop-blur-sm lg:hidden animate-in fade-in duration-150"
                    onClick={() => setIsMobileMenuOpen(false)}
                />
            )}

            {/* Sidebar Navigation */}
            <aside
                aria-label="Admin Navigation"
                className={`
                    fixed lg:static inset-y-0 left-0 z-50 bg-surface border-r border-border flex flex-col shrink-0 transition-all duration-200 ease-in-out overflow-hidden
                    ${isSidebarCollapsed ? 'lg:w-[68px]' : 'lg:w-64'}
                    w-72 max-w-[85vw]
                    ${isMobileMenuOpen ? 'translate-x-0 shadow-2xl' : '-translate-x-full lg:translate-x-0'}
                `}
            >
                {/* Brand */}
                <div className="h-14 sm:h-16 px-4 border-b border-border flex items-center justify-between shrink-0 overflow-hidden">
                    <div className="flex items-center gap-2.5 overflow-hidden min-w-0">
                        <GossipLogo size={32} className="shrink-0" />
                        <div className={`min-w-0 ${isSidebarCollapsed ? 'lg:hidden' : 'block'}`}>
                            <h1 className="font-semibold text-sm tracking-tight text-text-1 leading-none truncate">
                                Gossip
                            </h1>
                            <span className="text-[10px] text-text-2 font-medium tracking-wide block mt-0.5 truncate">
                                Admin Console
                            </span>
                        </div>
                    </div>

                    <button
                        type="button"
                        onClick={() => setIsMobileMenuOpen(false)}
                        aria-label="Close navigation menu"
                        className="lg:hidden p-1.5 rounded-lg text-text-2 hover:text-text-1 hover:bg-surface-elevated shrink-0"
                    >
                        <X size={18} />
                    </button>
                </div>

                {/* Navigation Items */}
                <nav className="flex-1 p-2.5 space-y-0.5 overflow-y-auto custom-scrollbar overflow-x-hidden">
                    <div className={`px-3 py-1.5 text-[10px] font-semibold text-text-2 uppercase tracking-wider truncate ${isSidebarCollapsed ? 'lg:hidden' : 'block'}`}>
                        Administration
                    </div>

                    {navItems.map((item) => {
                        const Icon = item.icon;
                        const isActive = activeTab === item.id;
                        return (
                            <button
                                key={item.id}
                                type="button"
                                onClick={() => setActiveTab(item.id)}
                                title={item.label}
                                aria-current={isActive ? 'page' : undefined}
                                className={`
                                    w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-xs font-medium transition-colors group overflow-hidden
                                    ${isActive
                                        ? 'bg-primary text-primary-foreground font-semibold'
                                        : 'text-text-2 hover:bg-surface-elevated hover:text-text-1'
                                    }
                                    ${isSidebarCollapsed ? 'lg:justify-center lg:px-0' : ''}
                                `}
                            >
                                <Icon size={17} strokeWidth={1.8} className={`shrink-0 ${isActive ? 'text-primary-foreground' : 'text-text-2 group-hover:text-text-1'}`} />
                                <span className={`truncate ${isSidebarCollapsed ? 'lg:hidden' : 'inline'}`}>
                                    {item.label}
                                </span>
                            </button>
                        );
                    })}
                </nav>

                {/* Sidebar Footer */}
                <div className="p-2.5 border-t border-border bg-surface-elevated/50 shrink-0 space-y-0.5 overflow-hidden">
                    <button
                        type="button"
                        onClick={() => navigate('/')}
                        title="Open User App"
                        className={`w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-xs font-medium text-text-2 hover:text-text-1 hover:bg-surface-elevated transition-colors overflow-hidden ${
                            isSidebarCollapsed ? 'lg:justify-center lg:px-0' : ''
                        }`}
                    >
                        <MessageCircle size={16} className="text-primary shrink-0" />
                        <span className={`truncate ${isSidebarCollapsed ? 'lg:hidden' : 'inline'}`}>Open User Chat</span>
                    </button>

                    <button
                        type="button"
                        onClick={handleLogout}
                        title="Sign Out"
                        className={`w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-xs font-medium text-destructive hover:bg-destructive/10 transition-colors overflow-hidden ${
                            isSidebarCollapsed ? 'lg:justify-center lg:px-0' : ''
                        }`}
                    >
                        <LogOut size={16} className="shrink-0" />
                        <span className={`truncate ${isSidebarCollapsed ? 'lg:hidden' : 'inline'}`}>Sign Out</span>
                    </button>
                </div>
            </aside>

            {/* Main Content Area */}
            <div className="flex-1 flex flex-col h-full overflow-hidden min-w-0">
                {/* Header */}
                <header className="h-14 sm:h-16 bg-surface border-b border-border px-3 sm:px-5 flex items-center justify-between gap-2 shrink-0 w-full">
                    <div className="flex items-center gap-2 sm:gap-3 min-w-0">
                        <button
                            type="button"
                            onClick={() => setIsMobileMenuOpen(true)}
                            aria-label="Open navigation menu"
                            className="lg:hidden p-2 rounded-xl text-text-2 hover:text-text-1 hover:bg-surface-elevated shrink-0"
                        >
                            <Menu size={19} />
                        </button>

                        <button
                            type="button"
                            onClick={() => setIsSidebarCollapsed((c) => !c)}
                            aria-label={isSidebarCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
                            title={isSidebarCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
                            className="hidden lg:flex p-2 rounded-xl text-text-2 hover:text-text-1 hover:bg-surface-elevated transition-colors shrink-0"
                        >
                            {isSidebarCollapsed ? <PanelLeftOpen size={18} /> : <PanelLeftClose size={18} />}
                        </button>

                        <div className="hidden md:flex items-center gap-1.5 text-xs font-medium text-text-2 min-w-0 truncate">
                            <span className="shrink-0">Admin</span>
                            <ChevronRight size={13} className="text-text-2/70 shrink-0" />
                            <span className="font-semibold text-text-1 truncate">
                                {currentTabObj.label}
                            </span>
                        </div>

                        <span className="md:hidden font-semibold text-sm text-text-1 truncate">
                            {currentTabObj.label}
                        </span>
                    </div>

                    <div className="flex items-center gap-1.5 sm:gap-2.5 shrink-0">
                        <button
                            type="button"
                            onClick={toggleTheme}
                            aria-label={resolvedTheme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}
                            title={resolvedTheme === 'dark' ? 'Light mode' : 'Dark mode'}
                            className="p-2 rounded-xl text-text-2 hover:text-text-1 hover:bg-surface-elevated transition-colors shrink-0"
                        >
                            {resolvedTheme === 'dark' ? <Sun size={17} /> : <Moon size={17} />}
                        </button>

                        <button
                            type="button"
                            onClick={() => navigate('/')}
                            className="p-2 sm:px-3 sm:py-1.5 rounded-xl bg-surface-elevated border border-border hover:bg-border/40 text-xs font-medium text-text-1 transition-colors shrink-0 flex items-center gap-1.5"
                            title="Return to Gossip Messenger"
                            aria-label="Open User App"
                        >
                            <MessageCircle size={15} className="text-primary shrink-0" />
                            <span className="hidden sm:inline">User App</span>
                        </button>

                        <div className="flex items-center gap-2 shrink-0 pl-1">
                            <div className="text-right hidden sm:block max-w-[140px] truncate">
                                <p className="text-xs font-semibold text-text-1 leading-none truncate">
                                    {currentUser?.displayName || currentUser?.email?.split('@')[0] || 'Administrator'}
                                </p>
                                <span className="text-[10px] text-primary font-medium uppercase tracking-wider block mt-0.5 truncate">
                                    {currentUser?.role || 'admin'}
                                </span>
                            </div>
                            <Avatar
                                src={currentUser?.avatar_url || currentUser?.photoURL}
                                alt={currentUser?.displayName || 'Admin'}
                                fallback={(currentUser?.displayName || 'A')[0]}
                                size="sm"
                                className="w-8 h-8 rounded-full border border-border shrink-0"
                            />
                        </div>
                    </div>
                </header>

                {/* Active Module */}
                <main className="flex-1 overflow-hidden relative w-full min-h-0">
                    <ErrorBoundary key={activeTab}>
                        {activeTab === 'overview' && <AdminOverview />}
                        {activeTab === 'diagnostics' && <CallingDiagnostics />}
                        {activeTab === 'ai' && <AiOperations />}
                        {activeTab === 'registry' && <UserRegistry key={registryRefreshKey} onOpenDossier={setSelectedUserDossier} />}
                        {activeTab === 'moderation' && <ModerationQueue />}
                        {activeTab === 'conversations' && <ConversationModeration />}
                        {activeTab === 'announcements' && <Announcements />}
                        {activeTab === 'locations' && <GodMap />}
                        {activeTab === 'audit' && <AdminAuditLogs />}
                    </ErrorBoundary>
                </main>
            </div>

            {selectedUserDossier && (
                <UserDossier
                    user={selectedUserDossier}
                    onClose={() => setSelectedUserDossier(null)}
                    onRefreshList={() => setRegistryRefreshKey((k) => k + 1)}
                />
            )}
        </div>
    );
};

export default AdminDashboard;

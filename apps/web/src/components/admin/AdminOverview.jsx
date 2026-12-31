import React, { useEffect, useState, useCallback } from 'react';
import { adminService } from '../../services/adminService';
import {
    AreaChart, Area, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer
} from 'recharts';
import {
    Users, MessageSquare, PhoneCall, ShieldAlert, AlertTriangle,
    Database, HardDrive, CheckCircle2, RefreshCw, TrendingUp
} from 'lucide-react';

const StatCard = ({ title, value, subtext, icon: Icon, tone = 'primary', badge }) => {
    const toneClasses = {
        primary: 'bg-primary/10 text-primary',
        success: 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400',
        warning: 'bg-amber-500/10 text-amber-600 dark:text-amber-400',
        destructive: 'bg-rose-500/10 text-rose-600 dark:text-rose-400',
    }[tone] || 'bg-surface-elevated text-text-2';

    return (
        <div className="bg-surface rounded-2xl border border-border p-4 sm:p-5">
            <div className="flex items-center justify-between gap-2 mb-2.5">
                <span className="text-[11px] font-semibold text-text-2 uppercase tracking-wider truncate">
                    {title}
                </span>
                <div className={`p-2 rounded-xl shrink-0 ${toneClasses}`}>
                    <Icon size={16} strokeWidth={1.8} />
                </div>
            </div>
            <div className="flex items-baseline gap-2 flex-wrap">
                <span className="text-2xl font-semibold text-text-1 tracking-tight tabular-nums">
                    {typeof value === 'number' ? value.toLocaleString() : value}
                </span>
                {badge && (
                    <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-surface-elevated text-text-2 border border-border">
                        {badge}
                    </span>
                )}
            </div>
            {subtext && (
                <p className="text-xs text-text-2 mt-1.5 truncate">{subtext}</p>
            )}
        </div>
    );
};

export const AdminOverview = () => {
    const [stats, setStats] = useState(null);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState(null);
    const [timeRange, setTimeRange] = useState(30);

    const loadStats = useCallback(async () => {
        setLoading(true);
        setError(null);
        try {
            const data = await adminService.getStats(timeRange);
            setStats(data);
        } catch (err) {
            setError(err.message || 'Failed to retrieve system telemetry.');
        } finally {
            setLoading(false);
        }
    }, [timeRange]);

    useEffect(() => {
        loadStats();
    }, [loadStats]);

    if (loading && !stats) {
        return (
            <div className="p-4 sm:p-6 md:p-8 space-y-4 sm:space-y-6 h-full overflow-y-auto">
                <div className="h-7 w-40 bg-surface-elevated rounded-lg animate-pulse" />
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
                    {[1, 2, 3, 4, 5, 6, 7, 8].map((i) => (
                        <div key={i} className="h-28 bg-surface border border-border rounded-2xl animate-pulse" />
                    ))}
                </div>
                <div className="h-72 bg-surface border border-border rounded-2xl animate-pulse" />
            </div>
        );
    }

    if (error) {
        return (
            <div className="p-4 sm:p-8 flex items-center justify-center h-full">
                <div className="max-w-md w-full bg-surface border border-border rounded-2xl p-6 text-center">
                    <AlertTriangle size={28} className="mx-auto text-destructive mb-3" />
                    <h3 className="text-sm font-semibold text-text-1 mb-1">Failed to Load Overview</h3>
                    <p className="text-xs text-text-2 mb-4">{error}</p>
                    <button
                        type="button"
                        onClick={loadStats}
                        className="px-4 py-2 bg-primary text-primary-foreground rounded-xl text-xs font-semibold hover:opacity-90 transition-opacity"
                    >
                        Retry
                    </button>
                </div>
            </div>
        );
    }

    return (
        <div className="p-4 sm:p-6 md:p-8 space-y-5 sm:space-y-6 h-full overflow-y-auto custom-scrollbar bg-background">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                    <h2 className="text-xl font-semibold text-text-1 tracking-tight">Overview</h2>
                    <p className="text-xs text-text-2 mt-0.5">
                        Platform metrics, active workloads, and infrastructure health.
                    </p>
                </div>

                <div className="flex items-center gap-2 self-start sm:self-auto">
                    <div className="flex items-center bg-surface border border-border rounded-xl p-1 text-xs">
                        {[
                            { label: '7D', value: 7 },
                            { label: '30D', value: 30 },
                            { label: '90D', value: 90 },
                        ].map((t) => (
                            <button
                                key={t.value}
                                type="button"
                                onClick={() => setTimeRange(t.value)}
                                className={`px-3 py-1.5 rounded-lg font-medium transition-colors ${
                                    timeRange === t.value
                                        ? 'bg-primary text-primary-foreground'
                                        : 'text-text-2 hover:text-text-1'
                                }`}
                            >
                                {t.label}
                            </button>
                        ))}
                    </div>

                    <button
                        type="button"
                        onClick={loadStats}
                        disabled={loading}
                        aria-label="Refresh metrics"
                        title="Refresh metrics"
                        className="p-2 rounded-xl bg-surface border border-border text-text-2 hover:text-text-1 transition-colors"
                    >
                        <RefreshCw size={15} className={loading ? 'animate-spin' : ''} />
                    </button>
                </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
                <StatCard
                    title="Total Users"
                    value={stats?.totalUsers || 0}
                    subtext={`+${stats?.newUsersRange || 0} in last ${timeRange}d`}
                    icon={Users}
                    tone="primary"
                />
                <StatCard
                    title="Active Users (24h)"
                    value={stats?.activeUsers24h || 0}
                    subtext="Seen within last 24 hours"
                    icon={CheckCircle2}
                    tone="success"
                />
                <StatCard
                    title="Total Messages"
                    value={stats?.totalMessages || 0}
                    subtext="Total messages stored"
                    icon={MessageSquare}
                    tone="primary"
                />
                <StatCard
                    title="Voice & Video Calls"
                    value={stats?.totalCalls || 0}
                    subtext="Recorded call sessions"
                    icon={PhoneCall}
                    tone="warning"
                />
                <StatCard
                    title="Pending Reports"
                    value={stats?.pendingReports || 0}
                    subtext={stats?.pendingReports > 0 ? 'Requires moderator review' : 'No pending reports'}
                    icon={ShieldAlert}
                    tone={stats?.pendingReports > 0 ? 'destructive' : 'success'}
                    badge={stats?.pendingReports > 0 ? 'Action needed' : 'Clear'}
                />
                <StatCard
                    title="Deletion Requests"
                    value={stats?.pendingDeletions || 0}
                    subtext="Pending erasure review"
                    icon={AlertTriangle}
                    tone={stats?.pendingDeletions > 0 ? 'warning' : 'success'}
                    badge={stats?.pendingDeletions > 0 ? 'Pending' : 'Clear'}
                />
                <StatCard
                    title="Conversations"
                    value={stats?.totalChats || 0}
                    subtext={`${stats?.totalGroups ?? 0} group${(stats?.totalGroups ?? 0) === 1 ? '' : 's'}`}
                    icon={MessageSquare}
                    tone="primary"
                />
                <StatCard
                    title="System Status"
                    value={stats?.systemHealth?.database ? 'Healthy' : 'Degraded'}
                    subtext={`DB ${stats?.systemHealth?.databaseLatency || '—'} · Storage ${stats?.systemHealth?.storageLatency || '—'}`}
                    icon={CheckCircle2}
                    tone={stats?.systemHealth?.database ? 'success' : 'destructive'}
                />
            </div>

            <div className="bg-surface border border-border rounded-2xl p-4 sm:p-6 min-w-0 overflow-hidden">
                <div className="mb-4 sm:mb-5">
                    <h3 className="text-sm font-semibold text-text-1 flex items-center gap-2">
                        <TrendingUp size={16} className="text-primary" />
                        <span>User Registrations</span>
                    </h3>
                    <p className="text-xs text-text-2 mt-0.5">
                        Daily sign-ups over the last {timeRange} days.
                    </p>
                </div>

                <div className="h-56 sm:h-64 w-full min-w-0 overflow-hidden">
                    {stats?.charts?.userGrowth?.length > 0 ? (
                        <ResponsiveContainer width="100%" height="100%">
                            <AreaChart data={stats.charts.userGrowth} margin={{ top: 8, right: 8, left: -24, bottom: 0 }}>
                                <defs>
                                    <linearGradient id="growthGrad" x1="0" y1="0" x2="0" y2="1">
                                        <stop offset="5%" stopColor="#0ea091" stopOpacity={0.22} />
                                        <stop offset="95%" stopColor="#0ea091" stopOpacity={0} />
                                    </linearGradient>
                                </defs>
                                <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#64748b" opacity={0.18} />
                                <XAxis dataKey="date" tick={{ fontSize: 11, fill: '#94a3b8' }} axisLine={false} tickLine={false} />
                                <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: '#94a3b8' }} axisLine={false} tickLine={false} />
                                <Tooltip
                                    contentStyle={{
                                        backgroundColor: '#0f172a',
                                        borderColor: '#334155',
                                        borderRadius: '10px',
                                        color: '#f8fafc',
                                        fontSize: '12px',
                                    }}
                                />
                                <Area type="monotone" dataKey="count" stroke="#0ea091" strokeWidth={2} fill="url(#growthGrad)" />
                            </AreaChart>
                        </ResponsiveContainer>
                    ) : (
                        <div className="h-full flex items-center justify-center text-xs text-text-2">
                            No registrations recorded in the last {timeRange} days.
                        </div>
                    )}
                </div>
            </div>

            <div className="space-y-3">
                <h3 className="text-[11px] font-semibold text-text-2 uppercase tracking-wider">
                    Infrastructure Health
                </h3>
                <div className="grid grid-cols-1 md:grid-cols-3 gap-3 sm:gap-4">
                    <div className="bg-surface border border-border rounded-2xl p-4 flex items-center justify-between gap-3">
                        <div className="flex items-center gap-3 min-w-0">
                            <div className="p-2.5 rounded-xl bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 shrink-0">
                                <Database size={17} />
                            </div>
                            <div className="min-w-0">
                                <h4 className="text-sm font-semibold text-text-1 truncate">PostgreSQL</h4>
                                <p className="text-xs text-text-2 font-mono truncate">
                                    {stats?.systemHealth?.databaseLatency || '—'}
                                </p>
                            </div>
                        </div>
                        <span className={`text-[11px] font-semibold px-2.5 py-1 rounded-full shrink-0 ${
                            stats?.systemHealth?.database
                                ? 'text-emerald-600 dark:text-emerald-400 bg-emerald-500/10'
                                : 'text-destructive bg-destructive/10'
                        }`}>
                            {stats?.systemHealth?.database ? 'Healthy' : 'Degraded'}
                        </span>
                    </div>

                    <div className="bg-surface border border-border rounded-2xl p-4 flex items-center justify-between gap-3">
                        <div className="flex items-center gap-3 min-w-0">
                            <div className="p-2.5 rounded-xl bg-primary/10 text-primary shrink-0">
                                <RefreshCw size={17} />
                            </div>
                            <div className="min-w-0">
                                <h4 className="text-sm font-semibold text-text-1 truncate">WebSocket Gateway</h4>
                                <p className="text-xs text-text-2 font-mono truncate">
                                    {stats?.systemHealth?.realtime
                                        ? `${stats?.systemHealth?.connectedUsers ?? 0} users · ${stats?.systemHealth?.activeSockets ?? 0} sockets`
                                        : 'Unavailable'}
                                </p>
                            </div>
                        </div>
                        <span className={`text-[11px] font-semibold px-2.5 py-1 rounded-full shrink-0 ${
                            stats?.systemHealth?.realtime
                                ? 'text-emerald-600 dark:text-emerald-400 bg-emerald-500/10'
                                : 'text-text-2 bg-surface-elevated'
                        }`}>
                            {stats?.systemHealth?.realtime ? 'Connected' : 'Offline'}
                        </span>
                    </div>

                    <div className="bg-surface border border-border rounded-2xl p-4 flex items-center justify-between gap-3">
                        <div className="flex items-center gap-3 min-w-0">
                            <div className="p-2.5 rounded-xl bg-primary/10 text-primary shrink-0">
                                <HardDrive size={17} />
                            </div>
                            <div className="min-w-0">
                                <h4 className="text-sm font-semibold text-text-1 truncate">Media Storage</h4>
                                <p className="text-xs text-text-2 font-mono truncate">
                                    {stats?.systemHealth?.storageLatency || '—'}
                                </p>
                            </div>
                        </div>
                        <span className={`text-[11px] font-semibold px-2.5 py-1 rounded-full shrink-0 ${
                            stats?.systemHealth?.storage
                                ? 'text-emerald-600 dark:text-emerald-400 bg-emerald-500/10'
                                : 'text-destructive bg-destructive/10'
                        }`}>
                            {stats?.systemHealth?.storage ? 'Available' : 'Unavailable'}
                        </span>
                    </div>
                </div>
            </div>
        </div>
    );
};

export default AdminOverview;

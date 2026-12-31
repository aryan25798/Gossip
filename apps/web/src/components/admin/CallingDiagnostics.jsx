import React, { useState, useEffect, useCallback } from 'react';
import { adminService } from '../../services/adminService';
import { format } from 'date-fns';
import {
    PhoneCall, Video, CheckCircle2, AlertTriangle, Clock,
    Radio, RefreshCw, Activity
} from 'lucide-react';

function formatDuration(sec = 0) {
    if (!sec || sec <= 0) return '0s';
    const m = Math.floor(sec / 60);
    const s = Math.round(sec % 60);
    return m > 0 ? `${m}m ${s}s` : `${s}s`;
}

export const CallingDiagnostics = () => {
    const [data, setData] = useState(null);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState(null);
    const [rangeDays, setRangeDays] = useState(7);

    const loadDiagnostics = useCallback(async () => {
        setLoading(true);
        setError(null);
        try {
            const res = await adminService.getCallDiagnostics(rangeDays);
            setData(res);
        } catch (err) {
            setError(err.message || 'Failed to load calling diagnostics.');
        } finally {
            setLoading(false);
        }
    }, [rangeDays]);

    useEffect(() => {
        loadDiagnostics();
    }, [loadDiagnostics]);

    const breakdownEntries = Object.entries(data?.terminationBreakdown || {})
        .sort(([, a], [, b]) => b - a);
    const maxBreakdown = Math.max(1, ...breakdownEntries.map(([, v]) => v));

    return (
        <div className="p-4 sm:p-6 md:p-8 space-y-5 sm:space-y-6 h-full overflow-y-auto custom-scrollbar bg-background">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                    <h2 className="text-xl font-semibold text-text-1 tracking-tight">
                        Calling &amp; Realtime Diagnostics
                    </h2>
                    <p className="text-xs text-text-2 mt-0.5">
                        Call completion rates, termination metadata, and live WebSocket gateway status. No media content is exposed.
                    </p>
                </div>

                <div className="flex items-center gap-2">
                    <div className="flex items-center bg-surface border border-border rounded-xl p-1 text-xs">
                        {[
                            { label: '24h', value: 1 },
                            { label: '7D', value: 7 },
                            { label: '30D', value: 30 },
                        ].map((t) => (
                            <button
                                key={t.value}
                                type="button"
                                onClick={() => setRangeDays(t.value)}
                                className={`px-3 py-1.5 rounded-lg font-medium transition-colors ${
                                    rangeDays === t.value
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
                        onClick={loadDiagnostics}
                        disabled={loading}
                        aria-label="Refresh diagnostics"
                        className="p-2 rounded-xl bg-surface border border-border text-text-2 hover:text-text-1 transition-colors"
                    >
                        <RefreshCw size={16} strokeWidth={1.8} className={loading ? 'animate-spin' : ''} />
                    </button>
                </div>
            </div>

            {error && (
                <div className="p-4 rounded-xl bg-destructive/10 border border-destructive/20 text-destructive text-xs flex items-center justify-between gap-3">
                    <div className="flex items-center gap-2 min-w-0">
                        <AlertTriangle size={16} className="shrink-0" />
                        <span className="break-words">{error}</span>
                    </div>
                    <button
                        type="button"
                        onClick={loadDiagnostics}
                        className="px-3 py-1 rounded-lg bg-destructive text-white font-semibold shrink-0"
                    >
                        Retry
                    </button>
                </div>
            )}

            {loading && !data ? (
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
                    {[1, 2, 3, 4].map((i) => (
                        <div key={i} className="h-28 rounded-2xl bg-surface border border-border animate-pulse" />
                    ))}
                </div>
            ) : (
            <>

            {/* Live Realtime Gateway Card */}
            <div className="bg-surface border border-border rounded-2xl p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div className="flex items-center gap-3">
                    <div className="p-2.5 rounded-xl bg-primary/10 text-primary">
                        <Radio size={18} strokeWidth={1.8} />
                    </div>
                    <div>
                        <h3 className="text-sm font-semibold text-text-1">WebSocket Signaling Gateway</h3>
                        <p className="text-xs text-text-2 mt-0.5">
                            {data?.realtime?.status === 'operational'
                                ? `${data.realtime.connectedUsers} active user(s) · ${data.realtime.activeSockets} open socket(s)`
                                : 'Backend WebSocket metrics unavailable in direct Supabase mode.'}
                        </p>
                    </div>
                </div>
                <span
                    className={`self-start sm:self-center text-[11px] font-semibold px-2.5 py-1 rounded-full ${
                        data?.realtime?.status === 'operational'
                            ? 'bg-success/10 text-success'
                            : 'bg-muted text-text-2'
                    }`}
                >
                    {data?.realtime?.status === 'operational' ? 'Operational' : 'Unavailable'}
                </span>
            </div>

            {/* KPI Cards */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                <div className="bg-surface border border-border rounded-2xl p-5">
                    <div className="flex items-center justify-between mb-2">
                        <span className="text-xs font-medium text-text-2">Total Calls</span>
                        <PhoneCall size={16} strokeWidth={1.8} className="text-text-2" />
                    </div>
                    <div className="text-2xl font-semibold text-text-1">{(data?.totalCalls ?? 0).toLocaleString()}</div>
                    <p className="text-xs text-text-2 mt-1.5 flex items-center gap-2">
                        <span>{data?.voiceCalls ?? 0} voice</span>
                        <span>·</span>
                        <span className="inline-flex items-center gap-1"><Video size={12} /> {data?.videoCalls ?? 0} video</span>
                    </p>
                </div>

                <div className="bg-surface border border-border rounded-2xl p-5">
                    <div className="flex items-center justify-between mb-2">
                        <span className="text-xs font-medium text-text-2">Connection Rate</span>
                        <CheckCircle2 size={16} strokeWidth={1.8} className="text-success" />
                    </div>
                    <div className="text-2xl font-semibold text-text-1">{data?.successRatePct ?? 0}%</div>
                    <p className="text-xs text-text-2 mt-1.5">
                        {data?.connectedCalls ?? 0} connected or completed
                    </p>
                </div>

                <div className="bg-surface border border-border rounded-2xl p-5">
                    <div className="flex items-center justify-between mb-2">
                        <span className="text-xs font-medium text-text-2">Missed &amp; Failed</span>
                        <AlertTriangle size={16} strokeWidth={1.8} className="text-warning" />
                    </div>
                    <div className="text-2xl font-semibold text-text-1">
                        {((data?.missedCalls ?? 0) + (data?.failedCalls ?? 0)).toLocaleString()}
                    </div>
                    <p className="text-xs text-text-2 mt-1.5">
                        {data?.missedCalls ?? 0} missed · {data?.failedCalls ?? 0} failed · {data?.rejectedCalls ?? 0} rejected
                    </p>
                </div>

                <div className="bg-surface border border-border rounded-2xl p-5">
                    <div className="flex items-center justify-between mb-2">
                        <span className="text-xs font-medium text-text-2">Average Duration</span>
                        <Clock size={16} strokeWidth={1.8} className="text-text-2" />
                    </div>
                    <div className="text-2xl font-semibold text-text-1">{formatDuration(data?.avgDurationSec)}</div>
                    <p className="text-xs text-text-2 mt-1.5">
                        {data?.cancelledCalls ?? 0} cancelled before answer
                    </p>
                </div>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
                {/* Termination Breakdown */}
                <div className="bg-surface border border-border rounded-2xl p-5 space-y-4">
                    <div className="flex items-center gap-2">
                        <Activity size={16} strokeWidth={1.8} className="text-primary" />
                        <h3 className="text-sm font-semibold text-text-1">Outcome Breakdown</h3>
                    </div>

                    {breakdownEntries.length === 0 ? (
                        <p className="text-xs text-text-2 py-6 text-center">No call records in this time range.</p>
                    ) : (
                        <div className="space-y-3">
                            {breakdownEntries.map(([label, count]) => (
                                <div key={label} className="space-y-1">
                                    <div className="flex items-center justify-between text-xs">
                                        <span className="font-medium text-text-1">{label}</span>
                                        <span className="text-text-2 font-mono">{count}</span>
                                    </div>
                                    <div className="h-2 rounded-full bg-surface-elevated overflow-hidden">
                                        <div
                                            className="h-full rounded-full bg-primary transition-all"
                                            style={{ width: `${Math.max(4, Math.round((count / maxBreakdown) * 100))}%` }}
                                        />
                                    </div>
                                </div>
                            ))}
                        </div>
                    )}
                </div>

                {/* Recent Interrupted / Failed Calls */}
                <div className="lg:col-span-2 bg-surface border border-border rounded-2xl overflow-hidden">
                    <div className="px-4 sm:px-5 py-3.5 border-b border-border flex items-center justify-between">
                        <h3 className="text-sm font-semibold text-text-1">Recent Interrupted Calls</h3>
                        <span className="text-[11px] text-text-2">Metadata only</span>
                    </div>

                    {/* Desktop Table */}
                    <div className="hidden md:block overflow-x-auto">
                        <table className="w-full text-left text-xs">
                            <thead className="bg-surface-elevated text-text-2 uppercase tracking-wider text-[10px]">
                                <tr>
                                    <th className="px-4 py-3 font-semibold">Call ID</th>
                                    <th className="px-4 py-3 font-semibold">Type</th>
                                    <th className="px-4 py-3 font-semibold">Status</th>
                                    <th className="px-4 py-3 font-semibold">Reason</th>
                                    <th className="px-4 py-3 font-semibold">Time</th>
                                </tr>
                            </thead>
                            <tbody className="divide-y divide-border">
                                {!data?.recentFailedCalls?.length ? (
                                    <tr>
                                        <td colSpan={5} className="px-4 py-8 text-center text-text-2">
                                            No failed, missed, or rejected calls in this period.
                                        </td>
                                    </tr>
                                ) : (
                                    data.recentFailedCalls.map((call) => (
                                        <tr key={call.id} className="hover:bg-surface-elevated/60 transition-colors">
                                            <td className="px-4 py-3 font-mono text-text-2">{String(call.id).slice(0, 8)}…</td>
                                            <td className="px-4 py-3 capitalize text-text-1">{call.callType}</td>
                                            <td className="px-4 py-3">
                                                <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-amber-500/15 text-amber-600 dark:text-amber-400">
                                                    {call.status}
                                                </span>
                                            </td>
                                            <td className="px-4 py-3 text-text-2">{call.terminationReason || '—'}</td>
                                            <td className="px-4 py-3 text-text-2 whitespace-nowrap">
                                                {call.createdAt ? format(new Date(call.createdAt), 'MMM d, HH:mm') : '—'}
                                            </td>
                                        </tr>
                                    ))
                                )}
                            </tbody>
                        </table>
                    </div>

                    {/* Mobile Cards */}
                    <div className="md:hidden divide-y divide-border">
                        {!data?.recentFailedCalls?.length ? (
                            <p className="px-4 py-8 text-center text-xs text-text-2">
                                No failed, missed, or rejected calls in this period.
                            </p>
                        ) : (
                            data.recentFailedCalls.map((call) => (
                                <div key={call.id} className="p-3.5 space-y-1.5 text-xs">
                                    <div className="flex items-center justify-between gap-2">
                                        <span className="font-mono text-text-2">{String(call.id).slice(0, 8)}… · <span className="capitalize text-text-1">{call.callType}</span></span>
                                        <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-amber-500/15 text-amber-600 dark:text-amber-400 shrink-0">
                                            {call.status}
                                        </span>
                                    </div>
                                    <div className="flex items-center justify-between gap-2 text-[11px] text-text-2">
                                        <span className="truncate">{call.terminationReason || '—'}</span>
                                        <span className="shrink-0">{call.createdAt ? format(new Date(call.createdAt), 'MMM d, HH:mm') : '—'}</span>
                                    </div>
                                </div>
                            ))
                        )}
                    </div>
                </div>
            </div>
            </>
            )}
        </div>
    );
};

export default CallingDiagnostics;

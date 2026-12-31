import React, { useState, useEffect, useCallback } from 'react';
import toast from 'react-hot-toast';
import { Bot, RefreshCw, Activity, AlertTriangle, CheckCircle2, XCircle, Loader2, ShieldCheck } from 'lucide-react';
import { adminService } from '../../services/adminService';
import { cn } from '../../lib/utils';

export default function AiOperations() {
    const [rangeDays, setRangeDays] = useState(7);
    const [data, setData] = useState(null);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState(null);
    const [testingProvider, setTestingProvider] = useState(null);
    const [testResults, setTestResults] = useState({});

    const loadOverview = useCallback(async (days = rangeDays) => {
        setLoading(true);
        setError(null);
        try {
            const res = await adminService.getAiOverview(days);
            setData(res);
        } catch (err) {
            setError(err?.message || 'Unable to load AI operations data');
        } finally {
            setLoading(false);
        }
    }, [rangeDays]);

    useEffect(() => {
        loadOverview(rangeDays);
    }, [rangeDays, loadOverview]);

    const handleTestProvider = async (provider) => {
        setTestingProvider(provider);
        try {
            const res = await adminService.testAiProvider(provider);
            setTestResults((prev) => ({ ...prev, [provider]: res }));
            if (res?.ok) {
                toast.success(`${provider} healthy (${res.latencyMs}ms)`);
            } else {
                toast.error(res?.error || `${provider} connection failed`);
            }
        } catch (err) {
            toast.error(err?.message || `Failed to test ${provider}`);
        } finally {
            setTestingProvider(null);
        }
    };

    const status = data?.status || null;
    const usage = data?.usage || null;
    const providers = status?.providers || {};

    return (
        <div className="h-full overflow-y-auto custom-scrollbar p-4 sm:p-6 space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-3">
                    <div className="w-10 h-10 rounded-xl bg-primary/12 text-primary flex items-center justify-center">
                        <Bot size={20} strokeWidth={1.8} />
                    </div>
                    <div>
                        <h2 className="text-lg font-bold text-text-1">AI Operations Console</h2>
                        <p className="text-xs text-text-2">Provider health, usage metrics, and fallback telemetry. Zero user prompts or secrets exposed.</p>
                    </div>
                </div>

                <div className="flex items-center gap-2">
                    <select
                        aria-label="Time range"
                        value={rangeDays}
                        onChange={(e) => setRangeDays(Number(e.target.value))}
                        className="px-3 py-1.5 rounded-xl bg-surface border border-border text-xs text-text-1"
                    >
                        <option value={1}>Last 24h</option>
                        <option value={7}>Last 7 days</option>
                        <option value={30}>Last 30 days</option>
                    </select>
                    <button
                        type="button"
                        onClick={() => loadOverview(rangeDays)}
                        disabled={loading}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-surface border border-border hover:bg-surface-elevated text-xs font-medium text-text-1 disabled:opacity-50"
                    >
                        <RefreshCw size={13} className={loading ? 'animate-spin' : ''} />
                        Refresh
                    </button>
                </div>
            </div>

            {error && (
                <div className="p-3.5 rounded-xl bg-destructive/10 border border-destructive/20 text-destructive text-xs flex items-center justify-between gap-3">
                    <div className="flex items-center gap-2 min-w-0">
                        <AlertTriangle size={15} className="shrink-0" />
                        <span className="break-words">{error}</span>
                    </div>
                    <button
                        type="button"
                        onClick={() => loadOverview(rangeDays)}
                        className="px-3 py-1 rounded-lg bg-destructive text-white font-semibold shrink-0"
                    >
                        Retry
                    </button>
                </div>
            )}

            {loading && !data ? (
                <div className="p-10 flex items-center justify-center text-xs text-text-2 gap-2">
                    <Loader2 size={16} className="animate-spin" />
                    <span>Loading AI telemetry...</span>
                </div>
            ) : (
                <>
                    {/* Provider Health Cards */}
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                        {['openai', 'gemini'].map((pid) => {
                            const info = providers[pid];
                            const test = testResults[pid];
                            const configured = Boolean(info?.configured);
                            return (
                                <div key={pid} className="p-4 rounded-2xl bg-surface border border-border space-y-3">
                                    <div className="flex items-center justify-between gap-2">
                                        <div className="min-w-0">
                                            <h3 className="text-sm font-semibold text-text-1 capitalize">{pid}</h3>
                                            <p className="text-[11px] text-text-2 truncate">
                                                Model: <span className="font-mono">{info?.defaultModel || '—'}</span>
                                            </p>
                                        </div>
                                        <span
                                            className={cn(
                                                'inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[10px] font-semibold',
                                                configured
                                                    ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400'
                                                    : 'bg-surface-elevated text-text-2'
                                            )}
                                        >
                                            {configured ? <CheckCircle2 size={12} /> : <XCircle size={12} />}
                                            {configured ? 'Configured' : 'Not configured'}
                                        </span>
                                    </div>

                                    {test && (
                                        <div className={cn('text-[11px] px-2.5 py-1.5 rounded-lg', test.ok ? 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400' : 'bg-rose-500/10 text-rose-500')}>
                                            {test.ok ? `Connection OK · ${test.latencyMs}ms` : test.error || 'Connection failed'}
                                        </div>
                                    )}

                                    <div className="flex items-center justify-between pt-1">
                                        <span className="text-[11px] text-text-2">
                                            Fallback: {status?.fallbackEnabled ? 'Enabled' : 'Disabled'}
                                        </span>
                                        <button
                                            type="button"
                                            disabled={!configured || testingProvider === pid}
                                            onClick={() => handleTestProvider(pid)}
                                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-surface-elevated border border-border text-xs font-medium text-text-1 hover:bg-primary/10 hover:text-primary disabled:opacity-40"
                                        >
                                            {testingProvider === pid ? <Loader2 size={12} className="animate-spin" /> : <Activity size={12} />}
                                            Test Connection
                                        </button>
                                    </div>
                                </div>
                            );
                        })}
                    </div>

                    {/* Schema Notice */}
                    {usage && !usage.schemaReady && (
                        <div className="p-3.5 rounded-xl bg-amber-500/10 border border-amber-500/25 text-xs text-amber-600 dark:text-amber-400 flex items-center gap-2">
                            <AlertTriangle size={15} className="shrink-0" />
                            <span>Run migration <span className="font-mono font-semibold">0007_ai_ecosystem.up.sql</span> in Supabase to activate persistent AI usage metrics.</span>
                        </div>
                    )}

                    {/* Summary Metrics */}
                    <div className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-6 gap-3">
                        {[
                            { label: 'Total Requests', value: (usage?.totalRequests ?? 0).toLocaleString() },
                            { label: 'Succeeded', value: (usage?.successRequests ?? 0).toLocaleString() },
                            { label: 'Failed', value: (usage?.failedRequests ?? 0).toLocaleString() },
                            { label: 'Fallbacks', value: (usage?.fallbackRequests ?? 0).toLocaleString() },
                            { label: 'Avg Latency', value: `${usage?.avgLatencyMs ?? 0}ms` },
                            { label: 'Total Tokens', value: (usage?.totalTokens ?? 0).toLocaleString() },
                        ].map((m) => (
                            <div key={m.label} className="p-4 rounded-2xl bg-surface border border-border">
                                <p className="text-[11px] font-medium text-text-2 truncate">{m.label}</p>
                                <p className="text-xl font-semibold text-text-1 mt-1 tabular-nums">{m.value}</p>
                            </div>
                        ))}
                    </div>

                    {/* Feature & Provider Breakdown */}
                    <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                        <div className="p-4 rounded-2xl bg-surface border border-border space-y-3">
                            <h3 className="text-xs font-bold uppercase tracking-wider text-text-2">Requests by Feature</h3>
                            {Object.keys(usage?.byFeature || {}).length === 0 ? (
                                <p className="text-xs text-text-2">No AI requests recorded in this range.</p>
                            ) : (
                                <div className="space-y-2">
                                    {Object.entries(usage.byFeature).map(([feature, count]) => (
                                        <div key={feature} className="flex items-center justify-between text-xs py-1 border-b border-border/40 last:border-0">
                                            <span className="font-mono text-text-1">{feature}</span>
                                            <span className="font-semibold text-text-1">{count}</span>
                                        </div>
                                    ))}
                                </div>
                            )}
                        </div>

                        <div className="p-4 rounded-2xl bg-surface border border-border space-y-3">
                            <h3 className="text-xs font-bold uppercase tracking-wider text-text-2">Recent Error Codes</h3>
                            {(usage?.recentErrors || []).length === 0 ? (
                                <div className="flex items-center gap-2 text-xs text-emerald-600 dark:text-emerald-400">
                                    <ShieldCheck size={14} />
                                    <span>No AI failures recorded in this range.</span>
                                </div>
                            ) : (
                                <div className="space-y-2 max-h-56 overflow-y-auto custom-scrollbar">
                                    {usage.recentErrors.map((e, i) => (
                                        <div key={`${e.createdAt}-${i}`} className="flex items-center justify-between gap-2 text-xs py-1.5 border-b border-border/40 last:border-0">
                                            <div className="min-w-0">
                                                <span className="font-mono text-rose-500 font-semibold">{e.errorCode}</span>
                                                <span className="text-text-2 ml-2">{e.provider} · {e.feature}</span>
                                            </div>
                                            <span className="text-[10px] text-text-2 shrink-0">
                                                {e.createdAt ? new Date(e.createdAt).toLocaleString() : ''}
                                            </span>
                                        </div>
                                    ))}
                                </div>
                            )}
                        </div>
                    </div>
                </>
            )}
        </div>
    );
}

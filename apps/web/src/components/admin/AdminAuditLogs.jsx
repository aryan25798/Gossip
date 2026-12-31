import React, { useState, useEffect, useCallback, useRef } from 'react';
import { adminService } from '../../services/adminService';
import { Pagination } from '../ui/Pagination';
import { format } from 'date-fns';
import { RefreshCw, X, Search, Download, AlertTriangle } from 'lucide-react';

export const AdminAuditLogs = () => {
    const [logs, setLogs] = useState([]);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState(null);
    const [page, setPage] = useState(1);
    const [pageSize, setPageSize] = useState(20);
    const [totalCount, setTotalCount] = useState(0);
    const [actionFilter, setActionFilter] = useState('all');
    const [searchInput, setSearchInput] = useState('');
    const [debouncedSearch, setDebouncedSearch] = useState('');
    const [selectedLog, setSelectedLog] = useState(null);
    const reqSeqRef = useRef(0);

    useEffect(() => {
        const t = setTimeout(() => {
            setDebouncedSearch(searchInput.trim());
            setPage(1);
        }, 350);
        return () => clearTimeout(t);
    }, [searchInput]);

    useEffect(() => {
        if (!selectedLog) return;
        const onKey = (e) => {
            if (e.key === 'Escape') setSelectedLog(null);
        };
        document.addEventListener('keydown', onKey);
        return () => document.removeEventListener('keydown', onKey);
    }, [selectedLog]);

    const fetchLogs = useCallback(async () => {
        const seq = ++reqSeqRef.current;
        setLoading(true);
        setError(null);
        try {
            const res = await adminService.getAuditLogsPaginated({
                page,
                pageSize,
                action: actionFilter,
                search: debouncedSearch,
            });
            if (seq !== reqSeqRef.current) return;
            setLogs(Array.isArray(res.logs) ? res.logs : []);
            setTotalCount(Number(res.totalCount || 0));
        } catch (err) {
            if (seq !== reqSeqRef.current) return;
            setError(err.message || 'Failed to load audit logs.');
        } finally {
            if (seq === reqSeqRef.current) setLoading(false);
        }
    }, [page, pageSize, actionFilter, debouncedSearch]);

    useEffect(() => {
        fetchLogs();
    }, [fetchLogs]);

    const getActionBadge = (action = '') => {
        if (action.includes('ERASURE') || action.includes('ERASE') || action.includes('DELETE')) {
            return 'bg-rose-500/10 text-rose-600 dark:text-rose-400 border-rose-500/20';
        }
        if (action.includes('BAN') || action.includes('DISMISS')) {
            return 'bg-amber-500/10 text-amber-600 dark:text-amber-400 border-amber-500/20';
        }
        return 'bg-primary/10 text-primary border-primary/20';
    };

    const handleExportCsv = () => {
        const esc = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
        const headers = ['Action', 'Admin Email', 'Target Type', 'Target ID', 'Reason', 'Outcome', 'Timestamp'];
        const rows = logs.map((l) =>
            [l.action, l.admin_email, l.target_type, l.target_id, l.reason || l.details?.reason || '', l.outcome || 'success', l.created_at]
                .map(esc)
                .join(',')
        );
        const blob = new Blob([[headers.join(','), ...rows].join('\n')], { type: 'text/csv;charset=utf-8;' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `gossip_audit_logs_page_${page}.csv`;
        a.click();
        URL.revokeObjectURL(url);
    };

    return (
        <div className="flex flex-col h-full bg-background overflow-hidden w-full">
            {/* Header & Filters */}
            <div className="p-3 sm:p-5 bg-surface border-b border-border shrink-0 space-y-3">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div className="min-w-0">
                        <h2 className="text-base sm:text-xl font-semibold text-text-1 flex items-center gap-2 flex-wrap">
                            <span>Audit Log</span>
                            <span className="text-xs font-medium text-text-2 bg-surface-elevated border border-border px-2.5 py-0.5 rounded-full">
                                {totalCount.toLocaleString()} Events
                            </span>
                        </h2>
                        <p className="text-xs text-text-2 mt-0.5">
                            Immutable ledger of administrative actions and moderation reviews.
                        </p>
                    </div>

                    <div className="flex items-center gap-2 self-start sm:self-auto shrink-0">
                        <button
                            type="button"
                            onClick={handleExportCsv}
                            disabled={logs.length === 0}
                            className="px-3 py-2 bg-surface-elevated border border-border hover:bg-border/40 text-text-1 rounded-xl text-xs font-medium flex items-center gap-1.5 transition-colors disabled:opacity-40"
                            title="Export current page to CSV"
                        >
                            <Download size={14} />
                            <span className="hidden sm:inline">Export Page</span>
                        </button>
                        <button
                            type="button"
                            onClick={fetchLogs}
                            disabled={loading}
                            aria-label="Refresh audit logs"
                            className="p-2 bg-surface-elevated border border-border hover:bg-border/40 text-text-1 rounded-xl transition-colors"
                            title="Refresh audit logs"
                        >
                            <RefreshCw size={15} className={loading ? 'animate-spin' : ''} />
                        </button>
                    </div>
                </div>

                <div className="flex flex-col sm:flex-row gap-2">
                    <div className="relative flex-1 min-w-0">
                        <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-text-2 pointer-events-none" />
                        <input
                            type="text"
                            aria-label="Search audit logs"
                            value={searchInput}
                            onChange={(e) => setSearchInput(e.target.value)}
                            placeholder="Search admin email, target ID, action, or reason..."
                            className="w-full pl-9 pr-8 py-2 bg-surface-elevated border border-border rounded-xl text-xs text-text-1 placeholder:text-text-2/70 focus:outline-none focus:ring-2 focus:ring-primary/40"
                        />
                        {searchInput && (
                            <button
                                type="button"
                                aria-label="Clear search"
                                onClick={() => setSearchInput('')}
                                className="absolute right-2 top-1/2 -translate-y-1/2 p-1 rounded text-text-2 hover:text-text-1"
                            >
                                <X size={13} />
                            </button>
                        )}
                    </div>

                    <select
                        aria-label="Filter by action"
                        value={actionFilter}
                        onChange={(e) => {
                            setActionFilter(e.target.value);
                            setPage(1);
                        }}
                        className="w-full sm:w-56 px-3 py-2 bg-surface-elevated border border-border rounded-xl text-xs text-text-1 cursor-pointer focus:outline-none focus:ring-2 focus:ring-primary/40"
                    >
                        <option value="all">All Actions</option>
                        <option value="USER_BAN">User Ban</option>
                        <option value="USER_UNBAN">User Unban</option>
                        <option value="BULK_USER_BAN">Bulk User Ban</option>
                        <option value="USER_ROLE_CHANGE">Role Change</option>
                        <option value="DISMISS_DELETION_REQUEST">Deletion Dismissed</option>
                        <option value="COMPLETE_ACCOUNT_ERASURE">Account Erasure</option>
                        <option value="BULK_USER_ERASE">Bulk Erasure</option>
                        <option value="VIEW_CONVERSATION_MODERATION">Conversation Review</option>
                        <option value="GROUP_MEMBER_REMOVE">Group Member Removed</option>
                        <option value="HARD_DELETE_CHAT">Conversation Delete</option>
                        <option value="HARD_DELETE_MESSAGE">Message Delete</option>
                        <option value="CREATE_ANNOUNCEMENT">Announcement Created</option>
                        <option value="VIEW_LOCATION_TELEMETRY">Location Viewed</option>
                        <option value="AI_PROVIDER_TEST">AI Provider Test</option>
                    </select>
                </div>

                {error && (
                    <div className="p-3 rounded-xl bg-destructive/10 border border-destructive/20 text-destructive text-xs flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2 min-w-0">
                            <AlertTriangle size={14} className="shrink-0" />
                            <span>{error}</span>
                        </div>
                        <button type="button" onClick={fetchLogs} className="font-semibold underline shrink-0">
                            Retry
                        </button>
                    </div>
                )}
            </div>

            {/* Desktop Table */}
            <div className="hidden md:block flex-1 overflow-auto custom-scrollbar">
                <table className="w-full text-left border-collapse min-w-[820px] text-xs">
                    <thead className="sticky top-0 z-10 bg-surface-elevated text-text-2 text-[10px] font-semibold uppercase tracking-wider border-b border-border">
                        <tr>
                            <th className="py-3 px-4">Action</th>
                            <th className="py-3 px-4">Administrator</th>
                            <th className="py-3 px-4">Target</th>
                            <th className="py-3 px-4">Reason</th>
                            <th className="py-3 px-4">Outcome</th>
                            <th className="py-3 px-4">Timestamp</th>
                            <th className="py-3 px-4 text-right">Details</th>
                        </tr>
                    </thead>
                    <tbody className="divide-y divide-border">
                        {loading && logs.length === 0 ? (
                            <tr>
                                <td colSpan={7} className="py-12 text-center text-text-2">Loading audit history...</td>
                            </tr>
                        ) : logs.length === 0 ? (
                            <tr>
                                <td colSpan={7} className="py-16 text-center text-text-2">No audit events found.</td>
                            </tr>
                        ) : (
                            logs.map((log) => (
                                <tr key={log.id} className="hover:bg-surface-elevated/60 transition-colors">
                                    <td className="py-3 px-4">
                                        <span className={`inline-flex px-2 py-0.5 rounded-full text-[10px] font-semibold uppercase border ${getActionBadge(log.action)}`}>
                                            {log.action}
                                        </span>
                                    </td>
                                    <td className="py-3 px-4 font-mono text-text-1 truncate max-w-[180px]">
                                        {log.admin_email || 'System'}
                                    </td>
                                    <td className="py-3 px-4 text-text-2">
                                        <span className="font-medium uppercase text-[10px] mr-1.5">{log.target_type}</span>
                                        <span className="font-mono text-[11px]">{log.target_id ? String(log.target_id).slice(0, 10) : '—'}</span>
                                    </td>
                                    <td className="py-3 px-4 text-text-2 truncate max-w-[180px]">
                                        {log.reason || log.details?.reason || '—'}
                                    </td>
                                    <td className="py-3 px-4 uppercase text-[10px] font-semibold text-text-2">
                                        {log.outcome || 'success'}
                                    </td>
                                    <td className="py-3 px-4 text-text-2 whitespace-nowrap">
                                        {log.created_at ? format(new Date(log.created_at), 'MMM dd, yyyy HH:mm:ss') : '—'}
                                    </td>
                                    <td className="py-3 px-4 text-right">
                                        <button
                                            type="button"
                                            onClick={() => setSelectedLog(log)}
                                            className="px-2.5 py-1 rounded-lg border border-border hover:bg-surface-elevated text-text-1 font-medium transition-colors"
                                        >
                                            View
                                        </button>
                                    </td>
                                </tr>
                            ))
                        )}
                    </tbody>
                </table>
            </div>

            {/* Mobile Cards */}
            <div className="block md:hidden flex-1 overflow-y-auto p-3 space-y-2.5 custom-scrollbar">
                {loading && logs.length === 0 ? (
                    <div className="text-center py-12 text-text-2 text-xs">Loading audit history...</div>
                ) : logs.length === 0 ? (
                    <div className="text-center py-12 text-text-2 text-xs">No audit events found.</div>
                ) : (
                    logs.map((log) => (
                        <div key={log.id} className="bg-surface border border-border rounded-2xl p-3.5 space-y-2 text-xs">
                            <div className="flex items-start justify-between gap-2">
                                <span className={`inline-flex px-2 py-0.5 rounded-full text-[10px] font-semibold uppercase border ${getActionBadge(log.action)}`}>
                                    {log.action}
                                </span>
                                <span className="text-[10px] text-text-2 font-mono shrink-0">
                                    {log.created_at ? format(new Date(log.created_at), 'MMM dd, HH:mm') : '—'}
                                </span>
                            </div>

                            <div className="space-y-0.5 text-text-2 text-[11px] break-all">
                                <p><strong className="text-text-1">Admin:</strong> {log.admin_email || 'System'}</p>
                                <p><strong className="text-text-1">Target:</strong> {log.target_type} ({log.target_id || '—'})</p>
                                {(log.reason || log.details?.reason) && (
                                    <p><strong className="text-text-1">Reason:</strong> {log.reason || log.details?.reason}</p>
                                )}
                                <p><strong className="text-text-1">Outcome:</strong> {log.outcome || 'success'}</p>
                            </div>

                            <div className="pt-1 flex justify-end">
                                <button
                                    type="button"
                                    onClick={() => setSelectedLog(log)}
                                    className="px-3 py-1 rounded-lg border border-border hover:bg-surface-elevated text-text-1 font-medium text-xs"
                                >
                                    View Metadata
                                </button>
                            </div>
                        </div>
                    ))
                )}
            </div>

            <Pagination
                page={page}
                pageSize={pageSize}
                totalCount={totalCount}
                onPageChange={setPage}
                onPageSizeChange={setPageSize}
                loading={loading}
            />

            {/* Details Modal */}
            {selectedLog && (
                <div
                    className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-black/50 backdrop-blur-sm"
                    onClick={() => setSelectedLog(null)}
                >
                    <div
                        role="dialog"
                        aria-modal="true"
                        aria-label="Audit log record"
                        onClick={(e) => e.stopPropagation()}
                        className="w-full max-w-lg bg-surface border border-border rounded-2xl p-4 sm:p-6 shadow-2xl max-h-[90dvh] flex flex-col"
                    >
                        <div className="flex items-center justify-between mb-3 shrink-0">
                            <h3 className="text-sm font-semibold text-text-1">Audit Log Record</h3>
                            <button
                                type="button"
                                aria-label="Close modal"
                                onClick={() => setSelectedLog(null)}
                                className="p-1 rounded-lg text-text-2 hover:text-text-1 hover:bg-surface-elevated"
                            >
                                <X size={18} />
                            </button>
                        </div>
                        <div className="space-y-3 text-xs overflow-y-auto custom-scrollbar flex-1">
                            <div className="p-3 rounded-xl bg-surface-elevated font-mono space-y-1 break-all">
                                <p><strong>Action:</strong> {selectedLog.action}</p>
                                <p><strong>Admin:</strong> {selectedLog.admin_email}</p>
                                <p><strong>Target:</strong> {selectedLog.target_type} ({selectedLog.target_id})</p>
                                <p><strong>Outcome:</strong> {selectedLog.outcome || 'success'}</p>
                                {(selectedLog.reason || selectedLog.details?.reason) && (
                                    <p><strong>Reason:</strong> {selectedLog.reason || selectedLog.details?.reason}</p>
                                )}
                                {selectedLog.correlation_id && <p><strong>Correlation ID:</strong> {selectedLog.correlation_id}</p>}
                                <p><strong>Time:</strong> {selectedLog.created_at}</p>
                            </div>
                            <div>
                                <p className="font-semibold text-text-2 uppercase tracking-wider text-[10px] mb-1">Payload Details</p>
                                <pre className="p-3 rounded-xl bg-slate-950 text-emerald-400 font-mono text-[11px] overflow-x-auto max-h-48 whitespace-pre-wrap break-words">
                                    {JSON.stringify(selectedLog.details, null, 2)}
                                </pre>
                            </div>
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
};

export default AdminAuditLogs;

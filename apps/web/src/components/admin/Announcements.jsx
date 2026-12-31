import React, { useState, useEffect, useCallback } from 'react';
import toast from 'react-hot-toast';
import { adminService } from '../../services/adminService';
import { useAuth } from '../../contexts/AuthContext';
import { Pagination } from '../ui/Pagination';
import { BulkActionToolbar } from '../ui/BulkActionToolbar';
import { ConfirmModal } from '../ui/ConfirmModal';
import { format } from 'date-fns';
import {
    Megaphone, Trash2, CheckCircle2, AlertTriangle, Plus, RefreshCw, Eye, EyeOff, Pencil
} from 'lucide-react';

const TYPE_OPTIONS = [
    { value: 'info', label: 'Info' },
    { value: 'warning', label: 'Warning' },
    { value: 'critical', label: 'Critical' },
    { value: 'maintenance', label: 'Maintenance' },
    { value: 'success', label: 'Success' },
];

const TYPE_BADGE_CLASSES = {
    critical: 'bg-rose-500/10 text-rose-600 dark:text-rose-400',
    alert: 'bg-rose-500/10 text-rose-600 dark:text-rose-400',
    warning: 'bg-amber-500/10 text-amber-600 dark:text-amber-400',
    maintenance: 'bg-sky-500/10 text-sky-600 dark:text-sky-400',
    success: 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400',
    info: 'bg-primary/10 text-primary',
};

export const Announcements = () => {
    const { currentUser } = useAuth();

    const [announcements, setAnnouncements] = useState([]);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState(null);
    const [page, setPage] = useState(1);
    const [pageSize, setPageSize] = useState(10);
    const [totalCount, setTotalCount] = useState(0);

    const [typeFilter, setTypeFilter] = useState('all');
    const [priorityFilter, setPriorityFilter] = useState('all');

    const [showComposer, setShowComposer] = useState(false);
    const [editingId, setEditingId] = useState(null);
    const [title, setTitle] = useState('');
    const [body, setBody] = useState('');
    const [type, setType] = useState('info');
    const [priority, setPriority] = useState('normal');
    const [submitting, setSubmitting] = useState(false);

    const [selectedIds, setSelectedIds] = useState(new Set());
    const [processing, setProcessing] = useState(false);

    const [confirmModal, setConfirmModal] = useState({
        isOpen: false,
        title: '',
        message: '',
        confirmText: 'Confirm',
        isDestructive: false,
        onConfirm: () => {},
    });

    const fetchAnnouncements = useCallback(async () => {
        setLoading(true);
        setError(null);
        try {
            const res = await adminService.getAnnouncementsPaginated({
                page,
                pageSize,
                type: typeFilter,
                priority: priorityFilter,
            });
            const list = Array.isArray(res.announcements) ? res.announcements : [];
            const total = Number(res.totalCount || 0);
            setAnnouncements(list);
            setTotalCount(total);
            if (list.length === 0 && total > 0 && page > 1) {
                setPage((p) => Math.max(1, p - 1));
            }
        } catch (err) {
            setError(err.message || 'Failed to load announcements.');
        } finally {
            setLoading(false);
        }
    }, [page, pageSize, typeFilter, priorityFilter]);

    useEffect(() => {
        fetchAnnouncements();
    }, [fetchAnnouncements]);

    const resetComposer = () => {
        setEditingId(null);
        setTitle('');
        setBody('');
        setType('info');
        setPriority('normal');
        setShowComposer(false);
    };

    const handleStartEdit = (item) => {
        setEditingId(item.id);
        setTitle(item.title || '');
        setBody(item.body || '');
        setType(item.type === 'alert' ? 'critical' : item.type || 'info');
        setPriority(item.priority || 'normal');
        setShowComposer(true);
    };

    const handleSubmit = async (e) => {
        e.preventDefault();
        if (!title.trim() || !body.trim() || submitting) return;

        setSubmitting(true);
        try {
            if (editingId) {
                await adminService.updateAnnouncement(editingId, {
                    title: title.trim(),
                    body: body.trim(),
                    type,
                    priority,
                });
                toast.success('Announcement updated');
            } else {
                await adminService.createAnnouncement(
                    {
                        title: title.trim(),
                        body: body.trim(),
                        type,
                        priority,
                        is_active: true,
                    },
                    currentUser
                );
                toast.success('Announcement published');
            }
            resetComposer();
            fetchAnnouncements();
        } catch (err) {
            toast.error(`Failed to ${editingId ? 'update' : 'publish'} announcement: ` + err.message);
        } finally {
            setSubmitting(false);
        }
    };

    const handleToggleActive = async (item) => {
        try {
            await adminService.updateAnnouncement(item.id, { is_active: !item.is_active }, currentUser);
            toast.success(item.is_active ? 'Announcement archived' : 'Announcement activated');
            fetchAnnouncements();
        } catch (err) {
            toast.error('Status update failed: ' + err.message);
        }
    };

    const handleDelete = (item) => {
        setConfirmModal({
            isOpen: true,
            title: 'Delete Announcement',
            message: `Permanently delete the announcement "${item.title}"?`,
            confirmText: 'Delete Announcement',
            isDestructive: true,
            onConfirm: async () => {
                setConfirmModal((prev) => ({ ...prev, isOpen: false }));
                try {
                    await adminService.deleteAnnouncement(item.id, currentUser);
                    toast.success('Announcement deleted');
                    fetchAnnouncements();
                } catch (err) {
                    toast.error('Deletion failed: ' + err.message);
                }
            },
        });
    };

    const handleBulkDelete = () => {
        const ids = Array.from(selectedIds);
        setConfirmModal({
            isOpen: true,
            title: 'Bulk Delete Announcements',
            message: `Permanently delete ${ids.length} selected announcements?`,
            confirmText: 'Delete Selected',
            isDestructive: true,
            onConfirm: async () => {
                setConfirmModal((prev) => ({ ...prev, isOpen: false }));
                setProcessing(true);
                try {
                    await adminService.bulkDeleteAnnouncements(ids, currentUser);
                    setSelectedIds(new Set());
                    toast.success(`Deleted ${ids.length} announcements`);
                    fetchAnnouncements();
                } catch (err) {
                    toast.error('Bulk delete failed: ' + err.message);
                } finally {
                    setProcessing(false);
                }
            },
        });
    };

    const handleToggleSelect = (id) => {
        const next = new Set(selectedIds);
        if (next.has(id)) next.delete(id);
        else next.add(id);
        setSelectedIds(next);
    };

    return (
        <div className="flex flex-col h-full bg-background overflow-hidden">
            {/* Header & Controls */}
            <div className="p-3 sm:p-5 bg-surface border-b border-border shrink-0 space-y-3">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div className="min-w-0">
                        <h2 className="text-base sm:text-xl font-semibold text-text-1 flex items-center gap-2 flex-wrap">
                            <span>Announcements</span>
                            <span className="text-xs font-medium text-text-2 bg-surface-elevated border border-border px-2.5 py-0.5 rounded-full">
                                {totalCount} Total
                            </span>
                        </h2>
                        <p className="text-xs text-text-2 mt-0.5">
                            Create, edit, and manage platform-wide notices and alerts.
                        </p>
                    </div>

                    <div className="flex items-center gap-2 self-start sm:self-auto shrink-0">
                        <button
                            type="button"
                            onClick={() => {
                                if (showComposer && !editingId) resetComposer();
                                else {
                                    setEditingId(null);
                                    setTitle('');
                                    setBody('');
                                    setType('info');
                                    setPriority('normal');
                                    setShowComposer(true);
                                }
                            }}
                            className="px-3.5 py-2 bg-primary hover:opacity-90 text-primary-foreground rounded-xl text-xs font-semibold flex items-center gap-1.5 transition-opacity"
                        >
                            <Plus size={15} />
                            <span>New Announcement</span>
                        </button>
                        <button
                            type="button"
                            onClick={fetchAnnouncements}
                            disabled={loading}
                            aria-label="Refresh announcements"
                            className="p-2 bg-surface-elevated border border-border hover:bg-border/40 text-text-1 rounded-xl transition-colors"
                        >
                            <RefreshCw size={15} className={loading ? 'animate-spin' : ''} />
                        </button>
                    </div>
                </div>

                {/* Filters */}
                <div className="grid grid-cols-2 sm:flex sm:flex-wrap items-center gap-2">
                    <select
                        aria-label="Filter by type"
                        value={typeFilter}
                        onChange={(e) => {
                            setTypeFilter(e.target.value);
                            setPage(1);
                        }}
                        className="px-3 py-1.5 bg-surface-elevated border border-border rounded-xl text-xs text-text-1 cursor-pointer focus:outline-none focus:ring-2 focus:ring-primary/40"
                    >
                        <option value="all">All Types</option>
                        {TYPE_OPTIONS.map((opt) => (
                            <option key={opt.value} value={opt.value}>{opt.label}</option>
                        ))}
                    </select>

                    <select
                        aria-label="Filter by priority"
                        value={priorityFilter}
                        onChange={(e) => {
                            setPriorityFilter(e.target.value);
                            setPage(1);
                        }}
                        className="px-3 py-1.5 bg-surface-elevated border border-border rounded-xl text-xs text-text-1 cursor-pointer focus:outline-none focus:ring-2 focus:ring-primary/40"
                    >
                        <option value="all">All Priorities</option>
                        <option value="low">Low</option>
                        <option value="normal">Normal</option>
                        <option value="high">High</option>
                        <option value="urgent">Urgent</option>
                    </select>
                </div>

                <BulkActionToolbar
                    selectedCount={selectedIds.size}
                    onClearSelection={() => setSelectedIds(new Set())}
                    processing={processing}
                >
                    <button
                        type="button"
                        onClick={handleBulkDelete}
                        className="px-3 py-1.5 bg-destructive hover:opacity-90 text-white rounded-lg text-xs font-semibold flex items-center gap-1"
                    >
                        <Trash2 size={13} /> Delete Selected
                    </button>
                </BulkActionToolbar>
            </div>

            {/* Composer */}
            {showComposer && (
                <div className="p-4 sm:p-5 bg-surface-elevated/60 border-b border-border shrink-0">
                    <form onSubmit={handleSubmit} className="max-w-3xl space-y-3">
                        <h3 className="text-sm font-semibold text-text-1 flex items-center gap-2">
                            <Megaphone size={15} className="text-primary" />
                            <span>{editingId ? 'Edit Announcement' : 'New Announcement'}</span>
                        </h3>

                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                            <input
                                type="text"
                                placeholder="Announcement title..."
                                value={title}
                                onChange={(e) => setTitle(e.target.value)}
                                required
                                maxLength={160}
                                className="w-full px-3 py-2 text-xs bg-surface border border-border rounded-xl text-text-1 focus:outline-none focus:ring-2 focus:ring-primary/40 font-medium"
                            />

                            <div className="grid grid-cols-2 gap-2">
                                <select
                                    aria-label="Announcement type"
                                    value={type}
                                    onChange={(e) => setType(e.target.value)}
                                    className="px-3 py-2 text-xs bg-surface border border-border rounded-xl text-text-1 focus:outline-none focus:ring-2 focus:ring-primary/40"
                                >
                                    {TYPE_OPTIONS.map((opt) => (
                                        <option key={opt.value} value={opt.value}>{opt.label}</option>
                                    ))}
                                </select>

                                <select
                                    aria-label="Announcement priority"
                                    value={priority}
                                    onChange={(e) => setPriority(e.target.value)}
                                    className="px-3 py-2 text-xs bg-surface border border-border rounded-xl text-text-1 focus:outline-none focus:ring-2 focus:ring-primary/40"
                                >
                                    <option value="low">Low</option>
                                    <option value="normal">Normal</option>
                                    <option value="high">High</option>
                                    <option value="urgent">Urgent</option>
                                </select>
                            </div>
                        </div>

                        <textarea
                            placeholder="Write the message shown to all users..."
                            value={body}
                            onChange={(e) => setBody(e.target.value)}
                            rows={3}
                            required
                            maxLength={2000}
                            className="w-full px-3 py-2 text-xs bg-surface border border-border rounded-xl text-text-1 focus:outline-none focus:ring-2 focus:ring-primary/40"
                        />

                        {(title.trim() || body.trim()) && (
                            <div className="p-3 rounded-xl bg-surface border border-border text-xs space-y-1">
                                <div className="flex items-center gap-2">
                                    <span className="text-[10px] uppercase font-semibold text-text-2">Preview</span>
                                    <span className={`px-2 py-0.5 rounded-full text-[10px] font-semibold uppercase ${TYPE_BADGE_CLASSES[type] || TYPE_BADGE_CLASSES.info}`}>
                                        {type}
                                    </span>
                                </div>
                                <p className="font-semibold text-text-1">{title || 'Untitled'}</p>
                                <p className="text-text-2 break-words">{body}</p>
                            </div>
                        )}

                        <div className="flex items-center justify-end gap-2">
                            <button
                                type="button"
                                onClick={resetComposer}
                                className="px-3.5 py-1.5 rounded-xl border border-border text-xs font-medium text-text-2 hover:text-text-1 hover:bg-surface"
                            >
                                Cancel
                            </button>
                            <button
                                type="submit"
                                disabled={submitting}
                                className="px-4 py-1.5 rounded-xl bg-primary hover:opacity-90 text-primary-foreground text-xs font-semibold disabled:opacity-50"
                            >
                                {submitting ? 'Saving...' : editingId ? 'Save Changes' : 'Publish'}
                            </button>
                        </div>
                    </form>
                </div>
            )}

            {/* List */}
            <div className="flex-1 overflow-y-auto p-3 sm:p-5 space-y-3 custom-scrollbar">
                {error && (
                    <div className="p-3 rounded-xl bg-destructive/10 border border-destructive/20 text-destructive text-xs flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2 min-w-0">
                            <AlertTriangle size={14} className="shrink-0" />
                            <span>{error}</span>
                        </div>
                        <button type="button" onClick={fetchAnnouncements} className="font-semibold underline shrink-0">
                            Retry
                        </button>
                    </div>
                )}

                {loading && announcements.length === 0 ? (
                    <div className="space-y-3">
                        {[1, 2, 3].map((i) => (
                            <div key={i} className="h-24 rounded-2xl bg-surface border border-border animate-pulse" />
                        ))}
                    </div>
                ) : announcements.length === 0 ? (
                    <div className="text-center py-12 text-text-2">
                        <CheckCircle2 size={32} className="mx-auto text-emerald-500 mb-2" />
                        <p className="font-semibold text-sm text-text-1">No Announcements</p>
                        <p className="text-xs mt-1">Click &quot;New Announcement&quot; to publish a notice.</p>
                    </div>
                ) : (
                    announcements.map((item) => {
                        const isSelected = selectedIds.has(item.id);
                        return (
                            <div
                                key={item.id}
                                className={`p-4 bg-surface border rounded-2xl transition-colors flex flex-col md:flex-row md:items-center justify-between gap-3 ${
                                    isSelected ? 'border-primary bg-primary/5' : 'border-border'
                                }`}
                            >
                                <div className="flex items-start gap-3 min-w-0">
                                    <input
                                        type="checkbox"
                                        aria-label={`Select announcement ${item.title}`}
                                        checked={isSelected}
                                        onChange={() => handleToggleSelect(item.id)}
                                        className="mt-1 w-4 h-4 rounded accent-primary border-border cursor-pointer shrink-0"
                                    />
                                    <div className="min-w-0 flex-1">
                                        <div className="flex items-center gap-2 flex-wrap">
                                            <h4 className="font-semibold text-sm text-text-1 truncate">{item.title}</h4>
                                            <span className={`px-2 py-0.5 rounded-full text-[10px] font-semibold uppercase ${TYPE_BADGE_CLASSES[item.type] || TYPE_BADGE_CLASSES.info}`}>
                                                {item.type}
                                            </span>
                                            <span className="px-2 py-0.5 rounded-full text-[10px] font-medium uppercase bg-surface-elevated text-text-2 border border-border">
                                                {item.priority || 'normal'}
                                            </span>
                                            {item.is_active ? (
                                                <span className="text-[10px] font-semibold text-emerald-600 dark:text-emerald-400 bg-emerald-500/10 px-2 py-0.5 rounded-full uppercase">
                                                    Live
                                                </span>
                                            ) : (
                                                <span className="text-[10px] font-semibold text-text-2 bg-surface-elevated px-2 py-0.5 rounded-full uppercase">
                                                    Archived
                                                </span>
                                            )}
                                        </div>
                                        <p className="text-xs text-text-2 mt-1 max-w-2xl break-words">
                                            {item.body}
                                        </p>
                                        <p className="text-[10px] text-text-2/80 mt-2">
                                            By {item.sender_name || 'Administrator'} · {item.created_at ? format(new Date(item.created_at), 'PPP') : '—'}
                                        </p>
                                    </div>
                                </div>

                                <div className="flex items-center gap-1.5 self-end md:self-center shrink-0">
                                    <button
                                        type="button"
                                        onClick={() => handleStartEdit(item)}
                                        aria-label="Edit announcement"
                                        title="Edit announcement"
                                        className="p-2 rounded-xl border border-border hover:bg-surface-elevated text-text-2 hover:text-text-1 transition-colors"
                                    >
                                        <Pencil size={14} />
                                    </button>
                                    <button
                                        type="button"
                                        onClick={() => handleToggleActive(item)}
                                        aria-label={item.is_active ? 'Archive announcement' : 'Activate announcement'}
                                        title={item.is_active ? 'Archive announcement' : 'Activate announcement'}
                                        className="p-2 rounded-xl border border-border hover:bg-surface-elevated text-text-2 hover:text-text-1 transition-colors"
                                    >
                                        {item.is_active ? <EyeOff size={14} /> : <Eye size={14} />}
                                    </button>
                                    <button
                                        type="button"
                                        onClick={() => handleDelete(item)}
                                        aria-label="Delete announcement"
                                        title="Delete announcement"
                                        className="p-2 rounded-xl border border-destructive/30 text-destructive hover:bg-destructive/10 transition-colors"
                                    >
                                        <Trash2 size={14} />
                                    </button>
                                </div>
                            </div>
                        );
                    })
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

            <ConfirmModal
                isOpen={confirmModal.isOpen}
                title={confirmModal.title}
                message={confirmModal.message}
                confirmText={confirmModal.confirmText}
                isDestructive={confirmModal.isDestructive}
                onConfirm={confirmModal.onConfirm}
                onCancel={() => setConfirmModal((prev) => ({ ...prev, isOpen: false }))}
            />
        </div>
    );
};

export default Announcements;

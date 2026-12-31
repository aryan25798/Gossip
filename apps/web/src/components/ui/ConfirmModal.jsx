import React, { useState, useEffect } from 'react';
import { AlertTriangle, Trash2, X, Loader2 } from 'lucide-react';

const ConfirmModalDialog = ({
    title,
    message,
    confirmText,
    cancelText,
    isDestructive,
    requirePhrase,
    requireReason,
    reasonLabel,
    reasonPlaceholder,
    onConfirm,
    onCancel,
    loading,
}) => {
    const [inputValue, setInputValue] = useState('');
    const [reasonValue, setReasonValue] = useState('');
    const phraseInvalid = requirePhrase ? inputValue.trim() !== requirePhrase : false;
    const reasonInvalid = requireReason ? reasonValue.trim().length < 3 : false;
    const isConfirmDisabled = phraseInvalid || reasonInvalid;

    useEffect(() => {
        const handleKeyDown = (e) => {
            if (e.key === 'Escape' && !loading) {
                onCancel?.();
            }
        };
        document.addEventListener('keydown', handleKeyDown);
        return () => document.removeEventListener('keydown', handleKeyDown);
    }, [loading, onCancel]);

    return (
        <div
            className="fixed inset-0 z-[180] flex items-center justify-center p-4 bg-black/50 backdrop-blur-sm animate-in fade-in duration-200"
            onClick={loading ? undefined : onCancel}
        >
            <div
                role="dialog"
                aria-modal="true"
                aria-label={title}
                className="relative w-full max-w-md bg-surface border border-border rounded-2xl shadow-xl overflow-hidden p-5 sm:p-6 animate-in zoom-in-95 duration-200"
                onClick={(e) => e.stopPropagation()}
            >
                <div className="flex items-start justify-between gap-4 mb-4">
                    <div className="flex items-center gap-3">
                        <div
                            className={`p-2.5 rounded-xl ${
                                isDestructive
                                    ? 'bg-destructive/10 text-destructive'
                                    : 'bg-warning/15 text-warning'
                            }`}
                        >
                            {isDestructive ? <Trash2 size={18} strokeWidth={1.8} /> : <AlertTriangle size={18} strokeWidth={1.8} />}
                        </div>
                        <h3 className="text-base font-semibold text-text-1">{title}</h3>
                    </div>
                    <button
                        type="button"
                        onClick={onCancel}
                        disabled={loading}
                        aria-label="Close dialog"
                        className="text-text-2 hover:text-text-1 p-1 rounded-lg transition-colors"
                    >
                        <X size={18} strokeWidth={1.8} />
                    </button>
                </div>

                <div className="text-sm text-text-2 mb-5 leading-relaxed">{message}</div>

                {requireReason && (
                    <div className="mb-4">
                        <label className="block text-xs font-medium text-text-1 mb-1.5">
                            {reasonLabel || 'Reason (recorded in audit log)'}
                        </label>
                        <input
                            type="text"
                            value={reasonValue}
                            onChange={(e) => setReasonValue(e.target.value)}
                            placeholder={reasonPlaceholder || 'Enter a brief justification...'}
                            disabled={loading}
                            className="w-full px-3 py-2 text-sm bg-background border border-border rounded-xl text-text-1 focus:outline-none focus:ring-2 focus:ring-primary/40"
                        />
                    </div>
                )}

                {requirePhrase && (
                    <div className="mb-5">
                        <label className="block text-xs font-medium text-text-1 mb-1.5">
                            Type <span className="font-mono bg-surface-elevated px-1.5 py-0.5 rounded text-destructive">{requirePhrase}</span> to confirm:
                        </label>
                        <input
                            type="text"
                            value={inputValue}
                            onChange={(e) => setInputValue(e.target.value)}
                            placeholder={requirePhrase}
                            disabled={loading}
                            className="w-full px-3 py-2 text-sm bg-background border border-border rounded-xl text-text-1 focus:outline-none focus:ring-2 focus:ring-destructive/40 font-mono"
                        />
                    </div>
                )}

                <div className="flex items-center justify-end gap-2.5 pt-3 border-t border-border">
                    <button
                        type="button"
                        onClick={onCancel}
                        disabled={loading}
                        className="px-4 py-2 text-xs font-medium text-text-2 hover:text-text-1 hover:bg-surface-elevated rounded-xl transition-colors"
                    >
                        {cancelText}
                    </button>
                    <button
                        type="button"
                        onClick={() => onConfirm(reasonValue.trim())}
                        disabled={isConfirmDisabled || loading}
                        className={`px-4 py-2 text-xs font-semibold rounded-xl text-white transition-all flex items-center gap-1.5 disabled:opacity-40 disabled:cursor-not-allowed ${
                            isDestructive
                                ? 'bg-destructive hover:opacity-90'
                                : 'bg-primary hover:opacity-90'
                        }`}
                    >
                        {loading && <Loader2 size={13} className="animate-spin" />}
                        <span>{confirmText}</span>
                    </button>
                </div>
            </div>
        </div>
    );
};

export const ConfirmModal = ({
    isOpen,
    title = 'Confirm Action',
    message = 'Are you sure you want to proceed?',
    confirmText = 'Confirm',
    cancelText = 'Cancel',
    isDestructive = false,
    requirePhrase = null,
    requireReason = false,
    reasonLabel,
    reasonPlaceholder,
    onConfirm,
    onCancel,
    loading = false,
}) => {
    if (!isOpen) return null;

    return (
        <ConfirmModalDialog
            title={title}
            message={message}
            confirmText={confirmText}
            cancelText={cancelText}
            isDestructive={isDestructive}
            requirePhrase={requirePhrase}
            requireReason={requireReason}
            reasonLabel={reasonLabel}
            reasonPlaceholder={reasonPlaceholder}
            onConfirm={onConfirm}
            onCancel={onCancel}
            loading={loading}
        />
    );
};

export default ConfirmModal;

import React, { useState } from 'react';
import { X, Plus, Trash2, BarChart3, Loader2 } from 'lucide-react';
import toast from 'react-hot-toast';
import { createPoll } from '../../services/chatService';

export function PollCreatorModal({ isOpen, chatId, onClose, onCreated }) {
    const [question, setQuestion] = useState('');
    const [options, setOptions] = useState(['', '']);
    const [allowMultiple, setAllowMultiple] = useState(false);
    const [submitting, setSubmitting] = useState(false);

    if (!isOpen) return null;

    const handleOptionChange = (idx, value) => {
        setOptions((prev) => prev.map((opt, i) => (i === idx ? value : opt)));
    };

    const handleAddOption = () => {
        if (options.length >= 6) return;
        setOptions((prev) => [...prev, '']);
    };

    const handleRemoveOption = (idx) => {
        if (options.length <= 2) return;
        setOptions((prev) => prev.filter((_, i) => i !== idx));
    };

    const handleSubmit = async (e) => {
        e.preventDefault();
        const cleanQ = question.trim();
        const cleanOpts = Array.from(new Set(options.map((o) => o.trim()).filter(Boolean)));
        if (!cleanQ) {
            toast.error('Enter a poll question.');
            return;
        }
        if (cleanOpts.length < 2) {
            toast.error('Add at least 2 unique options.');
            return;
        }

        setSubmitting(true);
        try {
            const res = await createPoll(chatId, {
                question: cleanQ,
                options: cleanOpts,
                allowMultiple,
            });
            setQuestion('');
            setOptions(['', '']);
            setAllowMultiple(false);
            toast.success('Poll created');
            onCreated?.(res);
            onClose();
        } catch (err) {
            toast.error(err?.message || 'Unable to create poll');
        } finally {
            setSubmitting(false);
        }
    };

    return (
        <div
            className="fixed inset-0 z-[180] flex items-center justify-center p-4 bg-black/50 backdrop-blur-sm animate-in fade-in duration-150"
            onClick={submitting ? undefined : onClose}
        >
            <form
                onSubmit={handleSubmit}
                onClick={(e) => e.stopPropagation()}
                className="w-full max-w-md bg-surface border border-border rounded-2xl shadow-xl p-5 space-y-4 animate-in zoom-in-95 duration-150"
            >
                <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2.5">
                        <div className="p-2 rounded-xl bg-primary/12 text-primary">
                            <BarChart3 size={18} strokeWidth={1.8} />
                        </div>
                        <h3 className="text-base font-semibold text-text-1">Create Poll</h3>
                    </div>
                    <button
                        type="button"
                        onClick={onClose}
                        aria-label="Close poll dialog"
                        className="p-1.5 rounded-lg text-text-2 hover:text-text-1 hover:bg-surface-elevated"
                    >
                        <X size={18} strokeWidth={1.8} />
                    </button>
                </div>

                <div className="space-y-1.5">
                    <label className="text-xs font-medium text-text-2">Question</label>
                    <input
                        type="text"
                        value={question}
                        onChange={(e) => setQuestion(e.target.value)}
                        maxLength={240}
                        placeholder="Ask a question..."
                        className="w-full px-3.5 py-2.5 text-sm bg-background border border-border rounded-xl text-text-1 focus:outline-none focus:ring-2 focus:ring-primary/40"
                    />
                </div>

                <div className="space-y-2">
                    <label className="text-xs font-medium text-text-2">Options</label>
                    {options.map((opt, idx) => (
                        <div key={idx} className="flex items-center gap-2">
                            <input
                                type="text"
                                value={opt}
                                onChange={(e) => handleOptionChange(idx, e.target.value)}
                                maxLength={100}
                                placeholder={`Option ${idx + 1}`}
                                className="flex-1 px-3 py-2 text-sm bg-background border border-border rounded-xl text-text-1 focus:outline-none focus:ring-2 focus:ring-primary/40"
                            />
                            {options.length > 2 && (
                                <button
                                    type="button"
                                    onClick={() => handleRemoveOption(idx)}
                                    aria-label="Remove option"
                                    className="p-2 rounded-lg text-text-2 hover:text-destructive hover:bg-destructive/10"
                                >
                                    <Trash2 size={15} />
                                </button>
                            )}
                        </div>
                    ))}
                    {options.length < 6 && (
                        <button
                            type="button"
                            onClick={handleAddOption}
                            className="inline-flex items-center gap-1.5 text-xs font-medium text-primary hover:underline pt-1"
                        >
                            <Plus size={14} />
                            <span>Add option</span>
                        </button>
                    )}
                </div>

                <label className="flex items-center justify-between pt-2 border-t border-border cursor-pointer">
                    <span className="text-xs font-medium text-text-1">Allow multiple answers</span>
                    <input
                        type="checkbox"
                        checked={allowMultiple}
                        onChange={(e) => setAllowMultiple(e.target.checked)}
                        className="w-4 h-4 accent-teal-600 rounded"
                    />
                </label>

                <div className="flex items-center justify-end gap-2 pt-2">
                    <button
                        type="button"
                        onClick={onClose}
                        disabled={submitting}
                        className="px-4 py-2 text-xs font-medium text-text-2 hover:text-text-1 hover:bg-surface-elevated rounded-xl"
                    >
                        Cancel
                    </button>
                    <button
                        type="submit"
                        disabled={submitting}
                        className="px-4 py-2 text-xs font-semibold rounded-xl bg-primary text-primary-foreground hover:opacity-90 disabled:opacity-50 inline-flex items-center gap-1.5"
                    >
                        {submitting && <Loader2 size={13} className="animate-spin" />}
                        <span>Send Poll</span>
                    </button>
                </div>
            </form>
        </div>
    );
}

export default PollCreatorModal;

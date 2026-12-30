import React, { useState, useEffect, useCallback } from 'react';
import { BarChart3, Check, Lock } from 'lucide-react';
import toast from 'react-hot-toast';
import { supabase } from '../../supabase';
import { useAuth } from '../../contexts/AuthContext';
import { getPollByMessageId, votePoll, closePoll } from '../../services/chatService';
import { cn } from '../../lib/utils';

export function PollCard({ message, isOwn }) {
    const { currentUser } = useAuth();
    const myUid = currentUser?.id || currentUser?.uid;
    const [poll, setPoll] = useState(message?.poll || null);
    const [loading, setLoading] = useState(!message?.poll);
    const [busyOption, setBusyOption] = useState(null);

    const refreshPoll = useCallback(async () => {
        if (!message?.id) return;
        try {
            const loaded = await getPollByMessageId(message.id, myUid);
            if (loaded) setPoll(loaded);
        } catch {
            // Gracefully stay on fallback message text if polls table isn't migrated yet
        } finally {
            setLoading(false);
        }
    }, [message?.id, myUid]);

    useEffect(() => {
        if (!message?.poll) {
            refreshPoll();
        }
    }, [message?.poll, refreshPoll]);

    useEffect(() => {
        const pollId = poll?.id;
        if (!pollId) return undefined;
        const channel = supabase
            .channel(`poll_votes_${pollId}`)
            .on(
                'postgres_changes',
                { event: '*', schema: 'public', table: 'poll_votes', filter: `poll_id=eq.${pollId}` },
                () => { refreshPoll(); }
            )
            .subscribe();
        return () => {
            supabase.removeChannel(channel);
        };
    }, [poll?.id, refreshPoll]);

    const handleVote = async (optionId) => {
        if (!poll || poll.isClosed || busyOption) return;
        setBusyOption(optionId);
        try {
            const updated = await votePoll(poll.conversationId, poll.id, optionId, myUid);
            if (updated) setPoll(updated);
        } catch (err) {
            toast.error(err?.message || 'Vote failed');
        } finally {
            setBusyOption(null);
        }
    };

    const handleClose = async () => {
        if (!poll || poll.isClosed) return;
        try {
            const updated = await closePoll(poll.conversationId, poll.id, myUid);
            if (updated) setPoll(updated);
            toast.success('Poll closed');
        } catch (err) {
            toast.error(err?.message || 'Unable to close poll');
        }
    };

    if (loading && !poll) {
        return (
            <div className="min-w-[220px] py-2 text-xs opacity-75 flex items-center gap-2">
                <BarChart3 size={14} />
                <span>{message.text || 'Loading poll...'}</span>
            </div>
        );
    }

    if (!poll) {
        return (
            <div className="min-w-[220px] py-1 text-xs flex items-center gap-2">
                <BarChart3 size={14} />
                <span className="font-medium">{message.text || 'Poll'}</span>
            </div>
        );
    }

    const totalVotes = poll.totalVotes || 0;
    const isCreator = myUid && poll.createdBy === myUid;

    return (
        <div className="min-w-[240px] max-w-[320px] space-y-2.5 py-0.5">
            <div className="flex items-start gap-2">
                <BarChart3 size={15} className={cn('shrink-0 mt-0.5', isOwn ? 'text-white/90' : 'text-primary')} />
                <div className="min-w-0">
                    <p className="text-[14px] font-semibold leading-snug break-words">{poll.question}</p>
                    <p className={cn('text-[10px] mt-0.5', isOwn ? 'text-white/75' : 'text-text-2')}>
                        {poll.isClosed
                            ? 'Poll closed'
                            : poll.allowMultiple
                            ? 'Select one or more options'
                            : 'Select one option'}
                    </p>
                </div>
            </div>

            <div className="space-y-1.5">
                {poll.options.map((opt) => {
                    const selected = (poll.myVotes || []).includes(opt.id);
                    const pct = totalVotes > 0 ? Math.round((opt.voteCount / totalVotes) * 100) : 0;
                    return (
                        <button
                            key={opt.id}
                            type="button"
                            disabled={poll.isClosed || busyOption === opt.id}
                            onClick={(e) => {
                                e.stopPropagation();
                                handleVote(opt.id);
                            }}
                            className={cn(
                                'relative w-full text-left rounded-xl px-3 py-2 text-xs overflow-hidden border transition-colors',
                                isOwn
                                    ? selected
                                        ? 'border-white/60 bg-white/15 text-white'
                                        : 'border-white/25 bg-white/5 text-white hover:bg-white/10'
                                    : selected
                                    ? 'border-primary/40 bg-primary/10 text-text-1'
                                    : 'border-border bg-background/60 text-text-1 hover:bg-surface-elevated',
                                poll.isClosed && 'cursor-default opacity-85'
                            )}
                        >
                            <span
                                aria-hidden="true"
                                className={cn(
                                    'absolute inset-y-0 left-0 transition-all duration-300',
                                    isOwn ? 'bg-white/20' : 'bg-primary/15'
                                )}
                                style={{ width: `${pct}%` }}
                            />
                            <span className="relative flex items-center justify-between gap-2">
                                <span className="inline-flex items-center gap-1.5 font-medium truncate">
                                    {selected && <Check size={13} className="shrink-0" />}
                                    <span className="truncate">{opt.text}</span>
                                </span>
                                <span className="font-mono text-[10px] shrink-0 opacity-85">
                                    {opt.voteCount} · {pct}%
                                </span>
                            </span>
                        </button>
                    );
                })}
            </div>

            <div className={cn('flex items-center justify-between text-[10px] pt-1', isOwn ? 'text-white/75' : 'text-text-2')}>
                <span>{totalVotes} vote{totalVotes === 1 ? '' : 's'}</span>
                {poll.isClosed ? (
                    <span className="inline-flex items-center gap-1"><Lock size={10} /> Closed</span>
                ) : isCreator ? (
                    <button
                        type="button"
                        onClick={(e) => {
                            e.stopPropagation();
                            handleClose();
                        }}
                        className="font-semibold hover:underline"
                    >
                        Close poll
                    </button>
                ) : null}
            </div>
        </div>
    );
}

export default PollCard;

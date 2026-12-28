import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Phone, PhoneOff, MessageSquare, Video, ShieldCheck, Loader2, X } from 'lucide-react';
import { motion, AnimatePresence } from 'framer-motion';

const QUICK_REPLIES = [
    "I'll call you right back.",
    "Can't talk right now. Message me?",
    "I'm in a meeting.",
];

export default function IncomingCall({ callState, onAnswer, onReject }) {
    const navigate = useNavigate();
    const [showQuickReplies, setShowQuickReplies] = useState(false);
    const { otherUser, type, status } = callState;
    const isVideo = type === 'video';
    const isAccepting = String(status || '').toUpperCase() === 'ACCEPTING';

    const handleReplyAndDecline = (prefillText = '') => {
        const callerId = otherUser?.id || otherUser?.uid;
        onReject?.('receiver_rejected');
        if (callerId) {
            navigate(`/c/${callerId}`, prefillText ? { state: { prefill: prefillText } } : undefined);
        }
    };

    return (
        <motion.div
            className="fixed inset-0 h-[100dvh] w-full z-[99999] flex flex-col justify-between bg-[#070d16] text-white select-none overflow-hidden"
            style={{
                paddingTop: 'max(env(safe-area-inset-top, 0px), 28px)',
                paddingBottom: 'max(env(safe-area-inset-bottom, 0px), 36px)',
                paddingLeft: 'max(env(safe-area-inset-left, 0px), 20px)',
                paddingRight: 'max(env(safe-area-inset-right, 0px), 20px)',
                backgroundImage:
                    'radial-gradient(circle at 20% 15%, rgba(16, 185, 129, 0.22), transparent 45%), radial-gradient(circle at 80% 85%, rgba(14, 165, 233, 0.18), transparent 45%)',
            }}
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
        >
            {/* Top Status */}
            <div className="flex flex-col items-center gap-3 pt-4 text-center">
                <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-white/10 border border-white/15 text-[11px] font-medium tracking-wider uppercase text-white/80">
                    <ShieldCheck className="w-3.5 h-3.5 text-emerald-400" />
                    <span>Gossip {isVideo ? 'Video' : 'Voice'} Call</span>
                </div>

                {/* Pulsing Avatar */}
                <div className="relative mt-8 mb-4 flex items-center justify-center">
                    <motion.span
                        className="absolute w-44 h-44 rounded-full border border-emerald-400/25"
                        animate={{ scale: [1, 1.25, 1], opacity: [0.55, 0.05, 0.55] }}
                        transition={{ repeat: Infinity, duration: 2.4, ease: 'easeInOut' }}
                    />
                    <motion.span
                        className="absolute w-36 h-36 rounded-full border border-emerald-400/35"
                        animate={{ scale: [1, 1.15, 1], opacity: [0.7, 0.15, 0.7] }}
                        transition={{ repeat: Infinity, duration: 2.4, delay: 0.4, ease: 'easeInOut' }}
                    />
                    <img
                        src={
                            otherUser?.photoURL ||
                            `https://api.dicebear.com/7.x/avataaars/svg?seed=${otherUser?.uid || otherUser?.id || 'gossip'}`
                        }
                        alt={otherUser?.displayName || 'Caller'}
                        className="relative w-32 h-32 rounded-full object-cover border-4 border-white/20 shadow-2xl bg-slate-800"
                    />
                </div>

                <h2 className="text-3xl sm:text-4xl font-semibold tracking-tight max-w-sm truncate">
                    {otherUser?.displayName || 'Unknown Caller'}
                </h2>
                <p className="text-sm sm:text-base text-emerald-300 font-medium flex items-center gap-2">
                    {isAccepting ? (
                        <>
                            <Loader2 className="w-4 h-4 animate-spin" />
                            <span>Connecting...</span>
                        </>
                    ) : (
                        <span>Incoming {isVideo ? 'video' : 'voice'} call...</span>
                    )}
                </p>
            </div>

            {/* Bottom Controls */}
            <div className="w-full max-w-sm mx-auto flex flex-col items-center gap-7 pb-2">
                <button
                    type="button"
                    onClick={() => setShowQuickReplies(true)}
                    disabled={isAccepting}
                    className="inline-flex items-center gap-2 px-4 py-2 rounded-full bg-white/10 hover:bg-white/15 border border-white/15 text-xs font-medium text-white/90 transition-colors disabled:opacity-40"
                >
                    <MessageSquare className="w-3.5 h-3.5" />
                    <span>Message</span>
                </button>

                <div className="w-full flex items-center justify-around">
                    <div className="flex flex-col items-center gap-2.5">
                        <button
                            type="button"
                            onClick={() => onReject?.('receiver_rejected')}
                            disabled={isAccepting}
                            aria-label="Decline call"
                            className="w-[72px] h-[72px] rounded-full bg-gradient-to-br from-rose-500 to-rose-600 hover:brightness-110 active:scale-95 text-white flex items-center justify-center shadow-[0_12px_32px_rgba(225,29,72,0.45)] transition-all disabled:opacity-50"
                        >
                            <PhoneOff className="w-7 h-7" />
                        </button>
                        <span className="text-xs font-medium text-white/80">Decline</span>
                    </div>

                    <div className="flex flex-col items-center gap-2.5">
                        <motion.button
                            type="button"
                            onClick={onAnswer}
                            disabled={isAccepting}
                            aria-label="Accept call"
                            animate={isAccepting ? {} : { scale: [1, 1.07, 1] }}
                            transition={{ repeat: Infinity, duration: 1.6 }}
                            className="accept-v7 w-[72px] h-[72px] rounded-full bg-gradient-to-br from-emerald-500 to-emerald-600 hover:brightness-110 active:scale-95 text-white flex items-center justify-center shadow-[0_12px_32px_rgba(16,185,129,0.45)] transition-all disabled:opacity-60"
                        >
                            {isAccepting ? (
                                <Loader2 className="w-7 h-7 animate-spin" />
                            ) : isVideo ? (
                                <Video className="w-7 h-7" />
                            ) : (
                                <Phone className="w-7 h-7" />
                            )}
                        </motion.button>
                        <span className="text-xs font-medium text-white/80">
                            {isAccepting ? 'Joining' : 'Accept'}
                        </span>
                    </div>
                </div>
            </div>

            {/* Quick Reply Bottom Sheet */}
            <AnimatePresence>
                {showQuickReplies && (
                    <motion.div
                        initial={{ opacity: 0 }}
                        animate={{ opacity: 1 }}
                        exit={{ opacity: 0 }}
                        className="fixed inset-0 z-[100000] bg-black/60 backdrop-blur-sm flex items-end justify-center p-4"
                        onClick={() => setShowQuickReplies(false)}
                    >
                        <motion.div
                            initial={{ y: 120 }}
                            animate={{ y: 0 }}
                            exit={{ y: 120 }}
                            className="w-full max-w-md rounded-3xl bg-slate-900 border border-white/15 p-4 space-y-2 shadow-2xl"
                            onClick={(e) => e.stopPropagation()}
                        >
                            <div className="flex items-center justify-between px-2 pb-1">
                                <span className="text-sm font-semibold text-white">Decline &amp; reply</span>
                                <button
                                    type="button"
                                    onClick={() => setShowQuickReplies(false)}
                                    className="p-1 text-white/60 hover:text-white"
                                    aria-label="Close"
                                >
                                    <X className="w-4 h-4" />
                                </button>
                            </div>
                            {QUICK_REPLIES.map((msg) => (
                                <button
                                    key={msg}
                                    type="button"
                                    onClick={() => handleReplyAndDecline(msg)}
                                    className="w-full text-left px-4 py-3 rounded-2xl bg-white/5 hover:bg-white/10 text-sm text-white/90 transition-colors"
                                >
                                    {msg}
                                </button>
                            ))}
                            <button
                                type="button"
                                onClick={() => handleReplyAndDecline('')}
                                className="w-full text-left px-4 py-3 rounded-2xl bg-emerald-500/15 hover:bg-emerald-500/25 text-sm text-emerald-300 font-medium transition-colors"
                            >
                                Open chat instead
                            </button>
                        </motion.div>
                    </motion.div>
                )}
            </AnimatePresence>
        </motion.div>
    );
}

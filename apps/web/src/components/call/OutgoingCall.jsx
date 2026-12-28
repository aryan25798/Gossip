import React, { useEffect } from 'react';
import { PhoneOff, Mic, MicOff, Volume2, VolumeX, RefreshCw, ShieldCheck } from 'lucide-react';
import { motion } from 'framer-motion';

export default function OutgoingCall({
    callState,
    localVideoRef,
    onEnd,
    onToggleMute,
    onToggleSpeaker,
    onSwitchCamera,
    isMuted = false,
    isSpeakerOn = true,
    facingMode = 'user',
    canSwitchCamera = true,
}) {
    const { otherUser, type, status, activeLocalStream } = callState;
    const isVideo = type === 'video';
    const isRinging = String(status || '').toUpperCase() === 'RINGING';

    useEffect(() => {
        if (isVideo && localVideoRef?.current && activeLocalStream) {
            if (localVideoRef.current.srcObject !== activeLocalStream) {
                localVideoRef.current.srcObject = activeLocalStream;
                localVideoRef.current.play().catch(() => {});
            }
        }
    }, [isVideo, localVideoRef, activeLocalStream]);

    return (
        <motion.div
            className="fixed inset-0 h-[100dvh] w-full z-[99999] flex flex-col justify-between bg-[#070d16] text-white select-none overflow-hidden"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
        >
            {/* Full-screen background: live local video preview for video calls, ambient gradient for voice */}
            {isVideo && activeLocalStream ? (
                <>
                    <video
                        ref={localVideoRef}
                        autoPlay
                        playsInline
                        muted
                        className={`absolute inset-0 w-full h-full object-cover ${facingMode === 'user' ? 'scale-x-[-1]' : ''}`}
                    />
                    <div className="absolute inset-0 bg-gradient-to-b from-black/70 via-black/25 to-black/80" />
                </>
            ) : (
                <div
                    className="absolute inset-0"
                    style={{
                        backgroundImage:
                            'radial-gradient(circle at 20% 20%, rgba(16, 185, 129, 0.2), transparent 45%), radial-gradient(circle at 80% 80%, rgba(14, 165, 233, 0.18), transparent 45%)',
                    }}
                />
            )}

            {/* Top Info */}
            <div
                className="relative z-10 flex flex-col items-center gap-3 text-center px-5"
                style={{ paddingTop: 'max(env(safe-area-inset-top, 0px), 36px)' }}
            >
                <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-black/35 backdrop-blur-md border border-white/15 text-[11px] font-medium tracking-wider uppercase text-white/85">
                    <ShieldCheck className="w-3.5 h-3.5 text-emerald-400" />
                    <span>Gossip {isVideo ? 'Video' : 'Voice'} Call</span>
                </div>

                {!isVideo && (
                    <div className="relative mt-10 mb-3 flex items-center justify-center">
                        <motion.span
                            className="absolute w-44 h-44 rounded-full border border-emerald-400/20"
                            animate={{ scale: [1, 1.2, 1], opacity: [0.5, 0.08, 0.5] }}
                            transition={{ repeat: Infinity, duration: 2.2 }}
                        />
                        <img
                            src={
                                otherUser?.photoURL ||
                                `https://api.dicebear.com/7.x/avataaars/svg?seed=${otherUser?.uid || otherUser?.id || 'gossip'}`
                            }
                            alt={otherUser?.displayName || 'Recipient'}
                            className="relative w-32 h-32 rounded-full object-cover border-4 border-white/20 shadow-2xl bg-slate-800"
                        />
                    </div>
                )}

                <h2 className={`text-3xl sm:text-4xl font-semibold tracking-tight max-w-sm truncate ${isVideo ? 'mt-4' : ''}`}>
                    {otherUser?.displayName || 'User'}
                </h2>
                <p className="text-sm sm:text-base text-emerald-300 font-medium">
                    {isRinging ? 'Ringing...' : 'Calling...'}
                </p>
            </div>

            {/* Bottom Control Dock */}
            <div
                className="relative z-10 flex justify-center px-5"
                style={{ paddingBottom: 'max(env(safe-area-inset-bottom, 0px), 32px)' }}
            >
                <div className="flex items-center gap-4 px-5 py-3.5 rounded-[28px] bg-slate-900/75 backdrop-blur-2xl border border-white/15 shadow-2xl">
                    <button
                        type="button"
                        onClick={onToggleSpeaker}
                        aria-label={isSpeakerOn ? 'Mute speaker' : 'Enable speaker'}
                        className={`w-12 h-12 rounded-2xl flex items-center justify-center transition-all ${
                            isSpeakerOn ? 'bg-white/15 text-white' : 'bg-white text-slate-900'
                        }`}
                    >
                        {isSpeakerOn ? <Volume2 className="w-5 h-5" /> : <VolumeX className="w-5 h-5" />}
                    </button>

                    {isVideo && canSwitchCamera && (
                        <button
                            type="button"
                            onClick={onSwitchCamera}
                            aria-label="Switch camera"
                            title="Switch Camera"
                            className="w-12 h-12 rounded-2xl bg-white/15 hover:bg-white/25 text-white flex items-center justify-center transition-all"
                        >
                            <RefreshCw className="w-5 h-5" />
                        </button>
                    )}

                    <button
                        type="button"
                        onClick={onToggleMute}
                        aria-label={isMuted ? 'Unmute microphone' : 'Mute microphone'}
                        className={`w-12 h-12 rounded-2xl flex items-center justify-center transition-all ${
                            isMuted ? 'bg-white text-slate-900' : 'bg-white/15 text-white'
                        }`}
                    >
                        {isMuted ? <MicOff className="w-5 h-5" /> : <Mic className="w-5 h-5" />}
                    </button>

                    <button
                        type="button"
                        onClick={onEnd}
                        aria-label="End Call"
                        className="w-14 h-14 rounded-2xl bg-gradient-to-br from-rose-500 to-rose-600 hover:brightness-110 active:scale-95 text-white flex items-center justify-center shadow-[0_8px_24px_rgba(225,29,72,0.45)] transition-all"
                    >
                        <PhoneOff className="w-6 h-6" />
                    </button>
                </div>
            </div>
        </motion.div>
    );
}

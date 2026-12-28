import React, { useState, useEffect } from 'react';
import { Mic, MicOff, PhoneOff, Volume2, VolumeX, Minimize2, SlidersHorizontal, ShieldCheck } from 'lucide-react';
import { motion } from 'framer-motion';

const NetworkBars = ({ quality }) => {
    const bars = quality === 'good' ? 4 : quality === 'fair' ? 2 : 1;
    const color = quality === 'good' ? 'bg-emerald-400' : quality === 'fair' ? 'bg-amber-400' : 'bg-rose-500';
    return (
        <div className="flex items-end gap-0.5 h-3.5" aria-label={`Network quality: ${quality}`}>
            {[1, 2, 3, 4].map((i) => (
                <span
                    key={i}
                    className={`w-1 rounded-sm ${i <= bars ? color : 'bg-white/20'}`}
                    style={{ height: `${i * 3 + 2}px` }}
                />
            ))}
        </div>
    );
};

export default function ActiveVoiceCall({
    callState,
    onEnd,
    onToggleMute,
    onToggleSpeaker,
    onToggleMinimize,
    isMuted = false,
    isSpeakerOn = true,
    availableDevices,
    selectedDevices,
    onSelectAudioInput,
    onSelectAudioOutput,
}) {
    const [duration, setDuration] = useState(0);
    const [showDevices, setShowDevices] = useState(false);
    const { otherUser, status, connectionState, networkQuality = 'good', rtt, startTime, candidateType } = callState;
    const upperStatus = String(status || '').toUpperCase();
    const isConnected = upperStatus === 'CONNECTED';
    const isReconnecting = upperStatus === 'RECONNECTING' || connectionState === 'disconnected' || connectionState === 'failed';

    useEffect(() => {
        if (!isConnected || !startTime) return;
        const tick = () => setDuration(Math.max(0, Math.floor((Date.now() - startTime) / 1000)));
        tick();
        const interval = setInterval(tick, 1000);
        return () => clearInterval(interval);
    }, [isConnected, startTime]);

    const formatTime = (seconds) => {
        const mins = Math.floor(seconds / 60);
        const secs = seconds % 60;
        return `${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`;
    };

    const hasDeviceChoices =
        (availableDevices?.audioInputs?.length || 0) > 1 || (availableDevices?.audioOutputs?.length || 0) > 1;

    return (
        <motion.div
            className="fixed inset-0 h-[100dvh] w-full z-[99999] flex flex-col justify-between bg-[#070d16] text-white select-none overflow-hidden"
            style={{
                paddingTop: 'max(env(safe-area-inset-top, 0px), 24px)',
                paddingBottom: 'max(env(safe-area-inset-bottom, 0px), 32px)',
                paddingLeft: 'max(env(safe-area-inset-left, 0px), 20px)',
                paddingRight: 'max(env(safe-area-inset-right, 0px), 20px)',
                backgroundImage:
                    'radial-gradient(circle at 20% 15%, rgba(16, 185, 129, 0.2), transparent 45%), radial-gradient(circle at 80% 85%, rgba(14, 165, 233, 0.16), transparent 45%)',
            }}
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
        >
            {/* Header */}
            <div className="flex items-start justify-between">
                <button
                    type="button"
                    onClick={onToggleMinimize}
                    aria-label="Minimize call"
                    className="p-2.5 rounded-2xl bg-white/10 hover:bg-white/20 text-white transition-colors"
                >
                    <Minimize2 className="w-5 h-5" />
                </button>

                <div className="flex flex-col items-center gap-1 text-center">
                    <span className="inline-flex items-center gap-1 text-[10px] tracking-widest uppercase font-semibold text-white/65">
                        <ShieldCheck className="w-3.5 h-3.5 text-emerald-400" /> Encrypted
                    </span>
                    <h2 className="text-2xl sm:text-3xl font-semibold tracking-tight max-w-[65vw] truncate">
                        {otherUser?.displayName || 'User'}
                    </h2>
                    <div className="flex items-center gap-2 text-sm font-medium">
                        <span className={isReconnecting ? 'text-amber-300' : isConnected ? 'text-emerald-400' : 'text-white/75'}>
                            {isReconnecting ? 'Reconnecting...' : isConnected ? formatTime(duration) : 'Connecting...'}
                        </span>
                        {isConnected && <NetworkBars quality={networkQuality} />}
                    </div>
                    {isConnected && rtt > 0 && (
                        <span className="text-[11px] text-white/55">
                            {rtt}ms {candidateType === 'relay' ? '· Relay' : '· Direct'}
                        </span>
                    )}
                </div>

                <div className="w-10" />
            </div>

            {/* Avatar */}
            <div className="flex-1 flex items-center justify-center">
                <div className="relative flex items-center justify-center">
                    {isConnected && (
                        <motion.span
                            className="absolute w-52 h-52 rounded-full border border-emerald-400/20"
                            animate={{ scale: [1, 1.12, 1], opacity: [0.4, 0.1, 0.4] }}
                            transition={{ repeat: Infinity, duration: 2.8 }}
                        />
                    )}
                    <img
                        src={
                            otherUser?.photoURL ||
                            `https://api.dicebear.com/7.x/avataaars/svg?seed=${otherUser?.uid || otherUser?.id || 'gossip'}`
                        }
                        alt={otherUser?.displayName || 'User'}
                        className="relative w-40 h-40 sm:w-48 sm:h-48 rounded-full object-cover border-4 border-white/15 shadow-[0_24px_60px_rgba(0,0,0,0.5)] bg-slate-800"
                    />
                </div>
            </div>

            {/* Controls */}
            <div className="flex flex-col items-center gap-3 relative">
                {showDevices && hasDeviceChoices && (
                    <div className="w-full max-w-xs rounded-2xl bg-slate-900/95 border border-white/15 p-3 space-y-2.5 shadow-2xl mb-1">
                        {availableDevices?.audioInputs?.length > 1 && (
                            <label className="block">
                                <span className="text-[10px] uppercase tracking-wider text-white/50 font-semibold">Microphone</span>
                                <select
                                    value={selectedDevices?.audioInputId || ''}
                                    onChange={(e) => onSelectAudioInput?.(e.target.value)}
                                    className="w-full mt-1 bg-black/40 text-white text-xs rounded-lg px-2 py-1.5 border border-white/15"
                                >
                                    {availableDevices.audioInputs.map((d, i) => (
                                        <option key={d.deviceId || i} value={d.deviceId}>{d.label || `Mic ${i + 1}`}</option>
                                    ))}
                                </select>
                            </label>
                        )}
                        {availableDevices?.audioOutputs?.length > 1 && (
                            <label className="block">
                                <span className="text-[10px] uppercase tracking-wider text-white/50 font-semibold">Speaker / Bluetooth</span>
                                <select
                                    value={selectedDevices?.audioOutputId || ''}
                                    onChange={(e) => onSelectAudioOutput?.(e.target.value)}
                                    className="w-full mt-1 bg-black/40 text-white text-xs rounded-lg px-2 py-1.5 border border-white/15"
                                >
                                    {availableDevices.audioOutputs.map((d, i) => (
                                        <option key={d.deviceId || i} value={d.deviceId}>{d.label || `Speaker ${i + 1}`}</option>
                                    ))}
                                </select>
                            </label>
                        )}
                    </div>
                )}

                <div className="flex items-center gap-4 px-6 py-3.5 rounded-[30px] bg-slate-900/75 border border-white/15 backdrop-blur-2xl shadow-2xl">
                    <button
                        type="button"
                        onClick={onToggleSpeaker}
                        aria-label={isSpeakerOn ? 'Mute speaker' : 'Unmute speaker'}
                        className={`w-13 h-13 w-[52px] h-[52px] rounded-2xl flex items-center justify-center transition-all ${
                            isSpeakerOn ? 'bg-white/15 text-white' : 'bg-white text-slate-900'
                        }`}
                    >
                        {isSpeakerOn ? <Volume2 className="w-5 h-5" /> : <VolumeX className="w-5 h-5" />}
                    </button>

                    {hasDeviceChoices && (
                        <button
                            type="button"
                            onClick={() => setShowDevices((p) => !p)}
                            aria-label="Audio devices"
                            className={`w-[52px] h-[52px] rounded-2xl flex items-center justify-center transition-all ${
                                showDevices ? 'bg-white/30 text-white' : 'bg-white/15 text-white'
                            }`}
                        >
                            <SlidersHorizontal className="w-5 h-5" />
                        </button>
                    )}

                    <button
                        type="button"
                        onClick={onToggleMute}
                        aria-label={isMuted ? 'Unmute microphone' : 'Mute microphone'}
                        className={`w-[52px] h-[52px] rounded-2xl flex items-center justify-center transition-all ${
                            isMuted ? 'bg-white text-slate-900' : 'bg-white/15 text-white'
                        }`}
                    >
                        {isMuted ? <MicOff className="w-5 h-5" /> : <Mic className="w-5 h-5" />}
                    </button>

                    <button
                        type="button"
                        onClick={onEnd}
                        aria-label="End call"
                        className="w-[60px] h-[60px] rounded-2xl bg-gradient-to-br from-rose-500 to-rose-600 hover:brightness-110 active:scale-95 text-white flex items-center justify-center shadow-[0_10px_28px_rgba(225,29,72,0.45)] transition-all"
                    >
                        <PhoneOff className="w-6 h-6" />
                    </button>
                </div>
            </div>
        </motion.div>
    );
}

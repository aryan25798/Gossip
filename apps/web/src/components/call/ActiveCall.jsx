import React, { useState, useEffect, useRef } from 'react';
import {
    Mic,
    MicOff,
    Video,
    VideoOff,
    PhoneOff,
    SlidersHorizontal,
    RefreshCw,
    Volume2,
    VolumeX,
    Minimize2,
    PictureInPicture2,
    MonitorUp,
    ShieldCheck,
} from 'lucide-react';
import { motion, AnimatePresence } from 'framer-motion';
import { useAuth } from '../../contexts/AuthContext';
import { VIDEO_QUALITY_PRESETS } from '../../utils/webrtcConfig';

const NetworkSignal = ({ quality }) => {
    const bars = quality === 'good' ? 4 : quality === 'fair' ? 2 : 1;
    const color = quality === 'good' ? 'bg-emerald-400' : quality === 'fair' ? 'bg-amber-400' : 'bg-rose-500';
    return (
        <div className="flex items-end gap-0.5 h-3.5" aria-label={`Network quality: ${quality}`}>
            {[1, 2, 3, 4].map((i) => (
                <span
                    key={i}
                    className={`w-1 rounded-sm ${i <= bars ? color : 'bg-white/25'}`}
                    style={{ height: `${i * 3 + 2}px` }}
                />
            ))}
        </div>
    );
};

export default function ActiveCall({
    callState,
    localVideoRef,
    remoteVideoRef,
    onEnd,
    onToggleMute,
    onToggleVideo,
    onSwitchCamera,
    onToggleSpeaker,
    onToggleScreenShare,
    onToggleMinimize,
    onTogglePiP,
    isMuted = false,
    isVideoEnabled = true,
    isSpeakerOn = true,
    isScreenSharing = false,
    facingMode = 'user',
    activeLocalStream,
    activeRemoteStream,
    networkQuality = 'good',
    videoQuality = 'auto',
    onChangeVideoQuality,
    actualVideoStats,
    callNotice,
    canSwitchCamera = true,
    isSwitchingCamera = false,
    availableDevices,
    selectedDevices,
    onSelectAudioInput,
    onSelectVideoInput,
    onSelectAudioOutput,
}) {
    const { currentUser } = useAuth();
    const containerRef = useRef(null);
    const [duration, setDuration] = useState(0);
    const [showControls, setShowControls] = useState(true);
    const [showQualityMenu, setShowQualityMenu] = useState(false);

    const { otherUser, status, connectionState, startTime, rtt, candidateType } = callState;
    const upperStatus = String(status || '').toUpperCase();
    const isConnected = upperStatus === 'CONNECTED';
    const isReconnecting = upperStatus === 'RECONNECTING' || connectionState === 'disconnected' || connectionState === 'failed';
    const hasRemoteVideo = Boolean(activeRemoteStream?.getVideoTracks?.().some((t) => t.readyState === 'live'));

    useEffect(() => {
        if (remoteVideoRef?.current && activeRemoteStream && remoteVideoRef.current.srcObject !== activeRemoteStream) {
            remoteVideoRef.current.srcObject = activeRemoteStream;
            remoteVideoRef.current.play().catch(() => {});
        }
    }, [activeRemoteStream, remoteVideoRef]);

    useEffect(() => {
        if (localVideoRef?.current && activeLocalStream && localVideoRef.current.srcObject !== activeLocalStream) {
            localVideoRef.current.srcObject = activeLocalStream;
            localVideoRef.current.play().catch(() => {});
        }
    }, [activeLocalStream, localVideoRef]);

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

    const statusLabel = isReconnecting ? 'Reconnecting...' : isConnected ? 'Connected' : 'Connecting...';
    const canScreenShare = typeof navigator !== 'undefined' && Boolean(navigator.mediaDevices?.getDisplayMedia);
    const canPiP = typeof document !== 'undefined' && Boolean(document.pictureInPictureEnabled);

    return (
        <motion.div
            ref={containerRef}
            className="fixed inset-0 h-[100dvh] w-full bg-[#070b14] z-[99999] flex flex-col overflow-hidden select-none text-white"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
        >
            {/* Full-screen Remote Video */}
            <div className="relative flex-1 w-full h-full overflow-hidden">
                <video
                    ref={remoteVideoRef}
                    autoPlay
                    playsInline
                    className={`w-full h-full object-cover transition-opacity duration-300 ${hasRemoteVideo ? 'opacity-100' : 'opacity-0'}`}
                />

                {!hasRemoteVideo && (
                    <div
                        className="absolute inset-0 flex flex-col items-center justify-center gap-4"
                        style={{
                            backgroundImage:
                                'radial-gradient(circle at 25% 20%, rgba(16,185,129,0.2), transparent 45%), radial-gradient(circle at 80% 80%, rgba(14,165,233,0.18), transparent 45%)',
                        }}
                    >
                        <img
                            src={
                                otherUser?.photoURL ||
                                `https://api.dicebear.com/7.x/avataaars/svg?seed=${otherUser?.uid || otherUser?.id || 'gossip'}`
                            }
                            alt={otherUser?.displayName || 'Participant'}
                            className="w-28 h-28 sm:w-36 sm:h-36 rounded-full object-cover border-4 border-white/15 shadow-2xl"
                        />
                        <p className="text-sm text-white/75">{isConnected ? 'Waiting for video...' : 'Connecting video...'}</p>
                    </div>
                )}

                {/* Tap target to toggle controls */}
                <div
                    className="absolute inset-0 z-10"
                    onClick={() => {
                        setShowQualityMenu(false);
                        setShowControls((p) => !p);
                    }}
                />

                {/* Reconnecting Overlay */}
                <AnimatePresence>
                    {isReconnecting && (
                        <motion.div
                            className="absolute inset-0 z-30 bg-black/70 backdrop-blur-md flex flex-col items-center justify-center gap-3 px-6 text-center"
                            initial={{ opacity: 0 }}
                            animate={{ opacity: 1 }}
                            exit={{ opacity: 0 }}
                        >
                            <div className="w-10 h-10 border-3 border-white/25 border-t-emerald-400 rounded-full animate-spin" />
                            <p className="text-base font-semibold">Reconnecting...</p>
                            <p className="text-xs text-white/70 max-w-xs">
                                Checking network connection. Audio and video will resume automatically.
                            </p>
                            <button
                                type="button"
                                onClick={onEnd}
                                className="mt-2 px-5 py-2 rounded-full bg-rose-600 hover:bg-rose-700 text-xs font-semibold shadow-lg"
                            >
                                End Call
                            </button>
                        </motion.div>
                    )}
                </AnimatePresence>

                {/* Top Header Overlay */}
                <AnimatePresence>
                    {showControls && (
                        <motion.div
                            className="absolute top-0 inset-x-0 z-20 flex items-start justify-between px-4 pb-8 bg-gradient-to-b from-black/75 via-black/35 to-transparent"
                            style={{
                                paddingTop: 'max(env(safe-area-inset-top, 0px), 18px)',
                                paddingLeft: 'max(env(safe-area-inset-left, 0px), 16px)',
                                paddingRight: 'max(env(safe-area-inset-right, 0px), 16px)',
                            }}
                            initial={{ opacity: 0, y: -16 }}
                            animate={{ opacity: 1, y: 0 }}
                            exit={{ opacity: 0, y: -16 }}
                            onClick={(e) => e.stopPropagation()}
                        >
                            <button
                                type="button"
                                onClick={onToggleMinimize}
                                aria-label="Minimize call"
                                className="p-2.5 rounded-2xl bg-black/35 hover:bg-black/55 backdrop-blur-md border border-white/15"
                            >
                                <Minimize2 className="w-4 h-4" />
                            </button>

                            <div className="flex flex-col items-center gap-1 text-center min-w-0 px-2">
                                <span className="inline-flex items-center gap-1 text-[10px] tracking-widest uppercase font-semibold text-white/70">
                                    <ShieldCheck className="w-3 h-3 text-emerald-400" /> Encrypted
                                </span>
                                <div className="flex items-center gap-2 max-w-[60vw]">
                                    <h2 className="text-lg sm:text-xl font-semibold truncate">{otherUser?.displayName || 'User'}</h2>
                                    <NetworkSignal quality={networkQuality} />
                                </div>
                                <div className="flex items-center gap-2 text-xs font-medium">
                                    <span className={isReconnecting ? 'text-amber-300' : isConnected ? 'text-emerald-400' : 'text-white/80'}>
                                        {statusLabel}
                                    </span>
                                    {isConnected && (
                                        <>
                                            <span className="text-white/40">•</span>
                                            <span className="tabular-nums text-white/90">{formatTime(duration)}</span>
                                        </>
                                    )}
                                </div>
                                {actualVideoStats?.width && actualVideoStats?.height && (
                                    <span className="text-[10px] text-white/75 bg-black/40 px-2.5 py-0.5 rounded-full border border-white/10">
                                        {VIDEO_QUALITY_PRESETS[videoQuality]?.shortLabel || 'Auto'} · {actualVideoStats.width}×{actualVideoStats.height}
                                        {actualVideoStats.frameRate ? ` @ ${actualVideoStats.frameRate}fps` : ''}
                                        {rtt > 0 ? ` · ${rtt}ms` : ''}
                                        {candidateType === 'relay' ? ' · TURN' : ''}
                                    </span>
                                )}
                                {callNotice && (
                                    <span className="mt-1 text-[11px] text-amber-200 bg-amber-950/85 border border-amber-400/30 px-3 py-1 rounded-full max-w-xs">
                                        {callNotice}
                                    </span>
                                )}
                            </div>

                            {canPiP ? (
                                <button
                                    type="button"
                                    onClick={onTogglePiP}
                                    aria-label="Picture in Picture"
                                    title="Picture-in-Picture"
                                    className="p-2.5 rounded-2xl bg-black/35 hover:bg-black/55 backdrop-blur-md border border-white/15"
                                >
                                    <PictureInPicture2 className="w-4 h-4" />
                                </button>
                            ) : (
                                <div className="w-9" />
                            )}
                        </motion.div>
                    )}
                </AnimatePresence>

                {/* Draggable Local Camera PiP */}
                <AnimatePresence>
                    {showControls && (
                        <motion.div
                            drag
                            dragConstraints={containerRef}
                            dragElastic={0.08}
                            initial={{ opacity: 0, scale: 0.85 }}
                            animate={{ opacity: 1, scale: 1 }}
                            exit={{ opacity: 0, scale: 0.85 }}
                            onClick={(e) => e.stopPropagation()}
                            className="absolute right-4 z-20 w-[100px] h-[142px] sm:w-[126px] sm:h-[178px] rounded-2xl overflow-hidden bg-slate-900 border-2 border-white/25 shadow-2xl cursor-grab active:cursor-grabbing"
                            style={{ top: 'max(env(safe-area-inset-top, 0px) + 92px, 112px)' }}
                        >
                            <video
                                ref={localVideoRef}
                                autoPlay
                                playsInline
                                muted
                                className={`w-full h-full object-cover ${facingMode === 'user' && !isScreenSharing ? 'scale-x-[-1]' : ''}`}
                            />
                            {!isVideoEnabled && !isScreenSharing && (
                                <div className="absolute inset-0 bg-slate-900 flex items-center justify-center">
                                    <img
                                        src={
                                            currentUser?.photoURL ||
                                            `https://api.dicebear.com/7.x/avataaars/svg?seed=${currentUser?.uid || 'me'}`
                                        }
                                        alt="Me"
                                        className="w-11 h-11 rounded-full object-cover"
                                    />
                                </div>
                            )}
                        </motion.div>
                    )}
                </AnimatePresence>

                {/* Bottom Glass Control Dock */}
                <AnimatePresence>
                    {showControls && (
                        <motion.div
                            className="absolute bottom-0 inset-x-0 z-20 flex justify-center px-3 pt-10 bg-gradient-to-t from-black/80 via-black/35 to-transparent"
                            style={{ paddingBottom: 'max(env(safe-area-inset-bottom, 0px), 24px)' }}
                            initial={{ opacity: 0, y: 20 }}
                            animate={{ opacity: 1, y: 0 }}
                            exit={{ opacity: 0, y: 20 }}
                            onClick={(e) => e.stopPropagation()}
                        >
                            <div className="relative flex flex-wrap items-center justify-center gap-2.5 sm:gap-3 px-4 py-3 rounded-[28px] bg-slate-900/80 border border-white/15 backdrop-blur-2xl shadow-2xl max-w-full">
                                <button
                                    type="button"
                                    onClick={onToggleMute}
                                    aria-label={isMuted ? 'Unmute microphone' : 'Mute microphone'}
                                    className={`w-11 h-11 sm:w-12 sm:h-12 rounded-2xl flex items-center justify-center transition-all ${
                                        isMuted ? 'bg-white text-slate-900' : 'bg-white/10 hover:bg-white/20 text-white'
                                    }`}
                                >
                                    {isMuted ? <MicOff className="w-5 h-5" /> : <Mic className="w-5 h-5" />}
                                </button>

                                <button
                                    type="button"
                                    onClick={onToggleVideo}
                                    aria-label={isVideoEnabled ? 'Turn off camera' : 'Turn on camera'}
                                    className={`w-11 h-11 sm:w-12 sm:h-12 rounded-2xl flex items-center justify-center transition-all ${
                                        !isVideoEnabled ? 'bg-white text-slate-900' : 'bg-white/10 hover:bg-white/20 text-white'
                                    }`}
                                >
                                    {isVideoEnabled ? <Video className="w-5 h-5" /> : <VideoOff className="w-5 h-5" />}
                                </button>

                                <button
                                    type="button"
                                    onClick={onSwitchCamera}
                                    disabled={isSwitchingCamera || !isVideoEnabled || isScreenSharing}
                                    title={canSwitchCamera ? 'Switch Camera' : 'Single camera device'}
                                    aria-label="Switch camera"
                                    className={`w-11 h-11 sm:w-12 sm:h-12 rounded-2xl bg-white/10 hover:bg-white/20 text-white flex items-center justify-center transition-all disabled:opacity-40 ${
                                        isSwitchingCamera ? 'animate-spin' : ''
                                    }`}
                                >
                                    <RefreshCw className="w-5 h-5" />
                                </button>

                                <button
                                    type="button"
                                    onClick={onToggleSpeaker}
                                    aria-label={isSpeakerOn ? 'Mute speaker' : 'Unmute speaker'}
                                    className={`w-11 h-11 sm:w-12 sm:h-12 rounded-2xl flex items-center justify-center transition-all ${
                                        isSpeakerOn ? 'bg-white/10 hover:bg-white/20 text-white' : 'bg-white text-slate-900'
                                    }`}
                                >
                                    {isSpeakerOn ? <Volume2 className="w-5 h-5" /> : <VolumeX className="w-5 h-5" />}
                                </button>

                                {canScreenShare && (
                                    <button
                                        type="button"
                                        onClick={onToggleScreenShare}
                                        title={isScreenSharing ? 'Stop sharing screen' : 'Share screen'}
                                        aria-label="Share screen"
                                        className={`hidden sm:flex w-12 h-12 rounded-2xl items-center justify-center transition-all ${
                                            isScreenSharing ? 'bg-emerald-500 text-white' : 'bg-white/10 hover:bg-white/20 text-white'
                                        }`}
                                    >
                                        <MonitorUp className="w-5 h-5" />
                                    </button>
                                )}

                                <div className="relative">
                                    <button
                                        type="button"
                                        onClick={() => setShowQualityMenu((p) => !p)}
                                        title={`Video Quality (${VIDEO_QUALITY_PRESETS[videoQuality]?.shortLabel || 'Auto'})`}
                                        aria-label="Video quality and devices"
                                        className={`w-11 h-11 sm:w-12 sm:h-12 rounded-2xl flex items-center justify-center transition-all ${
                                            showQualityMenu ? 'bg-white/30 text-white' : 'bg-white/10 hover:bg-white/20 text-white'
                                        }`}
                                    >
                                        <SlidersHorizontal className="w-5 h-5" />
                                    </button>

                                    {showQualityMenu && (
                                        <div className="absolute bottom-14 right-0 w-52 bg-slate-900/95 border border-white/15 rounded-2xl shadow-2xl p-2 z-50 text-left backdrop-blur-xl">
                                            <div className="px-2 py-1 text-[10px] uppercase tracking-wider text-white/50 font-semibold">
                                                Video Quality
                                            </div>
                                            {Object.values(VIDEO_QUALITY_PRESETS).map((preset) => (
                                                <button
                                                    key={preset.id}
                                                    type="button"
                                                    onClick={() => {
                                                        onChangeVideoQuality?.(preset.id);
                                                        setShowQualityMenu(false);
                                                    }}
                                                    className={`w-full text-left px-2.5 py-1.5 rounded-xl text-xs flex items-center justify-between transition-colors ${
                                                        videoQuality === preset.id
                                                            ? 'bg-emerald-600 text-white font-semibold'
                                                            : 'text-white/85 hover:bg-white/10'
                                                    }`}
                                                >
                                                    <span>{preset.label}</span>
                                                    {videoQuality === preset.id && <span>✓</span>}
                                                </button>
                                            ))}

                                            {(availableDevices?.audioInputs?.length > 1 ||
                                                availableDevices?.audioOutputs?.length > 1 ||
                                                availableDevices?.videoInputs?.length > 1) && (
                                                <div className="mt-1.5 pt-1.5 border-t border-white/10 space-y-1.5 px-1.5 pb-1">
                                                    {availableDevices?.audioInputs?.length > 1 && (
                                                        <label className="block">
                                                            <span className="text-[10px] text-white/50 uppercase tracking-wider">Mic</span>
                                                            <select
                                                                value={selectedDevices?.audioInputId || ''}
                                                                onChange={(e) => onSelectAudioInput?.(e.target.value)}
                                                                className="w-full mt-0.5 bg-black/40 text-white text-[11px] rounded-lg px-1.5 py-1 border border-white/10"
                                                            >
                                                                {availableDevices.audioInputs.map((d, i) => (
                                                                    <option key={d.deviceId || i} value={d.deviceId}>
                                                                        {d.label || `Mic ${i + 1}`}
                                                                    </option>
                                                                ))}
                                                            </select>
                                                        </label>
                                                    )}
                                                    {availableDevices?.audioOutputs?.length > 1 && (
                                                        <label className="block">
                                                            <span className="text-[10px] text-white/50 uppercase tracking-wider">Speaker</span>
                                                            <select
                                                                value={selectedDevices?.audioOutputId || ''}
                                                                onChange={(e) => onSelectAudioOutput?.(e.target.value)}
                                                                className="w-full mt-0.5 bg-black/40 text-white text-[11px] rounded-lg px-1.5 py-1 border border-white/10"
                                                            >
                                                                {availableDevices.audioOutputs.map((d, i) => (
                                                                    <option key={d.deviceId || i} value={d.deviceId}>
                                                                        {d.label || `Speaker ${i + 1}`}
                                                                    </option>
                                                                ))}
                                                            </select>
                                                        </label>
                                                    )}
                                                    {availableDevices?.videoInputs?.length > 1 && (
                                                        <label className="block">
                                                            <span className="text-[10px] text-white/50 uppercase tracking-wider">Camera</span>
                                                            <select
                                                                value={selectedDevices?.videoInputId || ''}
                                                                onChange={(e) => onSelectVideoInput?.(e.target.value)}
                                                                className="w-full mt-0.5 bg-black/40 text-white text-[11px] rounded-lg px-1.5 py-1 border border-white/10"
                                                            >
                                                                {availableDevices.videoInputs.map((d, i) => (
                                                                    <option key={d.deviceId || i} value={d.deviceId}>
                                                                        {d.label || `Camera ${i + 1}`}
                                                                    </option>
                                                                ))}
                                                            </select>
                                                        </label>
                                                    )}
                                                </div>
                                            )}
                                        </div>
                                    )}
                                </div>

                                <button
                                    type="button"
                                    onClick={onEnd}
                                    aria-label="End call"
                                    className="w-13 h-12 sm:w-14 sm:h-14 px-3 rounded-2xl bg-gradient-to-br from-rose-500 to-rose-600 hover:brightness-110 active:scale-95 text-white flex items-center justify-center shadow-[0_8px_24px_rgba(225,29,72,0.45)] transition-all"
                                >
                                    <PhoneOff className="w-5 h-5 sm:w-6 sm:h-6" />
                                </button>
                            </div>
                        </motion.div>
                    )}
                </AnimatePresence>
            </div>
        </motion.div>
    );
}

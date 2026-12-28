import React, { useState, useEffect } from 'react';
import { useAuth } from "../../contexts/AuthContext";
import { FaMicrophone, FaMicrophoneSlash, FaVideo, FaVideoSlash, FaPhoneSlash, FaClock, FaSlidersH } from 'react-icons/fa';
import { FaCameraRotate } from 'react-icons/fa6';
import { motion, AnimatePresence } from 'framer-motion';
import { VIDEO_QUALITY_PRESETS } from '../../utils/webrtcConfig';

const NetworkSignal = ({ quality }) => {
    const bars = quality === 'good' ? 4 : quality === 'fair' ? 2 : 1;
    const color = quality === 'good' ? '#25d366' : quality === 'fair' ? '#f1c40f' : '#e74c3c';

    return (
        <div className="signal-bars-v9">
            {[1, 2, 3, 4].map(i => (
                <div
                    key={i}
                    className="bar-v9"
                    style={{
                        height: `${i * 3 + 2}px`,
                        backgroundColor: i <= bars ? color : 'rgba(255,255,255,0.2)'
                    }}
                />
            ))}
            <style>{`
                .signal-bars-v9 { display: flex; align-items: flex-end; gap: 2px; margin-left: 8px; margin-bottom: 2px; }
                .bar-v9 { width: 3px; border-radius: 1px; }
            `}</style>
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
    onSwitchCamera, // NEW PROP
    isMuted,
    isVideoEnabled,
    activeLocalStream, // NEW PROP
    activeRemoteStream, // NEW PROP
    networkQuality, // NEW PROP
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
    const [duration, setDuration] = useState(0);
    const [showControls, setShowControls] = useState(true); // NEW STATE
    const [showQualityMenu, setShowQualityMenu] = useState(false);
    const { otherUser, connectionState } = callState;

    // FIX: Force attach remote stream when component mounts or stream changes
    // FIX: Force attach remote stream when component mounts or stream changes
    useEffect(() => {
        if (remoteVideoRef.current && activeRemoteStream) {
            // Guard: Only attach if different to prevent AbortError/Flicker
            if (remoteVideoRef.current.srcObject !== activeRemoteStream) {
                console.log("[ActiveCall] Attaching remote stream from prop");
                remoteVideoRef.current.srcObject = activeRemoteStream;
                remoteVideoRef.current.play().catch(e => {
                    if (e.name !== 'AbortError') console.warn("Remote video play error:", e);
                });
            }
        }
    }, [activeRemoteStream, remoteVideoRef]);

    // FIX: Force attach local stream when component mounts or stream changes
    useEffect(() => {
        if (localVideoRef.current && activeLocalStream) {
            // Guard: Only attach if different
            if (localVideoRef.current.srcObject !== activeLocalStream) {
                console.log("[ActiveCall] Attaching local stream from prop");
                localVideoRef.current.srcObject = activeLocalStream;
                localVideoRef.current.play().catch(e => {
                    if (e.name !== 'AbortError') console.warn("Local video play error:", e);
                });
            }
        }
    }, [activeLocalStream, localVideoRef]);

    useEffect(() => {
        let interval;
        if (callState.status === 'connected') {
            interval = setInterval(() => setDuration(p => p + 1), 1000);
        }
        return () => clearInterval(interval);
    }, [callState.status]);

    const formatTime = (seconds) => {
        const mins = Math.floor(seconds / 60);
        const secs = seconds % 60;
        return `${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`;
    };

    return (
        <motion.div
            className="active-call-v9"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
        >
            {/* Transparent overlay to catch clicks if video eats them (Z-Index 10) */}
            <div
                className="click-layer-v9"
                onClick={() => setShowControls(p => !p)}
            />

            <div className="remote-video-wrap-v9">
                <video ref={remoteVideoRef} autoPlay playsInline className="remote-video-v9" style={{ pointerEvents: 'none' }} />

                <AnimatePresence>
                    {(connectionState === 'disconnected' || connectionState === 'failed') && (
                        <motion.div
                            className="reconnect-overlay-v9"
                            initial={{ opacity: 0 }}
                            animate={{ opacity: 1 }}
                            exit={{ opacity: 0 }}
                        >
                            <div className="spinner-v9"></div>
                            <p className="reconnect-text-v9">
                                {connectionState === 'failed' ? 'Connection lost, trying again...' : 'Reconnecting...'}
                            </p>
                            <button className="reconnect-end-btn-v9" onClick={onEnd}>
                                End Call
                            </button>
                        </motion.div>
                    )}
                </AnimatePresence>

                <AnimatePresence>
                    {showControls && (
                        <motion.div
                            className="call-header-v9"
                            initial={{ opacity: 0, y: -20 }}
                            animate={{ opacity: 1, y: 0 }}
                            exit={{ opacity: 0, y: -20 }}
                            onClick={(e) => e.stopPropagation()} // Prevent toggle
                        >
                            <div className="header-info-v9">
                                <span className="secure-tag-v9"><FaClock /> END-TO-END ENCRYPTED</span>
                                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                                    <h2 className="user-name-v9">{otherUser.displayName}</h2>
                                    {networkQuality && <NetworkSignal quality={networkQuality} />}
                                </div>
                                <span className="call-status-label-v9">
                                    {connectionState === 'reconnecting' || connectionState === 'disconnected'
                                        ? 'Reconnecting...'
                                        : connectionState === 'failed'
                                            ? 'Connection Lost'
                                            : 'Connected'}
                                </span>
                                {networkQuality === 'poor' && (
                                    <span className="poor-connection-v9">Poor Connection</span>
                                )}
                                <span className="duration-v9">{formatTime(duration)}</span>
                                {actualVideoStats?.width && actualVideoStats?.height && (
                                    <span className="text-[11px] text-white/75 bg-black/40 px-2.5 py-0.5 rounded-full border border-white/10">
                                        {(VIDEO_QUALITY_PRESETS[videoQuality]?.shortLabel || 'Auto')} · {actualVideoStats.width}×{actualVideoStats.height}
                                        {actualVideoStats.frameRate ? ` @ ${actualVideoStats.frameRate}fps` : ''}
                                    </span>
                                )}
                                {callNotice && (
                                    <span className="text-xs text-amber-200 bg-amber-950/80 border border-amber-400/30 px-3 py-1 rounded-full max-w-xs">
                                        {callNotice}
                                    </span>
                                )}
                            </div>
                        </motion.div>
                    )}
                </AnimatePresence>
            </div>

            <AnimatePresence>
                {showControls && (
                    <motion.div
                        className="local-video-pip-v9"
                        drag
                        dragConstraints={{ left: 0, right: 0, top: 0, bottom: 0 }}
                        initial={{ opacity: 0, scale: 0.8 }}
                        animate={{ opacity: 1, scale: 1 }}
                        exit={{ opacity: 0, scale: 0.8 }}
                        onClick={(e) => e.stopPropagation()}
                    >
                        <video ref={localVideoRef} autoPlay playsInline muted className="local-video-v9" />
                        {!isVideoEnabled && (
                            <div className="video-off-ui-v9">
                                <img src={currentUser?.photoURL || `https://api.dicebear.com/7.x/avataaars/svg?seed=${currentUser?.uid}`} alt="Me" />
                            </div>
                        )}
                    </motion.div>
                )}
            </AnimatePresence>

            <AnimatePresence>
                {showControls && (
                    <motion.div
                        className="call-controls-v9"
                        initial={{ opacity: 0, y: 20 }}
                        animate={{ opacity: 1, y: 0 }}
                        exit={{ opacity: 0, y: 20 }}
                        onClick={(e) => e.stopPropagation()} // Prevent toggle
                    >
                        <div className="controls-bg-v9">
                            <button
                                className={`control-btn-v9 ${isMuted ? 'off-v9' : ''}`}
                                onClick={onToggleMute}
                            >
                                {isMuted ? <FaMicrophoneSlash /> : <FaMicrophone />}
                            </button>

                            <button
                                className={`control-btn-v9 ${isSwitchingCamera ? 'opacity-60' : ''}`}
                                onClick={onSwitchCamera}
                                disabled={isSwitchingCamera || !isVideoEnabled}
                                title={canSwitchCamera ? 'Switch Camera' : 'Single camera device'}
                            >
                                <FaCameraRotate />
                            </button>

                            <div className="relative">
                                <button
                                    className={`control-btn-v9 ${showQualityMenu ? 'bg-white/25' : ''}`}
                                    onClick={() => setShowQualityMenu(p => !p)}
                                    title={`Video Quality (${VIDEO_QUALITY_PRESETS[videoQuality]?.shortLabel || 'Auto'})`}
                                >
                                    <FaSlidersH />
                                </button>
                                {showQualityMenu && (
                                    <div className="absolute bottom-14 left-1/2 -translate-x-1/2 w-48 bg-[#1f2c33] border border-white/15 rounded-xl shadow-2xl p-1.5 z-50 text-left">
                                        <div className="px-2.5 py-1 text-[11px] uppercase tracking-wider text-white/50 font-semibold">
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
                                                className={`w-full text-left px-2.5 py-1.5 rounded-lg text-xs flex items-center justify-between transition-colors ${
                                                    videoQuality === preset.id
                                                        ? 'bg-emerald-600 text-white font-semibold'
                                                        : 'text-white/85 hover:bg-white/10'
                                                }`}
                                            >
                                                <span>{preset.label}</span>
                                                {videoQuality === preset.id && <span>✓</span>}
                                            </button>
                                        ))}
                                        {(availableDevices?.audioInputs?.length > 1 || availableDevices?.audioOutputs?.length > 1 || availableDevices?.videoInputs?.length > 1) && (
                                            <div className="mt-1.5 pt-1.5 border-t border-white/10 space-y-1.5 px-1.5 pb-1">
                                                {availableDevices?.audioInputs?.length > 1 && (
                                                    <label className="block">
                                                        <span className="text-[10px] text-white/50 uppercase tracking-wider">Mic</span>
                                                        <select
                                                            value={selectedDevices?.audioInputId || ''}
                                                            onChange={(e) => onSelectAudioInput?.(e.target.value)}
                                                            className="w-full mt-0.5 bg-black/40 text-white text-[11px] rounded px-1.5 py-1 border border-white/10"
                                                        >
                                                            {availableDevices.audioInputs.map((d, i) => (
                                                                <option key={d.deviceId || i} value={d.deviceId}>{d.label || `Mic ${i + 1}`}</option>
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
                                                            className="w-full mt-0.5 bg-black/40 text-white text-[11px] rounded px-1.5 py-1 border border-white/10"
                                                        >
                                                            {availableDevices.audioOutputs.map((d, i) => (
                                                                <option key={d.deviceId || i} value={d.deviceId}>{d.label || `Speaker ${i + 1}`}</option>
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
                                                            className="w-full mt-0.5 bg-black/40 text-white text-[11px] rounded px-1.5 py-1 border border-white/10"
                                                        >
                                                            {availableDevices.videoInputs.map((d, i) => (
                                                                <option key={d.deviceId || i} value={d.deviceId}>{d.label || `Camera ${i + 1}`}</option>
                                                            ))}
                                                        </select>
                                                    </label>
                                                )}
                                            </div>
                                        )}
                                    </div>
                                )}
                            </div>

                            <button className="control-btn-v9 end-v9" onClick={onEnd}>
                                <FaPhoneSlash />
                            </button>

                            <button
                                className={`control-btn-v9 ${!isVideoEnabled ? 'off-v9' : ''}`}
                                onClick={onToggleVideo}
                            >
                                {isVideoEnabled ? <FaVideo /> : <FaVideoSlash />}
                            </button>
                        </div>
                    </motion.div>
                )}
            </AnimatePresence>

            <style>{`
                .active-call-v9 {
                    position: fixed; top: 0; left: 0; right: 0; bottom: 0;
                    background: #070b14; z-index: 99999;
                    display: flex; flex-direction: column;
                    font-family: 'Plus Jakarta Sans', 'Inter', system-ui, sans-serif;
                }
                
                .click-layer-v9 {
                    position: absolute; top: 0; left: 0; right: 0; bottom: 0;
                    z-index: 10; /* Above video, below controls */
                }

                .remote-video-wrap-v9 { flex: 1; position: relative; overflow: hidden; z-index: 0; }
                .remote-video-v9 { width: 100%; height: 100%; object-fit: cover; }

                .call-header-v9 {
                    position: absolute; top: 0; left: 0; right: 0;
                    padding: 36px 20px;
                    background: linear-gradient(rgba(7,11,20,0.72), transparent);
                    display: flex; justify-content: center; text-align: center;
                    z-index: 20; /* High Z-Index */
                }

                .header-info-v9 { display: flex; flex-direction: column; align-items: center; gap: 6px; color: white; pointer-events: auto; }
                .secure-tag-v9 { font-size: 10px; color: rgba(255,255,255,0.68); display: flex; align-items: center; gap: 5px; letter-spacing: 1px; font-weight: 600; }
                .user-name-v9 { font-size: 24px; font-weight: 600; margin: 6px 0 2px; letter-spacing: -0.02em; }
                .call-status-label-v9 { font-size: 12px; color: #34d399; font-weight: 600; text-transform: uppercase; letter-spacing: 1.2px; }
                .duration-v9 { font-size: 14px; color: rgba(255,255,255,0.85); font-weight: 500; }

                .local-video-pip-v9 {
                    position: absolute; top: 120px; right: 20px;
                    width: 104px; height: 148px;
                    background: #0f172a; border-radius: 20px;
                    overflow: hidden; border: 1.5px solid rgba(255,255,255,0.22);
                    box-shadow: 0 16px 40px rgba(0,0,0,0.55);
                    z-index: 25; /* Highest Z-Index */
                    cursor: move;
                }
                .local-video-v9 { width: 100%; height: 100%; object-fit: cover; }
                .video-off-ui-v9 { 
                    position: absolute; top: 0; left: 0; width: 100%; height: 100%;
                    display: flex; align-items: center; justify-content: center;
                    background: #0f172a;
                }
                .video-off-ui-v9 img { width: 44px; height: 44px; border-radius: 16px; }

                .call-controls-v9 {
                    position: absolute; bottom: 32px; left: 0; right: 0;
                    display: flex; justify-content: center;
                    padding: 0 16px;
                    z-index: 20; /* High Z-Index */
                }

                .controls-bg-v9 {
                    background: rgba(15, 23, 42, 0.78);
                    border: 1px solid rgba(255, 255, 255, 0.16);
                    backdrop-filter: blur(22px);
                    padding: 12px 22px;
                    border-radius: 28px;
                    display: flex; gap: 16px; align-items: center;
                    box-shadow: 0 16px 40px rgba(0,0,0,0.5);
                }

                .control-btn-v9 {
                    width: 48px; height: 48px; border-radius: 16px; border: none;
                    background: rgba(255,255,255,0.08); color: white;
                    display: flex; align-items: center; justify-content: center;
                    font-size: 19px; cursor: pointer; transition: all 0.2s;
                }
                .control-btn-v9:hover { background: rgba(255,255,255,0.16); }
                .control-btn-v9.off-v9 { color: #94a3b8; background: rgba(255,255,255,0.04); }
                .control-btn-v9.end-v9 { background: linear-gradient(135deg, #f43f5e, #e11d48); font-size: 20px; width: 56px; height: 56px; border-radius: 20px; }
                .control-btn-v9.end-v9:hover { filter: brightness(1.1); }

                .spinner-v9 {
                    width: 40px; height: 40px; border: 3px solid rgba(255,255,255,0.2);
                    border-top: 3px solid white; border-radius: 50%;
                    animation: spin-v9 1s linear infinite; margin-bottom: 15px;
                }
                @keyframes spin-v9 { 0% { transform: rotate(0deg); } 100% { transform: rotate(360deg); } }
                .reconnect-overlay-v9 {
                    position: absolute; top: 0; left: 0; right: 0; bottom: 0;
                    background: rgba(0,0,0,0.8);
                    backdrop-filter: blur(8px);
                    display: flex; flex-direction: column; align-items: center; justify-content: center;
                    color: white; z-index: 100;
                }
                .reconnect-text-v9 {
                    font-size: 16px; font-weight: 500; color: rgba(255,255,255,0.9);
                    margin-top: 10px; text-shadow: 0 2px 4px rgba(0,0,0,0.3);
                    margin-bottom: 20px;
                }
                .reconnect-end-btn-v9 {
                    background: #f15c6d; color: white; border: none;
                    padding: 8px 16px; border-radius: 20px;
                    font-weight: 600; cursor: pointer;
                    box-shadow: 0 4px 12px rgba(0,0,0,0.3);
                    transition: background 0.2s;
                    z-index: 101; /* Ensure clickable */
                }
                .reconnect-end-btn-v9:hover { background: #d94452; }

                .poor-connection-v9 { 
                    font-size: 12px; color: #f1c40f; 
                    background: rgba(0,0,0,0.6); padding: 4px 10px; 
                    border-radius: 12px; margin: 4px 0; 
                    font-weight: 500;
                }
            `}</style>
        </motion.div >
    );
}

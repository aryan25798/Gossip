import React, { useState, useEffect } from 'react';
import { FaMicrophone, FaMicrophoneSlash, FaPhoneSlash, FaVolumeUp, FaVolumeMute } from 'react-icons/fa';
import { motion } from 'framer-motion';

export default function ActiveVoiceCall({
    callState,
    onEnd,
    onToggleMute,
    onToggleSpeaker,
    isMuted,
    isSpeakerOn = true,
}) {
    const [duration, setDuration] = useState(0);
    const { otherUser, connectionState } = callState;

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
            className="active-voice-call-v10"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
        >
            <div className="voice-header-v10">
                <span className="secure-tag-v10">END-TO-END ENCRYPTED</span>
                <h2 className="user-name-v10">{otherUser.displayName}</h2>
                <span className="duration-v10">{formatTime(duration)}</span>
            </div>

            <div className="voice-avatar-v10">
                <div className="avatar-ripple-v10">
                    <img
                        src={otherUser.photoURL || `https://api.dicebear.com/7.x/avataaars/svg?seed=${otherUser.uid}`}
                        alt={otherUser.displayName}
                    />
                </div>
            </div>

            <div className="voice-footer-v10">
                <div className="connection-status-v10">
                    {connectionState === 'reconnecting' || connectionState === 'disconnected'
                        ? 'Reconnecting...'
                        : connectionState === 'failed'
                            ? 'Connection failed'
                            : 'Connected'}
                </div>

                <div className="voice-controls-v10">
                    <button
                        className={`voice-btn-v10 ${isSpeakerOn ? 'active-v10' : ''}`}
                        onClick={onToggleSpeaker}
                        aria-label={isSpeakerOn ? 'Mute speaker' : 'Unmute speaker'}
                    >
                        {isSpeakerOn ? <FaVolumeUp /> : <FaVolumeMute />}
                    </button>

                    <button
                        className={`voice-btn-v10 ${isMuted ? 'active-v10' : ''}`}
                        onClick={onToggleMute}
                        aria-label={isMuted ? 'Unmute microphone' : 'Mute microphone'}
                    >
                        {isMuted ? <FaMicrophoneSlash /> : <FaMicrophone />}
                    </button>

                    <button className="voice-btn-v10 end-v10" onClick={onEnd} aria-label="End call">
                        <FaPhoneSlash />
                    </button>
                </div>
            </div>

            <style>{`
                .active-voice-call-v10 {
                    position: fixed; top: 0; left: 0; right: 0; bottom: 0;
                    background: radial-gradient(circle at 20% 15%, rgba(16, 185, 129, 0.18), transparent 45%),
                                radial-gradient(circle at 80% 85%, rgba(14, 165, 233, 0.18), transparent 45%),
                                #070b14;
                    z-index: 99999;
                    display: flex; flex-direction: column;
                    align-items: center; justify-content: space-between;
                    padding: 56px 20px; color: white;
                    font-family: 'Plus Jakarta Sans', 'Inter', system-ui, sans-serif;
                }

                .voice-header-v10 { text-align: center; }
                .secure-tag-v10 { font-size: 10px; color: rgba(255,255,255,0.65); letter-spacing: 1.5px; font-weight: 600; }
                .user-name-v10 { font-size: 32px; font-weight: 600; margin: 10px 0 5px; letter-spacing: -0.02em; }
                .duration-v10 { font-size: 16px; color: #34d399; font-weight: 500; }

                .voice-avatar-v10 { 
                    flex: 1; display: flex; align-items: center; justify-content: center;
                }
                .avatar-ripple-v10 {
                    width: 176px; height: 176px; border-radius: 50%;
                    overflow: hidden; border: 3px solid rgba(255,255,255,0.18);
                    box-shadow: 0 0 0 18px rgba(16, 185, 129, 0.08), 0 24px 60px rgba(0,0,0,0.5);
                }
                .avatar-ripple-v10 img { width: 100%; height: 100%; object-fit: cover; }

                .voice-footer-v10 { width: 100%; text-align: center; }
                .connection-status-v10 { font-size: 14px; color: rgba(255,255,255,0.7); margin-bottom: 32px; }

                .voice-controls-v10 {
                    display: inline-flex; gap: 28px; justify-content: center; align-items: center;
                    background: rgba(15, 23, 42, 0.72);
                    border: 1px solid rgba(255, 255, 255, 0.14);
                    padding: 16px 32px; border-radius: 32px;
                    backdrop-filter: blur(22px);
                    box-shadow: 0 16px 40px rgba(0, 0, 0, 0.45);
                }
                .voice-btn-v10 {
                    width: 52px; height: 52px; border-radius: 18px; border: none;
                    background: rgba(255,255,255,0.08); color: white; font-size: 20px;
                    cursor: pointer; display: flex; align-items: center; justify-content: center;
                    transition: all 0.2s;
                }
                .voice-btn-v10.active-v10 { background: white; color: #070b14; }
                .voice-btn-v10.end-v10 { background: linear-gradient(135deg, #f43f5e, #e11d48); width: 60px; height: 60px; border-radius: 22px; font-size: 22px; }
                .voice-btn-v10.end-v10:hover { filter: brightness(1.1); }
                
                .hidden { display: none; }
            `}</style>
        </motion.div>
    );
}

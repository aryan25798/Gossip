import React from 'react';
import { Phone, Video, Maximize2, PhoneOff } from 'lucide-react';
import ActiveCall from './call/ActiveCall';
import ActiveVoiceCall from './call/ActiveVoiceCall';
import IncomingCall from './call/IncomingCall';
import OutgoingCall from './call/OutgoingCall';

const CallOverlay = ({
    callState,
    localVideoRef,
    remoteVideoRef,
    onEnd,
    onAnswer,
    onReject,
    onToggleMute,
    onToggleVideo,
    onSwitchCamera,
    isMuted,
    isVideoEnabled,
    facingMode = 'user',
    videoQuality = 'auto',
    onChangeVideoQuality,
    actualVideoStats,
    callNotice,
    canSwitchCamera = true,
    isSwitchingCamera = false,
    isSpeakerOn = true,
    onToggleSpeaker,
    isScreenSharing = false,
    onToggleScreenShare,
    isMinimized = false,
    onToggleMinimize,
    onTogglePiP,
    availableDevices,
    selectedDevices,
    onSelectAudioInput,
    onSelectVideoInput,
    onSelectAudioOutput,
}) => {
    if (!callState) return null;

    const status = String(callState.status || '').toUpperCase();
    const { isIncoming, type, otherUser } = callState;
    const isVideo = type === 'video';

    // Compact floating pill when call is minimized
    if (isMinimized && (status === 'CONNECTING' || status === 'CONNECTED' || status === 'RECONNECTING')) {
        return (
            <div className="fixed top-[calc(env(safe-area-inset-top,0px)+12px)] left-1/2 -translate-x-1/2 z-[99999] flex items-center gap-3 px-3.5 py-2 rounded-full bg-slate-900/95 border border-emerald-500/40 text-white shadow-2xl backdrop-blur-xl max-w-[92vw]">
                <button
                    type="button"
                    onClick={onToggleMinimize}
                    className="flex items-center gap-2.5 min-w-0 text-left"
                    aria-label="Return to call"
                >
                    <span className="w-8 h-8 rounded-full bg-emerald-500/20 text-emerald-400 flex items-center justify-center shrink-0">
                        {isVideo ? <Video className="w-4 h-4" /> : <Phone className="w-4 h-4" />}
                    </span>
                    <div className="min-w-0">
                        <p className="text-xs font-semibold truncate max-w-[140px]">{otherUser?.displayName || 'Call'}</p>
                        <p className="text-[10px] text-emerald-400 font-medium capitalize">
                            {status === 'RECONNECTING' ? 'Reconnecting...' : status === 'CONNECTING' ? 'Connecting...' : 'Tap to return'}
                        </p>
                    </div>
                    <Maximize2 className="w-3.5 h-3.5 text-white/60 shrink-0 ml-1" />
                </button>
                <button
                    type="button"
                    onClick={onEnd}
                    aria-label="End call"
                    className="w-8 h-8 rounded-full bg-rose-600 hover:bg-rose-700 flex items-center justify-center shrink-0 transition-colors"
                >
                    <PhoneOff className="w-4 h-4" />
                </button>
            </div>
        );
    }

    // Incoming Call (waiting for receiver decision or actively accepting)
    if ((status === 'INCOMING' || status === 'ACCEPTING') && isIncoming) {
        return (
            <IncomingCall
                callState={callState}
                onAnswer={onAnswer}
                onReject={onReject || onEnd}
            />
        );
    }

    // Outgoing Call (waiting for receiver response)
    if (status === 'INITIATING' || status === 'RINGING') {
        return (
            <OutgoingCall
                callState={callState}
                localVideoRef={localVideoRef}
                onEnd={onEnd}
                onToggleMute={onToggleMute}
                onToggleSpeaker={onToggleSpeaker}
                onSwitchCamera={onSwitchCamera}
                isMuted={isMuted}
                isSpeakerOn={isSpeakerOn}
                facingMode={facingMode}
                canSwitchCamera={canSwitchCamera}
            />
        );
    }

    // Active / Connecting / Reconnecting
    if (status === 'CONNECTING' || status === 'CONNECTED' || status === 'RECONNECTING') {
        if (!isVideo) {
            return (
                <ActiveVoiceCall
                    callState={callState}
                    onEnd={onEnd}
                    onToggleMute={onToggleMute}
                    onToggleSpeaker={onToggleSpeaker}
                    onToggleMinimize={onToggleMinimize}
                    isMuted={isMuted}
                    isSpeakerOn={isSpeakerOn}
                    availableDevices={availableDevices}
                    selectedDevices={selectedDevices}
                    onSelectAudioInput={onSelectAudioInput}
                    onSelectAudioOutput={onSelectAudioOutput}
                />
            );
        }

        return (
            <ActiveCall
                callState={callState}
                localVideoRef={localVideoRef}
                remoteVideoRef={remoteVideoRef}
                onEnd={onEnd}
                onToggleMute={onToggleMute}
                onToggleVideo={onToggleVideo}
                onSwitchCamera={onSwitchCamera}
                onToggleSpeaker={onToggleSpeaker}
                onToggleScreenShare={onToggleScreenShare}
                onToggleMinimize={onToggleMinimize}
                onTogglePiP={onTogglePiP}
                isMuted={isMuted}
                isVideoEnabled={isVideoEnabled}
                isSpeakerOn={isSpeakerOn}
                isScreenSharing={isScreenSharing}
                facingMode={facingMode}
                activeLocalStream={callState.activeLocalStream}
                activeRemoteStream={callState.activeRemoteStream}
                networkQuality={callState.networkQuality || 'good'}
                videoQuality={videoQuality}
                onChangeVideoQuality={onChangeVideoQuality}
                actualVideoStats={actualVideoStats}
                callNotice={callNotice}
                canSwitchCamera={canSwitchCamera}
                isSwitchingCamera={isSwitchingCamera}
                availableDevices={availableDevices}
                selectedDevices={selectedDevices}
                onSelectAudioInput={onSelectAudioInput}
                onSelectVideoInput={onSelectVideoInput}
                onSelectAudioOutput={onSelectAudioOutput}
            />
        );
    }

    return null;
};

export default CallOverlay;

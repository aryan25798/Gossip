import React, { useState, useRef } from 'react';
import { Play as FaPlay, Pause as FaPause, Download as FaDownload, Maximize2 as FaExpand } from 'lucide-react';
import { cn } from '../../lib/utils';
import { downloadMedia } from '../../utils/downloadHelper';

export const VideoPlayer = ({ src, className, fileName = "video.mp4", onExpand }) => {
    const [isPlaying, setIsPlaying] = useState(false);
    const [hover, setHover] = useState(false);
    const [progress, setProgress] = useState(0);
    const [videoError, setVideoError] = useState(false);
    const videoRef = useRef(null);

    const togglePlay = async (e) => {
        if (e) e.stopPropagation();
        const video = videoRef.current;
        if (!video) return;

        if (!video.paused && !video.ended) {
            video.pause();
            setIsPlaying(false);
            return;
        }

        try {
            setVideoError(false);
            await video.play();
            setIsPlaying(true);
        } catch (err) {
            // Mobile browsers may reject unmuted play() if autoplay policy triggers; fallback to muted play
            try {
                video.muted = true;
                await video.play();
                setIsPlaying(true);
            } catch {
                console.warn('[VideoPlayer] Inline play failed:', err?.message || err);
                setIsPlaying(false);
                if (onExpand) onExpand();
            }
        }
    };

    const handleTimeUpdate = () => {
        const video = videoRef.current;
        if (video && video.duration > 0) {
            setProgress(Math.min(100, Math.max(0, (video.currentTime / video.duration) * 100)));
        }
    };

    const handleEnded = () => {
        setIsPlaying(false);
        setProgress(0);
    };

    return (
        <div
            className={cn("relative group/vplayer overflow-hidden rounded-xl bg-black", className)}
            style={{ transform: 'translateZ(0)' }}
            onMouseEnter={() => setHover(true)}
            onMouseLeave={() => setHover(false)}
        >
            <video
                ref={videoRef}
                src={src}
                className="w-full h-full max-h-[inherit] object-contain block cursor-pointer"
                onClick={togglePlay}
                preload="metadata"
                playsInline
                webkit-playsinline="true"
                onPlay={() => setIsPlaying(true)}
                onPause={() => setIsPlaying(false)}
                onTimeUpdate={handleTimeUpdate}
                onEnded={handleEnded}
                onError={() => setVideoError(true)}
            />

            {/* Error Fallback */}
            {videoError && (
                <div
                    className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-black/80 text-white p-4 text-center"
                    onClick={(e) => e.stopPropagation()}
                >
                    <p className="text-xs text-white/80">Unable to stream this video inline on this device.</p>
                    <div className="flex items-center gap-2">
                        {onExpand && (
                            <button
                                type="button"
                                onClick={(e) => { e.stopPropagation(); onExpand(); }}
                                className="px-3 py-1.5 rounded-xl bg-white/15 hover:bg-white/25 text-xs font-semibold"
                            >
                                Open Player
                            </button>
                        )}
                        <button
                            type="button"
                            onClick={(e) => { e.stopPropagation(); downloadMedia(src, fileName); }}
                            className="px-3 py-1.5 rounded-xl bg-primary text-white text-xs font-semibold"
                        >
                            Download
                        </button>
                    </div>
                </div>
            )}

            {/* Play Overlay (Big) */}
            {!isPlaying && !videoError && (
                <div
                    className="absolute inset-0 flex items-center justify-center bg-black/15 cursor-pointer"
                    onClick={togglePlay}
                >
                    <div className="w-14 h-14 bg-black/65 rounded-full flex items-center justify-center text-white border border-white/25 transition-transform group-hover/vplayer:scale-110">
                        <FaPlay className="ml-1 text-xl" />
                    </div>
                </div>
            )}

            {/* Controls Bar */}
            <div className={cn(
                "absolute bottom-0 left-0 right-0 p-3 bg-gradient-to-t from-black/75 to-transparent flex items-center gap-3 transition-opacity duration-200",
                isPlaying && !hover ? "opacity-0" : "opacity-100"
            )} onClick={(e) => e.stopPropagation()}>
                <button
                    type="button"
                    onClick={togglePlay}
                    className="text-white hover:scale-110 transition-transform p-1"
                    aria-label={isPlaying ? "Pause video" : "Play video"}
                >
                    {isPlaying ? <FaPause size={13} /> : <FaPlay size={13} />}
                </button>

                <div className="flex-1 h-1 bg-white/30 rounded-full overflow-hidden">
                    <div
                        className="h-full bg-primary transition-[width] duration-150"
                        style={{ width: `${progress}%` }}
                    />
                </div>

                <div className="flex items-center gap-2.5">
                    {onExpand && (
                        <button
                            type="button"
                            onClick={(e) => {
                                e.stopPropagation();
                                if (videoRef.current && !videoRef.current.paused) {
                                    videoRef.current.pause();
                                }
                                onExpand();
                            }}
                            className="text-white/85 hover:text-white transition-colors p-1"
                            title="Fullscreen"
                            aria-label="Open fullscreen video"
                        >
                            <FaExpand size={13} />
                        </button>
                    )}
                    <button
                        type="button"
                        onClick={(e) => { e.stopPropagation(); downloadMedia(src, fileName); }}
                        className="text-white/85 hover:text-white transition-colors p-1"
                        title="Download"
                        aria-label="Download video"
                    >
                        <FaDownload size={13} />
                    </button>
                </div>
            </div>
        </div>
    );
};

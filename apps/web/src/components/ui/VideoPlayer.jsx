import React, { useState, useRef } from 'react';
import { FaPlay, FaPause, FaDownload } from 'react-icons/fa';
import { cn } from '../../lib/utils';
import { downloadMedia } from '../../utils/downloadHelper';

export const VideoPlayer = ({ src, className, fileName = "video.mp4" }) => {
    const [isPlaying, setIsPlaying] = useState(false);
    const [hover, setHover] = useState(false);
    const [progress, setProgress] = useState(0);
    const videoRef = useRef(null);

    const togglePlay = (e) => {
        e.stopPropagation();
        if (videoRef.current) {
            if (isPlaying) {
                videoRef.current.pause();
            } else {
                videoRef.current.play();
            }
            setIsPlaying(!isPlaying);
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
            onMouseEnter={() => setHover(true)}
            onMouseLeave={() => setHover(false)}
        >
            <video
                ref={videoRef}
                src={src}
                className="w-full h-auto max-h-[inherit] block cursor-pointer"
                onClick={togglePlay}
                preload="metadata"
                playsInline
                onPlay={() => setIsPlaying(true)}
                onPause={() => setIsPlaying(false)}
                onTimeUpdate={handleTimeUpdate}
                onEnded={handleEnded}
            />

            {/* Play Overlay (Big) */}
            {!isPlaying && (
                <div
                    className="absolute inset-0 flex items-center justify-center bg-black/5 cursor-pointer"
                    onClick={togglePlay}
                >
                    <div className="w-14 h-14 bg-black/40 backdrop-blur-md rounded-full flex items-center justify-center text-white border border-white/20 transition-transform group-hover/vplayer:scale-110">
                        <FaPlay className="ml-1 text-xl" />
                    </div>
                </div>
            )}

            {/* Controls Bar (WhatsApp style) */}
            <div className={cn(
                "absolute bottom-0 left-0 right-0 p-3 bg-gradient-to-t from-black/60 to-transparent flex items-center gap-4 transition-opacity duration-300",
                isPlaying && !hover ? "opacity-0" : "opacity-100"
            )}>
                <button
                    onClick={togglePlay}
                    className="text-white hover:scale-110 transition-transform"
                >
                    {isPlaying ? <FaPause /> : <FaPlay />}
                </button>

                <div className="flex-1 h-1 bg-white/30 rounded-full overflow-hidden">
                    <div
                        className="h-full bg-primary transition-[width] duration-150"
                        style={{ width: `${progress}%` }}
                    />
                </div>

                <div className="flex items-center gap-3">
                    <button
                        onClick={() => downloadMedia(src, fileName)}
                        className="text-white/80 hover:text-white transition-colors"
                        title="Download"
                    >
                        <FaDownload size={14} />
                    </button>
                </div>
            </div>
        </div>
    );
};

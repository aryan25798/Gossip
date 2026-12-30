import React from "react";
import { cn } from "../../lib/utils";
import { CheckCheck as BsCheckAll, Check as BsCheck, Download as FaDownload, FileText as FaFileAlt, Play as FaPlay, Captions, Loader2 } from "lucide-react";
import toast from "react-hot-toast";
import { transcribeAudio } from "../../services/AIAgentService";
import { VideoPlayer } from "../ui/VideoPlayer";
import { PollCard } from "./PollCard";
import { downloadMedia } from "../../utils/downloadHelper";
import { Button } from "../ui/Button";
import FullScreenMedia from "../FullScreenMedia";
import { getSyncCachedMedia, getCachedMedia } from "../../utils/mediaCache";
import { motion } from "framer-motion";

const ProgressCircle = ({ value, status, onCancel }) => (
    <div className="absolute inset-0 z-10 flex flex-col items-center justify-center bg-black/40 backdrop-blur-[2px] transition-all duration-300 group/cancel">
        <div className="relative w-14 h-14 flex items-center justify-center">
            <svg className="absolute inset-0 w-full h-full -rotate-90 scale-90">
                <circle
                    cx="28" cy="28" r="24"
                    fill="none" stroke="rgba(255,255,255,0.2)" strokeWidth="3"
                />
                <motion.circle
                    cx="28" cy="28" r="24"
                    fill="none" stroke="white" strokeWidth="3"
                    strokeDasharray="151"
                    initial={{ strokeDashoffset: 151 }}
                    animate={{ strokeDashoffset: 151 - (151 * (status === 'compressing' ? 5 : value) / 100) }}
                    transition={{ type: "spring", damping: 20, stiffness: 100 }}
                />
            </svg>

            {/* Cancel Button Overlay */}
            <button
                onClick={(e) => { e.stopPropagation(); onCancel(); }}
                className="z-20 w-8 h-8 flex items-center justify-center rounded-full bg-black/40 hover:bg-black/60 transition-colors text-white"
            >
                <div className="relative w-3 h-3">
                    <div className="absolute top-1/2 left-0 w-full h-0.5 bg-white rotate-45 -translate-y-1/2 rounded-full"></div>
                    <div className="absolute top-1/2 left-0 w-full h-0.5 bg-white -rotate-45 -translate-y-1/2 rounded-full"></div>
                </div>
            </button>
        </div>
        <div className="mt-3 text-white font-bold text-[11px] tracking-wide uppercase drop-shadow-md flex flex-col items-center gap-1">
            <span>{status === 'compressing' ? 'Compressing...' : `${Math.round(value)}%`}</span>
            {status === 'uploading' && <span className="text-[9px] opacity-70 font-medium">Uploading...</span>}
        </div>
    </div>
);

const loadedImageUrls = new Set();
const imageDimensionsCache = new Map();

const URL_REGEX = /(https?:\/\/[^\s<]+)/gi;

function renderTextWithLinksAndHighlight(text, searchQuery, isOwn) {
    if (!text) return null;
    const parts = text.split(URL_REGEX);
    const q = searchQuery ? searchQuery.trim().toLowerCase() : '';

    const highlight = (str, keyPrefix) => {
        if (!q || !str.toLowerCase().includes(q)) return str;
        const idx = str.toLowerCase().indexOf(q);
        const nodes = [];
        let cursor = 0;
        let matchIdx = idx;
        let n = 0;
        while (matchIdx !== -1) {
            if (matchIdx > cursor) nodes.push(str.slice(cursor, matchIdx));
            nodes.push(
                <mark
                    key={`${keyPrefix}-h-${n++}`}
                    className="bg-amber-300/80 text-slate-950 rounded px-0.5"
                >
                    {str.slice(matchIdx, matchIdx + q.length)}
                </mark>
            );
            cursor = matchIdx + q.length;
            matchIdx = str.toLowerCase().indexOf(q, cursor);
        }
        if (cursor < str.length) nodes.push(str.slice(cursor));
        return nodes;
    };

    return parts.map((part, idx) => {
        if (/^https?:\/\//i.test(part)) {
            return (
                <a
                    key={`lnk-${idx}`}
                    href={part}
                    target="_blank"
                    rel="noopener noreferrer"
                    onClick={(e) => e.stopPropagation()}
                    className={cn(
                        'underline break-all hover:opacity-80',
                        isOwn ? 'text-white' : 'text-primary'
                    )}
                >
                    {highlight(part, `u-${idx}`)}
                </a>
            );
        }
        return <React.Fragment key={`txt-${idx}`}>{highlight(part, `t-${idx}`)}</React.Fragment>;
    });
}

const MessageBubble = ({ message, isOwn: _isOwn, onMediaClick, onCancelUpload, searchQuery }) => {
    // Consolidated URL getter
    const mediaUrl = message.imageUrl || message.fileUrl || message.videoUrl || message.audioUrl || message.url || message.mediaUrl;
    const cachedSyncUrl = React.useMemo(() => {
        if (!mediaUrl) return mediaUrl;
        return getSyncCachedMedia(mediaUrl) || mediaUrl;
    }, [mediaUrl]);

    const [imgError, setImgError] = React.useState(false);
    const [imgLoaded, setImgLoaded] = React.useState(() => Boolean(loadedImageUrls.has(cachedSyncUrl) || loadedImageUrls.has(mediaUrl)));
    const [measuredDims, setMeasuredDims] = React.useState(() => imageDimensionsCache.get(mediaUrl) || null);
    const [transcript, setTranscript] = React.useState(null);
    const [showTranscript, setShowTranscript] = React.useState(false);
    const [transcribing, setTranscribing] = React.useState(false);

    const handleTranscribe = async (e) => {
        e.stopPropagation();
        if (transcript !== null) {
            setShowTranscript((v) => !v);
            return;
        }
        const sourceUrl = mediaUrl || resolvedUrl;
        if (!sourceUrl || transcribing) return;
        setTranscribing(true);
        try {
            const text = await transcribeAudio(sourceUrl, message.conversationId);
            setTranscript(text || 'No speech detected.');
            setShowTranscript(true);
        } catch (err) {
            toast.error(err?.message || 'Unable to transcribe voice note');
        } finally {
            setTranscribing(false);
        }
    };

    // 🧠 SMART TYPE DETECTION (Memoized)
    const displayType = React.useMemo(() => {
        if (message.type === 'text') return 'text';
        if (message.imageUrl || message.mediaType === 'image') return 'image';
        if (message.videoUrl || message.mediaType === 'video') return 'video';
        if (message.audioUrl || message.mediaType === 'audio') return 'audio';
        if (message.type === 'image' || message.type === 'video' || message.type === 'audio') return message.type;

        const fileType = message.fileType || '';
        const fileName = (message.fileName || '').toLowerCase();
        if (fileType.startsWith('image/') || /\.(jpg|jpeg|png|gif|webp|bmp|heic)$/.test(fileName)) return 'image';
        if (fileType.startsWith('video/') || /\.(mp4|webm|ogg|mov|avi|mkv)$/.test(fileName)) return 'video';
        if (fileType.startsWith('audio/') || /\.(mp3|wav|m4a|aac|flac)$/.test(fileName)) return 'audio';
        if (message.type === 'file' || mediaUrl) return 'file';
        return 'text';
    }, [message, mediaUrl]);

    // Keep URL stable once loaded so scrolling/remounting never swaps src mid-frame
    const [resolvedUrl, setResolvedUrl] = React.useState(() => {
        if (displayType === 'video' || loadedImageUrls.has(mediaUrl)) return mediaUrl;
        return cachedSyncUrl || mediaUrl;
    });
    const lastUrlRef = React.useRef(mediaUrl);

    React.useEffect(() => {
        if (!mediaUrl) return;
        setImgError(false);

        if (lastUrlRef.current !== mediaUrl) {
            setResolvedUrl(mediaUrl);
            setImgLoaded(loadedImageUrls.has(mediaUrl));
            setMeasuredDims(imageDimensionsCache.get(mediaUrl) || null);
            lastUrlRef.current = mediaUrl;
        }

        if (displayType === 'video' || loadedImageUrls.has(mediaUrl)) return;

        let isMounted = true;
        const resolve = async () => {
            try {
                if (lastUrlRef.current?.startsWith('blob:') || loadedImageUrls.has(mediaUrl)) return;

                const cached = await getCachedMedia(mediaUrl);
                if (cached && isMounted && !loadedImageUrls.has(mediaUrl)) {
                    setResolvedUrl(cached);
                    lastUrlRef.current = cached;
                }
            } catch (e) {
                console.warn("Cache check failed", e);
            }
        };

        resolve();
        return () => { isMounted = false; };
    }, [mediaUrl, displayType]);

    const hasMedia = displayType === 'image' || displayType === 'video';
    const isPending = message.status === 'pending' || message.isOptimistic;
    const progress = message.progress || 0;

    const handleMediaClick = (e) => {
        e.stopPropagation();
        if (isPending) return; // Don't open full screen while uploading
        if (onMediaClick) onMediaClick(message);
    };

    const shouldHideText = (text) => {
        if (!text) return true;
        if (hasMedia && message.fileName && text.trim() === message.fileName.trim()) return true;
        return /^\s*(📷|🎥|📎|📹|🎵)?\s*(Photo|Video|File|Audio|Document)\s*$/i.test(text);
    };

    const effectiveWidth = message.width || measuredDims?.width;
    const effectiveHeight = message.height || measuredDims?.height;
    const hasKnownDimensions = Boolean(effectiveWidth && effectiveHeight);

    return (
        <div className={cn("relative w-full", hasMedia ? "pb-0.5" : "")}>
            {/* POLL */}
            {message.type === 'poll' && (
                <PollCard message={message} isOwn={_isOwn} />
            )}

            {/* IMAGE */}
            {displayType === 'image' && (
                <div
                    className={cn(
                        "relative rounded-2xl overflow-hidden bg-black/10 dark:bg-black/25 cursor-pointer group w-full max-w-[260px] sm:max-w-[310px] md:max-w-[340px]",
                        !hasKnownDimensions && !imgLoaded && !imgError ? "min-h-[200px]" : ""
                    )}
                    style={hasKnownDimensions ? {
                        aspectRatio: `${effectiveWidth} / ${effectiveHeight}`,
                        maxHeight: '360px',
                    } : undefined}
                    onClick={handleMediaClick}
                >
                    {isPending && (
                        <ProgressCircle
                            value={progress}
                            status={message.uploadStatus}
                            onCancel={() => onCancelUpload?.(message.id)}
                        />
                    )}

                    {!imgError && resolvedUrl ? (
                        <img
                            src={resolvedUrl}
                            alt={message.fileName || "Shared image"}
                            className={cn(
                                "w-full rounded-2xl block",
                                hasKnownDimensions ? "h-full object-cover" : "h-auto max-h-[360px] object-contain bg-black/5 dark:bg-black/30",
                                isPending ? "blur-[2px] opacity-70" : "hover:opacity-95"
                            )}
                            onLoad={(e) => {
                                if (mediaUrl) loadedImageUrls.add(mediaUrl);
                                if (resolvedUrl) loadedImageUrls.add(resolvedUrl);
                                const nw = e.currentTarget?.naturalWidth;
                                const nh = e.currentTarget?.naturalHeight;
                                if (nw && nh && mediaUrl && !imageDimensionsCache.has(mediaUrl)) {
                                    const dims = { width: nw, height: nh };
                                    imageDimensionsCache.set(mediaUrl, dims);
                                    setMeasuredDims(dims);
                                }
                                setImgLoaded(true);
                            }}
                            onError={() => {
                                setImgLoaded(true);
                                setImgError(true);
                            }}
                        />
                    ) : (
                        <div className="w-full h-[180px] flex flex-col items-center justify-center text-text-2 gap-2">
                            <FaFileAlt size={36} className="opacity-50" />
                            <span className="text-xs">Image not available</span>
                        </div>
                    )}
                </div>
            )}

            {/* VIDEO */}
            {displayType === 'video' && resolvedUrl && (
                <div
                    className="relative rounded-2xl overflow-hidden bg-black w-full max-w-[260px] sm:max-w-[310px] md:max-w-[340px]"
                    style={hasKnownDimensions ? {
                        aspectRatio: `${message.width} / ${message.height}`,
                        maxHeight: '360px',
                    } : undefined}
                    onClick={(e) => e.stopPropagation()}
                >
                    {isPending && (
                        <ProgressCircle
                            value={progress}
                            status={message.uploadStatus}
                            onCancel={() => onCancelUpload?.(message.id)}
                        />
                    )}

                    <VideoPlayer
                        src={resolvedUrl}
                        className={cn(
                            "w-full",
                            hasKnownDimensions ? "h-full" : "max-h-[360px]",
                            isPending ? "blur-[2px] opacity-70 pointer-events-none" : ""
                        )}
                        fileName={message.fileName}
                        onExpand={() => {
                            if (!isPending && onMediaClick) onMediaClick(message);
                        }}
                    />
                </div>
            )}

            {/* AUDIO */}
            {displayType === 'audio' && (mediaUrl || resolvedUrl) && (
                <div className="flex flex-col gap-1.5 min-w-[210px] p-2 bg-black/5 dark:bg-black/10 rounded-lg my-1">
                    <audio controls src={resolvedUrl || mediaUrl} className="w-full h-8" />
                    <div className="flex items-center justify-end">
                        <button
                            type="button"
                            onClick={handleTranscribe}
                            disabled={transcribing}
                            className={cn(
                                "inline-flex items-center gap-1 text-[10px] font-medium px-2 py-0.5 rounded-full transition-colors disabled:opacity-50",
                                _isOwn ? "bg-white/15 text-white hover:bg-white/25" : "bg-surface text-text-2 hover:text-primary"
                            )}
                        >
                            {transcribing ? <Loader2 size={11} className="animate-spin" /> : <Captions size={11} />}
                            <span>{transcribing ? 'Transcribing...' : transcript !== null ? (showTranscript ? 'Hide transcript' : 'Show transcript') : 'Transcribe'}</span>
                        </button>
                    </div>
                    {showTranscript && transcript && (
                        <p className={cn(
                            "text-xs leading-relaxed px-2 py-1.5 rounded-lg border break-words",
                            _isOwn ? "bg-black/15 border-white/20 text-white/95" : "bg-surface border-border text-text-1"
                        )}>
                            {transcript}
                        </p>
                    )}
                </div>
            )}

            {/* GENERIC FILE */}
            {displayType === 'file' && (
                <div className="flex items-center gap-3 p-2.5 min-w-[220px] max-w-[300px] bg-black/5 dark:bg-black/20 rounded-lg border border-black/5 mx-0.5 my-1 cursor-pointer hover:bg-black/10 transition-colors"
                    onClick={() => downloadMedia(mediaUrl, message.fileName || "File")}>
                    <div className="bg-primary/10 p-2.5 rounded-lg text-primary">
                        <FaFileAlt size={20} />
                    </div>
                    <div className="flex-1 min-w-0">
                        <p className={cn("text-sm font-medium truncate", _isOwn ? "text-white" : "text-text-1")}>
                            {message.fileName || "Document"}
                        </p>
                        <p className={cn("text-[10px] uppercase font-bold tracking-wider", _isOwn ? "text-white/75" : "text-text-2")}>
                            {message.fileType?.split('/')[1] || 'FILE'} • {message.fileSize ? `${(message.fileSize / 1024).toFixed(0)} KB` : ''}
                        </p>
                    </div>
                </div>
            )}

            {/* TEXT CAPTION / CONTENT */}
            {message.text && !shouldHideText(message.text) && (
                <p className={cn(
                    "leading-[19.5px] break-words whitespace-pre-wrap px-1 pt-0.5",
                    _isOwn ? "text-white" : "text-text-1",
                    hasMedia ? "mt-1" : ""
                )}>
                    {renderTextWithLinksAndHighlight(message.text, searchQuery, _isOwn)}
                </p>
            )}
        </div>
    );
};

export default React.memo(MessageBubble);

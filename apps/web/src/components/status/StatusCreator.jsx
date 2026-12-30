import React, { useState, useRef, useEffect } from 'react';
import toast from 'react-hot-toast';
import { X as FaTimes, Send as FaPaperPlane, Image as FaImage, Type as IoText, Palette as IoColorPalette, Lock as IoLockClosed, Users as IoPeople } from 'lucide-react';
import { Button } from '../ui/Button';
import { useAuth } from '../../contexts/AuthContext';
import { postStatus } from '../../services/statusService';

const BACKGROUND_COLORS = [
    '#e11d48', // Red
    '#d97706', // Amber
    '#16a34a', // Green
    '#0891b2', // Cyan
    '#2563eb', // Blue
    '#7c3aed', // Violet
    '#c026d3', // Fuchsia
    '#111827', // Gray (Default)
];

const FONTS = [
    { className: 'font-sans', css: 'system-ui, sans-serif' },
    { className: 'font-serif', css: 'Georgia, serif' },
    { className: 'font-mono', css: 'ui-monospace, monospace' },
    { className: 'font-[cursive]', css: 'cursive' },
];

const MAX_CAPTION = 500;

const StatusCreator = ({ onClose, onSuccess, initialMode = 'text' }) => {
    const { currentUser } = useAuth();
    const [mode, setMode] = useState(initialMode === 'media' ? 'media' : 'text');
    const [text, setText] = useState('');
    const [bgColor, setBgColor] = useState(BACKGROUND_COLORS[7]);
    const [fontIndex, setFontIndex] = useState(0);
    const [privacy, setPrivacy] = useState('friends'); // 'friends' | 'only_me'
    const [mediaFile, setMediaFile] = useState(null);
    const [mediaPreview, setMediaPreview] = useState(null);
    const [caption, setCaption] = useState('');
    const [loading, setLoading] = useState(false);
    const fileInputRef = useRef(null);

    useEffect(() => {
        if (initialMode === 'media' && !mediaFile) {
            fileInputRef.current?.click();
        }
    }, [initialMode, mediaFile]);

    const toggleColor = () => {
        const currentIndex = BACKGROUND_COLORS.indexOf(bgColor);
        const nextIndex = (currentIndex + 1) % BACKGROUND_COLORS.length;
        setBgColor(BACKGROUND_COLORS[nextIndex]);
    };

    const toggleFont = () => {
        setFontIndex((prev) => (prev + 1) % FONTS.length);
    };

    const togglePrivacy = () => {
        setPrivacy((prev) => (prev === 'friends' ? 'only_me' : 'friends'));
    };

    const handleFileSelect = (e) => {
        const file = e.target.files?.[0];
        if (file) {
            setMediaFile(file);
            const reader = new FileReader();
            reader.onloadend = () => {
                setMediaPreview(reader.result);
                setMode('media');
            };
            reader.readAsDataURL(file);
        }
    };

    const handleSubmit = async () => {
        if (mode === 'text' && !text.trim()) return;
        if (mode === 'media' && !mediaFile) return;

        setLoading(true);
        try {
            const options = { font: FONTS[fontIndex].css, privacy };
            if (mode === 'text') {
                await postStatus(currentUser, 'text', text, '', bgColor, options);
            } else {
                await postStatus(
                    currentUser,
                    mediaFile.type.startsWith('video') ? 'video' : 'image',
                    mediaFile,
                    caption.slice(0, MAX_CAPTION),
                    '',
                    { privacy }
                );
            }
            toast.success('Status posted!');
            onSuccess?.();
            onClose?.();
        } catch (error) {
            console.error("Failed to post status:", error);
            toast.error(error?.message || "Failed to post status. Please try again.");
        } finally {
            setLoading(false);
        }
    };

    return (
        <div className="fixed inset-0 bg-black z-[200] flex flex-col items-center justify-center">
            {/* Header / Controls */}
            <div className="absolute top-0 left-0 right-0 p-4 flex justify-between items-center z-10 bg-gradient-to-b from-black/50 to-transparent">
                <Button variant="ghost" size="icon" onClick={onClose} aria-label="Close" className="text-white hover:bg-white/10 rounded-full">
                    <FaTimes className="w-6 h-6" />
                </Button>

                <div className="flex items-center gap-2">
                    <button
                        type="button"
                        onClick={togglePrivacy}
                        className="flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-white/15 hover:bg-white/25 text-white text-xs font-medium transition-colors"
                        title="Toggle status visibility"
                    >
                        {privacy === 'only_me' ? <IoLockClosed className="w-3.5 h-3.5" /> : <IoPeople className="w-3.5 h-3.5" />}
                        <span>{privacy === 'only_me' ? 'Only me' : 'Friends'}</span>
                    </button>

                    {mode === 'text' && (
                        <>
                            <Button variant="ghost" size="icon" onClick={toggleFont} className="text-white hover:bg-white/10 rounded-full" title="Change Font" aria-label="Change font">
                                <IoText className="w-6 h-6" />
                            </Button>
                            <Button variant="ghost" size="icon" onClick={toggleColor} className="text-white hover:bg-white/10 rounded-full" title="Change Background" aria-label="Change background color">
                                <IoColorPalette className="w-6 h-6" />
                            </Button>
                        </>
                    )}
                </div>
            </div>

            {/* Content Area */}
            <div className="flex-1 w-full relative flex items-center justify-center" style={{ backgroundColor: mode === 'text' ? bgColor : 'black' }}>
                {mode === 'text' ? (
                    <textarea
                        value={text}
                        onChange={(e) => setText(e.target.value)}
                        placeholder="Type a status..."
                        className={`w-full max-w-2xl p-8 bg-transparent text-white text-center text-3xl md:text-5xl border-none outline-none resize-none placeholder:text-white/50 ${FONTS[fontIndex].className}`}
                        autoFocus
                        maxLength={700}
                    />
                ) : (
                    <div className="relative w-full h-full flex items-center justify-center">
                        {mediaPreview && (
                            mediaFile?.type.startsWith('video') ? (
                                <video src={mediaPreview} className="max-w-full max-h-full object-contain" controls />
                            ) : (
                                <img src={mediaPreview} alt="Preview" className="max-w-full max-h-full object-contain" />
                            )
                        )}
                        {!mediaPreview && (
                            <div className="text-white flex flex-col items-center gap-4">
                                <span className="text-lg">Select media to upload</span>
                                <Button onClick={() => fileInputRef.current?.click()}>Choose File</Button>
                            </div>
                        )}
                    </div>
                )}
            </div>

            {/* Footer / Input */}
            <div className="w-full bg-black/80 backdrop-blur-md p-4 flex items-center gap-3 z-10 pb-safe">
                {mode === 'media' && (
                    <div className="flex-1 flex items-center bg-white/10 rounded-full px-4 py-2.5 gap-2">
                        <input
                            type="text"
                            value={caption}
                            maxLength={MAX_CAPTION}
                            onChange={(e) => setCaption(e.target.value)}
                            placeholder="Add a caption..."
                            className="flex-1 bg-transparent text-white outline-none text-sm"
                        />
                        <span className="text-[11px] text-white/50 tabular-nums shrink-0">
                            {caption.length}/{MAX_CAPTION}
                        </span>
                    </div>
                )}

                {mode === 'text' && (
                    <Button
                        variant="ghost"
                        size="icon"
                        className="text-white/80 hover:text-white"
                        onClick={() => fileInputRef.current?.click()}
                        aria-label="Attach photo or video"
                    >
                        <FaImage className="w-6 h-6" />
                    </Button>
                )}

                <input
                    type="file"
                    ref={fileInputRef}
                    className="hidden"
                    accept="image/*,video/*"
                    onChange={handleFileSelect}
                />

                <Button
                    onClick={handleSubmit}
                    aria-label="Post status"
                    className="ml-auto gossip-brand-gradient hover:brightness-110 text-white rounded-full w-12 h-12 flex items-center justify-center shadow-lg disabled:opacity-50 disabled:cursor-not-allowed"
                    disabled={loading || (mode === 'text' && !text.trim()) || (mode === 'media' && !mediaFile)}
                >
                    {loading ? (
                        <div className="w-5 h-5 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                    ) : (
                        <FaPaperPlane className="w-5 h-5 translate-x-0.5 translate-y-0.5" />
                    )}
                </Button>
            </div>
        </div>
    );
};

export default StatusCreator;

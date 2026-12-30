import React, { useState, useEffect, useRef, useCallback } from "react";
import { Smile, Paperclip, Mic, Send, X, Trash2, Square, BarChart3, Wand2, Undo2, Loader2, Bot } from "lucide-react";
import { PollCreatorModal } from "./PollCreatorModal";
import { assistWithAi } from "../../services/AIAgentService";
import { motion, AnimatePresence } from "framer-motion";
import toast from "react-hot-toast";
import { Button } from "../ui/Button";
import { getSmartReplies } from "../../services/AIAgentService";
import { chatService, invokeGroupAiMention } from "../../services/chatService";
import { useFriend } from "../../contexts/FriendContext";

const EMOJI_GROUPS = [
    ["😀", "😃", "😄", "😁", "😅", "😂", "🤣", "😊", "😇", "🙂", "😉", "😍", "🥰", "😘", "😎", "🤩"],
    ["👍", "👎", "👏", "🙌", "🤝", "🙏", "💪", "✌️", "🤞", "👌", "❤️", "🧡", "💛", "💚", "💙", "💜"],
    ["🔥", "✨", "🎉", "🎊", "💯", "⭐", "🚀", "💡", "⚡", "🌟", "🎶", "🎵", "📸", "🎬", "📎", "📍"],
    ["🤔", "🤨", "😐", "😑", "🙄", "😬", "😴", "😮", "🤯", "😢", "😭", "😤", "😡", "🥺", "🥳", "🤗"],
];

function getDraftKey(chatId) {
    return chatId ? `gossip_draft_${chatId}` : null;
}

function readLocalPref(key, fallback) {
    try {
        const raw = localStorage.getItem("gossip_user_prefs");
        if (!raw) return fallback;
        const parsed = JSON.parse(raw);
        return parsed[key] !== undefined ? parsed[key] : fallback;
    } catch {
        return fallback;
    }
}

export function MessageInput({
    handleSendMessage,
    handleFileUpload,
    handleVoiceNoteUpload,
    onEditLastMessage,
    replyTo,
    setReplyTo,
    inputRef,
    chat,
    otherUser,
    messages,
    currentUser,
}) {
    const draftKey = getDraftKey(chat?.id);
    const [text, setText] = useState(() => {
        if (!draftKey) return "";
        try { return localStorage.getItem(draftKey) || ""; } catch { return ""; }
    });
    const [suggestions, setSuggestions] = useState([]);
    const [isSending, setIsSending] = useState(false);
    const [showEmojiPicker, setShowEmojiPicker] = useState(false);
    const [showPollModal, setShowPollModal] = useState(false);
    const [showAiMenu, setShowAiMenu] = useState(false);
    const [aiWorking, setAiWorking] = useState(false);
    const [previousDraft, setPreviousDraft] = useState(null);
    const [groupAiLoading, setGroupAiLoading] = useState(false);
    const [groupAiPreview, setGroupAiPreview] = useState(null);

    const mentionMatch =
        chat?.type === "group" && chat?.aiEnabled
            ? text.match(/(?:^|\s)@gossip\s+ai\s+(.+)/i)
            : null;
    const mentionPrompt = mentionMatch ? mentionMatch[1].trim() : "";

    const handleAskGroupAi = async () => {
        if (!chat?.id || !mentionPrompt || groupAiLoading) return;
        setGroupAiLoading(true);
        try {
            const res = await invokeGroupAiMention(chat.id, {
                prompt: mentionPrompt,
                postToGroup: false,
            });
            setGroupAiPreview({
                prompt: mentionPrompt,
                reply: res?.reply || "",
                provider: res?.provider || "",
            });
        } catch (err) {
            toast.error(err?.message || "Gossip AI mention failed");
        } finally {
            setGroupAiLoading(false);
        }
    };

    const handlePostGroupAi = async () => {
        if (!groupAiPreview?.reply || !chat?.id) return;
        try {
            await handleSendMessage(`[Gossip AI] ${groupAiPreview.reply}`, null);
            setGroupAiPreview(null);
            setText("");
            if (draftKey) {
                try { localStorage.removeItem(draftKey); } catch { /* ignore */ }
            }
            toast.success("AI reply posted to group");
        } catch (err) {
            toast.error(err?.message || "Unable to post AI reply");
        }
    };

    const handleComposerAi = async (mode, opts = {}) => {
        if (aiWorking) return;
        const current = text.trim();
        if (mode !== 'draft_reply' && !current) {
            toast.error('Type a draft first to improve or translate it.');
            return;
        }
        setShowAiMenu(false);
        setAiWorking(true);
        try {
            const recentMsgs = mode === 'draft_reply'
                ? (messages || []).slice(-10).map((m) => ({
                      senderName: m.senderName || (m.senderId === (currentUser?.id || currentUser?.uid) ? 'You' : otherUser?.displayName || 'Contact'),
                      text: m.text || '',
                  }))
                : undefined;
            const result = await assistWithAi({
                mode,
                text: mode === 'draft_reply' ? undefined : current,
                tone: opts.tone,
                targetLanguage: opts.targetLanguage,
                conversationId: chat?.id,
                messages: recentMsgs,
            });
            if (result) {
                setPreviousDraft(text);
                setText(result.trim());
                inputRef?.current?.focus?.();
                toast.success('AI draft ready — review before sending');
            }
        } catch (err) {
            toast.error(err?.message || 'AI rewrite unavailable');
        } finally {
            setAiWorking(false);
        }
    };
    const [isRecording, setIsRecording] = useState(false);
    const [recordingSec, setRecordingSec] = useState(0);

    const typingTimeoutRef = useRef(null);
    const lastTypingSentRef = useRef(0);
    const lastSmartReplyMsgIdRef = useRef(null);
    const mediaRecorderRef = useRef(null);
    const recordChunksRef = useRef([]);
    const recordTimerRef = useRef(null);
    const emojiRef = useRef(null);
    const { acceptRequest, blockUser, incomingRequests } = useFriend() || {};

    // Sync draft when switching chats
    useEffect(() => {
        if (!draftKey) {
            setText("");
            return;
        }
        try {
            setText(localStorage.getItem(draftKey) || "");
        } catch {
            setText("");
        }
        setSuggestions([]);
        setShowEmojiPicker(false);
        lastSmartReplyMsgIdRef.current = null;
    }, [draftKey]);

    // Persist draft per chat
    useEffect(() => {
        if (!draftKey) return;
        try {
            if (text) localStorage.setItem(draftKey, text);
            else localStorage.removeItem(draftKey);
        } catch {
            // ignore storage errors
        }
    }, [draftKey, text]);

    // Close emoji picker on click outside / Escape
    useEffect(() => {
        if (!showEmojiPicker) return;
        const onClick = (e) => {
            if (emojiRef.current && !emojiRef.current.contains(e.target)) {
                setShowEmojiPicker(false);
            }
        };
        const onKey = (e) => {
            if (e.key === "Escape") setShowEmojiPicker(false);
        };
        document.addEventListener("mousedown", onClick);
        document.addEventListener("keydown", onKey);
        return () => {
            document.removeEventListener("mousedown", onClick);
            document.removeEventListener("keydown", onKey);
        };
    }, [showEmojiPicker]);

    // Clear typing timer & recorder on unmount
    useEffect(() => {
        return () => {
            if (typingTimeoutRef.current) clearTimeout(typingTimeoutRef.current);
            if (recordTimerRef.current) clearInterval(recordTimerRef.current);
            if (mediaRecorderRef.current && mediaRecorderRef.current.state !== "inactive") {
                try { mediaRecorderRef.current.stop(); } catch { /* ignore */ }
            }
        };
    }, []);

    // Smart Replies: fetch once per unique incoming text message & respect preference
    useEffect(() => {
        if (!readLocalPref("aiSmartReplies", true)) {
            setSuggestions([]);
            return;
        }
        if (!messages || messages.length === 0 || !otherUser?.uid) return;
        const lastMessage = messages[messages.length - 1];
        if (!lastMessage?.id || lastMessage.isOptimistic) return;
        if (lastMessage.senderId !== otherUser.uid || lastMessage.type !== "text") {
            setSuggestions([]);
            return;
        }
        if (lastSmartReplyMsgIdRef.current === lastMessage.id) return;
        lastSmartReplyMsgIdRef.current = lastMessage.id;

        let cancelled = false;
        const timer = setTimeout(async () => {
            try {
                const replies = await getSmartReplies(messages.slice(-5));
                if (!cancelled) setSuggestions(replies || []);
            } catch {
                // Silent if AI is unconfigured
            }
        }, 800);
        return () => {
            cancelled = true;
            clearTimeout(timer);
        };
    }, [messages, otherUser?.uid]);

    const stopRecordingTracks = useCallback((recorder) => {
        try {
            recorder?.stream?.getTracks?.().forEach((t) => t.stop());
        } catch {
            // ignore
        }
    }, []);

    const startRecording = async () => {
        if (typeof MediaRecorder === "undefined" || !navigator.mediaDevices?.getUserMedia) {
            toast.error("Voice recording is not supported in this browser.");
            return;
        }
        try {
            const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
            const mimeType = MediaRecorder.isTypeSupported("audio/webm")
                ? "audio/webm"
                : MediaRecorder.isTypeSupported("audio/mp4")
                ? "audio/mp4"
                : "";
            const recorder = mimeType ? new MediaRecorder(stream, { mimeType }) : new MediaRecorder(stream);
            recordChunksRef.current = [];
            recorder.ondataavailable = (e) => {
                if (e.data && e.data.size > 0) recordChunksRef.current.push(e.data);
            };
            recorder.start();
            mediaRecorderRef.current = recorder;
            setIsRecording(true);
            setRecordingSec(0);
            recordTimerRef.current = setInterval(() => {
                setRecordingSec((s) => s + 1);
            }, 1000);
        } catch (err) {
            toast.error(err?.name === "NotAllowedError" ? "Microphone permission denied." : "Could not start recording.");
        }
    };

    const cancelRecording = () => {
        if (recordTimerRef.current) clearInterval(recordTimerRef.current);
        const rec = mediaRecorderRef.current;
        if (rec && rec.state !== "inactive") {
            rec.onstop = () => stopRecordingTracks(rec);
            rec.stop();
        } else {
            stopRecordingTracks(rec);
        }
        mediaRecorderRef.current = null;
        recordChunksRef.current = [];
        setIsRecording(false);
        setRecordingSec(0);
    };

    const finishAndSendRecording = () => {
        if (recordTimerRef.current) clearInterval(recordTimerRef.current);
        const rec = mediaRecorderRef.current;
        if (!rec || rec.state === "inactive") {
            setIsRecording(false);
            return;
        }
        rec.onstop = async () => {
            stopRecordingTracks(rec);
            const rawMime = (rec.mimeType || "audio/webm").split(";")[0].trim().toLowerCase();
            const finalMime = rawMime === "video/webm" ? "audio/webm" : (rawMime || "audio/webm");
            const ext = finalMime.includes("mp4") ? "m4a" : finalMime.includes("ogg") ? "ogg" : "webm";
            const blob = new Blob(recordChunksRef.current, { type: finalMime });
            recordChunksRef.current = [];
            mediaRecorderRef.current = null;
            setIsRecording(false);
            setRecordingSec(0);

            if (blob.size < 256) {
                toast.error("Voice note was too short.");
                return;
            }
            const file = new File([blob], `voice_note_${Date.now()}.${ext}`, { type: finalMime });
            if (handleVoiceNoteUpload) {
                handleVoiceNoteUpload(file);
            } else {
                handleFileUpload?.({ target: { files: [file], value: "" } });
            }
        };
        rec.stop();
    };

    const handleSuggestionClick = (suggestion) => {
        setText(suggestion);
        setSuggestions([]);
        inputRef?.current?.focus();
    };

    const handleInsertEmoji = (emoji) => {
        setText((prev) => `${prev}${emoji}`);
        inputRef?.current?.focus();
    };

    const onInputChange = (e) => {
        const val = e.target.value;
        setText(val);

        const currentId = currentUser?.uid || currentUser?.id;
        if (!chat?.id || !currentId) return;

        const now = Date.now();
        if (now - lastTypingSentRef.current >= 1500) {
            lastTypingSentRef.current = now;
            chatService.setTypingStatus(chat.id, currentId, true);
        }
        if (typingTimeoutRef.current) clearTimeout(typingTimeoutRef.current);
        typingTimeoutRef.current = setTimeout(() => {
            chatService.setTypingStatus(chat.id, currentId, false);
        }, 3000);
    };

    const onSubmit = async (e) => {
        if (e) e.preventDefault();
        const textToSend = text.trim();
        if (!textToSend && !replyTo) return;
        if (isSending) return;

        setIsSending(true);
        const savedReply = replyTo;
        setText("");
        if (draftKey) {
            try { localStorage.removeItem(draftKey); } catch { /* ignore */ }
        }

        try {
            await handleSendMessage(textToSend, savedReply);
            setSuggestions([]);
            setShowEmojiPicker(false);
            const currentId = currentUser?.uid || currentUser?.id;
            if (typingTimeoutRef.current) clearTimeout(typingTimeoutRef.current);
            if (chat?.id && currentId) chatService.setTypingStatus(chat.id, currentId, false);
        } catch (err) {
            toast.error(`Message queued as failed: ${err?.message || "Check connection"}`);
        } finally {
            setIsSending(false);
        }
    };

    const handleKeyDown = (e) => {
        const enterToSend = readLocalPref("enterToSend", true);
        if (e.key === "Enter" && !e.shiftKey && enterToSend) {
            e.preventDefault();
            onSubmit();
        } else if (e.key === "ArrowUp" && !text && onEditLastMessage) {
            onEditLastMessage();
        } else if (e.key === "Escape" && replyTo) {
            setReplyTo(null);
        }
    };

    const formatRecTime = (secs) => {
        const m = Math.floor(secs / 60);
        const s = secs % 60;
        return `${m}:${String(s).padStart(2, "0")}`;
    };

    const handleAcceptPending = async () => {
        const req = (incomingRequests || []).find((r) => r.fromId === otherUser?.uid);
        if (req && acceptRequest) {
            await acceptRequest(req);
            toast.success("Message request accepted.");
        }
    };

    const handleBlockPending = async () => {
        if (otherUser?.uid && blockUser) {
            await blockUser(otherUser.uid);
            toast.success("User blocked.");
        }
    };

    return (
        <div className="flex flex-col w-full relative z-20">
            {/* Smart Replies */}
            <AnimatePresence>
                {groupAiPreview && (
                    <motion.div
                        initial={{ opacity: 0, y: 8 }}
                        animate={{ opacity: 1, y: 0 }}
                        exit={{ opacity: 0, y: 8 }}
                        className="mx-3 mb-2 p-3 rounded-2xl bg-surface border border-primary/30 shadow-sm space-y-2 text-xs"
                    >
                        <div className="flex items-center justify-between gap-2">
                            <span className="inline-flex items-center gap-1.5 font-semibold text-primary">
                                <Bot className="w-3.5 h-3.5" />
                                Gossip AI preview {groupAiPreview.provider ? `· ${groupAiPreview.provider}` : ""}
                            </span>
                            <button
                                type="button"
                                aria-label="Dismiss AI preview"
                                onClick={() => setGroupAiPreview(null)}
                                className="text-text-2 hover:text-text-1"
                            >
                                <X className="w-3.5 h-3.5" />
                            </button>
                        </div>
                        <p className="text-text-1 whitespace-pre-wrap break-words leading-relaxed">{groupAiPreview.reply}</p>
                        <div className="flex justify-end gap-2 pt-1">
                            <button
                                type="button"
                                onClick={() => setGroupAiPreview(null)}
                                className="px-3 py-1 rounded-lg bg-surface-elevated text-text-2 hover:text-text-1 font-medium"
                            >
                                Dismiss
                            </button>
                            <button
                                type="button"
                                onClick={handlePostGroupAi}
                                className="px-3 py-1 rounded-lg bg-primary text-primary-foreground font-semibold hover:opacity-90"
                            >
                                Post to Group
                            </button>
                        </div>
                    </motion.div>
                )}
                {mentionPrompt && !groupAiPreview && (
                    <motion.div
                        initial={{ opacity: 0, y: 6 }}
                        animate={{ opacity: 1, y: 0 }}
                        exit={{ opacity: 0, y: 6 }}
                        className="px-3 pb-1.5"
                    >
                        <button
                            type="button"
                            disabled={groupAiLoading}
                            onClick={handleAskGroupAi}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-primary/12 text-primary border border-primary/25 text-xs font-semibold hover:bg-primary/20 transition-colors disabled:opacity-50"
                        >
                            {groupAiLoading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Bot className="w-3.5 h-3.5" />}
                            <span>{groupAiLoading ? "Asking @Gossip AI..." : "Ask @Gossip AI"}</span>
                        </button>
                    </motion.div>
                )}
                {suggestions.length > 0 && (
                    <motion.div
                        initial={{ opacity: 0, y: 8 }}
                        animate={{ opacity: 1, y: 0 }}
                        exit={{ opacity: 0, y: 8 }}
                        className="flex gap-2 px-3 py-2 bg-transparent overflow-x-auto no-scrollbar scroll-smooth"
                    >
                        {suggestions.map((suggestion, idx) => (
                            <button
                                key={idx}
                                type="button"
                                onClick={() => handleSuggestionClick(suggestion)}
                                className="whitespace-nowrap bg-surface border border-border/60 text-text-1 text-xs px-3.5 py-1.5 rounded-full shadow-sm hover:border-primary/50 hover:bg-surface-elevated transition-all active:scale-95 font-medium"
                            >
                                {suggestion}
                            </button>
                        ))}
                        <Button
                            variant="ghost"
                            size="icon"
                            aria-label="Dismiss smart replies"
                            className="h-7 w-7 rounded-full shrink-0"
                            onClick={() => setSuggestions([])}
                        >
                            <X className="w-3 h-3 text-text-2" />
                        </Button>
                    </motion.div>
                )}
            </AnimatePresence>

            {/* Emoji Picker Popover */}
            <AnimatePresence>
                {showEmojiPicker && (
                    <motion.div
                        ref={emojiRef}
                        initial={{ opacity: 0, y: 8, scale: 0.96 }}
                        animate={{ opacity: 1, y: 0, scale: 1 }}
                        exit={{ opacity: 0, y: 8, scale: 0.96 }}
                        className="absolute bottom-[74px] left-3 w-[290px] sm:w-[320px] max-w-[calc(100vw-24px)] liquid-card p-3 z-50"
                    >
                        <div className="space-y-2 max-h-56 overflow-y-auto custom-scrollbar">
                            {EMOJI_GROUPS.map((group, gIdx) => (
                                <div key={gIdx} className="grid grid-cols-8 gap-1">
                                    {group.map((emoji) => (
                                        <button
                                            key={emoji}
                                            type="button"
                                            onClick={() => handleInsertEmoji(emoji)}
                                            className="h-8 w-8 rounded-lg hover:bg-surface-elevated flex items-center justify-center text-lg transition-transform hover:scale-110"
                                        >
                                            {emoji}
                                        </button>
                                    ))}
                                </div>
                            ))}
                        </div>
                    </motion.div>
                )}
            </AnimatePresence>

            {/* Input Toolbar */}
            <div className="px-2 md:px-4 py-2 md:py-3 border-t border-border/30 bg-transparent relative transition-all">
                <div className="glass rounded-[24px] px-2 md:px-3 py-1.5 flex items-end gap-1 md:gap-2 shadow-sm">
                    {chat?.status === "pending" ? (
                        <div className="w-full py-2.5 flex flex-col items-center gap-2.5">
                            <p className="text-xs text-text-2 font-medium">
                                Accept message request from {otherUser?.displayName || "this user"}?
                            </p>
                            <div className="flex gap-2">
                                <Button variant="surface" size="sm" onClick={handleBlockPending} className="text-rose-500 h-8">
                                    Block
                                </Button>
                                <Button size="sm" onClick={handleAcceptPending} className="h-8">
                                    Accept
                                </Button>
                            </div>
                        </div>
                    ) : isRecording ? (
                        <div className="w-full flex items-center justify-between gap-3 py-1 px-2">
                            <button
                                type="button"
                                onClick={cancelRecording}
                                aria-label="Cancel voice recording"
                                className="p-2 rounded-xl text-rose-500 hover:bg-rose-500/10 transition-colors"
                            >
                                <Trash2 className="w-4 h-4" />
                            </button>
                            <div className="flex items-center gap-2 text-sm font-semibold text-text-1">
                                <span className="w-2.5 h-2.5 rounded-full bg-rose-500 animate-pulse" />
                                <span>Recording {formatRecTime(recordingSec)}</span>
                            </div>
                            <button
                                type="button"
                                onClick={finishAndSendRecording}
                                aria-label="Send voice note"
                                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-2xl gossip-brand-gradient text-white text-xs font-semibold shadow-liquid"
                            >
                                <Square className="w-3 h-3 fill-white" />
                                Send
                            </button>
                        </div>
                    ) : (
                        <>
                            <div className="flex items-center gap-0.5 md:gap-1 mb-0.5 shrink-0">
                                <Button
                                    type="button"
                                    variant="ghost"
                                    size="icon"
                                    aria-label="Emoji"
                                    onClick={() => setShowEmojiPicker((v) => !v)}
                                    className="rounded-xl text-text-2 hover:text-primary transition-colors min-w-[36px] min-h-[36px] w-9 h-9 md:w-10 md:h-10 flex items-center justify-center"
                                >
                                    <Smile className="w-5 h-5" />
                                </Button>
                                <label className="relative cursor-pointer" aria-label="Attach file">
                                    <div className="rounded-xl text-text-2 hover:text-primary transition-colors min-w-[36px] min-h-[36px] w-9 h-9 md:w-10 md:h-10 flex items-center justify-center hover:bg-surface-elevated/80">
                                        <Paperclip className="w-[18px] h-[18px]" />
                                        <input type="file" name="file-upload" id="file-upload" hidden onChange={handleFileUpload} />
                                    </div>
                                </label>
                                {chat?.id && (
                                    <div className="relative">
                                        <Button
                                            type="button"
                                            variant="ghost"
                                            size="icon"
                                            title="AI Compose"
                                            aria-label="AI Compose"
                                            disabled={aiWorking}
                                            onClick={() => setShowAiMenu((v) => !v)}
                                            className="rounded-xl text-text-2 hover:text-primary transition-colors min-w-[36px] min-h-[36px] w-9 h-9 md:w-10 md:h-10 flex items-center justify-center"
                                        >
                                            {aiWorking ? <Loader2 className="w-4 h-4 animate-spin" /> : <Wand2 className="w-[17px] h-[17px]" />}
                                        </Button>
                                        {showAiMenu && (
                                            <>
                                                <div className="fixed inset-0 z-40" onClick={() => setShowAiMenu(false)} />
                                                <div className="absolute bottom-12 left-0 w-48 bg-surface border border-border rounded-2xl shadow-lg p-1.5 z-50 text-xs">
                                                    <p className="px-2.5 py-1 text-[10px] font-semibold uppercase tracking-wider text-text-2">AI Draft Helper</p>
                                                    <button type="button" onClick={() => handleComposerAi('rewrite')} className="w-full text-left px-2.5 py-1.5 rounded-lg hover:bg-surface-elevated text-text-1">Improve writing</button>
                                                    <button type="button" onClick={() => handleComposerAi('tone', { tone: 'professional' })} className="w-full text-left px-2.5 py-1.5 rounded-lg hover:bg-surface-elevated text-text-1">Professional tone</button>
                                                    <button type="button" onClick={() => handleComposerAi('tone', { tone: 'friendly' })} className="w-full text-left px-2.5 py-1.5 rounded-lg hover:bg-surface-elevated text-text-1">Friendly tone</button>
                                                    <button type="button" onClick={() => handleComposerAi('tone', { tone: 'concise' })} className="w-full text-left px-2.5 py-1.5 rounded-lg hover:bg-surface-elevated text-text-1">Make shorter</button>
                                                    <button type="button" onClick={() => handleComposerAi('translate', { targetLanguage: 'English' })} className="w-full text-left px-2.5 py-1.5 rounded-lg hover:bg-surface-elevated text-text-1">Translate to English</button>
                                                    <button type="button" onClick={() => handleComposerAi('draft_reply', { tone: 'friendly' })} className="w-full text-left px-2.5 py-1.5 rounded-lg hover:bg-surface-elevated text-primary font-medium">Draft reply</button>
                                                </div>
                                            </>
                                        )}
                                    </div>
                                )}
                                {chat?.id && (
                                    <Button
                                        type="button"
                                        variant="ghost"
                                        size="icon"
                                        title="Create poll"
                                        aria-label="Create poll"
                                        onClick={() => setShowPollModal(true)}
                                        className="rounded-xl text-text-2 hover:text-primary transition-colors min-w-[36px] min-h-[36px] w-9 h-9 md:w-10 md:h-10 flex items-center justify-center"
                                    >
                                        <BarChart3 className="w-[17px] h-[17px]" />
                                    </Button>
                                )}
                            </div>

                            <form className="flex-1 flex flex-col gap-1 relative mb-0.5 min-w-0" onSubmit={onSubmit}>
                                {previousDraft !== null && (
                                    <div className="flex items-center justify-between gap-2 px-2.5 py-1 rounded-lg bg-primary/10 text-primary text-[11px] mb-0.5">
                                        <span>AI draft applied · Review before sending</span>
                                        <div className="flex items-center gap-2 shrink-0">
                                            <button
                                                type="button"
                                                onClick={() => {
                                                    setText(previousDraft);
                                                    setPreviousDraft(null);
                                                }}
                                                className="inline-flex items-center gap-1 font-semibold hover:underline"
                                            >
                                                <Undo2 size={11} /> Undo
                                            </button>
                                            <button
                                                type="button"
                                                aria-label="Keep AI draft"
                                                onClick={() => setPreviousDraft(null)}
                                                className="hover:opacity-70"
                                            >
                                                <X size={11} />
                                            </button>
                                        </div>
                                    </div>
                                )}
                                {replyTo && (
                                    <motion.div
                                        initial={{ opacity: 0, y: 8 }}
                                        animate={{ opacity: 1, y: 0 }}
                                        className="bg-surface-elevated/90 p-2 rounded-xl border-l-[3px] border-primary flex justify-between items-center mb-1 shadow-sm"
                                    >
                                        <div className="flex flex-col overflow-hidden min-w-0">
                                            <span className="text-[11px] font-bold text-primary truncate">{replyTo.senderName}</span>
                                            <p className="text-[12px] text-text-2 truncate">{replyTo.text}</p>
                                        </div>
                                        <Button
                                            type="button"
                                            variant="ghost"
                                            size="icon"
                                            aria-label="Cancel reply"
                                            onClick={() => setReplyTo(null)}
                                            className="h-6 w-6 rounded-full shrink-0"
                                        >
                                            <X className="w-3.5 h-3.5" />
                                        </Button>
                                    </motion.div>
                                )}
                                <textarea
                                    ref={inputRef}
                                    rows={1}
                                    name="message"
                                    id="message-input"
                                    placeholder="Type a message"
                                    value={text}
                                    onChange={onInputChange}
                                    onKeyDown={handleKeyDown}
                                    autoComplete="off"
                                    className="w-full resize-none bg-transparent border-transparent focus:border-transparent focus:outline-none max-h-32 overflow-y-auto px-2 md:px-3 py-2 text-[14px] md:text-[15px] leading-snug text-text-1 placeholder:text-text-2/60"
                                />
                            </form>

                            <div className="flex items-center mb-0.5 shrink-0">
                                {text.trim() === "" ? (
                                    <Button
                                        type="button"
                                        variant="ghost"
                                        size="icon"
                                        aria-label="Voice message"
                                        onClick={startRecording}
                                        className="rounded-xl text-text-2 hover:text-primary transition-colors min-w-[36px] min-h-[36px] w-9 h-9 md:w-10 md:h-10 flex items-center justify-center"
                                    >
                                        <Mic className="w-[18px] h-[18px]" />
                                    </Button>
                                ) : (
                                    <Button
                                        type="button"
                                        onClick={onSubmit}
                                        disabled={isSending}
                                        aria-label="Send message"
                                        className="rounded-2xl min-w-[38px] min-h-[38px] w-9 h-9 md:w-10 md:h-10 p-0 gossip-brand-gradient text-white shadow-liquid hover:brightness-110 active:scale-95 transition-all flex items-center justify-center disabled:opacity-50"
                                    >
                                        <Send className={`w-4 h-4 ${isSending ? "animate-pulse" : ""}`} />
                                    </Button>
                                )}
                            </div>
                        </>
                    )}
                </div>
            </div>
            <PollCreatorModal
                isOpen={showPollModal}
                chatId={chat?.id}
                onClose={() => setShowPollModal(false)}
            />
        </div>
    );
}

export const MemoizedMessageInput = React.memo(MessageInput);
export default MemoizedMessageInput;

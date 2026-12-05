import React, { useState, useEffect, useRef } from "react";
import { FaRegSmile, FaPaperclip, FaMicrophone, FaPaperPlane, FaTimes } from "react-icons/fa";
import { motion, AnimatePresence } from "framer-motion";
import { Input } from "../ui/Input";
import { Button } from "../ui/Button";
import { getSmartReplies } from "../../services/AIAgentService";
import { chatService } from "../../services/chatService";

export function MessageInput({
    handleSendMessage,
    handleFileUpload,
    replyTo,
    setReplyTo,
    inputRef,
    chat,
    otherUser,
    messages,
    currentUser
}) {
    const [text, setText] = useState("");
    const [suggestions, setSuggestions] = useState([]);
    const [isSending, setIsSending] = useState(false);
    const typingTimeoutRef = useRef(null);

    useEffect(() => {
        const fetchSuggestions = async () => {
            if (!messages || messages.length === 0) return;
            const lastMessage = messages[messages.length - 1];
            if (lastMessage.senderId === otherUser.uid && lastMessage.type === 'text') {
                try {
                    const replies = await getSmartReplies(messages.slice(-5));
                    setSuggestions(replies);
                } catch (e) {
                    console.warn("Smart replies failed:", e);
                }
            } else {
                setSuggestions([]);
            }
        };

        const timer = setTimeout(fetchSuggestions, 800);
        return () => clearTimeout(timer);
    }, [messages, otherUser.uid]);

    const handleSuggestionClick = (suggestion) => {
        setText(suggestion);
        setSuggestions([]);
        inputRef.current?.focus();
    };

    const onInputChange = (e) => {
        const val = e.target.value;
        setText(val);

        const currentId = currentUser?.uid || currentUser?.id;
        if (!chat?.id || !currentId) return;

        // Typing indicator
        chatService.setTypingStatus(chat.id, currentId, true);
        if (typingTimeoutRef.current) clearTimeout(typingTimeoutRef.current);
        typingTimeoutRef.current = setTimeout(() => {
            chatService.setTypingStatus(chat.id, currentId, false);
        }, 3000);
    };

    const onSubmit = async (e) => {
        if (e) e.preventDefault();
        const textToSend = text.trim();
        if (!textToSend && !replyTo) return;

        setIsSending(true);
        const savedText = text;
        const savedReply = replyTo;

        setText(""); // Clear immediately

        try {
            await handleSendMessage(textToSend, savedReply);
            setSuggestions([]);
            const currentId = currentUser?.uid || currentUser?.id;
            if (typingTimeoutRef.current) clearTimeout(typingTimeoutRef.current);
            chatService.setTypingStatus(chat.id, currentId, false);
        } catch (err) {
            // Restore on failure
            setText(savedText);
            setReplyTo(savedReply);
            alert(`Failed to send: ${err.message || 'Check connection'}`);
        } finally {
            setIsSending(false);
        }
    };

    return (
        <div className="flex flex-col w-full relative z-20">
            {/* Smart Replies */}
            <AnimatePresence>
                {suggestions.length > 0 && (
                    <motion.div
                        initial={{ opacity: 0, y: 10 }}
                        animate={{ opacity: 1, y: 0 }}
                        exit={{ opacity: 0, y: 10 }}
                        className="flex gap-2 px-4 py-3 bg-transparent overflow-x-auto no-scrollbar scroll-smooth"
                    >
                        {suggestions.map((suggestion, idx) => (
                            <button
                                key={idx}
                                onClick={() => handleSuggestionClick(suggestion)}
                                className="whitespace-nowrap bg-surface border border-border/50 text-text-1 text-[13px] px-4 py-1.5 rounded-full shadow-sm hover:border-primary/50 hover:bg-surface-elevated transition-all duration-200 active:scale-95 font-medium"
                            >
                                {suggestion}
                            </button>
                        ))}
                        <Button
                            variant="ghost"
                            size="icon"
                            className="h-8 w-8 rounded-full shrink-0"
                            onClick={() => setSuggestions([])}
                        >
                            <FaTimes size={10} className="text-text-2" />
                        </Button>
                    </motion.div>
                )}
            </AnimatePresence>

            {/* Input Toolbar */}
            <div className="px-2 md:px-4 py-2 md:py-3 border-t border-border/30 bg-transparent relative transition-all">
                <div className="glass rounded-[24px] px-2 md:px-3 py-1.5 flex items-end gap-1 md:gap-2 shadow-sm">
                    {chat.status === 'pending' ? (
                        <motion.div
                            initial={{ opacity: 0 }}
                            animate={{ opacity: 1 }}
                            className="w-full py-3 flex flex-col items-center gap-3"
                        >
                            <p className="text-[13px] text-text-2 font-medium">Accept message request from {otherUser.displayName}?</p>
                            <div className="flex gap-2">
                                <Button variant="surface" size="sm" className="text-red-500 hover:bg-red-50 transition-colors h-8">Block</Button>
                                <Button size="sm" className="shadow-liquid h-8">Accept</Button>
                            </div>
                        </motion.div>
                    ) : (
                        <>
                            <div className="flex items-center gap-0.5 md:gap-1 mb-0.5 shrink-0">
                                <Button variant="ghost" size="icon" aria-label="Emoji" className="rounded-xl text-text-2 hover:text-primary transition-colors min-w-[36px] min-h-[36px] w-9 h-9 md:w-10 md:h-10 flex items-center justify-center">
                                    <FaRegSmile className="text-lg md:text-xl" />
                                </Button>
                                <label className="relative cursor-pointer" aria-label="Attach file">
                                    <div className="rounded-xl text-text-2 hover:text-primary transition-colors min-w-[36px] min-h-[36px] w-9 h-9 md:w-10 md:h-10 flex items-center justify-center hover:bg-surface-elevated/80">
                                        <FaPaperclip className="text-base md:text-lg" />
                                        <input type="file" name="file-upload" id="file-upload" hidden onChange={handleFileUpload} />
                                    </div>
                                </label>
                            </div>

                            <form className="flex-1 flex flex-col gap-1 relative mb-0.5" onSubmit={onSubmit}>
                                {replyTo && (
                                    <motion.div
                                        initial={{ opacity: 0, y: 10 }}
                                        animate={{ opacity: 1, y: 0 }}
                                        className="bg-surface-elevated/90 p-2 md:p-2.5 rounded-xl border-l-[3px] border-primary flex justify-between items-center mb-1 shadow-sm"
                                    >
                                        <div className="flex flex-col overflow-hidden">
                                            <span className="text-[11px] font-bold text-primary">{replyTo.senderName}</span>
                                            <p className="text-[12px] text-text-2 truncate">{replyTo.text}</p>
                                        </div>
                                        <Button variant="ghost" size="icon" onClick={() => setReplyTo(null)} className="h-6 w-6 rounded-full shrink-0">
                                            <FaTimes className="text-[10px]" />
                                        </Button>
                                    </motion.div>
                                )}
                                <Input
                                    ref={inputRef}
                                    type="text"
                                    name="message"
                                    id="message-input"
                                    placeholder="Type a message"
                                    value={text}
                                    onChange={onInputChange}
                                    autoComplete="off"
                                    className="bg-transparent border-transparent focus:border-transparent focus:ring-0 focus:bg-transparent h-9 md:h-10 shadow-none rounded-xl px-2 md:px-3 py-1.5 text-[14px] md:text-[15px] placeholder:text-text-2/60 transition-all duration-200"
                                />
                            </form>

                            <div className="flex items-center mb-0.5 shrink-0">
                                {text.trim() === "" ? (
                                    <Button variant="ghost" size="icon" aria-label="Voice message" className="rounded-xl text-text-2 hover:text-primary transition-colors min-w-[36px] min-h-[36px] w-9 h-9 md:w-10 md:h-10 flex items-center justify-center">
                                        <FaMicrophone className="text-base md:text-lg" />
                                    </Button>
                                ) : (
                                    <Button
                                        onClick={onSubmit}
                                        disabled={isSending}
                                        aria-label="Send message"
                                        className="rounded-2xl min-w-[38px] min-h-[38px] w-9 h-9 md:w-10 md:h-10 p-0 gossip-brand-gradient text-white shadow-liquid hover:brightness-110 active:scale-95 transition-all flex items-center justify-center disabled:opacity-50"
                                    >
                                        <FaPaperPlane className={`text-sm md:text-base ${isSending ? 'animate-pulse' : ''}`} />
                                    </Button>
                                )}
                            </div>
                        </>
                    )}
                </div>
            </div>
        </div>
    );
}

export const MemoizedMessageInput = React.memo(MessageInput);
export default MemoizedMessageInput;

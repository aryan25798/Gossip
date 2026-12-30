import React, { useState, useEffect, useRef, useCallback } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import toast from 'react-hot-toast';
import {
    Bot, Send, Square, RotateCcw, Copy, Check, ThumbsUp, ThumbsDown,
    Plus, Trash2, History, ArrowLeft, AlertTriangle, ShieldCheck, Loader2, ImagePlus, Download
} from 'lucide-react';
import {
    getAiStatus,
    listAiConversations,
    createAiConversation,
    getAiConversationMessages,
    deleteAiConversation,
    setAiMessageFeedback,
    streamAiChat,
    streamAiConversationMessage,
    generateImageWithAi,
} from '../services/AIAgentService';
import { cn } from '../lib/utils';

const STARTER_PROMPTS = [
    'Draft a polite follow-up message for a delayed meeting',
    'Explain how WebRTC STUN and TURN servers work',
    'Help me plan a weekend trip itinerary in 5 bullets',
    'Translate "Looking forward to catching up soon" into Hindi',
];

function renderInline(line) {
    const parts = [];
    const regex = /(`[^`]+`|\*\*[^*]+\*\*|\*[^*]+\*)/g;
    let last = 0;
    let match;
    let idx = 0;
    while ((match = regex.exec(line)) !== null) {
        if (match.index > last) parts.push(line.slice(last, match.index));
        const token = match[0];
        if (token.startsWith('`')) {
            parts.push(
                <code key={idx++} className="px-1 py-0.5 rounded bg-surface-elevated font-mono text-[12px]">
                    {token.slice(1, -1)}
                </code>
            );
        } else if (token.startsWith('**')) {
            parts.push(<strong key={idx++}>{token.slice(2, -2)}</strong>);
        } else {
            parts.push(<em key={idx++}>{token.slice(1, -1)}</em>);
        }
        last = regex.lastIndex;
    }
    if (last < line.length) parts.push(line.slice(last));
    return parts;
}

function SafeMarkdown({ text }) {
    const blocks = String(text || '').split(/(```[\s\S]*?```)/g);
    return (
        <div className="space-y-1.5 text-sm leading-relaxed break-words">
            {blocks.map((block, bIdx) => {
                if (block.startsWith('```') && block.endsWith('```')) {
                    const code = block.slice(3, -3).replace(/^[a-zA-Z0-9_-]*\n/, '');
                    return (
                        <pre key={bIdx} className="p-3 rounded-xl bg-surface-elevated border border-border overflow-x-auto font-mono text-xs">
                            <code>{code}</code>
                        </pre>
                    );
                }
                return block.split('\n').map((line, lIdx) => {
                    const trimmed = line.trim();
                    if (!trimmed) return null;
                    if (trimmed.startsWith('### ')) {
                        return <h5 key={`${bIdx}-${lIdx}`} className="font-semibold text-sm mt-1">{renderInline(trimmed.slice(4))}</h5>;
                    }
                    if (trimmed.startsWith('## ')) {
                        return <h4 key={`${bIdx}-${lIdx}`} className="font-semibold text-base mt-1">{renderInline(trimmed.slice(3))}</h4>;
                    }
                    if (/^[-*]\s+/.test(trimmed)) {
                        return (
                            <div key={`${bIdx}-${lIdx}`} className="flex gap-2 pl-1">
                                <span className="text-text-2">•</span>
                                <span>{renderInline(trimmed.replace(/^[-*]\s+/, ''))}</span>
                            </div>
                        );
                    }
                    return <p key={`${bIdx}-${lIdx}`}>{renderInline(line)}</p>;
                });
            })}
        </div>
    );
}

export default function AiChatPage() {
    const navigate = useNavigate();
    const { conversationId } = useParams();
    const [searchParams, setSearchParams] = useSearchParams();

    const [status, setStatus] = useState({ loading: true, configured: false, providers: {}, features: {}, provider: null, model: null, reason: '' });
    const [providerPref, setProviderPref] = useState('auto');
    const [imageMode, setImageMode] = useState(false);
    const [conversations, setConversations] = useState([]);
    const [showHistory, setShowHistory] = useState(false);
    const [messages, setMessages] = useState([]);
    const [input, setInput] = useState(() => searchParams.get('q') || '');
    const [isStreaming, setIsStreaming] = useState(false);
    const [copiedId, setCopiedId] = useState(null);
    const [activeConvId, setActiveConvId] = useState(conversationId || null);

    const abortRef = useRef(null);
    const bottomRef = useRef(null);
    const mountedRef = useRef(true);

    useEffect(() => {
        mountedRef.current = true;
        return () => {
            mountedRef.current = false;
            abortRef.current?.abort();
        };
    }, []);

    useEffect(() => {
        let active = true;
        getAiStatus().then((res) => {
            if (!active) return;
            setStatus({
                loading: false,
                configured: Boolean(res.configured),
                providers: res.providers || {},
                features: res.features || {},
                provider: res.provider || null,
                model: res.model || null,
                reason: res.reason || '',
            });
        });
        listAiConversations()
            .then((list) => { if (active) setConversations(list); })
            .catch(() => {});
        return () => { active = false; };
    }, []);

    useEffect(() => {
        const q = searchParams.get('q');
        if (q) {
            setInput(q);
            const next = new URLSearchParams(searchParams);
            next.delete('q');
            setSearchParams(next, { replace: true });
        }
    }, [searchParams, setSearchParams]);

    useEffect(() => {
        if (!conversationId) {
            setActiveConvId(null);
            return;
        }
        let active = true;
        setActiveConvId(conversationId);
        getAiConversationMessages(conversationId)
            .then((rows) => { if (active) setMessages(rows); })
            .catch(() => {});
        return () => { active = false; };
    }, [conversationId]);

    useEffect(() => {
        bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
    }, [messages, isStreaming]);

    const handleStop = () => {
        abortRef.current?.abort();
        setIsStreaming(false);
    };

    const handleNewChat = () => {
        abortRef.current?.abort();
        setIsStreaming(false);
        setActiveConvId(null);
        setMessages([]);
        setShowHistory(false);
        navigate('/ai');
    };

    const handleDeleteConversation = async (id) => {
        try {
            await deleteAiConversation(id);
            setConversations((prev) => prev.filter((c) => c.id !== id));
            if (activeConvId === id) {
                handleNewChat();
            }
            toast.success('AI conversation deleted');
        } catch (err) {
            toast.error(err?.message || 'Unable to delete conversation');
        }
    };

    const sendPrompt = useCallback(async (rawText) => {
        const text = rawText.trim();
        if (!text || isStreaming || !status.configured) return;

        const userTempId = `u_${Date.now()}`;
        const assistantTempId = `a_${Date.now()}`;

        if (imageMode && status.features?.imageGeneration) {
            setMessages((prev) => [
                ...prev,
                { id: userTempId, role: 'user', content: text },
                { id: assistantTempId, role: 'assistant', content: '', status: 'streaming', isImage: true },
            ]);
            setInput('');
            setIsStreaming(true);
            try {
                const res = await generateImageWithAi({ prompt: text, provider: providerPref });
                const src = res.b64Json ? `data:image/png;base64,${res.b64Json}` : res.url;
                if (!mountedRef.current) return;
                setMessages((prev) =>
                    prev.map((m) =>
                        m.id === assistantTempId
                            ? {
                                  ...m,
                                  content: res.revisedPrompt || text,
                                  imageSrc: src,
                                  provider: res.provider,
                                  model: res.model,
                                  status: 'completed',
                              }
                            : m
                    )
                );
            } catch (err) {
                if (mountedRef.current) {
                    setMessages((prev) =>
                        prev.map((m) =>
                            m.id === assistantTempId
                                ? { ...m, status: 'failed', error: err?.message || 'Image generation failed.' }
                                : m
                        )
                    );
                }
            } finally {
                if (mountedRef.current) setIsStreaming(false);
            }
            return;
        }

        const historySnapshot = messages
            .filter((m) => m.role === 'user' || m.role === 'assistant')
            .slice(-14)
            .map((m) => ({ senderName: m.role === 'assistant' ? 'Gossip AI' : 'User', text: m.content }));

        setMessages((prev) => [
            ...prev,
            { id: userTempId, role: 'user', content: text },
            { id: assistantTempId, role: 'assistant', content: '', status: 'streaming' },
        ]);
        setInput('');
        setIsStreaming(true);

        const controller = new AbortController();
        abortRef.current = controller;

        let targetConvId = activeConvId;
        if (!targetConvId) {
            try {
                const created = await createAiConversation({
                    title: text.slice(0, 60),
                    preferredProvider: providerPref,
                });
                if (created?.id) {
                    targetConvId = created.id;
                    setActiveConvId(created.id);
                    setConversations((prev) => [created, ...prev]);
                }
            } catch {
                // Gracefully fall back to ephemeral streaming if migration 0007 isn't applied yet
                targetConvId = null;
            }
        }

        const handleEvent = (ev) => {
            if (!mountedRef.current) return;
            if (ev.type === 'response_started') {
                setMessages((prev) =>
                    prev.map((m) =>
                        m.id === assistantTempId
                            ? { ...m, provider: ev.provider, model: ev.model, fallbackUsed: ev.fallbackUsed }
                            : m
                    )
                );
            } else if (ev.type === 'text_delta' && ev.delta) {
                setMessages((prev) =>
                    prev.map((m) =>
                        m.id === assistantTempId
                            ? { ...m, content: `${m.content}${ev.delta}` }
                            : m
                    )
                );
            } else if (ev.type === 'completed') {
                setMessages((prev) =>
                    prev.map((m) =>
                        m.id === assistantTempId
                            ? {
                                  ...m,
                                  id: ev.messageId || m.id,
                                  content: ev.content || m.content,
                                  provider: ev.provider,
                                  model: ev.model,
                                  fallbackUsed: ev.fallbackUsed,
                                  status: 'completed',
                              }
                            : m
                    )
                );
            } else if (ev.type === 'failed') {
                setMessages((prev) =>
                    prev.map((m) =>
                        m.id === assistantTempId
                            ? { ...m, status: 'failed', error: ev.message || 'Generation failed' }
                            : m
                    )
                );
            }
        };

        try {
            if (targetConvId) {
                await streamAiConversationMessage(
                    targetConvId,
                    { prompt: text, history: historySnapshot, provider: providerPref, signal: controller.signal },
                    handleEvent
                );
            } else {
                await streamAiChat(
                    { prompt: text, history: historySnapshot, provider: providerPref, signal: controller.signal },
                    handleEvent
                );
            }
        } catch (err) {
            if (err?.name !== 'AbortError' && mountedRef.current) {
                setMessages((prev) =>
                    prev.map((m) =>
                        m.id === assistantTempId
                            ? { ...m, status: 'failed', error: err?.message || 'Unable to generate response.' }
                            : m
                    )
                );
            }
        } finally {
            if (mountedRef.current) setIsStreaming(false);
        }
    }, [activeConvId, imageMode, isStreaming, messages, providerPref, status.configured, status.features?.imageGeneration]);

    const handleCopy = async (id, content) => {
        try {
            await navigator.clipboard.writeText(content);
            setCopiedId(id);
            setTimeout(() => setCopiedId(null), 1500);
        } catch {
            toast.error('Copy failed');
        }
    };

    const handleFeedback = async (msgId, value) => {
        setMessages((prev) => prev.map((m) => (m.id === msgId ? { ...m, feedback: value } : m)));
        if (String(msgId).startsWith('a_')) return;
        try {
            await setAiMessageFeedback(msgId, value);
        } catch {
            // Non-fatal
        }
    };

    const handleRegenerate = () => {
        const lastUser = [...messages].reverse().find((m) => m.role === 'user');
        if (lastUser?.content) sendPrompt(lastUser.content);
    };

    const openaiReady = Boolean(status.providers?.openai?.configured);
    const geminiReady = Boolean(status.providers?.gemini?.configured);

    return (
        <div className="flex flex-col h-full bg-background overflow-hidden">
            {/* Header */}
            <header className="h-[62px] md:h-[72px] px-3 sm:px-5 bg-surface border-b border-border flex items-center justify-between gap-2 shrink-0">
                <div className="flex items-center gap-2.5 min-w-0">
                    <button
                        type="button"
                        aria-label="Back to chats"
                        onClick={() => navigate('/')}
                        className="md:hidden p-2 rounded-xl text-text-2 hover:text-text-1 hover:bg-surface-elevated"
                    >
                        <ArrowLeft size={18} />
                    </button>
                    <div className="w-9 h-9 rounded-xl bg-primary/12 text-primary flex items-center justify-center shrink-0">
                        <Bot size={20} strokeWidth={1.8} />
                    </div>
                    <div className="min-w-0">
                        <div className="flex items-center gap-2">
                            <h2 className="text-sm sm:text-base font-semibold text-text-1 truncate">Gossip AI</h2>
                            <span className="px-1.5 py-0.5 rounded text-[10px] font-medium bg-surface-elevated text-text-2 border border-border shrink-0">
                                AI
                            </span>
                        </div>
                        <p className="text-[11px] text-text-2 truncate">
                            AI-generated responses · {status.configured ? `${openaiReady && geminiReady ? 'OpenAI & Gemini ready' : openaiReady ? 'OpenAI' : 'Gemini'}` : 'Not configured'}
                        </p>
                    </div>
                </div>

                <div className="flex items-center gap-1.5 shrink-0">
                    {status.configured && (
                        <select
                            aria-label="Select AI provider"
                            value={providerPref}
                            onChange={(e) => setProviderPref(e.target.value)}
                            className="hidden sm:block px-2.5 py-1.5 rounded-xl bg-surface-elevated border border-border text-xs text-text-1 focus:outline-none focus:ring-2 focus:ring-primary/40"
                        >
                            <option value="auto">Auto</option>
                            {openaiReady && <option value="openai">OpenAI</option>}
                            {geminiReady && <option value="gemini">Gemini</option>}
                        </select>
                    )}
                    <button
                        type="button"
                        onClick={() => setShowHistory((v) => !v)}
                        title="History"
                        aria-label="AI chat history"
                        className="p-2 rounded-xl text-text-2 hover:text-text-1 hover:bg-surface-elevated"
                    >
                        <History size={18} strokeWidth={1.8} />
                    </button>
                    <button
                        type="button"
                        onClick={handleNewChat}
                        title="New chat"
                        aria-label="New AI chat"
                        className="p-2 rounded-xl text-text-2 hover:text-text-1 hover:bg-surface-elevated"
                    >
                        <Plus size={18} strokeWidth={1.8} />
                    </button>
                </div>
            </header>

            <div className="flex-1 flex overflow-hidden relative">
                {/* Main Transcript */}
                <div className="flex-1 flex flex-col overflow-hidden">
                    <div className="flex-1 overflow-y-auto px-4 sm:px-6 py-5 space-y-4 custom-scrollbar">
                        {status.loading ? (
                            <div className="h-full flex items-center justify-center text-xs text-text-2 gap-2">
                                <Loader2 size={16} className="animate-spin" />
                                <span>Checking AI availability...</span>
                            </div>
                        ) : !status.configured ? (
                            <div className="h-full flex flex-col items-center justify-center text-center p-6 max-w-md mx-auto gap-3">
                                <div className="p-3 rounded-2xl bg-warning/15 text-warning">
                                    <AlertTriangle size={22} />
                                </div>
                                <h3 className="text-base font-semibold text-text-1">Gossip AI is unavailable</h3>
                                <p className="text-xs text-text-2 leading-relaxed">
                                    {status.reason || 'Configure OPENAI_API_KEY and/or GEMINI_API_KEY on the backend server to enable Gossip AI. All regular chats, groups, and calls continue working normally.'}
                                </p>
                            </div>
                        ) : messages.length === 0 ? (
                            <div className="h-full flex flex-col items-center justify-center text-center max-w-xl mx-auto gap-6 py-8">
                                <div className="space-y-2">
                                    <div className="w-12 h-12 mx-auto rounded-2xl bg-primary/12 text-primary flex items-center justify-center">
                                        <Bot size={26} strokeWidth={1.8} />
                                    </div>
                                    <h3 className="text-lg font-semibold text-text-1">How can I help?</h3>
                                    <p className="text-xs text-text-2">
                                        Ask anything, draft replies, translate text, or summarize content you explicitly share.
                                    </p>
                                </div>

                                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 w-full">
                                    {STARTER_PROMPTS.map((p) => (
                                        <button
                                            key={p}
                                            type="button"
                                            onClick={() => sendPrompt(p)}
                                            className="text-left p-3.5 rounded-xl bg-surface border border-border hover:bg-surface-elevated text-xs text-text-1 transition-colors"
                                        >
                                            {p}
                                        </button>
                                    ))}
                                </div>

                                <div className="inline-flex items-center gap-1.5 text-[11px] text-text-2">
                                    <ShieldCheck size={13} className="text-primary" />
                                    <span>Only messages you send here are processed by the selected AI provider.</span>
                                </div>
                            </div>
                        ) : (
                            <div className="max-w-3xl mx-auto space-y-4">
                                {messages.map((msg) => {
                                    const isUser = msg.role === 'user';
                                    return (
                                        <div key={msg.id} className={cn('flex', isUser ? 'justify-end' : 'justify-start')}>
                                            <div
                                                className={cn(
                                                    'max-w-[88%] sm:max-w-[80%] rounded-2xl px-4 py-3 text-sm space-y-1.5',
                                                    isUser
                                                        ? 'bg-primary text-primary-foreground rounded-br-sm'
                                                        : 'bg-surface border border-border text-text-1 rounded-bl-sm'
                                                )}
                                            >
                                                {!isUser && (
                                                    <div className="flex items-center gap-1.5 text-[10px] text-text-2">
                                                        <Bot size={12} className="text-primary" />
                                                        <span className="font-medium">Gossip AI</span>
                                                        {msg.provider && <span>· {msg.provider}</span>}
                                                        {msg.fallbackUsed && <span className="text-warning">· fallback</span>}
                                                    </div>
                                                )}

                                                {isUser ? (
                                                    <p className="whitespace-pre-wrap break-words">{msg.content}</p>
                                                ) : msg.status === 'failed' ? (
                                                    <div className="text-xs text-destructive space-y-2">
                                                        <p>{msg.error || 'Failed to generate response.'}</p>
                                                        <button
                                                            type="button"
                                                            onClick={handleRegenerate}
                                                            className="inline-flex items-center gap-1 text-primary font-semibold hover:underline"
                                                        >
                                                            <RotateCcw size={12} /> Retry
                                                        </button>
                                                    </div>
                                                ) : msg.isImage ? (
                                                    <div className="space-y-2">
                                                        {msg.imageSrc ? (
                                                            <>
                                                                <img
                                                                    src={msg.imageSrc}
                                                                    alt={msg.content || 'Generated image'}
                                                                    className="rounded-xl max-w-full w-full sm:max-w-sm border border-border"
                                                                />
                                                                <div className="flex items-center justify-between gap-2 text-[11px] text-text-2">
                                                                    <span className="truncate">{msg.content}</span>
                                                                    <a
                                                                        href={msg.imageSrc}
                                                                        download={`gossip-ai-${Date.now()}.png`}
                                                                        className="inline-flex items-center gap-1 text-primary font-medium hover:underline shrink-0"
                                                                    >
                                                                        <Download size={12} /> Download
                                                                    </a>
                                                                </div>
                                                            </>
                                                        ) : (
                                                            <span className="text-xs text-text-2 animate-pulse">Generating image...</span>
                                                        )}
                                                    </div>
                                                ) : (
                                                    <div>
                                                        {msg.content ? (
                                                            <SafeMarkdown text={msg.content} />
                                                        ) : (
                                                            <span className="text-xs text-text-2 animate-pulse">Thinking...</span>
                                                        )}
                                                    </div>
                                                )}

                                                {!isUser && msg.content && msg.status !== 'streaming' && (
                                                    <div className="flex items-center gap-2 pt-1 text-text-2">
                                                        <button
                                                            type="button"
                                                            aria-label="Copy response"
                                                            onClick={() => handleCopy(msg.id, msg.content)}
                                                            className="p-1 rounded hover:bg-surface-elevated"
                                                        >
                                                            {copiedId === msg.id ? <Check size={12} className="text-success" /> : <Copy size={12} />}
                                                        </button>
                                                        <button
                                                            type="button"
                                                            aria-label="Regenerate"
                                                            onClick={handleRegenerate}
                                                            className="p-1 rounded hover:bg-surface-elevated"
                                                        >
                                                            <RotateCcw size={12} />
                                                        </button>
                                                        <button
                                                            type="button"
                                                            aria-label="Helpful"
                                                            onClick={() => handleFeedback(msg.id, msg.feedback === 'up' ? null : 'up')}
                                                            className={cn('p-1 rounded hover:bg-surface-elevated', msg.feedback === 'up' && 'text-success')}
                                                        >
                                                            <ThumbsUp size={12} />
                                                        </button>
                                                        <button
                                                            type="button"
                                                            aria-label="Not helpful"
                                                            onClick={() => handleFeedback(msg.id, msg.feedback === 'down' ? null : 'down')}
                                                            className={cn('p-1 rounded hover:bg-surface-elevated', msg.feedback === 'down' && 'text-destructive')}
                                                        >
                                                            <ThumbsDown size={12} />
                                                        </button>
                                                    </div>
                                                )}
                                            </div>
                                        </div>
                                    );
                                })}
                                <div ref={bottomRef} />
                            </div>
                        )}
                    </div>

                    {/* Composer */}
                    <form
                        onSubmit={(e) => {
                            e.preventDefault();
                            sendPrompt(input);
                        }}
                        className="p-3 sm:p-4 bg-surface border-t border-border shrink-0"
                    >
                        <div className="max-w-3xl mx-auto flex items-end gap-2">
                            {status.configured && status.features?.imageGeneration && (
                                <button
                                    type="button"
                                    onClick={() => setImageMode((v) => !v)}
                                    title={imageMode ? 'Switch back to text chat' : 'Generate Image'}
                                    aria-label="Toggle image generation mode"
                                    className={cn(
                                        'h-10 w-10 rounded-xl border flex items-center justify-center shrink-0 transition-colors',
                                        imageMode
                                            ? 'bg-primary/15 border-primary text-primary'
                                            : 'bg-background border-border text-text-2 hover:text-text-1'
                                    )}
                                >
                                    <ImagePlus size={17} />
                                </button>
                            )}
                            <textarea
                                rows={1}
                                value={input}
                                disabled={!status.configured}
                                onChange={(e) => setInput(e.target.value)}
                                onKeyDown={(e) => {
                                    if (e.key === 'Enter' && !e.shiftKey) {
                                        e.preventDefault();
                                        sendPrompt(input);
                                    }
                                }}
                                placeholder={
                                    !status.configured
                                        ? 'AI provider not configured'
                                        : imageMode
                                        ? 'Describe an image to generate...'
                                        : 'Ask Gossip AI...'
                                }
                                className="flex-1 resize-none max-h-32 px-4 py-2.5 rounded-2xl bg-background border border-border text-sm text-text-1 placeholder:text-text-2 focus:outline-none focus:ring-2 focus:ring-primary/40 disabled:opacity-60"
                            />
                            {isStreaming ? (
                                <button
                                    type="button"
                                    onClick={handleStop}
                                    aria-label="Stop generation"
                                    className="h-10 w-10 rounded-xl bg-destructive text-white flex items-center justify-center shrink-0 hover:opacity-90"
                                >
                                    <Square size={15} />
                                </button>
                            ) : (
                                <button
                                    type="submit"
                                    disabled={!input.trim() || !status.configured}
                                    aria-label="Send prompt"
                                    className="h-10 w-10 rounded-xl bg-primary text-primary-foreground flex items-center justify-center shrink-0 disabled:opacity-40 hover:opacity-90"
                                >
                                    <Send size={16} />
                                </button>
                            )}
                        </div>
                    </form>
                </div>

                {/* History Side Drawer */}
                {showHistory && (
                    <aside className="absolute right-0 inset-y-0 w-72 bg-surface border-l border-border shadow-lg z-30 flex flex-col">
                        <div className="p-3.5 border-b border-border flex items-center justify-between">
                            <h3 className="text-xs font-semibold text-text-1">Recent AI Chats</h3>
                            <button
                                type="button"
                                onClick={handleNewChat}
                                className="text-xs text-primary font-medium hover:underline"
                            >
                                New
                            </button>
                        </div>
                        <div className="flex-1 overflow-y-auto divide-y divide-border">
                            {conversations.length === 0 ? (
                                <p className="p-4 text-xs text-text-2">No saved AI chats yet.</p>
                            ) : (
                                conversations.map((c) => (
                                    <div
                                        key={c.id}
                                        className={cn(
                                            'flex items-center justify-between gap-2 px-3.5 py-2.5 text-xs hover:bg-surface-elevated',
                                            activeConvId === c.id && 'bg-primary/10'
                                        )}
                                    >
                                        <button
                                            type="button"
                                            onClick={() => {
                                                setShowHistory(false);
                                                navigate(`/ai/${c.id}`);
                                            }}
                                            className="flex-1 text-left truncate text-text-1 font-medium"
                                        >
                                            {c.title}
                                        </button>
                                        <button
                                            type="button"
                                            aria-label="Delete AI chat"
                                            onClick={() => handleDeleteConversation(c.id)}
                                            className="p-1 rounded text-text-2 hover:text-destructive"
                                        >
                                            <Trash2 size={13} />
                                        </button>
                                    </div>
                                ))
                            )}
                        </div>
                    </aside>
                )}
            </div>
        </div>
    );
}

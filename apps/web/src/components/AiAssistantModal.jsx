import React, { useEffect, useState } from 'react';
import { X, Bot, Send, AlertTriangle, Copy, Check, Sparkles } from 'lucide-react';
import toast from 'react-hot-toast';
import { Button } from './ui/Button';
import { Input } from './ui/Input';
import { AiUnconfiguredError, callAIAgent, assistWithAi, getAiStatus } from '../services/AIAgentService';

const MODES = [
    { id: 'chat', label: 'Chat' },
    { id: 'rewrite', label: 'Rewrite' },
    { id: 'translate', label: 'Translate' },
    { id: 'explain', label: 'Explain' },
    { id: 'action_items', label: 'Action Items' },
];

const TONES = ['professional', 'casual', 'friendly', 'concise', 'formal'];
const LANGUAGES = ['English', 'Hindi', 'Spanish', 'French', 'German', 'Japanese', 'Arabic'];

function renderInline(line) {
    const parts = [];
    const regex = /(`[^`]+`|\*\*[^*]+\*\*|\*[^*]+\*)/g;
    let last = 0;
    let match;
    let idx = 0;
    while ((match = regex.exec(line)) !== null) {
        if (match.index > last) {
            parts.push(line.slice(last, match.index));
        }
        const token = match[0];
        if (token.startsWith('`')) {
            parts.push(
                <code key={idx++} className="px-1 py-0.5 rounded bg-black/10 dark:bg-white/10 font-mono text-[12px]">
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
    const raw = String(text || '');
    const blocks = raw.split(/(```[\s\S]*?```)/g);
    return (
        <div className="space-y-1.5 text-sm leading-relaxed">
            {blocks.map((block, bIdx) => {
                if (block.startsWith('```') && block.endsWith('```')) {
                    const content = block.slice(3, -3).replace(/^[a-zA-Z0-9_-]*\n/, '');
                    return (
                        <pre key={bIdx} className="p-2.5 rounded-lg bg-black/10 dark:bg-white/10 overflow-x-auto font-mono text-xs">
                            <code>{content}</code>
                        </pre>
                    );
                }
                const lines = block.split('\n');
                return lines.map((line, lIdx) => {
                    const trimmed = line.trim();
                    if (!trimmed) return null;
                    if (trimmed.startsWith('### ')) {
                        return <h5 key={`${bIdx}-${lIdx}`} className="font-bold text-sm mt-1">{renderInline(trimmed.slice(4))}</h5>;
                    }
                    if (trimmed.startsWith('## ')) {
                        return <h4 key={`${bIdx}-${lIdx}`} className="font-bold text-base mt-1">{renderInline(trimmed.slice(3))}</h4>;
                    }
                    if (/^[-*]\s+/.test(trimmed)) {
                        return (
                            <div key={`${bIdx}-${lIdx}`} className="flex gap-2 pl-1">
                                <span className="opacity-60">•</span>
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

export default function AiAssistantModal({ onClose }) {
    const [status, setStatus] = useState({ loading: true, configured: false, reason: '', model: '' });
    const [mode, setMode] = useState('chat');
    const [tone, setTone] = useState('professional');
    const [targetLanguage, setTargetLanguage] = useState('English');
    const [prompt, setPrompt] = useState('');
    const [sending, setSending] = useState(false);
    const [messages, setMessages] = useState([]);
    const [copiedIdx, setCopiedIdx] = useState(null);
    const [error, setError] = useState('');

    useEffect(() => {
        let active = true;
        getAiStatus().then((res) => {
            if (!active) return;
            setStatus({
                loading: false,
                configured: Boolean(res.configured),
                reason: res.reason || '',
                model: res.model || 'gemini-2.5-flash',
            });
        });
        const onKey = (e) => {
            if (e.key === 'Escape') onClose?.();
        };
        window.addEventListener('keydown', onKey);
        return () => {
            active = false;
            window.removeEventListener('keydown', onKey);
        };
    }, [onClose]);

    const handleCopy = async (text, idx) => {
        try {
            await navigator.clipboard.writeText(text);
            setCopiedIdx(idx);
            toast.success('Copied to clipboard');
            setTimeout(() => setCopiedIdx(null), 1500);
        } catch {
            toast.error('Copy failed');
        }
    };

    const handleSend = async (e) => {
        e.preventDefault();
        const trimmed = prompt.trim();
        if (!trimmed || sending) return;

        const label = mode === 'chat' ? 'You' : `You (${MODES.find((m) => m.id === mode)?.label})`;
        setMessages((prev) => [...prev, { senderName: label, text: trimmed }]);
        setPrompt('');
        setError('');
        setSending(true);

        try {
            let reply = '';
            if (mode === 'chat') {
                reply = await callAIAgent(trimmed, messages);
            } else {
                reply = await assistWithAi({
                    mode,
                    text: trimmed,
                    tone: mode === 'rewrite' ? tone : undefined,
                    targetLanguage: mode === 'translate' ? targetLanguage : undefined,
                });
            }
            setMessages((prev) => [...prev, { senderName: 'Gossip AI', text: reply }]);
        } catch (err) {
            if (err instanceof AiUnconfiguredError || err?.code === 'AI_UNCONFIGURED') {
                setStatus((prev) => ({ ...prev, configured: false, reason: err.message }));
            } else {
                setError(err?.message || 'Unable to generate a response right now.');
            }
        } finally {
            setSending(false);
        }
    };

    return (
        <div
            className="fixed inset-0 z-[9999] flex items-center justify-center bg-black/50 backdrop-blur-sm p-4"
            onClick={onClose}
        >
            <div
                className="w-full max-w-lg rounded-2xl bg-surface-elevated border border-border/50 shadow-2xl overflow-hidden flex flex-col max-h-[85vh]"
                onClick={(e) => e.stopPropagation()}
            >
                <div className="px-5 py-4 border-b border-border/50 flex items-center justify-between bg-surface">
                    <div className="flex items-center gap-3">
                        <div className="w-9 h-9 rounded-2xl gossip-brand-gradient text-white flex items-center justify-center shadow-liquid">
                            <Bot className="w-5 h-5" />
                        </div>
                        <div>
                            <h3 className="font-semibold text-text-1 text-base">Gossip AI Assistant</h3>
                            <p className="text-xs text-text-2">
                                {status.loading
                                    ? 'Checking availability...'
                                    : status.configured
                                      ? `Powered by Google Gemini (${status.model})`
                                      : 'Unavailable'}
                            </p>
                        </div>
                    </div>
                    <Button variant="ghost" size="icon" onClick={onClose} aria-label="Close AI assistant">
                        <X className="w-4 h-4" />
                    </Button>
                </div>

                {status.loading ? (
                    <div className="p-8 text-center text-sm text-text-2">Checking AI availability...</div>
                ) : !status.configured ? (
                    <div className="p-6 text-center space-y-3">
                        <div className="w-12 h-12 mx-auto rounded-full bg-amber-500/15 text-amber-500 flex items-center justify-center">
                            <AlertTriangle className="w-5 h-5" />
                        </div>
                        <h4 className="font-semibold text-text-1">AI Assistant Unavailable</h4>
                        <p className="text-sm text-text-2 leading-relaxed">
                            {status.reason || 'The AI service is currently unavailable. Please try again later.'}
                        </p>
                    </div>
                ) : (
                    <>
                        {/* Mode Tabs */}
                        <div className="px-3 py-2 border-b border-border/40 bg-surface/60 flex items-center gap-1.5 overflow-x-auto">
                            {MODES.map((m) => (
                                <button
                                    key={m.id}
                                    type="button"
                                    onClick={() => setMode(m.id)}
                                    className={`px-3 py-1.5 rounded-full text-xs font-semibold whitespace-nowrap transition-colors ${
                                        mode === m.id
                                            ? 'bg-primary text-white shadow-sm'
                                            : 'text-text-2 hover:text-text-1 hover:bg-surface-elevated'
                                    }`}
                                >
                                    {m.label}
                                </button>
                            ))}
                        </div>

                        {/* Contextual Options */}
                        {(mode === 'rewrite' || mode === 'translate') && (
                            <div className="px-4 py-2 border-b border-border/30 bg-surface/40 flex items-center gap-2 text-xs">
                                <span className="text-text-2 font-medium">{mode === 'rewrite' ? 'Tone:' : 'Language:'}</span>
                                {mode === 'rewrite' ? (
                                    <select
                                        value={tone}
                                        onChange={(e) => setTone(e.target.value)}
                                        className="bg-surface border border-border/60 rounded-lg px-2 py-1 text-text-1 capitalize"
                                    >
                                        {TONES.map((t) => (
                                            <option key={t} value={t}>{t}</option>
                                        ))}
                                    </select>
                                ) : (
                                    <select
                                        value={targetLanguage}
                                        onChange={(e) => setTargetLanguage(e.target.value)}
                                        className="bg-surface border border-border/60 rounded-lg px-2 py-1 text-text-1"
                                    >
                                        {LANGUAGES.map((l) => (
                                            <option key={l} value={l}>{l}</option>
                                        ))}
                                    </select>
                                )}
                            </div>
                        )}

                        <div className="flex-1 overflow-y-auto p-4 space-y-3 min-h-[240px]">
                            {messages.length === 0 && (
                                <div className="text-center py-8 space-y-2 text-text-2">
                                    <Sparkles className="w-6 h-6 mx-auto text-primary/70" />
                                    <p className="text-sm">
                                        {mode === 'chat'
                                            ? 'Ask Gossip AI anything or draft a quick message.'
                                            : `Paste text below to ${MODES.find((m) => m.id === mode)?.label.toLowerCase()} it.`}
                                    </p>
                                </div>
                            )}
                            {messages.map((m, idx) => {
                                const isUser = m.senderName.startsWith('You');
                                return (
                                    <div
                                        key={idx}
                                        className={`p-3 rounded-xl relative group ${
                                            isUser
                                                ? 'bg-primary text-white ml-8'
                                                : 'bg-surface border border-border/50 text-text-1 mr-8'
                                        }`}
                                    >
                                        <div className="flex items-center justify-between gap-2 mb-1">
                                            <span className="text-[10px] opacity-75 font-semibold">{m.senderName}</span>
                                            {!isUser && (
                                                <button
                                                    type="button"
                                                    onClick={() => handleCopy(m.text, idx)}
                                                    aria-label="Copy response"
                                                    className="p-1 rounded hover:bg-surface-elevated text-text-2 opacity-70 hover:opacity-100"
                                                >
                                                    {copiedIdx === idx ? <Check className="w-3.5 h-3.5 text-emerald-500" /> : <Copy className="w-3.5 h-3.5" />}
                                                </button>
                                            )}
                                        </div>
                                        {isUser ? <p className="text-sm whitespace-pre-wrap">{m.text}</p> : <SafeMarkdown text={m.text} />}
                                    </div>
                                );
                            })}
                            {sending && (
                                <div className="text-xs text-primary animate-pulse px-2">Thinking...</div>
                            )}
                            {error && (
                                <div className="text-xs text-red-500 bg-red-500/10 border border-red-500/20 rounded-lg p-2.5">
                                    {error}
                                </div>
                            )}
                        </div>

                        <form onSubmit={handleSend} className="p-3 border-t border-border/50 bg-surface flex gap-2">
                            <Input
                                value={prompt}
                                onChange={(e) => setPrompt(e.target.value)}
                                placeholder={mode === 'chat' ? 'Ask Gossip AI...' : 'Enter or paste text...'}
                                disabled={sending}
                            />
                            <Button type="submit" disabled={!prompt.trim() || sending} aria-label="Send">
                                <Send className="w-4 h-4" />
                            </Button>
                        </form>
                    </>
                )}
            </div>
        </div>
    );
}

import React, { useEffect, useState } from 'react';
import { FaTimes, FaRobot, FaPaperPlane, FaExclamationTriangle } from 'react-icons/fa';
import { Button } from './ui/Button';
import { Input } from './ui/Input';
import { AiUnconfiguredError, callAIAgent, getAiStatus } from '../services/AIAgentService';

export default function AiAssistantModal({ onClose }) {
    const [status, setStatus] = useState({ loading: true, configured: false, reason: '', model: '' });
    const [prompt, setPrompt] = useState('');
    const [sending, setSending] = useState(false);
    const [messages, setMessages] = useState([]);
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
        return () => {
            active = false;
        };
    }, []);

    const handleSend = async (e) => {
        e.preventDefault();
        const trimmed = prompt.trim();
        if (!trimmed || sending) return;

        const nextHistory = [...messages, { senderName: 'You', text: trimmed }];
        setMessages(nextHistory);
        setPrompt('');
        setError('');
        setSending(true);

        try {
            const reply = await callAIAgent(trimmed, messages);
            setMessages((prev) => [...prev, { senderName: 'Gemini AI', text: reply }]);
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
        <div className="fixed inset-0 z-[9999] flex items-center justify-center bg-black/50 backdrop-blur-sm p-4">
            <div className="w-full max-w-lg rounded-2xl bg-surface-elevated border border-border/50 shadow-2xl overflow-hidden flex flex-col max-h-[80vh]">
                <div className="px-5 py-4 border-b border-border/50 flex items-center justify-between bg-surface">
                    <div className="flex items-center gap-3">
                        <div className="w-9 h-9 rounded-2xl gossip-brand-gradient text-white flex items-center justify-center shadow-liquid">
                            <FaRobot />
                        </div>
                        <div>
                            <h3 className="font-semibold text-text-1 text-base">Gossip AI Assistant</h3>
                            <p className="text-xs text-text-2">
                                {status.loading
                                    ? 'Checking configuration...'
                                    : status.configured
                                      ? `Powered by Google Gemini (${status.model})`
                                      : 'Unconfigured'}
                            </p>
                        </div>
                    </div>
                    <Button variant="ghost" size="icon" onClick={onClose} aria-label="Close AI assistant">
                        <FaTimes />
                    </Button>
                </div>

                {status.loading ? (
                    <div className="p-8 text-center text-sm text-text-2">Checking backend AI availability...</div>
                ) : !status.configured ? (
                    <div className="p-6 text-center space-y-3">
                        <div className="w-12 h-12 mx-auto rounded-full bg-amber-500/15 text-amber-500 flex items-center justify-center">
                            <FaExclamationTriangle className="w-5 h-5" />
                        </div>
                        <h4 className="font-semibold text-text-1">Gemini AI is Not Configured</h4>
                        <p className="text-sm text-text-2 leading-relaxed">
                            {status.reason ||
                                'Set VITE_API_BASE_URL in the frontend and GEMINI_API_KEY on the Fastify backend to enable real AI responses.'}
                        </p>
                    </div>
                ) : (
                    <>
                        <div className="flex-1 overflow-y-auto p-4 space-y-3 min-h-[240px]">
                            {messages.length === 0 && (
                                <p className="text-sm text-text-2 text-center py-8">
                                    Ask Gemini AI anything or draft a quick message.
                                </p>
                            )}
                            {messages.map((m, idx) => (
                                <div
                                    key={idx}
                                    className={`p-3 rounded-xl text-sm whitespace-pre-wrap ${
                                        m.senderName === 'You'
                                            ? 'bg-primary text-white ml-8'
                                            : 'bg-surface border border-border/50 text-text-1 mr-8'
                                    }`}
                                >
                                    <div className="text-[10px] opacity-75 mb-1 font-semibold">{m.senderName}</div>
                                    {m.text}
                                </div>
                            ))}
                            {sending && (
                                <div className="text-xs text-primary animate-pulse px-2">Gemini is thinking...</div>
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
                                placeholder="Ask Gemini AI..."
                                disabled={sending}
                            />
                            <Button type="submit" disabled={!prompt.trim() || sending}>
                                <FaPaperPlane />
                            </Button>
                        </form>
                    </>
                )}
            </div>
        </div>
    );
}

import React from 'react';
import { RefreshCw, Home, AlertTriangle } from 'lucide-react';

class ErrorBoundary extends React.Component {
    constructor(props) {
        super(props);
        this.state = { hasError: false };
    }

    static getDerivedStateFromError(_error) {
        return { hasError: true };
    }

    componentDidCatch(error, errorInfo) {
        console.error('Uncaught error:', error, errorInfo);

        const msg = error?.message || '';
        const isChunkFailure =
            error?.name === 'ChunkLoadError' ||
            msg.includes('Loading chunk') ||
            msg.includes('Failed to fetch dynamically imported module') ||
            msg.includes('Importing a module script failed');

        if (isChunkFailure) {
            const lastReload = Number(sessionStorage.getItem('gossip_chunk_reload_at') || '0');
            if (Date.now() - lastReload > 10_000) {
                sessionStorage.setItem('gossip_chunk_reload_at', String(Date.now()));
                window.location.reload();
            }
        }
    }

    render() {
        if (this.state.hasError) {
            return (
                <div className="flex flex-col items-center justify-center min-h-screen w-screen bg-background text-text-1 p-6">
                    <div className="max-w-md w-full liquid-card p-8 text-center space-y-4">
                        <div className="w-14 h-14 mx-auto rounded-2xl bg-rose-500/12 text-rose-500 flex items-center justify-center">
                            <AlertTriangle className="w-7 h-7" />
                        </div>
                        <h2 className="text-xl font-bold text-text-1">Something went wrong</h2>
                        <p className="text-sm text-text-2 leading-relaxed">
                            Gossip encountered an unexpected error. Your messages and data remain safe.
                        </p>
                        <div className="flex items-center justify-center gap-3 pt-2">
                            <a
                                href="/"
                                className="inline-flex items-center gap-2 px-4 py-2.5 rounded-2xl border border-border/60 bg-surface-elevated text-text-1 text-sm font-semibold hover:brightness-95 transition-all"
                            >
                                <Home className="w-4 h-4" />
                                Home
                            </a>
                            <button
                                type="button"
                                onClick={() => window.location.reload()}
                                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-2xl gossip-brand-gradient text-white text-sm font-semibold shadow-liquid hover:brightness-110 transition-all"
                            >
                                <RefreshCw className="w-4 h-4" />
                                Reload App
                            </button>
                        </div>
                    </div>
                </div>
            );
        }

        return this.props.children;
    }
}

export default ErrorBoundary;

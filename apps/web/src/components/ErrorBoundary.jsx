import React from 'react';

class ErrorBoundary extends React.Component {
    constructor(props) {
        super(props);
        this.state = { hasError: false };
    }

    static getDerivedStateFromError(_error) {
        return { hasError: true };
    }

    componentDidCatch(error, errorInfo) {
        // You can also log the error to an error reporting service
        console.error("Uncaught error:", error, errorInfo);

        // AUTO-RECOVERY for lazy loading / stale Vite chunk failures after deploys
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
                console.warn('Stale asset chunk detected. Reloading latest deployment...');
                window.location.reload();
            }
        }
    }

    render() {
        if (this.state.hasError) {
            return (
                <div className="flex flex-col items-center justify-center h-screen w-screen bg-slate-900 text-white p-6 text-center">
                    <h2 className="text-2xl font-bold mb-4">Something went wrong.</h2>
                    <p className="text-slate-400 mb-6">The application encountered an unexpected error.</p>
                    <button
                        onClick={() => window.location.reload()}
                        className="bg-emerald-600 hover:bg-emerald-700 text-white font-bold py-2 px-6 rounded-full transition-colors"
                    >
                        Reload Application
                    </button>
                </div>
            );
        }

        return this.props.children;
    }
}

export default ErrorBoundary;

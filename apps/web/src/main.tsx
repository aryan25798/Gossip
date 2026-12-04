import React from 'react';
import ReactDOM from 'react-dom/client';
import { QueryClientProvider } from '@tanstack/react-query';
import App from './App.jsx';
import './index.css';
import 'leaflet/dist/leaflet.css';
import { queryClient } from './lib/queryClient';
import { AuthProvider } from './contexts/AuthContext';
import { CallProvider } from './contexts/CallContext';
import { PresenceProvider } from './contexts/PresenceContext';
import { ThemeProvider } from './contexts/ThemeContext';
import { ChatProvider } from './contexts/ChatContext';
import { VoiceCallProvider } from './contexts/VoiceCallContext';

window.addEventListener('vite:preloadError', () => {
  const lastReload = Number(sessionStorage.getItem('gossip_chunk_reload_at') || '0');
  if (Date.now() - lastReload > 10_000) {
    sessionStorage.setItem('gossip_chunk_reload_at', String(Date.now()));
    window.location.reload();
  }
});

const rootElement = document.getElementById('root');

if (rootElement) {
  ReactDOM.createRoot(rootElement).render(
    <React.StrictMode>
      <QueryClientProvider client={queryClient}>
        <AuthProvider>
          <ThemeProvider>
            <CallProvider>
              <VoiceCallProvider>
                <PresenceProvider>
                  <ChatProvider>
                    <App />
                  </ChatProvider>
                </PresenceProvider>
              </VoiceCallProvider>
            </CallProvider>
          </ThemeProvider>
        </AuthProvider>
      </QueryClientProvider>
    </React.StrictMode>,
  );
}

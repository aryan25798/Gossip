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

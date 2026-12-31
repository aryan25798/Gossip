import React, { Suspense, lazy } from 'react';
import { BrowserRouter as Router, Routes, Route, Navigate } from 'react-router-dom';
import { Toaster } from 'react-hot-toast';
import { useAuth } from './contexts/AuthContext';

import { FriendProvider } from './contexts/FriendContext';
import { FileUploadProvider } from './contexts/FileUploadContext';
import Login from './pages/Login';
import { NotificationProvider } from './contexts/NotificationContext';
import { StatusProvider } from './contexts/StatusContext';
import { CallProvider } from './contexts/CallContext';
import { VoiceCallProvider } from './contexts/VoiceCallContext';

// ... (imports)


const AdminDashboard = lazy(() => import('./pages/AdminDashboard'));
const MainLayout = lazy(() => import('./layouts/MainLayout'));
const Home = lazy(() => import('./pages/Home'));
const ChatPage = lazy(() => import('./pages/ChatPage'));
const ProfilePage = lazy(() => import('./pages/ProfilePage'));
const StatusPage = lazy(() => import('./pages/StatusPage'));
const CallsPage = lazy(() => import('./pages/CallsPage'));
const ContactsPage = lazy(() => import('./pages/ContactsPage'));
const SharePage = lazy(() => import('./pages/SharePage'));
const AiChatPage = lazy(() => import('./pages/AiChatPage'));

import Loading from './components/ui/Loading';

function PrivateRoute({ children }) {
  const { currentUser, loading } = useAuth();
  if (loading) return <Loading />;
  if (!currentUser) return <Navigate to="/login" replace />;
  return children;
}

function AdminRoute({ children }) {
  const { currentUser, loading } = useAuth();
  if (loading || (currentUser && currentUser.claimsSettled === false)) return <Loading />;
  if (!currentUser) return <Navigate to="/login" replace />;
  const isAdmin = currentUser.role === 'admin' || currentUser.role === 'superAdmin' || !!currentUser.isAdmin || !!currentUser.superAdmin;
  if (!isAdmin) {
    console.warn("[Security] Non-admin user attempted to access /admin. Redirecting to user app.");
    return <Navigate to="/" replace />;
  }
  return children;
}


import { useState, useEffect } from 'react';

const useOnlineStatus = () => {
  const [isOnline, setIsOnline] = useState(navigator.onLine);
  const [justReconnected, setJustReconnected] = useState(false);

  useEffect(() => {
    let timer;
    const handleOnline = () => {
      setIsOnline(true);
      setJustReconnected(true);
      clearTimeout(timer);
      timer = setTimeout(() => setJustReconnected(false), 3000);
    };
    const handleOffline = () => {
      clearTimeout(timer);
      setJustReconnected(false);
      setIsOnline(false);
    };

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);

    return () => {
      clearTimeout(timer);
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  return { isOnline, justReconnected };
};

const ConnectivityMonitor = ({ children }) => {
  const { isOnline, justReconnected } = useOnlineStatus();

  return (
    <div className="relative flex flex-col h-screen overflow-hidden">
      {!isOnline && (
        <div className="bg-destructive text-white text-xs py-1.5 px-4 text-center animate-in slide-in-from-top duration-300 z-[999]">
          You are offline. <span className="underline cursor-pointer" onClick={() => window.location.reload()}>Reconnect</span>
        </div>
      )}
      {isOnline && justReconnected && (
        <div className="bg-success text-white text-xs py-1.5 px-4 text-center animate-in slide-in-from-top duration-300 z-[999]">
          Back online.
        </div>
      )}
      <div className="flex-1 overflow-hidden">
        {children}
      </div>
    </div>
  );
};

import DeliveryStatusListener from './components/DeliveryStatusListener';
import LocationTracker from './components/LocationTracker';
import GlobalAnnouncements from './components/GlobalAnnouncements'; // Import New Component

import ErrorBoundary from './components/ErrorBoundary';
import PermissionErrorBoundary from './components/PermissionErrorBoundary';

const UserShell = React.memo(() => (
  <Routes>
    <Route element={<MainLayout />}>
      <Route index element={<Home />} />
      <Route path="c/:id" element={<ChatPage />} />
      {/* Fallback/Legacy Route */}
      <Route path="chat/:id" element={<ChatPage />} />
      <Route path="profile" element={<ProfilePage />} />
      <Route path="settings" element={<ProfilePage />} />
      <Route path="status" element={<StatusPage />} />
      <Route path="calls" element={<CallsPage />} />
      <Route path="contacts" element={<ContactsPage />} />
      <Route path="ai" element={<AiChatPage />} />
      <Route path="ai/:conversationId" element={<AiChatPage />} />
      <Route path="*" element={<Navigate to="/" replace />} />
    </Route>
  </Routes>
));

const App = () => {
  return (
    <ErrorBoundary>
      <PermissionErrorBoundary>
        <Toaster
          position="top-center"
          containerStyle={{ zIndex: 10000 }}
          toastOptions={{
            duration: 3200,
            className: 'text-sm font-medium rounded-2xl shadow-lg',
          }}
        />

        <NotificationProvider>
          <LocationTracker />
          <DeliveryStatusListener />
          <GlobalAnnouncements />
          <FriendProvider>
            <StatusProvider>
              <FileUploadProvider>
                <ConnectivityMonitor>
                  <Router>
                    <CallProvider>
                      <VoiceCallProvider>
                        <Suspense fallback={<Loading />}>
                          <Routes>
                            <Route path="/login" element={<Login />} />
                            <Route path="/share" element={<PrivateRoute><SharePage /></PrivateRoute>} />
                            
                            {/* Admin Surveillance & Moderation Portal (RBAC Protected) */}
                            <Route path="/admin" element={
                              <AdminRoute>
                                <AdminDashboard />
                              </AdminRoute>
                            } />
                            <Route path="/admin/*" element={
                              <AdminRoute>
                                <AdminDashboard />
                              </AdminRoute>
                            } />

                            {/* Standard Gossip Messaging Application */}
                            <Route path="/*" element={
                              <PrivateRoute>
                                <UserShell />
                              </PrivateRoute>
                            } />
                          </Routes>
                        </Suspense>
                      </VoiceCallProvider>
                    </CallProvider>
                  </Router>
                </ConnectivityMonitor>
              </FileUploadProvider>
            </StatusProvider>
          </FriendProvider>
        </NotificationProvider>
      </PermissionErrorBoundary>
    </ErrorBoundary>
  );
};

export default App;

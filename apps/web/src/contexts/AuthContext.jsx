import React, { createContext, useContext, useState, useEffect, useCallback, useMemo } from 'react';
import { supabase, isSupabaseConfigured } from '../supabase';
import { authService } from '../services/authService';

const AuthContext = createContext();

export function useAuth() {
    return useContext(AuthContext);
}

export function AuthProvider({ children }) {
    const [currentUser, setCurrentUser] = useState(null);
    const [loading, setLoading] = useState(true);
    const [connectionError, setConnectionError] = useState(null);

    const syncUserData = useCallback(async (authUser) => {
        if (!authUser) {
            setCurrentUser(null);
            setLoading(false);
            return null;
        }

        try {
            setConnectionError(null);
            // Fetch profile record from public.users
            let profile = await authService.getUserProfile(authUser.id);
            if (!profile) {
                const displayName = authUser.user_metadata?.displayName || authUser.user_metadata?.full_name || authUser.user_metadata?.name || authUser.email?.split('@')[0];
                const { data } = await supabase.from('users').upsert({
                    id: authUser.id,
                    email: authUser.email,
                    display_name: displayName,
                    searchable_name: displayName.toLowerCase(),
                    role: 'user',
                    last_seen_at: new Date().toISOString()
                }).select().maybeSingle();
                profile = data;
            }

            if (profile?.is_banned) {
                await supabase.auth.signOut();
                setCurrentUser(null);
                setConnectionError('Your account has been suspended by an administrator.');
                return null;
            }

            const isAdmin = profile?.role === 'admin' || profile?.role === 'superAdmin';
            const isSuperAdmin = profile?.role === 'superAdmin';

            const activePhoto = profile?.avatar_url || authUser.user_metadata?.avatar_url || authUser.user_metadata?.picture || null;

            const mergedUser = {
                uid: authUser.id,
                id: authUser.id,
                email: authUser.email,
                displayName: profile?.display_name || authUser.user_metadata?.displayName || authUser.email?.split('@')[0],
                photoURL: activePhoto,
                aboutStatus: profile?.about_status || 'Hey there! I am using Gossip.',
                role: profile?.role || 'user',
                isBanned: Boolean(profile?.is_banned),
                isAdmin,
                superAdmin: isSuperAdmin,
                claimsSettled: true
            };

            setCurrentUser(mergedUser);
            return mergedUser;
        } catch (err) {
            console.error('[AuthContext] Failed to sync user data:', err);
            setConnectionError(err?.message || 'Unable to reach Gossip backend.');
            return null;
        } finally {
            setLoading(false);
        }
    }, []);

    useEffect(() => {
        if (!isSupabaseConfigured) {
            setConnectionError('Supabase environment variables are not configured.');
            setLoading(false);
            return;
        }

        let isMounted = true;
        let settled = false;

        // Safety timeout so app never stays permanently stuck on Loading screen if Supabase DNS/network fails
        const timeoutId = setTimeout(() => {
            if (isMounted && !settled) {
                console.warn('[AuthContext] Session check timed out; backend may be unreachable or paused.');
                setConnectionError('Unable to reach authentication server. Your Supabase project may be paused or offline.');
                setLoading(false);
            }
        }, 6000);

        // Initial session check
        supabase.auth.getSession()
            .then(({ data: { session }, error }) => {
                settled = true;
                clearTimeout(timeoutId);
                if (!isMounted) return;
                if (error) {
                    console.error('[AuthContext] getSession error:', error);
                    setConnectionError(error.message || 'Authentication service unreachable.');
                }
                syncUserData(session?.user || null);
            })
            .catch((err) => {
                settled = true;
                clearTimeout(timeoutId);
                if (!isMounted) return;
                console.error('[AuthContext] getSession failed:', err);
                setConnectionError(err?.message || 'Authentication service unreachable.');
                setCurrentUser(null);
                setLoading(false);
            });

        // Supabase reactive auth state listener
        const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, session) => {
            if (!isMounted) return;
            settled = true;
            clearTimeout(timeoutId);
            syncUserData(session?.user || null);
        });

        return () => {
            isMounted = false;
            clearTimeout(timeoutId);
            subscription?.unsubscribe();
        };
    }, [syncUserData]);

    const loginWithEmail = useCallback(async (email, password) => {
        setLoading(true);
        try {
            const user = await authService.loginWithEmail(email, password);
            const synced = await syncUserData(user);
            return synced || user;
        } finally {
            setLoading(false);
        }
    }, [syncUserData]);

    const signupWithEmail = useCallback(async (email, password, displayName) => {
        setLoading(true);
        try {
            const user = await authService.signupWithEmail(email, password, displayName);
            const synced = await syncUserData(user);
            return synced || user;
        } finally {
            setLoading(false);
        }
    }, [syncUserData]);

    const loginWithGoogle = useCallback(async () => {
        return authService.loginWithGoogle();
    }, []);

    const logout = useCallback(async () => {
        const userId = currentUser?.id || currentUser?.uid;
        if (userId) {
            await supabase.from('user_locations').update({ is_online: false }).eq('user_id', userId);
        }
        await authService.logout();
        setCurrentUser(null);
    }, [currentUser?.id, currentUser?.uid]);

    const updateProfileState = useCallback((partial) => {
        setCurrentUser(prev => {
            if (!prev) return prev;
            return {
                ...prev,
                ...partial,
                ...(partial.photoURL ? { photoURL: partial.photoURL } : {}),
                ...(partial.displayName ? { displayName: partial.displayName } : {}),
                ...(partial.aboutStatus ? { aboutStatus: partial.aboutStatus } : {})
            };
        });
    }, []);

    const refreshUserProfile = useCallback(async () => {
        const { data: { session } } = await supabase.auth.getSession();
        if (session?.user) {
            await syncUserData(session.user);
        }
    }, [syncUserData]);

    const value = useMemo(() => ({
        currentUser,
        loading,
        connectionError,
        loginWithEmail,
        signupWithEmail,
        loginWithGoogle,
        logout,
        updateProfileState,
        refreshUserProfile
    }), [currentUser, loading, connectionError, loginWithEmail, signupWithEmail, loginWithGoogle, logout, updateProfileState, refreshUserProfile]);

    return (
        <AuthContext.Provider value={value}>
            {children}
        </AuthContext.Provider>
    );
}

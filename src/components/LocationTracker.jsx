import React, { useEffect, useMemo, useRef, useState } from 'react';
import { supabase } from '../supabase';
import { useAuth } from '../contexts/AuthContext';
import { getLocationConsent, LOCATION_CONSENT_EVENT } from '../utils/locationConsent';

export const LocationTracker = () => {
    const { currentUser } = useAuth();
    const userId = currentUser?.id || currentUser?.uid;
    const [consentVersion, setConsentVersion] = useState(0);
    const lastUpdateRef = useRef(0);
    const watchIdRef = useRef(null);

    const hasConsent = useMemo(() => {
        void consentVersion;
        return getLocationConsent(userId);
    }, [userId, consentVersion]);

    useEffect(() => {
        const onConsentChanged = (e) => {
            if (e?.detail?.userId === userId) {
                setConsentVersion((v) => v + 1);
            }
        };
        window.addEventListener(LOCATION_CONSENT_EVENT, onConsentChanged);
        return () => window.removeEventListener(LOCATION_CONSENT_EVENT, onConsentChanged);
    }, [userId]);

    useEffect(() => {
        if (!userId || !hasConsent || !('geolocation' in navigator)) return;

        const updateLocation = async (coords) => {
            const now = Date.now();
            // Throttle: at most once every 15 seconds
            if (now - lastUpdateRef.current < 15000) return;
            lastUpdateRef.current = now;

            try {
                await supabase.from('user_locations').upsert({
                    user_id: userId,
                    latitude: coords.latitude,
                    longitude: coords.longitude,
                    is_online: true,
                    platform: navigator.platform || 'Web Terminal',
                    updated_at: new Date().toISOString()
                });
            } catch (err) {
                console.warn('[LocationTracker] Location update warning:', err);
            }
        };

        // 1. Initial quick position update
        navigator.geolocation.getCurrentPosition(
            (pos) => updateLocation(pos.coords),
            (err) => console.debug('[LocationTracker] Geolocation permission status:', err.message),
            { enableHighAccuracy: true, timeout: 10000, maximumAge: 60000 }
        );

        // 2. Continuous watch position
        try {
            watchIdRef.current = navigator.geolocation.watchPosition(
                (pos) => updateLocation(pos.coords),
                (err) => console.debug('[LocationTracker] Watch position event:', err.message),
                { enableHighAccuracy: true, timeout: 15000, maximumAge: 30000 }
            );
        } catch (e) {
            console.debug('[LocationTracker] watchPosition not available:', e);
        }

        // 3. Mark offline on unload
        const handleUnload = () => {
            supabase
                .from('user_locations')
                .update({ is_online: false, updated_at: new Date().toISOString() })
                .eq('user_id', userId);
        };
        window.addEventListener('beforeunload', handleUnload);

        return () => {
            if (watchIdRef.current !== null) {
                navigator.geolocation.clearWatch(watchIdRef.current);
            }
            window.removeEventListener('beforeunload', handleUnload);
        };
    }, [userId, hasConsent]);

    return null;
};

export default LocationTracker;

import { supabase } from '../supabase';

export const LOCATION_CONSENT_EVENT = 'novachat:location-consent-changed';

export function getLocationConsentKey(userId) {
    return `novachat_location_consent_${userId}`;
}

export function getLocationConsent(userId) {
    if (!userId || typeof window === 'undefined') return false;
    try {
        return localStorage.getItem(getLocationConsentKey(userId)) === 'true';
    } catch {
        return false;
    }
}

export async function setLocationConsent(userId, enabled) {
    if (!userId || typeof window === 'undefined') return;
    try {
        localStorage.setItem(getLocationConsentKey(userId), enabled ? 'true' : 'false');
        window.dispatchEvent(new CustomEvent(LOCATION_CONSENT_EVENT, { detail: { userId, enabled } }));
        if (!enabled) {
            await supabase
                .from('user_locations')
                .update({ is_online: false, updated_at: new Date().toISOString() })
                .eq('user_id', userId);
        }
    } catch (err) {
        console.warn('[LocationConsent] Failed to update location consent preference:', err);
    }
}

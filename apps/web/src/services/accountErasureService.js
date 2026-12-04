import { supabase } from '../supabase';
import { apiRequest, isApiConfigured } from '../lib/apiClient';

async function purgeUserStorage(targetUserId) {
    const bucket = supabase.storage.from('novachat-media');
    const pathsToDelete = new Set();

    try {
        const { data: avatarFiles } = await bucket.list('avatars', { search: targetUserId });
        if (avatarFiles?.length) {
            avatarFiles.forEach(f => pathsToDelete.add(`avatars/${f.name}`));
        }
    } catch (err) {
        console.warn(`[AccountErasure] Avatar storage listing failed for ${targetUserId}:`, err);
    }

    try {
        const { data: statusFiles } = await bucket.list(`status/${targetUserId}`);
        if (statusFiles?.length) {
            statusFiles.forEach(f => pathsToDelete.add(`status/${targetUserId}/${f.name}`));
        }
    } catch (err) {
        console.warn(`[AccountErasure] Status storage listing failed for ${targetUserId}:`, err);
    }

    try {
        const { data: mediaMsgs } = await supabase
            .from('messages')
            .select('media_url')
            .eq('sender_id', targetUserId)
            .not('media_url', 'is', null)
            .limit(500);

        if (mediaMsgs?.length) {
            const marker = '/storage/v1/object/public/novachat-media/';
            for (const row of mediaMsgs) {
                const idx = row.media_url?.indexOf(marker);
                if (idx !== -1 && idx !== undefined) {
                    pathsToDelete.add(row.media_url.slice(idx + marker.length));
                }
            }
        }
    } catch (err) {
        console.warn(`[AccountErasure] Chat media discovery failed for ${targetUserId}:`, err);
    }

    if (pathsToDelete.size > 0) {
        try {
            await bucket.remove(Array.from(pathsToDelete));
        } catch (err) {
            console.warn(`[AccountErasure] Storage object deletion warning for ${targetUserId}:`, err);
        }
    }
}

async function resolveAdminActor(executingAdmin) {
    const adminId = executingAdmin?.id || executingAdmin?.uid || null;
    const adminEmail = executingAdmin?.email || null;
    if (adminId && adminEmail) {
        return { adminId, adminEmail };
    }
    const { data: { user } } = await supabase.auth.getUser();
    if (!user?.id) {
        throw new Error('Authenticated administrator session required for account erasure.');
    }
    return { adminId: user.id, adminEmail: user.email || '' };
}

export const accountErasureService = {
    /**
     * Complete account erasure for a single user
     * 1. Remove owned files via Supabase Storage API (avatars, statuses, chat media)
     * 2. Atomic deletion across auth.users and public.* tables via PostgreSQL RPC
     * 3. Record audit log
     */
    eraseAccount: async (targetUserId, executingAdmin = null) => {
        if (!targetUserId) throw new Error('Target user ID is required');

        if (isApiConfigured) {
            await purgeUserStorage(targetUserId);
            const res = await apiRequest(`/admin/users/${targetUserId}`, { method: 'DELETE' });
            return res?.result ?? res;
        }

        const { adminId, adminEmail } = await resolveAdminActor(executingAdmin);

        // Safety: Prevent admin from nuking themselves
        if (adminId === targetUserId) {
            throw new Error('Self-destruction blocked: Cannot permanently erase your own administrator account.');
        }

        // 1. Delete user files from Supabase Storage using Storage API
        await purgeUserStorage(targetUserId);

        // 2. Execute atomic database erasure RPC
        const { data, error } = await supabase.rpc('erase_user_account', {
            target_user_id: targetUserId,
            executing_admin_id: adminId,
            admin_email: adminEmail
        });

        if (error) {
            console.error('[AccountErasure] Single erasure failed:', error);
            throw new Error(error.message || 'Account erasure failed');
        }

        return data;
    },

    /**
     * Bulk account erasure for multiple users in controlled batch
     */
    bulkEraseAccounts: async (targetUserIds = [], executingAdmin = null) => {
        if (!targetUserIds || targetUserIds.length === 0) {
            return { success: true, total_requested: 0, success_count: 0, fail_count: 0 };
        }

        const { adminId, adminEmail } = await resolveAdminActor(executingAdmin);

        // Filter out executing admin if inadvertently included
        const filteredIds = targetUserIds.filter(id => id !== adminId);

        // 1. Clean up storage files
        for (const uid of filteredIds) {
            await purgeUserStorage(uid);
        }

        // 2. Execute bulk database RPC
        const { data, error } = await supabase.rpc('bulk_erase_user_accounts', {
            target_user_ids: filteredIds,
            executing_admin_id: adminId,
            admin_email: adminEmail
        });

        if (error) {
            console.error('[AccountErasure] Bulk erasure failed:', error);
            throw new Error(error.message || 'Bulk account erasure failed');
        }

        return data;
    }
};

export default accountErasureService;

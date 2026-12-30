import { supabase } from '../supabase';
import { apiRequest, isApiConfigured } from '../lib/apiClient';

async function purgeUserStorageFallback(targetUserId) {
    const bucket = supabase.storage.from('novachat-media');
    const pathsToDelete = new Set();

    try {
        const { data: avatarFiles } = await bucket.list('avatars', { search: targetUserId });
        if (avatarFiles?.length) {
            avatarFiles.forEach((f) => pathsToDelete.add(`avatars/${f.name}`));
        }
    } catch (err) {
        console.warn(`[AccountErasure] Avatar storage listing failed for ${targetUserId}:`, err);
    }

    try {
        const { data: statusFiles } = await bucket.list(`status/${targetUserId}`);
        if (statusFiles?.length) {
            statusFiles.forEach((f) => pathsToDelete.add(`status/${targetUserId}/${f.name}`));
        }
    } catch (err) {
        console.warn(`[AccountErasure] Status storage listing failed for ${targetUserId}:`, err);
    }

    if (pathsToDelete.size > 0) {
        try {
            await bucket.remove(Array.from(pathsToDelete));
        } catch (err) {
            console.warn(`[AccountErasure] Storage removal warning for ${targetUserId}:`, err);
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
    eraseAccount: async (targetUserId, executingAdmin = null, reason = '') => {
        if (!targetUserId) throw new Error('Target user ID is required');

        if (isApiConfigured) {
            const res = await apiRequest(`/admin/users/${targetUserId}`, {
                method: 'DELETE',
                body: reason ? { reason } : {},
            });
            return res?.result ?? res;
        }

        const { adminId, adminEmail } = await resolveAdminActor(executingAdmin);
        if (adminId === targetUserId) {
            throw new Error('Self-destruction blocked: Cannot permanently erase your own administrator account.');
        }

        await purgeUserStorageFallback(targetUserId);
        const { data, error } = await supabase.rpc('erase_user_account', {
            target_user_id: targetUserId,
            executing_admin_id: adminId,
            admin_email: adminEmail,
        });
        if (error) throw new Error(error.message || 'Account erasure failed');
        return data;
    },

    bulkEraseAccounts: async (targetUserIds = [], executingAdmin = null, reason = '') => {
        if (!targetUserIds || targetUserIds.length === 0) {
            return { success: true, total_requested: 0, success_count: 0, fail_count: 0 };
        }

        if (isApiConfigured) {
            const res = await apiRequest('/admin/users/bulk-erase', {
                method: 'POST',
                body: { ids: targetUserIds, ...(reason ? { reason } : {}) },
            });
            return res?.result ?? res;
        }

        const { adminId, adminEmail } = await resolveAdminActor(executingAdmin);
        const filteredIds = targetUserIds.filter((id) => id !== adminId);
        for (const uid of filteredIds) {
            await purgeUserStorageFallback(uid);
        }

        const { data, error } = await supabase.rpc('bulk_erase_user_accounts', {
            target_user_ids: filteredIds,
            executing_admin_id: adminId,
            admin_email: adminEmail,
        });
        if (error) throw new Error(error.message || 'Bulk account erasure failed');
        return data;
    },
};

export default accountErasureService;

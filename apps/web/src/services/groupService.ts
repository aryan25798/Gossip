import { supabase } from '../supabase';
import { apiRequest, isApiConfigured } from '../lib/apiClient';

async function assertGroupAdminFallback(chatId: string, adminId: string): Promise<void> {
    if (!chatId || !adminId) throw new Error('Chat ID and admin ID are required.');
    const { data, error } = await supabase
        .from('conversation_participants')
        .select('role')
        .match({ conversation_id: chatId, user_id: adminId })
        .maybeSingle();

    if (error || !data || (data.role !== 'admin' && data.role !== 'owner')) {
        throw new Error('Only group admins or owners can manage participants.');
    }
}

export const exitGroup = async (chatId: string, userId: string): Promise<void> => {
    if (isApiConfigured) {
        await apiRequest(`/chats/${chatId}/leave`, { method: 'POST' });
        return;
    }

    const { error } = await supabase
        .from('conversation_participants')
        .delete()
        .match({ conversation_id: chatId, user_id: userId });
    if (error) {
        console.error('[groupService] Failed to exit group:', error);
        throw error;
    }
};

export const addGroupParticipants = async (chatId: string, adminId: string, memberIds: string[]): Promise<void> => {
    if (!memberIds.length) return;
    if (isApiConfigured) {
        await apiRequest(`/chats/${chatId}/members`, {
            method: 'POST',
            body: { memberIds },
        });
        return;
    }

    await assertGroupAdminFallback(chatId, adminId);
    const rows = Array.from(new Set(memberIds)).map((uid) => ({
        conversation_id: chatId,
        user_id: uid,
        role: 'member',
    }));
    const { error } = await supabase
        .from('conversation_participants')
        .upsert(rows, { onConflict: 'conversation_id,user_id', ignoreDuplicates: true });
    if (error) throw error;
};

export const removeGroupParticipant = async (chatId: string, adminId: string, targetId: string): Promise<void> => {
    if (isApiConfigured) {
        await apiRequest(`/chats/${chatId}/members/${targetId}`, { method: 'DELETE' });
        return;
    }

    await assertGroupAdminFallback(chatId, adminId);
    const { error } = await supabase
        .from('conversation_participants')
        .delete()
        .match({ conversation_id: chatId, user_id: targetId });
    if (error) {
        console.error('[groupService] Failed to remove participant:', error);
        throw error;
    }
};

export const promoteToAdmin = async (chatId: string, adminId: string, targetId: string): Promise<void> => {
    if (isApiConfigured) {
        await apiRequest(`/chats/${chatId}/members/${targetId}/role`, {
            method: 'PATCH',
            body: { role: 'admin' },
        });
        return;
    }

    await assertGroupAdminFallback(chatId, adminId);
    const { error } = await supabase
        .from('conversation_participants')
        .update({ role: 'admin' })
        .match({ conversation_id: chatId, user_id: targetId });
    if (error) {
        console.error('[groupService] Failed to promote to admin:', error);
        throw error;
    }
};

export const dismissAdmin = async (chatId: string, adminId: string, targetId: string): Promise<void> => {
    if (isApiConfigured) {
        await apiRequest(`/chats/${chatId}/members/${targetId}/role`, {
            method: 'PATCH',
            body: { role: 'member' },
        });
        return;
    }

    await assertGroupAdminFallback(chatId, adminId);
    const { error } = await supabase
        .from('conversation_participants')
        .update({ role: 'member' })
        .match({ conversation_id: chatId, user_id: targetId });
    if (error) {
        console.error('[groupService] Failed to dismiss admin:', error);
        throw error;
    }
};

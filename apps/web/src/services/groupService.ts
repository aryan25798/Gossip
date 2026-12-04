import { supabase } from '../supabase';

async function assertGroupAdmin(chatId: string, adminId: string): Promise<void> {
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
    const { error } = await supabase
        .from('conversation_participants')
        .delete()
        .match({ conversation_id: chatId, user_id: userId });
    if (error) {
        console.error('[groupService] Failed to exit group:', error);
        throw error;
    }
};

export const removeGroupParticipant = async (chatId: string, adminId: string, targetId: string): Promise<void> => {
    await assertGroupAdmin(chatId, adminId);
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
    await assertGroupAdmin(chatId, adminId);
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
    await assertGroupAdmin(chatId, adminId);
    const { error } = await supabase
        .from('conversation_participants')
        .update({ role: 'member' })
        .match({ conversation_id: chatId, user_id: targetId });
    if (error) {
        console.error('[groupService] Failed to dismiss admin:', error);
        throw error;
    }
};

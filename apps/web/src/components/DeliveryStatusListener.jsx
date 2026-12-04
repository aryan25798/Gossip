import React, { useEffect, useRef } from 'react';
import { supabase } from '../supabase';
import { useAuth } from '../contexts/AuthContext';
import { chatService } from '../services/chatService';

export default function DeliveryStatusListener() {
    const { currentUser } = useAuth();
    const userId = currentUser?.uid || currentUser?.id;
    const convIdsRef = useRef(new Set());

    useEffect(() => {
        if (!userId) return;

        let isCancelled = false;
        let channel = null;

        const reconcileDelivered = async () => {
            if (isCancelled) return;
            try {
                const { data: parts } = await supabase
                    .from('conversation_participants')
                    .select('conversation_id')
                    .eq('user_id', userId);

                const convIds = (parts || []).map((p) => p.conversation_id);
                convIdsRef.current = new Set(convIds);

                if (convIds.length === 0) return;

                await supabase
                    .from('messages')
                    .update({
                        status: 'delivered',
                        delivered_at: new Date().toISOString(),
                    })
                    .in('conversation_id', convIds)
                    .neq('sender_id', userId)
                    .eq('status', 'sent');
            } catch (err) {
                console.debug('[DeliveryStatusListener] reconcileDelivered warning:', err);
            }
        };

        const handleOnline = () => {
            reconcileDelivered();
        };

        if (typeof window !== 'undefined') {
            window.addEventListener('online', handleOnline);
        }

        reconcileDelivered();

        channel = supabase
            .channel(`user_delivery_${userId}`)
            .on(
                'postgres_changes',
                {
                    event: 'INSERT',
                    schema: 'public',
                    table: 'conversation_participants',
                    filter: `user_id=eq.${userId}`,
                },
                (payload) => {
                    const convId = payload.new?.conversation_id;
                    if (convId) {
                        convIdsRef.current.add(convId);
                        chatService.markMessagesAsDelivered(convId, userId);
                    }
                }
            )
            .on(
                'postgres_changes',
                {
                    event: 'INSERT',
                    schema: 'public',
                    table: 'messages',
                },
                async (payload) => {
                    const newMsg = payload.new;
                    if (
                        newMsg &&
                        newMsg.sender_id !== userId &&
                        convIdsRef.current.has(newMsg.conversation_id) &&
                        newMsg.status === 'sent'
                    ) {
                        await chatService.markMessagesAsDelivered(newMsg.conversation_id, userId);
                    }
                }
            )
            .subscribe((status) => {
                if (status === 'SUBSCRIBED') {
                    reconcileDelivered();
                }
            });

        return () => {
            isCancelled = true;
            if (typeof window !== 'undefined') {
                window.removeEventListener('online', handleOnline);
            }
            if (channel) supabase.removeChannel(channel);
        };
    }, [userId]);

    return null;
}

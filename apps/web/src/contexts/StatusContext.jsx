import React, { createContext, useContext, useState, useEffect, useCallback, useMemo } from 'react';
import { useAuth } from './AuthContext';
import { supabase } from '../supabase';
import {
    fetchStatusFeed,
    postStatus,
    deleteStatus as deleteStatusApi,
    markStatusAsViewed,
} from '../services/statusService';

const StatusContext = createContext();

export function useStatus() {
    return useContext(StatusContext);
}

export function StatusProvider({ children }) {
    const { currentUser } = useAuth();
    const userId = currentUser?.uid || currentUser?.id;

    const [statuses, setStatuses] = useState([]);
    const [myStatus, setMyStatus] = useState(null);
    const [viewedIds, setViewedIds] = useState(() => new Set());
    const [loading, setLoading] = useState(false);

    const refreshStatuses = useCallback(async () => {
        if (!userId) {
            setStatuses([]);
            setMyStatus(null);
            setViewedIds(new Set());
            return;
        }
        try {
            setLoading(true);
            const feed = await fetchStatusFeed(currentUser);
            setMyStatus(feed.myStatus);
            setStatuses(feed.friendGroups);
            setViewedIds(feed.viewedIds);
        } catch (err) {
            console.error('[StatusContext] Failed refreshing statuses:', err);
        } finally {
            setLoading(false);
        }
    }, [userId, currentUser]);

    useEffect(() => {
        refreshStatuses();
        if (!userId) return undefined;

        const channel = supabase
            .channel(`status_feed_${userId}`)
            .on(
                'postgres_changes',
                { event: '*', schema: 'public', table: 'user_statuses' },
                () => {
                    refreshStatuses();
                }
            )
            .subscribe();

        return () => {
            supabase.removeChannel(channel);
        };
    }, [userId, refreshStatuses]);

    const markViewed = useCallback(async (statusId) => {
        if (!statusId) return;
        setViewedIds((prev) => {
            if (prev.has(statusId)) return prev;
            const next = new Set(prev);
            next.add(statusId);
            return next;
        });
        await markStatusAsViewed(statusId);
    }, []);

    const uploadStatus = useCallback(
        async (type, content, caption = '', background = '') => {
            if (!currentUser) return null;
            const created = await postStatus(currentUser, type, content, caption, background);
            await refreshStatuses();
            return created;
        },
        [currentUser, refreshStatuses]
    );

    const deleteStatus = useCallback(
        async (statusId) => {
            await deleteStatusApi(statusId, userId);
            await refreshStatuses();
        },
        [userId, refreshStatuses]
    );

    const value = useMemo(
        () => ({
            statuses,
            myStatus,
            viewedIds,
            loading,
            refreshStatuses,
            markViewed,
            uploadStatus,
            deleteStatus,
        }),
        [statuses, myStatus, viewedIds, loading, refreshStatuses, markViewed, uploadStatus, deleteStatus]
    );

    return <StatusContext.Provider value={value}>{children}</StatusContext.Provider>;
}

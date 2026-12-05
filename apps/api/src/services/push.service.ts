import { setVapidDetails, sendNotification } from 'web-push';
import type { AppConfig } from '../config/env.js';
import type { NotificationsRepository } from '../repositories/notifications.repo.js';

export interface NotifyUsersInput {
    recipientIds: string[];
    actorId?: string | null;
    title: string;
    body: string;
    type: string;
    data?: Record<string, unknown>;
}

export type SendWebPushFn = (
    subscription: { endpoint: string; keys: { p256dh: string; auth: string } },
    payload: string
) => Promise<unknown>;

export function createPushService(deps: {
    config: AppConfig;
    notificationsRepo: NotificationsRepository;
    sendWebPush?: SendWebPushFn;
}) {
    if (deps.config.vapidConfigured) {
        try {
            setVapidDetails(
                deps.config.vapidSubject,
                deps.config.vapidPublicKey,
                deps.config.vapidPrivateKey
            );
        } catch (err) {
            console.warn('[PushService] Invalid VAPID configuration:', err instanceof Error ? err.message : err);
        }
    }

    const sendFn: SendWebPushFn =
        deps.sendWebPush ??
        ((sub, payload) => sendNotification(sub, payload, { TTL: 86_400 }));

    return {
        isVapidConfigured(): boolean {
            return deps.config.vapidConfigured;
        },

        getPublicKey(): string | null {
            return deps.config.vapidConfigured ? deps.config.vapidPublicKey : null;
        },

        async notifyUsers(input: NotifyUsersInput): Promise<{
            notifiedUserIds: string[];
            persistedCount: number;
            pushSentCount: number;
            removedExpiredCount: number;
        }> {
            const uniqueTargets = Array.from(
                new Set(
                    input.recipientIds.filter((uid) => Boolean(uid) && uid !== input.actorId)
                )
            );

            if (uniqueTargets.length === 0) {
                return { notifiedUserIds: [], persistedCount: 0, pushSentCount: 0, removedExpiredCount: 0 };
            }

            const allowedTargets: string[] = [];
            for (const targetId of uniqueTargets) {
                if (input.actorId) {
                    const blocked = await deps.notificationsRepo.isBlockedRelationship(targetId, input.actorId);
                    if (blocked) continue;
                }
                allowedTargets.push(targetId);
            }

            if (allowedTargets.length === 0) {
                return { notifiedUserIds: [], persistedCount: 0, pushSentCount: 0, removedExpiredCount: 0 };
            }

            let persistedCount = 0;
            const pushedTargets: string[] = [];

            for (const targetId of allowedTargets) {
                const res = await deps.notificationsRepo.createNotification({
                    userId: targetId,
                    title: input.title,
                    body: input.body,
                    type: input.type,
                    data: input.data,
                });
                if (res.created) {
                    persistedCount += 1;
                    pushedTargets.push(targetId);
                }
            }

            let pushSentCount = 0;
            let removedExpiredCount = 0;

            if (deps.config.vapidConfigured && pushedTargets.length > 0) {
                const subscriptions = await deps.notificationsRepo.listPushSubscriptionsForUsers(pushedTargets);
                const payload = JSON.stringify({
                    title: input.title,
                    body: input.body,
                    type: input.type,
                    tag: typeof input.data?.dedupeKey === 'string' ? input.data.dedupeKey : `gossip-${input.type}`,
                    data: input.data || {},
                });

                await Promise.all(
                    subscriptions.map(async (sub) => {
                        try {
                            await sendFn(
                                {
                                    endpoint: String(sub.endpoint),
                                    keys: {
                                        p256dh: String(sub.p256dh_key),
                                        auth: String(sub.auth_key),
                                    },
                                },
                                payload
                            );
                            pushSentCount += 1;
                        } catch (err: unknown) {
                            const statusCode =
                                typeof err === 'object' && err !== null && 'statusCode' in err
                                    ? Number((err as { statusCode?: number }).statusCode)
                                    : 0;
                            if (statusCode === 404 || statusCode === 410) {
                                await deps.notificationsRepo.deletePushSubscriptionById(String(sub.id));
                                removedExpiredCount += 1;
                            }
                        }
                    })
                );
            }

            return {
                notifiedUserIds: pushedTargets,
                persistedCount,
                pushSentCount,
                removedExpiredCount,
            };
        },
    };
}

export type PushService = ReturnType<typeof createPushService>;

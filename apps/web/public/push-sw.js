self.addEventListener('push', (event) => {
    let payload = {};
    try {
        payload = event.data ? event.data.json() : {};
    } catch {
        payload = { title: 'Gossip', body: event.data ? event.data.text() : 'New notification' };
    }

    const title = payload.title || 'Gossip';
    const body = payload.body || 'You have a new update';
    const tag = payload.tag || payload.data?.dedupeKey || `gossip-${payload.type || 'general'}`;
    const url = payload.data?.url || '/';

    event.waitUntil(
        self.registration.showNotification(title, {
            body,
            icon: '/nova-icon.png',
            badge: '/nova-icon.png',
            tag,
            renotify: true,
            data: {
                ...(payload.data || {}),
                url,
                type: payload.type || 'general',
            },
        })
    );
});

self.addEventListener('notificationclick', (event) => {
    event.notification.close();
    const rawUrl = event.notification?.data?.url || '/';
    const targetUrl = new URL(rawUrl, self.location.origin).href;

    event.waitUntil(
        self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((windowClients) => {
            for (const client of windowClients) {
                if (client.url.startsWith(self.location.origin) && 'focus' in client) {
                    return client.focus().then(() => {
                        if ('navigate' in client && client.url !== targetUrl) {
                            return client.navigate(targetUrl);
                        }
                        return client;
                    });
                }
            }
            if (self.clients.openWindow) {
                return self.clients.openWindow(targetUrl);
            }
            return undefined;
        })
    );
});

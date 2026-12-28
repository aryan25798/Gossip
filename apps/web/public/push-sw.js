self.addEventListener('push', (event) => {
    let payload = {};
    try {
        payload = event.data ? event.data.json() : {};
    } catch {
        payload = { title: 'Gossip', body: event.data ? event.data.text() : 'New notification' };
    }

    const type = payload.type || payload.data?.type || 'general';
    const isIncomingCall = type === 'incoming_call';
    const title = payload.title || 'Gossip';
    const body = payload.body || 'You have a new update';
    const tag = payload.tag || payload.data?.dedupeKey || `gossip-${type}`;
    const callId = payload.data?.callId || null;
    const url = payload.data?.url || (isIncomingCall && callId ? `/?incomingCall=${encodeURIComponent(callId)}` : '/');

    const options = {
        body,
        icon: '/nova-icon.png',
        badge: '/nova-icon.png',
        tag,
        renotify: true,
        requireInteraction: isIncomingCall,
        vibrate: isIncomingCall ? [500, 200, 500, 200, 500] : [180, 80, 180],
        actions: isIncomingCall
            ? [
                  { action: 'accept', title: 'Accept' },
                  { action: 'reject', title: 'Decline' },
              ]
            : undefined,
        data: {
            ...(payload.data || {}),
            url,
            callId,
            type,
        },
    };

    event.waitUntil(self.registration.showNotification(title, options));
});

self.addEventListener('notificationclick', (event) => {
    event.notification.close();
    const data = event.notification?.data || {};
    let rawUrl = data.url || '/';

    if (data.type === 'incoming_call' && data.callId) {
        const action = event.action === 'accept' || event.action === 'reject' ? `&action=${event.action}` : '';
        rawUrl = `/?incomingCall=${encodeURIComponent(data.callId)}${action}`;
    }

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

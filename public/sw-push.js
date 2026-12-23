// Minimal Web Push Service Worker for KAMITSUBAKI Wiki Site.
// Intentionally does NOT intercept fetch requests to avoid any caching side effects.

self.addEventListener('push', (event) => {
  let payload = {
    title: '神椿观测站',
    body: '你有一条新的站内通知，点击查看详情。',
    url: '/zh/account/#notifications',
    tag: 'kamitsubaki-site-notification',
  };
  try {
    if (event.data) {
      const parsed = event.data.json();
      if (parsed && typeof parsed === 'object') {
        payload = { ...payload, ...parsed };
      }
    }
  } catch {
    const text = event.data ? event.data.text() : '';
    if (text) payload.body = text;
  }

  event.waitUntil(
    self.registration.showNotification(payload.title || '神椿观测站', {
      body: payload.body || '',
      tag: payload.tag || 'kamitsubaki-site-notification',
      icon: payload.icon || '/favicon.svg',
      badge: '/favicon.svg',
      requireInteraction: payload.priority === 'urgent',
      data: { url: payload.url || '/zh/account/#notifications' },
    }),
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const targetUrl = (event.notification.data && event.notification.data.url) || '/zh/account/#notifications';
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clients) => {
      for (const client of clients) {
        if ('focus' in client && client.url) {
          try {
            const cOrigin = new URL(client.url).origin;
            const tOrigin = new URL(targetUrl, self.location.origin).origin;
            if (cOrigin === tOrigin) {
              client.navigate(targetUrl).catch(() => {});
              return client.focus();
            }
          } catch {}
        }
      }
      return self.clients.openWindow(targetUrl);
    }),
  );
});

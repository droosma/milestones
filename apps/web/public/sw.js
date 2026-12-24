// The service worker of Milestones. It is there for notifications. It has no `fetch` handler and uses no cache, so every page and every
// API call goes to the network as without it, and a new version shows at once.

/* global self */

// A new worker takes over at once; there is no old state to wait for.
self.addEventListener('install', () => {
  self.skipWaiting();
});

/** Shows a notification of the server (`PushMessage` of the protocol), after it
 *  closed those whose request is over. */
async function show({ body, tag, endsAt }) {
  for (const shown of await self.registration.getNotifications()) {
    if (shown.data?.endsAt <= Date.now()) shown.close();
  }
  await self.registration.showNotification('Milestones', {
    body,
    tag,
    icon: '/icons/icon-192.png',
    data: { endsAt },
  });
}

self.addEventListener('push', (event) => {
  event.waitUntil(show(event.data.json()));
});

// A tap opens Milestones on My games, where every request shows.
async function open() {
  const [app] = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
  if (!app) {
    await self.clients.openWindow('/#/games');
    return;
  }
  app.postMessage({ type: 'open-requests' });
  await app.focus();
}

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  event.waitUntil(open());
});

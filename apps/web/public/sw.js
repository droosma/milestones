// The service worker of Milestones. It is there for notifications. It has no `fetch` handler and uses no cache, so every page and every
// API call goes to the network as without it, and a new version shows at once.

/* global self, URL */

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
  // A newer turn of the same game is heard again, but not at night: the clock
  // of the device decides, and no timezone is stored.
  const turn = tag.startsWith('turn:');
  const hour = new Date().getHours();
  await self.registration.showNotification('Milestones', {
    body,
    tag,
    ...(turn && { renotify: true, silent: hour >= 22 || hour < 8 }),
    icon: '/icons/icon-192.png',
    data: { endsAt },
  });
}

self.addEventListener('push', (event) => {
  event.waitUntil(show(event.data.json()));
});

// A tap opens Milestones on My games, where every request shows. Only a window
// with the app (path `/`) can go there: a static page such as the privacy page
// does not listen.
async function open() {
  const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
  const app = windows.find((client) => new URL(client.url).pathname === '/');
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

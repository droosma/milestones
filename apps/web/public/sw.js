// The service worker of Milestones. It is there for notifications, which come
// later. It has no `fetch` handler and uses no cache, so every page and every
// API call goes to the network as without it, and a new version shows at once.

/* global self */

// A new worker takes over at once; there is no old state to wait for.
self.addEventListener('install', () => {
  self.skipWaiting();
});

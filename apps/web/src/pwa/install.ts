// Installing Milestones on a phone (docs/web/install.md, "Install on a phone").

import { useSyncExternalStore } from 'react';

import { navigate } from '../router';

/** The event of Chromium browsers that offer to install the page. */
type InstallPrompt = Event & { prompt(): Promise<unknown> };

/** How this browser can install the app now: with a button, by hand on an
 *  iPhone or on Android, not as an app (Brave on Android), or not at all (also
 *  when it is installed). */
export type InstallWay = 'prompt' | 'brave' | 'iphone' | 'android' | 'none';

let offer: InstallPrompt | null = null;
/** The app was installed while this page was open. */
let added = false;
const listeners = new Set<() => void>();

function keep(next: InstallPrompt | null): void {
  offer = next;
  for (const listener of listeners) listener();
}

// The browser offers once, soon after the load and before Profile is open, so
// the offer is kept from the start. `preventDefault` leaves the asking to our
// button.
window.addEventListener('beforeinstallprompt', (event) => {
  event.preventDefault();
  keep(event as InstallPrompt);
});
window.addEventListener('appinstalled', () => {
  added = true;
  keep(null);
});

/** Whether the page runs as the installed app. */
export function installed(): boolean {
  return (
    // Safari on an iPhone says it with its own property.
    (navigator as { standalone?: boolean }).standalone === true ||
    window.matchMedia?.('(display-mode: standalone)').matches === true
  );
}

/** Safari and the other browsers on an iPhone have "Add to Home Screen" in
 *  their Share menu. The browser inside another app has not, and its user agent
 *  has no `Safari/`. */
export const iphoneBrowser = (): boolean =>
  /iPhone|iPod/.test(navigator.userAgent) && navigator.userAgent.includes('Safari/');

/** The browser inside another app has `; wv)` in its user agent and cannot
 *  install. */
const androidBrowser = (): boolean =>
  /Android/.test(navigator.userAgent) && !navigator.userAgent.includes('; wv)');

function installWay(): InstallWay {
  if (installed() || added) return 'none';
  // Also with an offer: Brave adds a shortcut, not an app (brave/brave-browser#56133).
  if (androidBrowser() && 'brave' in navigator) return 'brave';
  if (offer !== null) return 'prompt';
  if (iphoneBrowser()) return 'iphone';
  return androidBrowser() ? 'android' : 'none';
}

const offering = (): boolean => offer !== null;

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** Shows the install dialog of the browser. An offer works only once. */
function install(): void {
  const current = offer;
  if (current === null) return;
  keep(null);
  current.prompt().catch((error: unknown) => {
    console.warn('The install dialog did not open', error);
  });
}

export function useInstall(): { way: InstallWay; offered: boolean; install: () => void } {
  return {
    way: useSyncExternalStore(subscribe, installWay),
    // Apart from the way: in Brave the way stays when the offer goes.
    offered: useSyncExternalStore(subscribe, offering),
    install,
  };
}

/** Registers `public/sw.js`, in a production build only. */
export function registerServiceWorker(production: boolean): void {
  if (!production || !('serviceWorker' in navigator)) return;
  navigator.serviceWorker.register('/sw.js').catch((error: unknown) => {
    console.warn('The service worker did not register', error);
  });
  // A tap on a notification while the app is open (public/sw.js).
  navigator.serviceWorker.addEventListener?.('message', (event) => {
    if ((event.data as { type?: unknown } | null)?.type === 'open-requests') {
      navigate({ screen: 'games' });
    }
  });
  navigator.serviceWorker.startMessages?.();
}

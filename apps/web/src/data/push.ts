// Notifications on this device (Web Push): the subscription of the browser,
// kept in step with the server, and the state of the setting.

import { type MyGames, PushConfig } from '@milestones/protocol';
import { useCallback, useEffect, useState } from 'react';

import { installed, iphoneBrowser } from '../pwa/install';
import { apiUrl } from './api';

/** The player who turned notifications on in this browser. */
const PLAYER_KEY = 'milestones.push';
/** Set while a player has "Your turn" off in this browser; one per player. */
const noTurnsKey = (playerId: string): string => `milestones.push.noturns.${playerId}`;
/** Set once notifications were offered after a first friend. */
export const PUSH_OFFERED_KEY = 'milestones.push.offered';

/** `hidden`: nothing to offer. `iphone`: the app must be installed first.
 *  `blocked`: the browser refuses notifications of this site. */
export type PushState = 'hidden' | 'iphone' | 'blocked' | 'off' | 'on';

const supported = (): boolean =>
  'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;

/** Undefined where no service worker is registered, as in development. */
async function registration(): Promise<ServiceWorkerRegistration | undefined> {
  return supported() ? navigator.serviceWorker.getRegistration() : undefined;
}

async function subscription(): Promise<PushSubscription | null> {
  return (await (await registration())?.pushManager.getSubscription()) ?? null;
}

async function publicKey(): Promise<string | null> {
  const response = await fetch(apiUrl('/api/push'));
  return response.ok ? PushConfig.parse(await response.json()).publicKey : null;
}

const bytes = (base64url: string): Uint8Array<ArrayBuffer> =>
  Uint8Array.from(atob(base64url.replaceAll('-', '+').replaceAll('_', '/')), (char) =>
    char.charCodeAt(0),
  );

/** Whether the subscription was made for this key of the server. */
function madeFor(current: PushSubscription, key: string): boolean {
  const used = current.options.applicationServerKey;
  return used !== null && new Uint8Array(used).join() === bytes(key).join();
}

const wantsTurns = (playerId: string): boolean =>
  localStorage.getItem(noTurnsKey(playerId)) === null;

/** Stores the subscription on the server, with what the device wants. */
const put = (made: PushSubscription, playerId: string): Promise<void> =>
  call('PUT', { ...made.toJSON(), turns: wantsTurns(playerId) });

async function call(method: 'PUT' | 'DELETE', body: unknown): Promise<void> {
  const response = await fetch(apiUrl('/api/me/push'), {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  if (!response.ok) {
    throw new Error(`/api/me/push answered HTTP ${response.status}`);
  }
}

/** The state of the setting, and the key that turning on needs. Never asks
 *  the browser for permission. */
async function load(playerId: string): Promise<{ state: PushState; key: string }> {
  const iphone = !supported() && iphoneBrowser() && !installed();
  const none = { state: 'hidden' as PushState, key: '' };
  if (!iphone && !(await registration())) return none;
  const key = await publicKey();
  if (key === null) return none;
  if (iphone) return { state: 'iphone', key };
  if (Notification.permission === 'denied') return { state: 'blocked', key };
  const current = await subscription();
  const on =
    current !== null &&
    Notification.permission === 'granted' &&
    localStorage.getItem(PLAYER_KEY) === playerId &&
    madeFor(current, key);
  return { state: on ? 'on' : 'off', key };
}

/** Asks for permission, so call it from a tap only, and first of all: a
 *  browser allows the question only right after the tap. */
async function turnOn(key: string, playerId: string): Promise<PushState> {
  const permission = await Notification.requestPermission();
  if (permission !== 'granted') return permission === 'denied' ? 'blocked' : 'off';
  const worker = await registration();
  if (!worker) throw new Error('no service worker');
  const old = await worker.pushManager.getSubscription();
  if (old && !madeFor(old, key)) await old.unsubscribe();
  const made = await worker.pushManager.subscribe({
    userVisibleOnly: true,
    applicationServerKey: bytes(key),
  });
  await put(made, playerId);
  localStorage.setItem(PLAYER_KEY, playerId);
  return 'on';
}

/** Ends the subscription of this browser, without a word to the server: a sign
 *  out and a deleted account removed it there already. Never rejects. */
export async function dropSubscription(): Promise<void> {
  localStorage.removeItem(PLAYER_KEY);
  try {
    await (await subscription())?.unsubscribe();
  } catch (error) {
    console.warn('Could not end the notifications of this browser', error);
  }
}

async function turnOff(): Promise<PushState> {
  const current = await subscription();
  if (current) await call('DELETE', { endpoint: current.endpoint });
  await dropSubscription();
  return 'off';
}

/** Turns "Your turn" on or off for this device; the rest stays on. */
async function changeTurns(turns: boolean, playerId: string): Promise<PushState> {
  const current = await subscription();
  if (!current) return 'off';
  const keep = (on: boolean): void => {
    if (on) localStorage.removeItem(noTurnsKey(playerId));
    else localStorage.setItem(noTurnsKey(playerId), '1');
  };
  keep(turns);
  try {
    await put(current, playerId);
  } catch (error) {
    keep(!turns);
    throw error;
  }
  return 'on';
}

/** On each sign-in: tells the server of the subscription again, so that it
 *  belongs to the current session, and ends one of another player. */
export async function syncSubscription(playerId: string): Promise<void> {
  const owner = localStorage.getItem(PLAYER_KEY);
  if (owner === null) return;
  if (owner !== playerId) return dropSubscription();
  try {
    const current = await subscription();
    if (current && Notification.permission === 'granted') await put(current, playerId);
  } catch (error) {
    console.warn('Could not keep the notifications on', error);
  }
}

/** Closes the notification of the turn of a game that the player opens. */
export async function closeTurnNotification(gameId: string): Promise<void> {
  try {
    const worker = await registration();
    if (!worker) return;
    for (const shown of await worker.getNotifications()) {
      if (shown.tag === `turn:${gameId}` || shown.tag === `match:${gameId}`) shown.close();
    }
  } catch (error) {
    console.warn('Could not close the notification', error);
  }
}

/** Closes the notifications whose request or turn no longer waits for the player. */
export async function closeOverNotifications(games: MyGames): Promise<void> {
  try {
    const worker = await registration();
    if (!worker) return;
    const waiting = new Set([
      ...games.invites.map(({ gameId }) => `invite:${gameId}`),
      ...games.rematches.map(({ gameId }) => `rematch:${gameId}`),
      ...games.friendRequests.map(({ id }) => `friend:${id}`),
      ...games.open.filter(({ yourTurn }) => yourTurn).map(({ gameId }) => `turn:${gameId}`),
      // A found opponent stays news until the game is opened.
      ...games.open.map(({ gameId }) => `match:${gameId}`),
    ]);
    for (const shown of await worker.getNotifications()) {
      // News of a new friend waits for nothing, so it stays.
      if (!waiting.has(shown.tag) && !shown.tag.startsWith('friends:')) shown.close();
    }
  } catch (error) {
    console.warn('Could not close the notifications', error);
  }
}

/** Every `usePush` on the screen, so that a change made by one shows in all. */
const followers = new Set<(state: PushState) => void>();

/** The setting of this device for the signed-in player. */
export function usePush(playerId: string): {
  state: PushState;
  busy: boolean;
  failed: boolean;
  turnOn: () => void;
  turnOff: () => void;
  /** Whether this device gets "your turn". */
  turns: boolean;
  setTurns: (turns: boolean) => void;
} {
  const [loaded, setLoaded] = useState<{ state: PushState; key: string }>({
    state: 'hidden',
    key: '',
  });
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const follow = (state: PushState): void => {
      setLoaded((current) => ({ ...current, state }));
      setFailed(false);
    };
    followers.add(follow);
    return () => {
      followers.delete(follow);
    };
  }, []);

  useEffect(() => {
    let mounted = true;
    void load(playerId).then(
      (result) => {
        if (mounted) setLoaded(result);
      },
      (error: unknown) => {
        console.warn('Could not read the notification setting', error);
      },
    );
    return () => {
      mounted = false;
    };
  }, [playerId]);

  const change = useCallback(async (to: Promise<PushState>) => {
    setBusy(true);
    setFailed(false);
    try {
      const state = await to;
      for (const follow of followers) follow(state);
    } catch (error) {
      console.warn('Could not change the notification setting', error);
      setFailed(true);
    }
    setBusy(false);
  }, []);

  return {
    state: loaded.state,
    busy,
    failed,
    turnOn: () => void change(turnOn(loaded.key, playerId)),
    turnOff: () => void change(turnOff()),
    turns: wantsTurns(playerId),
    setTurns: (turns) => void change(changeTurns(turns, playerId)),
  };
}

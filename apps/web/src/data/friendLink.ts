// The friend link: making, sharing and stopping the own ones, and opening and
// accepting that of another player.

import { FriendLimit, FriendLink, FriendLinkView } from '@milestones/protocol';

import { formatRoute } from '../router';
import { apiUrl, isSignedOut } from './api';

export type MakeLinkResult =
  { ok: true; link: FriendLink } | { ok: false; reason: 'signed-out' | 'failed' };

export type StopLinkResult = 'stopped' | 'signed-out' | 'failed';

/** `over`: the link is wrong, stopped or ended. `limited`: too many of those. */
type LinkRefusal = 'over' | 'limited' | 'signed-out' | 'failed';

export type OpenLinkResult =
  { ok: true; view: FriendLinkView } | { ok: false; reason: LinkRefusal };

export type AcceptLinkResult =
  | { ok: true }
  | { ok: false; reason: LinkRefusal | 'own-link' | 'already-friends' }
  | ({ ok: false; reason: 'limit' } & FriendLimit);

export async function makeFriendLink(code: string | null): Promise<MakeLinkResult> {
  try {
    const response = await fetch(apiUrl('/api/me/friend-link'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(code === null ? {} : { code }),
    });
    if (isSignedOut(response)) return { ok: false, reason: 'signed-out' };
    if (!response.ok) return { ok: false, reason: 'failed' };
    return { ok: true, link: FriendLink.parse(await response.json()) };
  } catch {
    return { ok: false, reason: 'failed' };
  }
}

export async function stopFriendLink(): Promise<StopLinkResult> {
  try {
    const response = await fetch(apiUrl('/api/me/friend-link'), { method: 'DELETE' });
    if (isSignedOut(response)) return 'signed-out';
    return response.ok ? 'stopped' : 'failed';
  } catch {
    return 'failed';
  }
}

const send = (action: 'open' | 'accept', code: string): Promise<Response> =>
  fetch(apiUrl(`/api/friend-link/${action}`), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ code }),
  });

function refusalOf({ status }: Response): LinkRefusal {
  if (status === 401) return 'signed-out';
  // 400: a code that no link can have.
  if (status === 404 || status === 400) return 'over';
  return status === 429 ? 'limited' : 'failed';
}

export async function openFriendLink(code: string): Promise<OpenLinkResult> {
  try {
    const response = await send('open', code);
    if (!response.ok) return { ok: false, reason: refusalOf(response) };
    return { ok: true, view: FriendLinkView.parse(await response.json()) };
  } catch {
    return { ok: false, reason: 'failed' };
  }
}

export async function acceptFriendLink(code: string): Promise<AcceptLinkResult> {
  try {
    const response = await send('accept', code);
    if (response.ok) return { ok: true };
    if (response.status !== 409) return { ok: false, reason: refusalOf(response) };
    const body = (await response.json()) as { error?: unknown };
    if (body.error === 'own-link' || body.error === 'already-friends') {
      return { ok: false, reason: body.error };
    }
    return { ok: false, reason: 'limit', ...FriendLimit.parse(body) };
  } catch {
    return { ok: false, reason: 'failed' };
  }
}

export const friendLinkUrl = (code: string): string =>
  location.origin + location.pathname + formatRoute({ screen: 'friend', code });

/** The server keeps only a hash of the code, so the browser that made the link
 *  keeps it, to share the same one again. The prefix lets the deletion of the
 *  account clear it. */
const key = (playerId: string): string => `milestones.friendLink.${playerId}`;

export function savedLinkCode(playerId: string): string | null {
  try {
    return localStorage.getItem(key(playerId));
  } catch {
    return null;
  }
}

export function saveLinkCode(playerId: string, code: string): void {
  try {
    localStorage.setItem(key(playerId), code);
  } catch {
    // Without storage, the next tap makes a new link.
  }
}

const RETURN_KEY = 'milestones.returnTo';

/** Keeps the route of a friend link in this tab during the sign-in, so that the
 *  code is in no address of the server. */
export function saveReturnRoute(hash: string): void {
  try {
    sessionStorage.setItem(RETURN_KEY, hash);
  } catch {
    // Without storage, the player opens the link again.
  }
}

/** The route kept for after the sign-in, once. */
export function takeReturnRoute(): string | null {
  try {
    const hash = sessionStorage.getItem(RETURN_KEY);
    sessionStorage.removeItem(RETURN_KEY);
    return hash;
  } catch {
    return null;
  }
}

export const SHARE_TEXT = 'Be my friend on Milestones';

/** `closed`: the player closed the share sheet. */
export type ShareOutcome = 'shared' | 'copied' | 'closed' | 'failed';

/** Opens the share sheet of the phone, or copies the link where there is none
 *  or it does not open. */
export async function shareLink(url: string): Promise<ShareOutcome> {
  if (typeof navigator.share === 'function') {
    try {
      await navigator.share({ text: SHARE_TEXT, url });
      return 'shared';
    } catch (error) {
      if ((error as Error).name === 'AbortError') return 'closed';
    }
  }
  try {
    // The clipboard is missing on a page that is not secure.
    await navigator.clipboard.writeText(url);
    return 'copied';
  } catch {
    return 'failed';
  }
}

// The friend links: making, sharing and changing the own ones, and opening and
// accepting that of another player.

import { FriendLimit, FriendLink, FriendLinkId, FriendLinkView } from '@milestones/protocol';

import { formatRoute } from '../router';
import { apiUrl, isSignedOut } from './api';

export type MakeLinkResult =
  { ok: true; link: FriendLink } | { ok: false; reason: 'too-many' | 'signed-out' | 'failed' };

/** Of a change to the own links. `gone`: there is no such working link. */
export type LinkChangeResult = 'done' | 'gone' | 'signed-out' | 'failed';

/** `over`: the link is wrong, stopped or ended. `limited`: too many of those. */
type LinkRefusal = 'over' | 'limited' | 'signed-out' | 'failed';

export type OpenLinkResult =
  { ok: true; view: FriendLinkView } | { ok: false; reason: LinkRefusal };

export type AcceptLinkResult =
  | { ok: true }
  | { ok: false; reason: LinkRefusal | 'own-link' | 'already-friends' }
  | ({ ok: false; reason: 'limit' } & FriendLimit);

const OWN_LINKS = '/api/me/friend-links';

const post = (path: string, body: object, method = 'POST'): Promise<Response> =>
  fetch(apiUrl(path), {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });

export async function makeFriendLink(): Promise<MakeLinkResult> {
  try {
    const response = await fetch(apiUrl(OWN_LINKS), { method: 'POST' });
    if (isSignedOut(response)) return { ok: false, reason: 'signed-out' };
    if (response.status === 409) return { ok: false, reason: 'too-many' };
    if (!response.ok) return { ok: false, reason: 'failed' };
    return { ok: true, link: FriendLink.parse(await response.json()) };
  } catch {
    return { ok: false, reason: 'failed' };
  }
}

async function change(send: () => Promise<Response>): Promise<LinkChangeResult> {
  try {
    const response = await send();
    if (isSignedOut(response)) return 'signed-out';
    if (response.status === 404) return 'gone';
    return response.ok ? 'done' : 'failed';
  } catch {
    return 'failed';
  }
}

const linkPath = (id: string): string => `${OWN_LINKS}/${encodeURIComponent(id)}`;

export const renameFriendLink = (id: string, name: string): Promise<LinkChangeResult> =>
  change(() => post(linkPath(id), { name }, 'PATCH'));

export const extendFriendLink = (id: string): Promise<LinkChangeResult> =>
  change(() => fetch(apiUrl(`${linkPath(id)}/extend`), { method: 'POST' }));

export const stopFriendLink = (id: string): Promise<LinkChangeResult> =>
  change(() => fetch(apiUrl(linkPath(id)), { method: 'DELETE' }));

export const stopFriendLinks = (): Promise<LinkChangeResult> =>
  change(() => fetch(apiUrl(OWN_LINKS), { method: 'DELETE' }));

/** The id of the own working link with that code; null when there is none.
 *  Throws when there is no answer. */
export async function ownFriendLinkId(code: string): Promise<string | null> {
  const response = await post(`${OWN_LINKS}/own`, { code });
  if (response.status === 404) return null;
  if (!response.ok) throw new Error(`${OWN_LINKS}/own answered HTTP ${response.status}`);
  return FriendLinkId.parse(await response.json()).id;
}

const send = (action: 'open' | 'accept', code: string): Promise<Response> =>
  post(`/api/friend-link/${action}`, { code });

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

/** The server keeps only a hash of each code, so the browser that made a link
 *  keeps it, by the id of the link, to share it again. The prefix lets the
 *  deletion of the account clear it. */
const codesKey = (playerId: string): string => `milestones.friendLinks.${playerId}`;

export function savedLinkCodes(playerId: string): Record<string, string> {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(codesKey(playerId)) ?? '{}');
    return typeof saved === 'object' && saved !== null ? (saved as Record<string, string>) : {};
  } catch {
    return {};
  }
}

export function saveLinkCode(playerId: string, id: string, code: string): void {
  try {
    const codes = { ...savedLinkCodes(playerId), [id]: code };
    localStorage.setItem(codesKey(playerId), JSON.stringify(codes));
  } catch {
    // Without storage, the link reads as made on another device.
  }
}

/** Earlier this browser kept the code of one link, without the id of the link.
 *  Asks the server for the id, once, so that this link can still be shared here.
 *  Without an answer the code stays, for the next time. */
export async function adoptSavedCode(
  playerId: string,
  idOf: (code: string) => Promise<string | null>,
): Promise<void> {
  const key = `milestones.friendLink.${playerId}`;
  try {
    const code = localStorage.getItem(key);
    if (code === null) return;
    const id = await idOf(code);
    if (id !== null) saveLinkCode(playerId, id, code);
    localStorage.removeItem(key);
  } catch {
    // The next visit of Friends tries again.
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
export async function shareLink(url: string, text = SHARE_TEXT): Promise<ShareOutcome> {
  if (typeof navigator.share === 'function') {
    try {
      await navigator.share({ text, url });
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

// Friends: asking the other player of a game, answering a request and ending a
// friendship.

import { FriendAsked, FriendLimit, FriendState, type FriendStatus } from '@milestones/protocol';

import { apiUrl, isSignedOut } from './api';

export type AskResult =
  | { ok: true; friend: FriendAsked['friend'] }
  | { ok: false; reason: 'signed-out' | 'player-gone' | 'failed' }
  | ({ ok: false; reason: 'limit' } & FriendLimit);

export type AcceptFriendResult =
  | { ok: true }
  | { ok: false; reason: 'signed-out' | 'over' | 'failed' }
  | ({ ok: false; reason: 'limit' } & FriendLimit);

export type RemoveResult = 'removed' | 'signed-out' | 'failed';

const path = (id: string): string => apiUrl(`/api/me/friends/${id}`);

/** Why a limit stopped a request or an accept. `name` is the other player. */
export function limitText({ error, player }: FriendLimit, name: string): string {
  const what = error === 'too-many-friends' ? '100 friends' : '100 open requests';
  return player === 'you' ? `You already have ${what}` : `${name} already has ${what}`;
}

/** Asks the other player of the game `gameId` to be a friend, or the one at
 *  `seat` of a group. */
export async function askFriend(gameId: string, seat?: number): Promise<AskResult> {
  try {
    const query = seat === undefined ? '' : `?seat=${seat}`;
    const response = await fetch(apiUrl(`/api/games/${gameId}/friend${query}`), { method: 'POST' });
    if (isSignedOut(response)) return { ok: false, reason: 'signed-out' };
    if (response.status === 409) {
      const body = (await response.json()) as { error?: unknown };
      if (body.error === 'player-gone') return { ok: false, reason: 'player-gone' };
      return { ok: false, reason: 'limit', ...FriendLimit.parse(body) };
    }
    if (!response.ok) return { ok: false, reason: 'failed' };
    return { ok: true, friend: FriendAsked.parse(await response.json()).friend };
  } catch {
    return { ok: false, reason: 'failed' };
  }
}

/** What the player and the one at `seat` of a group are. `none` when the server
 *  does not say: asking again changes nothing. */
export async function friendStatus(gameId: string, seat: number): Promise<FriendStatus> {
  try {
    const response = await fetch(apiUrl(`/api/games/${gameId}/friend?seat=${seat}`));
    return response.ok ? FriendState.parse(await response.json()).friend : 'none';
  } catch {
    return 'none';
  }
}

/** Accepts the friend request `id`. */
export async function acceptFriend(id: string): Promise<AcceptFriendResult> {
  try {
    const response = await fetch(path(id), { method: 'POST' });
    if (isSignedOut(response)) return { ok: false, reason: 'signed-out' };
    if (response.status === 404) return { ok: false, reason: 'over' };
    if (response.status === 409) {
      return { ok: false, reason: 'limit', ...FriendLimit.parse(await response.json()) };
    }
    return response.ok ? { ok: true } : { ok: false, reason: 'failed' };
  } catch {
    return { ok: false, reason: 'failed' };
  }
}

/** Declines the request `id`, or ends the friendship. One that is gone already
 *  counts as removed. */
export async function removeFriend(id: string): Promise<RemoveResult> {
  try {
    const response = await fetch(path(id), { method: 'DELETE' });
    if (isSignedOut(response)) return 'signed-out';
    return response.ok || response.status === 404 ? 'removed' : 'failed';
  } catch {
    return 'failed';
  }
}

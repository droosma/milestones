// Invites to a game with a friend, without a link: sending one, ending one, and
// what this browser remembers of the invites it sent, so that the waiting page
// says whom it waits for.

import type { ListedModeId, ModeId } from '@milestones/engine';
import { AlreadyInvited, type Pace } from '@milestones/protocol';

import { apiFetch, isSignedOut } from './api';
import { passOnBody } from './passOn';

/** How long the server keeps an invite open (docs/server.md, Game invites). */
export const INVITE_TTL_MS = 10 * 60 * 1000;
const RELAXED_INVITE_TTL_MS = 7 * 24 * 60 * 60 * 1000;

export const inviteTtlMs = (pace: Pace): number =>
  pace === 'relaxed' ? RELAXED_INVITE_TTL_MS : INVITE_TTL_MS;

export type SendInviteResult =
  | { ok: true; gameId: string }
  | { ok: false; reason: 'signed-out' | 'too-many-games' | 'not-a-friend' | 'failed' | 'no-answer' }
  /** The two have an open invite already, whoever asked. */
  | { ok: false; reason: 'already-invited'; gameId: string };

/** Creates a game whose second seat is kept for the friend of the friendship. */
export async function sendInvite(
  mode: ModeId,
  friendshipId: string,
  pace: Pace,
  race?: boolean,
): Promise<SendInviteResult> {
  try {
    const response = await apiFetch('/api/games', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        mode,
        friendshipId,
        ...(pace === 'relaxed' && { pace }),
        ...(race && { race }),
        ...passOnBody(mode),
      }),
    });
    if (isSignedOut(response)) return { ok: false, reason: 'signed-out' };
    if (response.status === 404) return { ok: false, reason: 'not-a-friend' };
    if (response.status === 409) {
      const body: unknown = await response.json().catch(() => undefined);
      if (body === undefined) return { ok: false, reason: 'failed' };
      const invited = AlreadyInvited.safeParse(body);
      return invited.success
        ? { ok: false, reason: 'already-invited', gameId: invited.data.gameId }
        : { ok: false, reason: 'too-many-games' };
    }
    if (!response.ok) return { ok: false, reason: 'failed' };
    const { gameId } = (await response.json()) as { gameId: string };
    return { ok: true, gameId };
  } catch {
    return { ok: false, reason: 'no-answer' };
  }
}

export type EndInviteResult = 'ended' | 'gone' | 'signed-out' | 'failed';

/** Declines the invite to the game, or takes it back. `gone`: there is no open
 *  invite, because it is over or the friend joined. */
export async function endInvite(gameId: string): Promise<EndInviteResult> {
  try {
    const response = await apiFetch(`/api/games/${gameId}/invite`, { method: 'DELETE' });
    if (isSignedOut(response)) return 'signed-out';
    if (response.status === 404) return 'gone';
    return response.ok ? 'ended' : 'failed';
  } catch {
    return 'failed';
  }
}

/** An invite that this player sent, as the browser remembers it. */
export type SentInvite = {
  gameId: string;
  friendshipId: string;
  name: string;
  mode: ListedModeId;
  endsAt: number;
  /** Absent in what an earlier version stored: a live invite. */
  pace?: Pace;
  race?: true;
};

const SENT_KEPT = 10;

// The prefix lets the deletion of the account clear it.
const key = (playerId: string): string => `milestones.invite.${playerId}`;

function read(playerId: string): SentInvite[] {
  try {
    const stored: unknown = JSON.parse(localStorage.getItem(key(playerId)) ?? '[]');
    return Array.isArray(stored) ? (stored as SentInvite[]) : [];
  } catch {
    return [];
  }
}

function write(playerId: string, invites: SentInvite[]): void {
  try {
    localStorage.setItem(key(playerId), JSON.stringify(invites.slice(-SENT_KEPT)));
  } catch {
    // Without storage, the waiting page does not name the friend.
  }
}

export const sentInvite = (playerId: string, gameId: string): SentInvite | null =>
  read(playerId).find((invite) => invite.gameId === gameId) ?? null;

export function rememberInvite(playerId: string, invite: SentInvite): void {
  write(playerId, [...read(playerId).filter(({ gameId }) => gameId !== invite.gameId), invite]);
}

export function forgetInvite(playerId: string, gameId: string): void {
  const invites = read(playerId);
  const kept = invites.filter((invite) => invite.gameId !== gameId);
  if (kept.length < invites.length) write(playerId, kept);
}

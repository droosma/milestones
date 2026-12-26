// A game with a friend: the name rule of a display name, and the request that
// creates a game on the server.

import { BOT_LEVELS, type BotLevel, type ModeId } from '@milestones/engine';
import { AlreadyInvited, type Pace, PlayerName } from '@milestones/protocol';

import type { LinkWords } from '../router';
import { passOnBody } from './passOn';
import { apiFetch, isSignedOut, NO_CONNECTION } from './api';

/** The limit of open games (DESIGN.md 2). */
export const MAX_OPEN_GAMES = 5;

/** What a player at the limit of open games reads. */
export const TOO_MANY_GAMES =
  'You are at the limit of 5 open games and searches. Finish a game or stop a search first.';

/** The name as the server takes it (1 to 20 characters, trimmed), or null. */
export function validName(name: string): string | null {
  const parsed = PlayerName.safeParse(name);
  return parsed.success ? parsed.data : null;
}

export type CreateResult =
  | { ok: true; gameId: string }
  | { ok: false; reason: 'signed-out' | 'too-many-games' | 'failed' | 'no-answer' };

const botKey = (gameId: string): string => `milestones.bot.${gameId}`;

/** Remembers in this tab that `gameId` is a game against the bot, so that its
 *  screen never asks to send a friend the link while it opens. */
export function rememberBotGame(gameId: string): void {
  try {
    sessionStorage.setItem(botKey(gameId), '1');
  } catch {
    // Blocked storage: the waiting screen shows until the server answers.
  }
}

export function isBotGame(gameId: string): boolean {
  try {
    return sessionStorage.getItem(botKey(gameId)) !== null;
  } catch {
    return false;
  }
}

const linkKey = (gameId: string): string => `milestones.link.${gameId}`;

/** What this tab knows of a game it made for a link, so that the link says what
 *  the game is before the list of games does. */
export function madeLinkWords(gameId: string): LinkWords | undefined {
  try {
    const stored = sessionStorage.getItem(linkKey(gameId));
    return stored === null ? undefined : (JSON.parse(stored) as LinkWords);
  } catch {
    return undefined;
  }
}

function rememberLinkWords(gameId: string, words: LinkWords): void {
  try {
    sessionStorage.setItem(linkKey(gameId), JSON.stringify(words));
  } catch {
    // Blocked storage: the list of games says it.
  }
}

const LEVEL_KEY = 'milestones.botLevel';

/** The level the player chose for the bot, or null before the first choice. */
export function savedBotLevel(): BotLevel | null {
  try {
    const saved = localStorage.getItem(LEVEL_KEY);
    return BOT_LEVELS.find((level) => level === saved) ?? null;
  } catch {
    return null;
  }
}

export function rememberBotLevel(level: BotLevel): void {
  try {
    localStorage.setItem(LEVEL_KEY, level);
  } catch {
    // Blocked storage: the player is asked again next time.
  }
}

/** Creates a game with the signed-in player in the first seat. With a `level`
 *  the opponent is the bot of that level, and the server deals at once. Without
 *  one the second seat is for whoever opens the link, at `pace`. With `race`
 *  the game is a race. */
export async function createGame(
  mode: ModeId,
  level?: BotLevel,
  pace?: Pace,
  race?: boolean,
): Promise<CreateResult> {
  const opponent = level && 'bot';
  try {
    const response = await apiFetch('/api/games', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        mode,
        opponent,
        level,
        ...(pace === 'relaxed' && { pace }),
        ...(race && { race }),
        ...passOnBody(mode),
      }),
    });
    if (isSignedOut(response)) {
      return { ok: false, reason: 'signed-out' };
    }
    if (!response.ok) {
      return { ok: false, reason: response.status === 409 ? 'too-many-games' : 'failed' };
    }
    const { gameId } = (await response.json()) as { gameId: string };
    if (opponent === 'bot') {
      rememberBotGame(gameId);
    } else {
      rememberLinkWords(gameId, { mode, pace: pace ?? 'live', ...(race && { race: true }) });
    }
    return { ok: true, gameId };
  } catch {
    return { ok: false, reason: 'no-answer' };
  }
}

/** A game for a group: `seats` of 3 or more. */
export type GroupChoice = {
  mode: ModeId;
  seats: number;
  friendshipIds?: string[];
  bots?: BotLevel[];
  pace?: Pace | undefined;
  race?: boolean | undefined;
};

export type GroupResult =
  | { ok: true; gameId: string }
  | {
      ok: false;
      reason:
        | 'signed-out'
        | 'too-many-games'
        | 'not-a-friend'
        | 'already-invited'
        | 'failed'
        | 'no-answer';
    };

/** What the player reads when no group was made. */
export const GROUP_FAILED: Record<Exclude<GroupResult, { ok: true }>['reason'], string> = {
  'signed-out': '',
  'too-many-games': TOO_MANY_GAMES,
  'not-a-friend': 'One of them is not your friend anymore',
  'already-invited':
    'You have an open invite with one of them already. Answer or cancel that one first.',
  failed: 'Could not create the game. Try again.',
  'no-answer': `${NO_CONNECTION}. Could not create the game. Try again.`,
};

/** Creates the waiting room of a group with the signed-in player as the one who
 *  starts it. When bots take every other seat, the game is dealt at once. */
export async function createGroup({
  mode,
  seats,
  friendshipIds,
  bots,
  pace,
  race,
}: GroupChoice): Promise<GroupResult> {
  try {
    const response = await apiFetch('/api/games', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        mode,
        seats,
        friendshipIds,
        bots,
        ...(pace === 'relaxed' && { pace }),
        ...(race && { race }),
        ...passOnBody(mode),
      }),
    });
    if (isSignedOut(response)) return { ok: false, reason: 'signed-out' };
    if (response.status === 404) return { ok: false, reason: 'not-a-friend' };
    if (response.status === 409) {
      const invited = AlreadyInvited.safeParse(await response.json().catch(() => null));
      return { ok: false, reason: invited.success ? 'already-invited' : 'too-many-games' };
    }
    if (!response.ok) return { ok: false, reason: 'failed' };
    const { gameId } = (await response.json()) as { gameId: string };
    if (bots?.length === seats - 1) rememberBotGame(gameId);
    return { ok: true, gameId };
  } catch {
    return { ok: false, reason: 'no-answer' };
  }
}

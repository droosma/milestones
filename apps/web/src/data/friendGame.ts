// A game with a friend: the name rule of a display name, and the request that
// creates a game on the server.

import { BOT_LEVELS, type BotLevel, type ProfileId } from '@milestones/engine';
import { type Pace, PlayerName } from '@milestones/protocol';

import type { LinkWords } from '../router';
import { apiUrl, isSignedOut } from './api';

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
  { ok: true; gameId: string } | { ok: false; reason: 'signed-out' | 'too-many-games' | 'failed' };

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
  mode: ProfileId,
  level?: BotLevel,
  pace?: Pace,
  race?: boolean,
): Promise<CreateResult> {
  const opponent = level && 'bot';
  try {
    const response = await fetch(apiUrl('/api/games'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        mode,
        opponent,
        level,
        ...(pace === 'relaxed' && { pace }),
        ...(race && { race }),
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
    return { ok: false, reason: 'failed' };
  }
}

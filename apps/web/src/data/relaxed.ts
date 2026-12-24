// Games with a friend at your own pace (DESIGN.md 6 and 7): which of them wait
// for you, how long a turn has left and what the other player did meanwhile.
// All pure.

import type { Face } from '@milestones/engine';
import type { OpenGameItem, Pace, ViewerEvent } from '@milestones/protocol';

import { cardLabel } from '../cards/Card';

/** The name of each pace, the same on every screen. */
export const PACE_TEXT: Record<Pace, string> = {
  live: 'Play now',
  relaxed: 'Over several days',
};

/** What the choice of a pace says below its name. */
export const PACE_LINE: Record<Pace, string> = {
  live: 'You are both here. 60 seconds per turn.',
  relaxed: 'Up to 3 days per turn. Play when it suits you.',
};

/** A relaxed game with a person; the game against the bot has no turn time. */
const isRelaxed = (game: OpenGameItem): boolean => game.pace === 'relaxed' && !game.bot;

const endOf = (game: OpenGameItem): number => game.endsAt ?? Number.MAX_SAFE_INTEGER;

/** The open games in the three parts of the screens. The one that waits longest
 *  has the least time left, so it comes first. */
export function splitOpenGames(open: OpenGameItem[]): {
  yourTurn: OpenGameItem[];
  waiting: OpenGameItem[];
  other: OpenGameItem[];
} {
  const relaxed = open.filter(isRelaxed).sort((a, b) => endOf(a) - endOf(b));
  return {
    yourTurn: relaxed.filter((game) => game.yourTurn),
    waiting: relaxed.filter((game) => !game.yourTurn),
    other: open.filter((game) => !isRelaxed(game)),
  };
}

const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;

/** The time until `endsAt` in whole days, or hours on the last day, without
 *  seconds. Rounds down, so it never reads longer than it is. */
export function formatTimeLeft(endsAt: number, now: number): string {
  const left = endsAt - now;
  if (left <= 0) return 'Time is over';
  if (left < HOUR_MS) return 'Less than 1 hour left';
  const [size, unit] = left >= DAY_MS ? [DAY_MS, 'day'] : [HOUR_MS, 'hour'];
  const count = Math.floor(left / size);
  return `${count} ${unit}${count === 1 ? '' : 's'} left`;
}

/** The phrase for one event of the other player, or null for one that the line
 *  leaves out. `top` is the card on the discard pile, the only discarded card
 *  whose face the player can see. */
function phrase(event: ViewerEvent, top: { id: number; face: Face } | null): string | null {
  switch (event.type) {
    case 'drew':
      return `drew from the ${event.source === 'pile' ? 'pile' : 'discard'}`;
    case 'laidDown':
      return 'laid down';
    case 'discarded':
      return `discarded ${top?.id === event.cardId ? cardLabel(top.face) : 'a card'}`;
    case 'blocked':
      return 'played a block';
    case 'flipped':
      return 'flipped the cards';
    case 'wentOut':
      return 'went out';
    default:
      return null;
  }
}

/** The short line about the last moves of the other player, or null without
 *  any. */
export function describeMoves(
  events: ViewerEvent[],
  opponent: string,
  top: { id: number; face: Face } | null,
): string | null {
  const added = events.reduce(
    (count, event) =>
      event.type === 'hit' ? count + (event.secondCardId === undefined ? 1 : 2) : count,
    0,
  );
  const firstHit = events.findIndex((event) => event.type === 'hit');
  const phrases = events.flatMap((event, index) => {
    if (index === firstHit) {
      return [added === 1 ? 'added a card to a meld' : `added ${added} cards to melds`];
    }
    return phrase(event, top) ?? [];
  });
  const last = phrases.pop();
  if (last === undefined) return null;
  const all = phrases.length === 0 ? last : `${phrases.join(', ')} and ${last}`;
  return `${opponent} ${all}.`;
}

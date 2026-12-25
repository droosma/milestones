// Games with a friend at your own pace (DESIGN.md 6 and 7): which of them wait
// for you, how long a turn has left and what the other player did meanwhile.
// All pure.

import type { Face, PlayerIndex } from '@milestones/engine';
import type { OpenGameItem, Pace, MilestoneViewerEvent } from '@milestones/protocol';

import { cardLabel } from '../cards/Card';

/** What the choice of a pace says below its name. */
export const PACE_LINE: Record<Pace, string> = {
  live: 'You are both here. 60 seconds per turn.',
  relaxed: 'Play when it suits you. Up to 3 days per turn.',
};

/** The line of a live game of more than two. */
export const GROUP_LIVE_LINE = 'Everybody is here. 60 seconds per turn.';

/** A relaxed game with a person; the game against the bot has no turn time. */
export const isAnytime = (game: OpenGameItem): boolean => game.pace === 'relaxed' && !game.bot;

const endOf = (game: OpenGameItem): number => game.endsAt ?? Number.MAX_SAFE_INTEGER;

/** The open games in the three parts of the screens. The one that waits longest
 *  has the least time left, so it comes first. */
export function splitOpenGames(open: OpenGameItem[]): {
  yourTurn: OpenGameItem[];
  waiting: OpenGameItem[];
  other: OpenGameItem[];
} {
  const relaxed = open.filter(isAnytime).sort((a, b) => endOf(a) - endOf(b));
  return {
    yourTurn: relaxed.filter((game) => game.yourTurn),
    waiting: relaxed.filter((game) => !game.yourTurn),
    other: open.filter((game) => !isAnytime(game)),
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
function phrase(
  event: MilestoneViewerEvent,
  top: { id: number; face: Face } | null,
): string | null {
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
    case 'left':
      return 'left the game';
    default:
      return null;
  }
}

/** The short line about the last moves of the other player, or null without
 *  any. */
export function describeMoves(
  events: MilestoneViewerEvent[],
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

/** The last moves of a group: one line for each player who moved, in the order
 *  in which they did. A `blocked` names who lost the turn; the discard before it
 *  who played the Block. */
export function describeGroupMoves(
  events: MilestoneViewerEvent[],
  me: PlayerIndex,
  nameOf: (seat: PlayerIndex) => string,
  top: { id: number; face: Face } | null,
): string | null {
  const moves = new Map<PlayerIndex, MilestoneViewerEvent[]>();
  const blocks = new Map<PlayerIndex, string[]>();
  let discarder: PlayerIndex | null = null;
  for (const event of events) {
    if (event.type === 'discarded') discarder = event.player;
    if (event.type === 'blocked') {
      if (discarder === null || discarder === me) continue;
      const victim = event.player === me ? 'you' : nameOf(event.player);
      blocks.set(discarder, [...(blocks.get(discarder) ?? []), `blocked ${victim}`]);
    } else if ('player' in event && event.player !== me) {
      moves.set(event.player, [...(moves.get(event.player) ?? []), event]);
    }
  }
  const lines = [...moves].flatMap(([seat, own]) => {
    const line = describeMoves(own, nameOf(seat), top);
    const blocked = blocks.get(seat);
    if (blocked === undefined) return line ?? [];
    const also = blocked.join(' and ');
    return line === null ? `${nameOf(seat)} ${also}.` : `${line.slice(0, -1)}, ${also}.`;
  });
  return lines.length === 0 ? null : lines.join('\n');
}

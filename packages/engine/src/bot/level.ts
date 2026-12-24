// The levels of the bot and what a bot remembers besides its view. Pure: no
// I/O and no state.

import { type CardId, createDeck, faceOf } from '../cards.js';
import { type GameEvent } from '../actions.js';
import { nextInt, seedRng } from '../rng.js';
import { getProfile } from '../profiles.js';
import { type PlayerIndex } from '../state.js';
import { type PlayerView, type VisibleCard } from '../view.js';

export const BOT_LEVELS = ['easy', 'normal', 'hard'] as const;

export type BotLevel = (typeof BOT_LEVELS)[number];

/** What a bot knows besides its view. `seed` is the seed of the game, which
 *  only makes the mistakes of the Easy bot repeatable: no decision reads a
 *  hidden card from it. `pickedUp` are the cards the opponent took from the
 *  discard pile and still holds, which everybody saw. */
export type BotMemory = { seed: string; pickedUp: readonly VisibleCard[] };

export const NO_MEMORY: BotMemory = { seed: '', pickedUp: [] };

/** `ids`, the cards `player` took from the discard pile and still holds,
 *  brought up to date with the events of a move. A flip and a new hand forget
 *  them all: the faces that were seen are gone. */
export function notePickups(
  ids: readonly CardId[],
  events: readonly GameEvent[],
  player: PlayerIndex,
): CardId[] {
  let held = [...ids];
  for (const event of events) {
    if (event.type === 'flipped' || event.type === 'handStarted') {
      held = [];
    } else if (event.type === 'drew') {
      if (event.player === player && event.source === 'discard') {
        held.push(event.cardId);
      }
    } else if (event.type === 'discarded' || event.type === 'hit') {
      const gone = event.type === 'hit' ? [event.cardId, event.secondCardId] : [event.cardId];
      held = held.filter((id) => !gone.includes(id));
    }
  }
  return held;
}

/** The memory of the bot in the seat of `view`: the picked up cards of `ids`,
 *  without those that lie on the table by now. */
export function recall(view: PlayerView, seed: string, ids: readonly CardId[]): BotMemory {
  const laid = new Set(
    view.players.flatMap(({ melds }) => melds.flatMap((meld) => meld.cards.map((card) => card.id))),
  );
  const held = new Set(ids.filter((id) => !laid.has(id)));
  const pickedUp = createDeck(getProfile(view.profileId).deck)
    .filter((card) => held.has(card.id))
    .map((card) => ({ id: card.id, face: faceOf(card, view.side) }));
  return { seed, pickedUp };
}

/** True with a chance of `percent`. The same game, moment and `tag` give the
 *  same answer. */
export function roll(view: PlayerView, seed: string, tag: string, percent: number): boolean {
  const moment = [seed, view.you, view.handNumber, view.drawCount, view.discardCount, tag];
  return nextInt(seedRng(moment.join('|')), 100)[0] < percent;
}

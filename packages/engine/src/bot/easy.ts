// The Easy bot: Normal with the mistakes of a new player. It often misses that
// a card fits a group, rarely takes the discard and gives away useful cards.
// Pure: the mistakes come from the seed of the game and the moment.

import { type Action } from '../actions.js';
import { type PlayerView } from '../view.js';
import { chooseDiscard } from './discard.js';
import { chooseDraw } from './draw.js';
import { type BotMemory, roll } from './level.js';
import { choosePlay } from './play.js';

/** The chances of the mistakes, in percent. */
const MISSES_LAY_DOWN = 25;
const MISSES_HIT = 50;
const TAKES_DISCARD = 25;
const GIVES_AWAY = 20;

export function chooseEasy(view: PlayerView, { seed }: BotMemory): Action {
  if (view.step === 'draw') {
    const draw = chooseDraw(view);
    return draw.source === 'discard' && !roll(view, seed, 'take', TAKES_DISCARD)
      ? { type: 'draw', source: 'pile' }
      : draw;
  }
  if (!view.players[view.you]!.laidDown) {
    const play = roll(view, seed, 'layDown', MISSES_LAY_DOWN) ? null : choosePlay(view);
    if (play !== null) {
      return play;
    }
  } else {
    const play = choosePlay(view, (card) => !roll(view, seed, `hit ${card.id}`, MISSES_HIT));
    if (play !== null) {
      return play;
    }
  }
  // A Block stays the first card to go: every player sees what it does.
  const hasBlock = view.hand.some((card) => card.face.kind === 'block');
  if (!hasBlock && roll(view, seed, 'giveAway', GIVES_AWAY)) {
    const index = view.hand.findIndex((card) => roll(view, seed, `give ${card.id}`, 30));
    return { type: 'discard', cardId: view.hand[Math.max(index, 0)]!.id };
  }
  return chooseDiscard(view);
}

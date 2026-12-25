// Who sits where, as the bot sees it in its view. Pure.

import { type PlayerIndex, nextActive } from '../state.js';
import { type PlayerView } from '../view.js';

/** The seats that still play, in the order of play. */
export function playingSeats(view: PlayerView): PlayerIndex[] {
  return view.players.flatMap((player, seat) => (player.out ? [] : [seat as PlayerIndex]));
}

/** Who plays after the bot: a blocked seat loses its turn, so it is passed
 *  over. When every other seat is blocked, the seat after the bot. */
export function nextPlayer(view: PlayerView): PlayerIndex {
  const playing = playingSeats(view);
  const free = playing.filter((seat) => seat !== view.you && !view.players[seat]!.blocked);
  return nextActive(view.you, free.length > 0 ? free : playing);
}

/** Whom a Block of the bot takes a turn from, when it has to choose: of those
 *  who can be chosen, the one closest to going out, so with the fewest cards;
 *  among equals one who laid down, then the one who plays first. Undefined
 *  between two, where the choice makes itself, and when nobody can be chosen. */
export function blockTarget(view: PlayerView): PlayerIndex | undefined {
  const playing = playingSeats(view);
  if (playing.length <= 2) {
    return undefined;
  }
  const inOrder = [
    ...playing.filter((seat) => seat > view.you),
    ...playing.filter((seat) => seat < view.you),
  ];
  const closeness = (seat: PlayerIndex): number =>
    view.players[seat]!.handCount * 2 - Number(view.players[seat]!.laidDown);
  return inOrder
    .filter((seat) => !view.players[seat]!.blocked)
    .sort((a, b) => closeness(a) - closeness(b))[0];
}

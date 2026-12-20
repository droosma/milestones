// The end of a hand: score the cards left in hand, advance the players who
// laid down, and deal the next hand. All functions are pure: they return a
// new state and never mutate their input. This module never ends the game:
// winning is a later step.

import { type GameEvent } from './actions.js';
import { faceOf, penaltyPoints } from './cards.js';
import { getProfile } from './profiles.js';
import { type GameState, type PlayerState, dealHand, other } from './state.js';

/** Ends the hand `state` is in and deals the next one:
 *
 *  1. Each player's hand points, the sum of the penalty points of the cards
 *     left in hand on the side in play when the hand ended, are added to
 *     their penalty total.
 *  2. A player who laid down this hand advances to the next milestone.
 *  3. A `handEnded` event reports the hand number, who went out (or null),
 *     the points each player scores this hand and who advances.
 *  4. The next hand is dealt with the other player starting; `side` resets
 *     to `'color'` and `handNumber` grows by one.
 *  5. A `handStarted` event reports the new hand number and its starter.
 *
 *  Returns the new state and the two events. The game itself never ends
 *  here: `status` stays `'playing'`. */
export function endHand(state: GameState): { state: GameState; events: GameEvent[] } {
  const { scoring } = getProfile(state.profileId);

  /** The points of the cards left in `player`'s hand, on the side in play. */
  const handPoints = (player: PlayerState): number =>
    player.hand.reduce((sum, card) => sum + penaltyPoints(faceOf(card, state.side), scoring), 0);

  const first = state.players[0]!;
  const second = state.players[1]!;
  const penalties: [number, number] = [handPoints(first), handPoints(second)];
  const advanced: [boolean, boolean] = [first.laidDown, second.laidDown];

  /** The player with the penalty points of this hand added and, when they
   *  laid down, the next milestone. */
  const scorePlayer = (player: PlayerState, points: number): PlayerState => ({
    ...player,
    penalty: player.penalty + points,
    milestone: player.laidDown ? player.milestone + 1 : player.milestone,
  });

  const scored: [PlayerState, PlayerState] = [
    scorePlayer(first, penalties[0]!),
    scorePlayer(second, penalties[1]!),
  ];

  const next = dealHand(
    { ...state, players: scored, handNumber: state.handNumber + 1 },
    other(state.handStarter),
  );

  return {
    state: next,
    events: [
      {
        type: 'handEnded',
        handNumber: state.handNumber,
        wentOut: state.wentOut,
        penalties,
        advanced,
      },
      { type: 'handStarted', handNumber: next.handNumber, starter: next.handStarter },
    ],
  };
}

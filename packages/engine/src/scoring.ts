// The end of a hand: score the cards left in hand, advance the players who
// laid down, and deal the next hand — or end the game when a player completes
// the final milestone. All functions are pure: they return a new state and
// never mutate their input.

import { type GameEvent, type HandEndReason } from './actions.js';
import { type PointPart, faceOf, penaltyParts } from './cards.js';
import { getProfile } from './profiles.js';
import { type GameState, type PlayerIndex, type PlayerState, dealHand, nextSeat } from './state.js';

/** Ends the hand `state` is in and either deals the next one or ends the game:
 *
 *  1. Each player's hand points, the sum of the penalty points of the cards
 *     left in hand on the side in play when the hand ended, are added to
 *     their penalty total.
 *  2. A player who laid down this hand advances to the next milestone.
 *  3. A `handEnded` event reports the hand number, who went out (or null),
 *     why the hand ended, the points each player scores this hand, how they are
 *     made up (not in a race) and who advances.
 *  4. The game ends when a player completes the final milestone (DESIGN.md
 *     section 4 "Winning"):
 *     - One player completed the final milestone: that player wins.
 *     - More than one completed it: the player with the lower penalty total
 *       wins; with equal totals they play a sudden-death hand: `suddenDeath` becomes
 *       `true`, all players are set back to the final milestone and the next
 *       hand is dealt.
 *     - In a sudden-death hand the player who went out wins; when nobody went
 *       out, another sudden-death hand is dealt.
 *     A race scores no points, and its lay downs end the hand, so only one
 *     player can have completed the final milestone: there is no tie.
 *     A win sets `status` to `'finished'`, `winner`, `endReason` to
 *     `'completed'` and `step` to `'hand-over'`, emits a `gameEnded` event
 *     and deals no hand.
 *  5. Otherwise the next hand is dealt with the next player starting; `side`
 *     resets to `'color'` and `handNumber` grows by one. A `handStarted`
 *     event reports the new hand number and its starter.
 *
 *  Returns the new state and the events. */
export function endHand(state: GameState): { state: GameState; events: GameEvent[] } {
  const { milestones, scoring } = getProfile(state.profileId);
  const last = milestones.length; // one past the index of the final milestone

  /** The cards left in `player`'s hand per kind, on the side in play. */
  const handParts = (player: PlayerState): PointPart[] =>
    penaltyParts(
      player.hand.map((card) => faceOf(card, state.side)),
      scoring,
    );

  /** The points of those cards. A race counts none. */
  const handPoints = (parts: PointPart[]): number =>
    state.race ? 0 : parts.reduce((sum, { count, value }) => sum + count * value, 0);

  const parts = state.players.map(handParts);
  const penalties = parts.map(handPoints);
  const advanced = state.players.map((player) => player.laidDown);

  /** The players with the penalty points of this hand added and, when they
   *  laid down, the next milestone. */
  const scored: PlayerState[] = state.players.map((player, seat) => ({
    ...player,
    penalty: player.penalty + penalties[seat]!,
    milestone: player.laidDown ? player.milestone + 1 : player.milestone,
  }));

  /** Every player back on the final milestone, for a sudden-death hand. In a
   *  duel both have completed it; who joins that hand with more than two
   *  players is not decided. */
  const onFinalMilestone = scored.map((player) => ({ ...player, milestone: last - 1 }));

  const handEnded: GameEvent = {
    type: 'handEnded',
    handNumber: state.handNumber,
    wentOut: state.wentOut,
    reason: handEndReason(state, last),
    penalties,
    advanced,
    ...(!state.race && { parts }),
  };

  /** The game ends: `winner` wins, the hand stays over and no hand is dealt. */
  const gameWon = (winner: PlayerIndex): { state: GameState; events: GameEvent[] } => ({
    state: {
      ...state,
      players: scored,
      status: 'finished',
      winner,
      endReason: 'completed',
      step: 'hand-over',
    },
    events: [handEnded, { type: 'gameEnded', winner }],
  });

  /** Deals the next hand with `players` and `suddenDeath`, the next player
   *  starting, paired with the `handEnded` event of the hand that ended and
   *  the `handStarted` event of the hand that begins. */
  const dealNextHand = (
    players: PlayerState[],
    suddenDeath: boolean,
  ): { state: GameState; events: GameEvent[] } => {
    const next = dealHand(
      { ...state, players, suddenDeath, handNumber: state.handNumber + 1 },
      nextSeat(state.handStarter, state.players.length),
    );
    return {
      state: next,
      events: [
        handEnded,
        { type: 'handStarted', handNumber: next.handNumber, starter: next.handStarter },
      ],
    };
  };

  // A sudden-death hand on the final milestone: the player who went out wins;
  // when nobody went out, another sudden-death hand is dealt.
  if (state.suddenDeath) {
    return state.wentOut === null ? dealNextHand(onFinalMilestone, true) : gameWon(state.wentOut);
  }

  // The players who completed the final milestone this hand. When there are
  // more than one, the lower penalty total wins; equal totals lead to a
  // sudden-death hand.
  const done = [...scored.entries()].filter(([, player]) => player.milestone >= last);
  if (done.length > 0) {
    const lowest = Math.min(...done.map(([, player]) => player.penalty));
    const winners = done.filter(([, player]) => player.penalty === lowest);
    return winners.length === 1
      ? gameWon(winners[0]![0] as PlayerIndex)
      : dealNextHand(onFinalMilestone, true);
  }

  // Nobody completed the final milestone: deal the next hand.
  return dealNextHand(scored, false);
}

/** Why the hand of `state` ended. In a race a lay down can end it, and `last`
 *  is the number of milestones. */
function handEndReason(state: GameState, last: number): HandEndReason {
  if (state.wentOut !== null) {
    return 'went-out';
  }
  if (state.race) {
    if (state.players.some((player) => player.laidDown && player.milestone === last - 1)) {
      return 'last-milestone';
    }
    if (state.players.every((player) => player.laidDown)) {
      return 'both-laid-down';
    }
  }
  return 'no-cards';
}

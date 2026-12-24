// The end of a hand: score the cards left in hand, advance the players who
// laid down, and deal the next hand — or end the game when a player completes
// the final milestone. All functions are pure: they return a new state and
// never mutate their input.

import { type GameEvent, type HandEndReason } from './actions.js';
import { type PointPart, faceOf, penaltyParts } from './cards.js';
import { getProfile } from './profiles.js';
import { type GameState, type PlayerIndex, type PlayerState, dealHand, other } from './state.js';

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
 *     - Both completed it: the player with the lower penalty total wins; with
 *       equal totals they play a sudden-death hand: `suddenDeath` becomes
 *       `true`, both players are set back to the final milestone and the next
 *       hand is dealt.
 *     - In a sudden-death hand the player who went out wins; when nobody went
 *       out, another sudden-death hand is dealt.
 *     A race scores no points, and its lay downs end the hand, so only one
 *     player can have completed the final milestone: there is no tie.
 *     A win sets `status` to `'finished'`, `winner`, `endReason` to
 *     `'completed'` and `step` to `'hand-over'`, emits a `gameEnded` event
 *     and deals no hand.
 *  5. Otherwise the next hand is dealt with the other player starting; `side`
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

  const first = state.players[0]!;
  const second = state.players[1]!;
  const parts: [PointPart[], PointPart[]] = [handParts(first), handParts(second)];
  const penalties: [number, number] = [handPoints(parts[0]), handPoints(parts[1])];
  const advanced: [boolean, boolean] = [first.laidDown, second.laidDown];

  /** The player with the penalty points of this hand added and, when they
   *  laid down, the next milestone. */
  const scorePlayer = (player: PlayerState, points: number): PlayerState => ({
    ...player,
    penalty: player.penalty + points,
    milestone: player.laidDown ? player.milestone + 1 : player.milestone,
  });

  const scored: [PlayerState, PlayerState] = [
    scorePlayer(first, penalties[0]),
    scorePlayer(second, penalties[1]),
  ];

  /** Both players back on the final milestone, for a sudden-death hand. */
  const onFinalMilestone: [PlayerState, PlayerState] = [
    { ...scored[0], milestone: last - 1 },
    { ...scored[1], milestone: last - 1 },
  ];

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

  /** Deals the next hand with `players` and `suddenDeath`, the other player
   *  starting, paired with the `handEnded` event of the hand that ended and
   *  the `handStarted` event of the hand that begins. */
  const dealNextHand = (
    players: [PlayerState, PlayerState],
    suddenDeath: boolean,
  ): { state: GameState; events: GameEvent[] } => {
    const next = dealHand(
      { ...state, players, suddenDeath, handNumber: state.handNumber + 1 },
      other(state.handStarter),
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

  // A player who completed the final milestone this hand.
  const done: [boolean, boolean] = [scored[0].milestone >= last, scored[1].milestone >= last];

  if (done[0] && !done[1]) {
    return gameWon(0);
  }
  if (done[1] && !done[0]) {
    return gameWon(1);
  }
  if (done[0] && done[1]) {
    // Both completed the final milestone in the same hand: the lower penalty
    // total wins; equal totals lead to a sudden-death hand.
    const totals: [number, number] = [scored[0].penalty, scored[1].penalty];
    if (totals[0] < totals[1]) {
      return gameWon(0);
    }
    if (totals[1] < totals[0]) {
      return gameWon(1);
    }
    return dealNextHand(onFinalMilestone, true);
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

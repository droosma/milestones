// The end of the game: a player who completes the final milestone wins, a tie
// is settled by the penalty totals and then by a sudden-death hand. Pure unit
// tests: states are built by editing a copy of the `newGame` output and
// setting `milestone`, `penalty`, `laidDown` and the hand fields directly, so
// the tests never have to play a whole game to reach the final hand.

import { describe, expect, it } from 'vitest';

import { type Action, applyAction } from './actions.js';
import { type ProfileId, PROFILES } from './profiles.js';
import { endHand } from './scoring.js';
import { type GameState, type PlayerIndex, allCardIds, newGame } from './state.js';
import { deckIds, n, sorted } from './test-helpers.js';

/** The profile's milestone count: the index one past the final milestone. */
const lastMilestone = (profileId: ProfileId): number => PROFILES[profileId].milestones.length;

describe('endHand winning', () => {
  it('ends the game when one player completes the final milestone', () => {
    const last = lastMilestone('express');
    const state = newGame('express', 'win-express', 0);
    const edited: GameState = {
      ...state,
      players: [
        { ...state.players[0]!, milestone: last - 1, laidDown: true, hand: [] }, // went out
        state.players[1]!,
      ],
      step: 'hand-over',
      wentOut: 0,
    };

    const { state: next, events } = endHand(edited);

    expect(next.status).toBe('finished');
    expect(next.winner).toBe(0);
    expect(next.endReason).toBe('completed');
    expect(next.step).toBe('hand-over');
    expect(next.players[0]!.milestone).toBe(last); // completed the final milestone
    expect(events).toEqual([
      {
        type: 'handEnded',
        handNumber: 1,
        wentOut: 0,
        reason: 'went-out',
        penalties: [0, expect.any(Number)],
        advanced: [true, false],
        parts: [expect.any(Array), expect.any(Array)],
      },
      { type: 'gameEnded', winner: 0 },
    ]);
    // No hand is dealt after the game ends.
    expect(events.some((event) => event.type === 'handStarted')).toBe(false);
  });

  it('settles both completing the final milestone by the lower penalty total', () => {
    const last = lastMilestone('standard');
    const state = newGame('standard', 'win-penalties', 0);
    // Both laid down the final milestone: totals 40 for player 0 and 50 + 5
    // = 55 for player 1. Player 0 went out and scores 0 this hand.
    const edited: GameState = {
      ...state,
      players: [
        { ...state.players[0]!, milestone: last - 1, laidDown: true, hand: [], penalty: 40 },
        {
          ...state.players[1]!,
          milestone: last - 1,
          laidDown: true,
          hand: [n('amber', 3)],
          penalty: 50,
        },
      ],
      step: 'hand-over',
      wentOut: 0,
    };

    const { state: next, events } = endHand(edited);

    expect(next.status).toBe('finished');
    expect(next.winner).toBe(0); // 40 beats 55
    expect(next.endReason).toBe('completed');
    expect(events).toEqual([
      {
        type: 'handEnded',
        handNumber: 1,
        wentOut: 0,
        reason: 'went-out',
        penalties: [0, 5],
        advanced: [true, true],
        parts: [expect.any(Array), expect.any(Array)],
      },
      { type: 'gameEnded', winner: 0 },
    ]);
  });

  it('plays a sudden-death hand when both complete the final milestone with equal penalties', () => {
    const last = lastMilestone('standard');
    const state = newGame('standard', 'tie-sudden-death', 0);
    // Both laid down the final milestone with equal totals of 40: player 0
    // scores 0, player 1 scores 5 and adds it to 35.
    const edited: GameState = {
      ...state,
      players: [
        { ...state.players[0]!, milestone: last - 1, laidDown: true, hand: [], penalty: 40 },
        {
          ...state.players[1]!,
          milestone: last - 1,
          laidDown: true,
          hand: [n('amber', 3)],
          penalty: 35,
        },
      ],
      step: 'hand-over',
      wentOut: 0,
    };

    const { state: next, events } = endHand(edited);

    expect(next.status).toBe('playing');
    expect(next.winner).toBeNull();
    expect(next.suddenDeath).toBe(true);
    // Both players are back on the final milestone for the sudden-death hand.
    expect(next.players[0]!.milestone).toBe(last - 1);
    expect(next.players[1]!.milestone).toBe(last - 1);
    expect(next.handNumber).toBe(2);
    expect(events).toEqual([
      {
        type: 'handEnded',
        handNumber: 1,
        wentOut: 0,
        reason: 'went-out',
        penalties: [0, 5],
        advanced: [true, true],
        parts: [expect.any(Array), expect.any(Array)],
      },
      { type: 'handStarted', handNumber: 2, starter: 1 },
    ]);
    expect(events.some((event) => event.type === 'gameEnded')).toBe(false);
    // The sudden-death hand is dealt from a fresh copy of the deck: every
    // card of the deck is in the game exactly once.
    expect(sorted(allCardIds(next))).toEqual(sorted(deckIds('standard')));
  });

  it('lets the player who went out win a sudden-death hand, even with a higher penalty total', () => {
    const last = lastMilestone('standard');
    const state = newGame('standard', 'sudden-death-win', 0);
    // The sudden-death hand: player 1 laid down the final milestone and went
    // out with a penalty total of 55, against 10 + 5 = 15 for player 0.
    const edited: GameState = {
      ...state,
      suddenDeath: true,
      players: [
        { ...state.players[0]!, milestone: last - 1, hand: [n('amber', 3)], penalty: 10 },
        { ...state.players[1]!, milestone: last - 1, laidDown: true, hand: [], penalty: 55 },
      ],
      step: 'hand-over',
      wentOut: 1,
    };

    const { state: next, events } = endHand(edited);

    expect(next.status).toBe('finished');
    expect(next.winner).toBe(1); // went out: the higher penalty total does not matter
    expect(next.endReason).toBe('completed');
    expect(next.step).toBe('hand-over');
    expect(events).toEqual([
      {
        type: 'handEnded',
        handNumber: 1,
        wentOut: 1,
        reason: 'went-out',
        penalties: [5, 0],
        advanced: [false, true],
        parts: [expect.any(Array), expect.any(Array)],
      },
      { type: 'gameEnded', winner: 1 },
    ]);
  });

  it('deals another sudden-death hand when the sudden-death hand ends with nobody going out', () => {
    const last = lastMilestone('standard');
    const state = newGame('standard', 'sudden-death-again', 0);
    // The piles ran dry: the sudden-death hand ends with nobody going out.
    // Player 0 laid down the final milestone but stays on it.
    const edited: GameState = {
      ...state,
      suddenDeath: true,
      drawPile: [],
      players: [{ ...state.players[0]!, milestone: last - 1, laidDown: true }, state.players[1]!],
      step: 'hand-over',
      wentOut: null,
    };

    const { state: next, events } = endHand(edited);

    expect(next.status).toBe('playing');
    expect(next.winner).toBeNull();
    expect(next.suddenDeath).toBe(true);
    expect(next.players[0]!.milestone).toBe(last - 1);
    expect(next.players[1]!.milestone).toBe(last - 1);
    expect(next.handNumber).toBe(2);
    expect(next.players[0]!.hand).toHaveLength(PROFILES.standard.handSize);
    expect(next.players[1]!.hand).toHaveLength(PROFILES.standard.handSize);
    expect(events[0]).toMatchObject({ type: 'handEnded', handNumber: 1, wentOut: null });
    expect(events[1]).toMatchObject({ type: 'handStarted', handNumber: 2 });
    expect(events.some((event) => event.type === 'gameEnded')).toBe(false);
    // The next sudden-death hand is dealt from a fresh copy of the deck.
    expect(sorted(allCardIds(next))).toEqual(sorted(deckIds('standard')));
  });

  it('refuses every action after the game ended', () => {
    const last = lastMilestone('standard');
    const state = newGame('standard', 'game-over', 0);
    const edited: GameState = {
      ...state,
      players: [
        { ...state.players[0]!, milestone: last - 1, laidDown: true, hand: [] },
        state.players[1]!,
      ],
      step: 'hand-over',
      wentOut: 0,
    };
    const finished = endHand(edited).state;
    expect(finished.status).toBe('finished');

    const actions: Action[] = [
      { type: 'draw', source: 'pile' },
      { type: 'layDown', groups: [] },
      { type: 'hit', cardId: 0, owner: 0, meldIndex: 0 },
      { type: 'discard', cardId: 0 },
    ];
    for (const player of [0, 1] as PlayerIndex[]) {
      for (const action of actions) {
        expect(applyAction(finished, player, action)).toEqual({ ok: false, error: 'game-over' });
      }
    }
  });

  it('never mutates the input state when the game ends', () => {
    const last = lastMilestone('express');
    const state = newGame('express', 'win-no-mutation', 0);
    const edited: GameState = {
      ...state,
      players: [
        { ...state.players[0]!, milestone: last - 1, laidDown: true, hand: [] },
        state.players[1]!,
      ],
      step: 'hand-over',
      wentOut: 0,
    };
    const snapshot = structuredClone(edited);
    endHand(edited);
    expect(edited).toEqual(snapshot);
  });
});

// The end of a hand: scoring, advancing and the next deal. Pure unit tests:
// states are built by editing a copy of the `newGame` output. `endHand`
// deals the next hand from a fresh copy of the deck, so the new hand always
// holds every card of the deck and the conservation checks compare against
// the full deck.

import { describe, expect, it } from 'vitest';

import { createDeck, faceOf, penaltyPoints } from './cards.js';
import { PROFILES } from './profiles.js';
import { endHand } from './scoring.js';
import { type GameState, allCardIds, newGame, duelOpponent } from './state.js';
import { block, deckIds, n, sorted, wild } from './test-helpers.js';

describe('endHand scoring', () => {
  it('scores the hand of the player who did not go out: 5 + 10 + 15 + 25 = 55', () => {
    const state = newGame('standard', 'score-hand', 0);
    const edited: GameState = {
      ...state,
      players: [
        { ...state.players[0]!, hand: [] }, // went out with no cards: scores 0
        { ...state.players[1]!, hand: [n('amber', 3), n('teal', 11), block(), wild()] },
      ],
      step: 'hand-over',
      wentOut: 0,
    };

    const { state: next, events } = endHand(edited);

    expect(events).toEqual([
      {
        type: 'handEnded',
        handNumber: 1,
        wentOut: 0,
        reason: 'went-out',
        penalties: [0, 55],
        advanced: [false, false],
        parts: [
          [],
          [
            { kind: 'wild', count: 1, value: 25 },
            { kind: 'block', count: 1, value: 15 },
            { kind: 'high', count: 1, value: 10 },
            { kind: 'low', count: 1, value: 5 },
          ],
        ],
      },
      { type: 'handStarted', handNumber: 2, starter: 1 },
    ]);
    expect(next.players[0]!.penalty).toBe(0);
    expect(next.players[1]!.penalty).toBe(55);
  });

  it('adds the hand points to the penalty totals so far', () => {
    const state = newGame('standard', 'penalty-so-far', 0);
    const edited: GameState = {
      ...state,
      players: [
        { ...state.players[0]!, hand: [n('amber', 3)], penalty: 10 },
        { ...state.players[1]!, hand: [n('amber', 3)], penalty: 20 },
      ],
    };

    const { state: next } = endHand(edited);
    expect(next.players[0]!.penalty).toBe(15);
    expect(next.players[1]!.penalty).toBe(25);
  });

  it('does not score the cards in laid-down melds', () => {
    const state = newGame('standard', 'melds-not-scored', 0);
    const meldCard = state.players[0]!.hand[0]!;
    const edited: GameState = {
      ...state,
      players: [
        {
          ...state.players[0]!,
          hand: [], // went out: the meld holds the cards, the hand is empty
          laidDown: true,
          melds: [
            {
              kind: 'set',
              cards: [meldCard],
              faces: [meldCard.front],
              value: meldCard.front.kind === 'number' ? meldCard.front.value : null,
              color: meldCard.front.kind === 'number' ? meldCard.front.color : null,
              start: null,
              end: null,
            },
          ],
        },
        state.players[1]!,
      ],
      step: 'hand-over',
      wentOut: 0,
    };

    const { state: next, events } = endHand(edited);
    expect(next.players[0]!.penalty).toBe(0);
    expect(next.players[0]!.milestone).toBe(1); // laid down: advances
    expect(events[0]).toMatchObject({ type: 'handEnded', penalties: [0, expect.any(Number)] });
  });

  it('scores the side in play in Flip: a wild-side Star is 20', () => {
    // A real Flip card whose two sides score differently: a wild-side Star
    // (20 points) against a color-side number (5 points): card 12 of the
    // Flip deck, amber 7 on the color side.
    const scoring = PROFILES.flip.scoring;
    const card = createDeck('flip').find(
      (flip) =>
        flip.back !== null &&
        flip.back.kind === 'wild' &&
        penaltyPoints(faceOf(flip, 'color'), scoring) !==
          penaltyPoints(faceOf(flip, 'wild'), scoring),
    );
    expect(card, 'no Flip card whose sides score differently').toBeDefined();
    expect(penaltyPoints(faceOf(card!, 'wild'), scoring)).toBe(20);
    expect(penaltyPoints(faceOf(card!, 'color'), scoring)).not.toBe(20);

    const state = newGame('flip', 'flip-score', 0);
    const onWildSide: GameState = {
      ...state,
      side: 'wild', // the side in play when the hand ends
      players: [
        { ...state.players[0]!, hand: [] },
        { ...state.players[1]!, hand: [card!] },
      ],
      step: 'hand-over',
      wentOut: 0,
    };

    const { state: next, events } = endHand(onWildSide);
    expect(events[0]).toMatchObject({
      type: 'handEnded',
      wentOut: 0,
      reason: 'went-out',
      penalties: [0, 20],
    });
    expect(next.players[1]!.penalty).toBe(20);

    // The color side of the same hand scores the color-side face instead.
    const onColorSide = endHand({ ...onWildSide, side: 'color' });
    expect(onColorSide.events[0]).toMatchObject({
      penalties: [0, penaltyPoints(faceOf(card!, 'color'), scoring)],
    });
  });

  it('scores and deals when the hand ends with an empty pile and nobody went out', () => {
    // The empty-pile path of applyDraw ends the hand this way: wentOut null.
    const state = newGame('standard', 'empty-pile-end', 0);
    const edited: GameState = { ...state, drawPile: [], step: 'hand-over' };

    const { state: next, events } = endHand(edited);
    expect(events[0]).toMatchObject({ type: 'handEnded', handNumber: 1, wentOut: null });
    expect(next.handNumber).toBe(2);
    expect(next.players[0]!.hand).toHaveLength(PROFILES.standard.handSize);
    expect(next.players[1]!.hand).toHaveLength(PROFILES.standard.handSize);
    expect(next.players[0]!.penalty).toBeGreaterThan(0);
    expect(next.players[1]!.penalty).toBeGreaterThan(0);
    expect(sorted(allCardIds(next))).toEqual(sorted(deckIds('standard')));
  });
});

describe('endHand advancing', () => {
  it('advances every player who laid down', () => {
    const state = newGame('standard', 'advance-both', 0);
    const edited: GameState = {
      ...state,
      players: [
        { ...state.players[0]!, laidDown: true, milestone: 0 },
        { ...state.players[1]!, laidDown: true, milestone: 2 },
      ],
      step: 'hand-over',
      wentOut: 0,
    };

    const { state: next, events } = endHand(edited);
    expect(events[0]).toMatchObject({ advanced: [true, true] });
    expect(next.players[0]!.milestone).toBe(1);
    expect(next.players[1]!.milestone).toBe(3);
  });

  it('leaves the player who did not lay down on the same milestone', () => {
    const state = newGame('standard', 'advance-one', 0);
    const edited: GameState = {
      ...state,
      players: [
        { ...state.players[0]!, laidDown: true, milestone: 0 },
        { ...state.players[1]!, laidDown: false, milestone: 4 },
      ],
      step: 'hand-over',
      wentOut: 0,
    };

    const { state: next, events } = endHand(edited);
    expect(events[0]).toMatchObject({ advanced: [true, false] });
    expect(next.players[0]!.milestone).toBe(1);
    expect(next.players[1]!.milestone).toBe(4);
  });
});

describe('endHand the next hand', () => {
  it('deals full hands, handNumber 2, the other player starting and side color', () => {
    const state = newGame('standard', 'next-hand', 0);
    expect(state.handStarter).toBe(0);

    const { state: next, events } = endHand(state);

    expect(next.handNumber).toBe(2);
    expect(next.handStarter).toBe(duelOpponent(state.handStarter, 2));
    expect(next.side).toBe('color');
    expect(next.step).toBe('draw');
    expect(next.current).toBe(next.handStarter);
    expect(next.wentOut).toBeNull();
    expect(next.drawnCardId).toBeNull();
    expect(next.reshufflesThisHand).toBe(0);
    expect(next.players[0]!.hand).toHaveLength(PROFILES.standard.handSize);
    expect(next.players[1]!.hand).toHaveLength(PROFILES.standard.handSize);
    expect(next.players[0]!.melds).toEqual([]);
    expect(next.players[1]!.melds).toEqual([]);
    expect(next.players[0]!.laidDown).toBe(false);
    expect(next.players[1]!.laidDown).toBe(false);
    // The events come in order: the hand that ended, then the hand that began.
    expect(events).toEqual([
      {
        type: 'handEnded',
        handNumber: 1,
        wentOut: null,
        reason: 'no-cards',
        penalties: [expect.any(Number), expect.any(Number)],
        advanced: [false, false],
        parts: [expect.any(Array), expect.any(Array)],
      },
      { type: 'handStarted', handNumber: 2, starter: 1 },
    ]);
  });

  it('flips the starter the other way when the other player started', () => {
    const state = newGame('standard', 'next-hand-b', 1);
    const { state: next, events } = endHand(state);
    expect(next.handStarter).toBe(0);
    expect(events[1]).toMatchObject({ type: 'handStarted', handNumber: 2, starter: 0 });
  });

  it('deals hand after hand: the third hand starts with the first starter', () => {
    const first = newGame('standard', 'many-hands', 0);
    const second = endHand(first).state;
    const third = endHand(second).state;
    expect(third.handNumber).toBe(3);
    expect(third.handStarter).toBe(0);
    expect(sorted(allCardIds(third))).toEqual(sorted(deckIds('standard')));
  });

  it('never ends the game', () => {
    const state = newGame('standard', 'never-finished', 0);
    const { state: next } = endHand(state);
    expect(next.status).toBe('playing');
    expect(next.winner).toBeNull();
    expect(next.endReason).toBeNull();
    expect(next.suddenDeath).toBe(false);
  });
});

describe('endHand purity', () => {
  it('keeps every card of the deck exactly once in the new hand', () => {
    const state = newGame('standard', 'score-conservation', 0);
    const { state: next } = endHand(state);
    expect(sorted(allCardIds(next))).toEqual(sorted(deckIds('standard')));
    expect(new Set(allCardIds(next)).size).toBe(createDeck('classic').length);
  });

  it('is deterministic for the same state', () => {
    const state = newGame('express', 'score-determinism', 1);
    expect(endHand(state)).toEqual(endHand(state));
  });

  it('never mutates the input state', () => {
    const state = newGame('standard', 'score-no-mutation', 0);
    const snapshot = structuredClone(state);
    endHand(state);
    expect(state).toEqual(snapshot);
  });
});

// How the penalty points of a hand are made up: the parts per kind.

import { describe, expect, it } from 'vitest';

import { type Face, faceOf, penaltyParts, penaltyPoints } from './cards.js';
import { PROFILES } from './profiles.js';
import { endHand } from './scoring.js';
import { simulateGame } from './simulate.js';
import { type GameState, newGame } from './state.js';
import { block, n, wild } from './test-helpers.js';

const faces = (cards: readonly Parameters<typeof faceOf>[0][]): Face[] =>
  cards.map((card) => faceOf(card, 'color'));

describe('penaltyParts', () => {
  it.each(['standard', 'express'] as const)('counts each kind of %s, highest first', (mode) => {
    const hand = faces([
      n('amber', 1),
      n('teal', 9),
      n('violet', 3),
      n('coral', 10),
      n('amber', 12),
      wild(),
      block(),
    ]);

    expect(penaltyParts(hand, PROFILES[mode].scoring)).toEqual([
      { kind: 'wild', count: 1, value: 25 },
      { kind: 'block', count: 1, value: 15 },
      { kind: 'high', count: 2, value: 10 },
      { kind: 'low', count: 3, value: 5 },
    ]);
  });

  it('has only the kinds that are there, and none for an empty hand', () => {
    const { scoring } = PROFILES.standard;

    expect(penaltyParts(faces([wild(), wild()]), scoring)).toEqual([
      { kind: 'wild', count: 2, value: 25 },
    ]);
    expect(penaltyParts([], scoring)).toEqual([]);
  });

  it.each(['color', 'wild'] as const)('counts the Flip faces of the %s side', (side) => {
    const state = newGame('flip', 'flip-parts', 0);
    const cards = [...state.drawPile, ...state.players[0]!.hand];
    const hand = cards.map((card) => faceOf(card, side));
    const { scoring } = PROFILES.flip;

    const parts = penaltyParts(hand, scoring);

    expect(parts.map(({ kind, value }) => [kind, value])).toEqual([
      ['wild', 20],
      ['high', 10],
      ['low', 5],
    ]);
    expect(parts.reduce((sum, { count }) => sum + count, 0)).toBe(hand.length);
    const next = endHand({
      ...state,
      side,
      players: [state.players[0]!, { ...state.players[1]!, hand: cards }],
    });
    expect(next.events[0]).toMatchObject({ parts: [expect.any(Array), parts] });
  });

  it.each(['standard', 'express', 'flip'] as const)(
    'adds up to the penalties over simulated games of %s',
    (mode) => {
      for (let game = 0; game < 3; game++) {
        const { final } = simulateGame(mode, `parts-${game}`);
        // The last state holds the hands that ended the game.
        const { scoring } = PROFILES[mode];
        const state: GameState = { ...final, status: 'playing' };
        const [handEnded] = endHand(state).events;
        expect(handEnded?.type).toBe('handEnded');
        if (handEnded?.type !== 'handEnded') continue;
        for (const seat of [0, 1] as const) {
          const sum = handEnded.parts![seat]!.reduce((total, p) => total + p.count * p.value, 0);
          const cards = state.players[seat]!.hand;
          expect(sum).toBe(handEnded.penalties[seat]!);
          expect(sum).toBe(
            cards.reduce(
              (total, card) => total + penaltyPoints(faceOf(card, state.side), scoring),
              0,
            ),
          );
        }
      }
    },
  );

  it('is not part of a race', () => {
    const state = newGame('standard', 'race-parts', 0, { race: true });

    const [handEnded] = endHand(state).events;

    expect(handEnded).not.toHaveProperty('parts');
  });
});

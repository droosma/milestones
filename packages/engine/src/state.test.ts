import { describe, expect, it } from 'vitest';

import { createDeck, faceOf } from './cards.js';
import { PROFILES } from './profiles.js';
import {
  type GameState,
  allCardIds,
  dealHand,
  duelOpponent,
  newGame,
  nextSeat,
  otherSeats,
} from './state.js';
import { PROFILE_IDS, deckIds, sorted } from './test-helpers.js';

describe('the seats', () => {
  it('go round the table in order', () => {
    expect([nextSeat(0, 2), nextSeat(1, 2), nextSeat(5, 6)]).toEqual([1, 0, 0]);
    expect(otherSeats(2, 4)).toEqual([3, 0, 1]);
  });

  it('have one opponent only in a duel', () => {
    expect([duelOpponent(0, 2), duelOpponent(1, 2)]).toEqual([1, 0]);
    expect(() => duelOpponent(0, 3)).toThrow('a duel has 2 players, not 3');
  });
});

describe('newGame', () => {
  it.each([
    ['express', 1],
    ['express', 4],
    ['express', 6],
    ['standard', 1],
    ['standard', 7],
    ['flip', 7],
    ['flip', 2.5],
  ] as const)('%s refuses %s players', (mode, players) => {
    expect(() => newGame(mode, 'seats', 0, { players })).toThrow(`a ${mode} game has 2 to`);
  });

  it.each(PROFILE_IDS)('%s deals handSize cards each, flips one discard, keeps the rest', (id) => {
    const { handSize } = PROFILES[id];
    const state = newGame(id, 'deal-test', 0);
    expect(state.players[0]!.hand).toHaveLength(handSize);
    expect(state.players[1]!.hand).toHaveLength(handSize);
    expect(state.discardPile).toHaveLength(1);
    expect(state.drawPile).toHaveLength(createDeck(PROFILES[id].deck).length - handSize * 2 - 1);
  });

  it('deals the expected pile sizes of DESIGN.md section 5', () => {
    const state = newGame('standard', 'sizes', 1);
    expect(state.players[0]!.hand).toHaveLength(10);
    expect(state.players[1]!.hand).toHaveLength(10);
    expect(state.discardPile).toHaveLength(1);
    expect(state.drawPile).toHaveLength(87);

    const express = newGame('express', 'sizes', 0);
    expect(express.players[0]!.hand).toHaveLength(5);
    expect(express.players[1]!.hand).toHaveLength(5);
    expect(express.discardPile).toHaveLength(1);
    expect(express.drawPile).toHaveLength(43);

    const flip = newGame('flip', 'sizes', 0);
    expect(flip.players[0]!.hand).toHaveLength(10);
    expect(flip.players[1]!.hand).toHaveLength(10);
    expect(flip.discardPile).toHaveLength(1);
    expect(flip.drawPile).toHaveLength(83);
  });

  it.each(PROFILE_IDS)('%s keeps every card of the deck exactly once', (id) => {
    const state = newGame(id, 'conservation', 0);
    expect(sorted(allCardIds(state))).toEqual(sorted(deckIds(id)));
    expect(new Set(allCardIds(state)).size).toBe(createDeck(PROFILES[id].deck).length);
  });

  it.each(PROFILE_IDS)('%s is deep-equal for the same seed and starter', (id) => {
    expect(newGame(id, 'same-seed', 1)).toEqual(newGame(id, 'same-seed', 1));
  });

  it.each(PROFILE_IDS)('%s gives different seeds different hands', (id) => {
    const a = newGame(id, 'hand-a', 0);
    const b = newGame(id, 'hand-b', 0);
    expect(a.players[0]!.hand.map((card) => card.id)).not.toEqual(
      b.players[0]!.hand.map((card) => card.id),
    );
  });

  it.each(PROFILE_IDS)('%s starts with side color and a fresh hand', (id) => {
    const starter = id === 'flip' ? 1 : 0;
    const state = newGame(id, 'fresh', starter);
    expect(state.profileId).toBe(id);
    expect(state.side).toBe('color');
    expect(state.step).toBe('draw');
    expect(state.handNumber).toBe(1);
    expect(state.handStarter).toBe(starter);
    expect(state.drawnCardId).toBeNull();
    expect(state.wentOut).toBeNull();
    expect(state.reshufflesThisHand).toBe(0);
    expect(state.suddenDeath).toBe(false);
    expect(state.status).toBe('playing');
    expect(state.winner).toBeNull();
    expect(state.endReason).toBeNull();
    for (const player of state.players) {
      expect(player.milestone).toBe(0);
      expect(player.penalty).toBe(0);
      expect(player.timeoutsInARow).toBe(0);
      expect(player.laidDown).toBe(false);
      expect(player.melds).toEqual([]);
    }
  });

  it('lets the starter play unless the first discard is a block', () => {
    // Loop over seeds until one flips a block (the classic deck has 4 of 108).
    let blockSeed: string | null = null;
    for (let i = 0; i < 100; i++) {
      const seed = `seed-${i}`;
      const state = newGame('standard', seed, 0);
      const topIsBlock = faceOf(state.discardPile[0]!, 'color').kind === 'block';
      if (topIsBlock) {
        blockSeed = seed;
        expect(state.current).toBe(duelOpponent(0, 2));
      } else {
        expect(state.current).toBe(0);
      }
    }
    expect(blockSeed, 'no block flipped in the first 100 seeds').not.toBeNull();
  });

  it('survives a JSON round trip unchanged', () => {
    for (const id of PROFILE_IDS) {
      const state: GameState = newGame(id, 'json-round-trip', 0);
      expect(JSON.parse(JSON.stringify(state))).toEqual(state);
    }
  });
});

describe('dealHand', () => {
  it('keeps the milestone, penalty and timeout counters across hands', () => {
    const first = newGame('standard', 'next-hand', 0);
    const progressed: GameState = {
      ...first,
      players: [
        { ...first.players[0]!, milestone: 2, penalty: 15, timeoutsInARow: 1 },
        { ...first.players[1]!, milestone: 1, penalty: 5, timeoutsInARow: 0 },
      ],
      handNumber: 1,
    };
    const second = dealHand(progressed, 1);
    expect(second.players[0]!.milestone).toBe(2);
    expect(second.players[0]!.penalty).toBe(15);
    expect(second.players[0]!.timeoutsInARow).toBe(1);
    expect(second.players[1]!.milestone).toBe(1);
    expect(second.players[1]!.penalty).toBe(5);
    expect(second.handStarter).toBe(1);
    expect(second.step).toBe('draw');
    expect(second.reshufflesThisHand).toBe(0);
    expect(second.players[0]!.hand).toHaveLength(10);
    expect(second.players[1]!.hand).toHaveLength(10);
    expect(sorted(allCardIds(second))).toEqual(sorted(deckIds('standard')));
  });

  it('is deterministic for the same state', () => {
    const state = newGame('express', 'deal-again', 1);
    expect(dealHand(state, 0)).toEqual(dealHand(state, 0));
  });
});

describe('allCardIds', () => {
  it('includes the cards in laid-down melds', () => {
    const state = newGame('standard', 'meld-conservation', 0);
    const [meldCard] = state.players[0]!.hand.splice(0, 1);
    const withMeld: GameState = {
      ...state,
      players: [
        {
          ...state.players[0]!,
          melds: [
            {
              kind: 'set',
              cards: [meldCard!],
              faces: [meldCard!.front],
              value: meldCard!.front.kind === 'number' ? meldCard!.front.value : null,
              color: meldCard!.front.kind === 'number' ? meldCard!.front.color : null,
              start: null,
              end: null,
            },
          ],
        },
        state.players[1]!,
      ],
    };
    expect(sorted(allCardIds(withMeld))).toEqual(sorted(deckIds('standard')));
  });
});

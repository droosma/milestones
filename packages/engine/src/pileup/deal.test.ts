import { describe, expect, it } from 'vitest';
import { createPileDeck } from './cards.js';
import { addsToPenalty } from './rules.js';
import { type PileState, allPileCardIds } from './state.js';
import { newPileGame } from './table.js';

const SIZES = [2, 3, 6] as const;

function opening(
  kind: string,
  players: number,
  wanted: (state: PileState) => boolean = () => true,
) {
  for (let seed = 0; seed < 5000; seed++) {
    const state = newPileGame(`open-${seed}`, 1, { players });
    if (state.discardPile[0]!.face.kind === kind && wanted(state)) {
      return state;
    }
  }
  throw new Error(`no seed opens with ${kind}`);
}

const sizes = (state: PileState) => state.players.map((player) => player.hand.length);

describe('the deck', () => {
  it('has 108 cards', () => {
    const counts = new Map<string, number>();
    for (const { face } of createPileDeck()) {
      const key = face.kind === 'number' ? `number-${face.value}` : face.kind;
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }
    expect(createPileDeck()).toHaveLength(108);
    expect(counts.get('number-0')).toBe(4);
    for (let value = 1; value <= 9; value++) {
      expect(counts.get(`number-${value}`)).toBe(8);
    }
    for (const kind of ['block', 'turn', 'plusTwo']) {
      expect(counts.get(kind)).toBe(8);
    }
    expect(counts.get('wild')).toBe(4);
    expect(counts.get('wildFour')).toBe(4);
  });
});

describe.each(SIZES)('the deal for %i players', (players) => {
  it('gives 7 cards each, opens the pile and keeps all cards', () => {
    const state = opening('number', players);
    expect(sizes(state)).toEqual(Array(players).fill(7));
    expect(state.discardPile).toHaveLength(1);
    expect(state.drawPile).toHaveLength(108 - 7 * players - 1);
    expect(state.color).toBe(state.discardPile[0]!.face.color);
    expect(state.current).toBe(1);
    expect(state.passOn).toBe(true);
    expect(new Set(allPileCardIds(state)).size).toBe(108);
  });

  it('never opens with a Wild +4', () => {
    for (let seed = 0; seed < 600; seed++) {
      const state = newPileGame(`four-${seed}`, 0, { players });
      expect(state.discardPile[0]!.face.kind).not.toBe('wildFour');
    }
  });

  it('opens with a Wild: no color, the starter begins and may play any card', () => {
    const state = opening('wild', players);
    expect(state.color).toBeNull();
    expect(state.current).toBe(1);
  });

  it('opens with a Block: the starter loses the turn', () => {
    expect(opening('block', players).current).toBe(2 % players);
  });

  it('opens with a Turn', () => {
    const state = opening('turn', players);
    expect(state.current).toBe(0);
    expect(state.direction).toBe(players === 2 ? 1 : -1);
  });

  it('opens with a +2: a starter who can add faces 2', () => {
    const state = opening('plusTwo', players, (table) => table.penalty !== null);
    expect(state.penalty).toEqual({ count: 2, kind: 'plusTwo' });
    expect(state.current).toBe(1);
    expect(state.players[1]!.hand.some((card) => addsToPenalty(state, card))).toBe(true);
  });

  it('opens with a +2: a starter who cannot add takes 2 and loses the turn', () => {
    const state = opening('plusTwo', players, (table) => table.penalty === null);
    expect(sizes(state)[1]).toBe(9);
    expect(state.current).toBe(2 % players);
  });
});

describe('newPileGame', () => {
  it('makes a game without passing on and a race when asked', () => {
    const state = newPileGame('options', 0, { passOn: false, race: true });
    expect(state.passOn).toBe(false);
    expect(state.race).toBe(true);
  });

  it.each([1, 7, 2.5])('refuses %s players', (players) => {
    expect(() => newPileGame('seats', 0, { players })).toThrow('2 to 6 players');
  });
});

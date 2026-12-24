import { describe, expect, it } from 'vitest';

import { applyAction } from './actions.js';
import { type Card, createDeck, faceOf } from './cards.js';
import { hit, hitPair, pairHits } from './hits.js';
import { type LaidMeld, formMeld } from './melds.js';
import { type GameState, newGame, type PlayerIndex } from './state.js';

const deck = createDeck('classic');

/** A fresh card dealer: every call hands out another card of the deck. */
function dealer() {
  const used = new Set<number>();
  const take = (matches: (card: Card) => boolean): Card => {
    const card = deck.find((c) => !used.has(c.id) && matches(c))!;
    used.add(card.id);
    return card;
  };
  return {
    n: (value: number): Card =>
      take((c) => {
        const face = faceOf(c, 'color');
        return face.kind === 'number' && face.value === value;
      }),
    wild: (): Card => take((c) => faceOf(c, 'color').kind === 'wild'),
    block: (): Card => take((c) => faceOf(c, 'color').kind === 'block'),
  };
}

function pairRun(d: ReturnType<typeof dealer>, ...values: number[]): LaidMeld {
  const formed = formMeld(
    { kind: 'pairRun', size: values.length },
    values.map((value) => d.n(value)),
    'color',
  );
  if (!formed.ok) throw new Error(formed.error);
  return formed.value;
}

const valuesOf = (meld: LaidMeld): (number | 'wild')[] =>
  meld.faces.map((face) => (face.kind === 'number' ? face.value : 'wild'));

describe('hitPair', () => {
  it('adds two cards of the next number at the high or the low end', () => {
    const d = dealer();
    const meld = pairRun(d, 9, 9, 10, 10);
    const high = hitPair(meld, [d.n(11), d.n(11)], 'color');
    expect(high.ok && [high.value.start, high.value.end]).toEqual([9, 11]);
    expect(high.ok && valuesOf(high.value)).toEqual([9, 9, 10, 10, 11, 11]);
    const low = hitPair(meld, [d.n(8), d.n(8)], 'color');
    expect(low.ok && [low.value.start, low.value.end]).toEqual([8, 10]);
    expect(low.ok && valuesOf(low.value)).toEqual([8, 8, 9, 9, 10, 10]);
    expect(valuesOf(meld)).toEqual([9, 9, 10, 10]);
  });

  it('takes a number with a wild in either order, the number first', () => {
    const d = dealer();
    const meld = pairRun(d, 9, 9, 10, 10);
    const result = hitPair(meld, [d.wild(), d.n(11)], 'color');
    expect(result.ok && result.value.end).toBe(11);
    expect(result.ok && valuesOf(result.value)).toEqual([9, 9, 10, 10, 11, 'wild']);
  });

  it('refuses every other pair', () => {
    const d = dealer();
    const meld = pairRun(d, 9, 9, 10, 10);
    const eleven = d.n(11);
    const refused: [Card, Card][] = [
      [eleven, d.n(8)],
      [d.wild(), d.wild()],
      [d.n(12), d.n(12)],
      [d.n(10), d.n(10)],
      [d.n(7), d.wild()],
      [eleven, eleven],
    ];
    for (const cards of refused) {
      expect(hitPair(meld, cards, 'color')).toEqual({ ok: false, error: 'card-does-not-fit' });
    }
    expect(hitPair(meld, [d.n(11), d.block()], 'color')).toEqual({
      ok: false,
      error: 'contains-block',
    });
  });

  it('stays within 1 to 12', () => {
    const d = dealer();
    const top = hitPair(pairRun(d, 10, 10, 11, 11), [d.n(12), d.n(12)], 'color');
    expect(top.ok && top.value.end).toBe(12);
    const bottom = hitPair(pairRun(d, 2, 2, 3, 3), [d.n(1), d.n(1)], 'color');
    expect(bottom.ok && bottom.value.start).toBe(1);
    // There is no 0 or 13 card, so a hand-made meld with wilds checks the bounds.
    const full: LaidMeld = { ...pairRun(d, 1, 1, 2, 2), end: 12 };
    expect(hitPair(full, [d.wild(), d.n(12)], 'color').ok).toBe(false);
  });

  it('refuses every other kind of meld', () => {
    const d = dealer();
    const run = formMeld({ kind: 'run', size: 3 }, [d.n(8), d.n(9), d.n(10)], 'color');
    expect(run.ok && hitPair(run.value, [d.n(11), d.n(11)], 'color').ok).toBe(false);
  });

  it('lets one run take both a pair and a single card', () => {
    const d = dealer();
    const paired = hitPair(pairRun(d, 9, 9, 10, 10), [d.n(11), d.n(11)], 'color');
    if (!paired.ok) throw new Error(paired.error);
    const single = hit(paired.value, d.n(11), 'color');
    expect(single.ok && valuesOf(single.value)).toEqual([9, 9, 10, 10, 11, 11, 11]);
  });
});

describe('pairHits', () => {
  it('takes a second number card before a wild', () => {
    const d = dealer();
    const meld = pairRun(d, 9, 9, 10, 10);
    const [first, wild, second] = [d.n(11), d.wild(), d.n(11)];
    expect(pairHits(meld, first, [first, wild, second], 'color')).toEqual([
      { end: 'high', value: 11, partnerId: second.id, withWild: false },
    ]);
    expect(pairHits(meld, first, [first, wild], 'color')).toEqual([
      { end: 'high', value: 11, partnerId: wild.id, withWild: true },
    ]);
    expect(pairHits(meld, first, [first], 'color')).toEqual([]);
    // With two 11s in hand the wild is not needed, so it offers no pair.
    expect(pairHits(meld, wild, [first, wild, second], 'color')).toEqual([]);
  });

  it('offers a wild a pair at both ends', () => {
    const d = dealer();
    const meld = pairRun(d, 9, 9, 10, 10);
    const [wild, low, high] = [d.wild(), d.n(8), d.n(11)];
    expect(pairHits(meld, wild, [wild, high, low], 'color')).toEqual([
      { end: 'low', value: 8, partnerId: low.id, withWild: true },
      { end: 'high', value: 11, partnerId: high.id, withWild: true },
    ]);
  });
});

describe('a hit action with a pair', () => {
  const d = dealer();
  const meld = pairRun(d, 9, 9, 10, 10);
  const [first, second, other] = [d.n(11), d.n(11), d.n(3)];

  /** A play step of player 0, with the run of pairs on the table of `owner`. */
  function game(owner: PlayerIndex, hand: Card[], laidDown = true): GameState {
    const base = newGame('express', 'seed', 0);
    const players = base.players.map((player, seat) => ({
      ...player,
      hand: seat === 0 ? hand : player.hand,
      melds: seat === owner ? [meld] : [],
      laidDown: seat === 0 ? laidDown : true,
    })) as GameState['players'];
    return { ...base, players, current: 0, step: 'play' };
  }

  const action = (owner: PlayerIndex, secondCardId: number = second.id) =>
    ({ type: 'hit', cardId: first.id, secondCardId, owner, meldIndex: 0 }) as const;

  it.each([0, 1] as const)('moves both cards onto the run of seat %i', (owner) => {
    const result = applyAction(game(owner, [first, second, other]), 0, action(owner));
    if (!result.ok) throw new Error(result.error);
    expect(result.value.state.players[0]!.hand).toEqual([other]);
    expect(result.value.state.players[owner]!.melds[0]!.end).toBe(11);
    expect(result.value.events).toEqual([
      {
        type: 'hit',
        player: 0,
        owner,
        meldIndex: 0,
        cardId: first.id,
        secondCardId: second.id,
      },
    ]);
  });

  it('ends the hand when the pair was the whole hand', () => {
    const result = applyAction(game(0, [first, second]), 0, action(0));
    expect(result.ok && result.value.events.map((event) => event.type).slice(0, 3)).toEqual([
      'hit',
      'wentOut',
      'handEnded',
    ]);
  });

  it('refuses a single card of the next number, a bad second card and no lay down', () => {
    const state = game(0, [first, second, other]);
    const single = { type: 'hit', cardId: first.id, owner: 0, meldIndex: 0 } as const;
    expect(applyAction(state, 0, single)).toEqual({ ok: false, error: 'card-does-not-fit' });
    expect(applyAction(state, 0, action(0, 9999))).toEqual({
      ok: false,
      error: 'card-not-in-hand',
    });
    expect(applyAction(state, 0, action(0, first.id))).toEqual({
      ok: false,
      error: 'duplicate-card',
    });
    expect(applyAction(game(1, [first, second], false), 0, action(1))).toEqual({
      ok: false,
      error: 'must-lay-down-first',
    });
  });
});

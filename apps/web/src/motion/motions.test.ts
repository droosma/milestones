import { describe, expect, it } from 'vitest';

import { createFakeGameClient, type TableView } from '../data/game';
import {
  type Motion,
  type Picture,
  type Place,
  type Zone,
  cardsOf,
  finalMove,
  motionsBetween,
} from './motions';

const base = createFakeGameClient('standard-hand3').view();
const card = (id: number): TableView['you']['hand'][number] => ({
  id,
  front: { kind: 'block' },
  back: null,
});

type Table = {
  hand?: number[];
  theirs?: number;
  melds?: number[];
  discard?: number[];
  side?: TableView['side'];
};

/** A picture of a table; every zone is a row, a card every 10 px. */
function picture({
  hand = [1, 2, 3],
  theirs = 3,
  melds = [],
  discard = [9],
  side = 'color',
}: Table = {}): Picture {
  const top = discard[discard.length - 1];
  const places: [string, Place][] = [];
  const put = (key: string, zone: Zone, index: number, row: number): void => {
    places.push([key, { zone, rect: { left: index * 10, top: row, width: 8, height: 12 } }]);
  };
  for (let i = 0; i < theirs; i++) put(`theirs-${i}`, 'theirs', i, 0);
  put('draw', 'draw', 0, 100);
  if (top !== undefined) put(`card-${top}`, 'discard', 5, 100);
  melds.forEach((id, i) => put(`card-${id}`, 'melds', i, 200));
  hand.forEach((id, i) => put(`card-${id}`, 'hand', i, 300));
  return {
    view: {
      ...base,
      side,
      you: {
        ...base.you,
        hand: hand.map(card),
        melds: [],
      },
      opponents: [{ ...base.opponents[0]!, handCount: theirs }],
      discardTop: top === undefined ? null : card(top),
      discardCount: discard.length,
    },
    places: new Map(places),
  };
}

/** `from` and `key` of the flights, by the place they start on. */
function flights(before: Picture, after: Picture, dealing = false) {
  const places = [...before.places, ...after.places];
  return motionsBetween(before, after, dealing)
    .filter((motion): motion is Extract<Motion, { type: 'fly' }> => motion.type === 'fly')
    .map(({ key, from, back, duration }) => ({
      key,
      from: places.find(([, place]) => place.rect === from)?.[0],
      back,
      duration,
    }));
}

describe('your moves', () => {
  it('draws from the pile, turning over, and from the discard pile straight', () => {
    expect(flights(picture(), picture({ hand: [1, 2, 3, 4] }))).toEqual([
      { key: 'card-4', from: 'draw', back: 'draw', duration: 520 },
    ]);
    expect(
      flights(picture({ discard: [8, 9] }), picture({ hand: [1, 2, 3, 9], discard: [8] })),
    ).toEqual([{ key: 'card-9', from: 'card-9', back: null, duration: 520 }]);
  });

  it('discards from the hand and the other cards close the gap', () => {
    const after = picture({ hand: [1, 3], discard: [9, 2] });
    expect(flights(picture(), after)).toEqual([
      { key: 'card-2', from: 'card-2', back: null, duration: 420 },
    ]);
    expect(motionsBetween(picture(), after, false)).toContainEqual({
      type: 'slide',
      key: 'card-3',
      from: { left: 20, top: 300, width: 8, height: 12 },
      duration: 260,
    });
  });

  it('lays down and adds a card from the hand', () => {
    expect(flights(picture(), picture({ hand: [3], melds: [1, 2] }))).toEqual([
      { key: 'card-1', from: 'card-1', back: null, duration: 420 },
      { key: 'card-2', from: 'card-2', back: null, duration: 420 },
    ]);
  });
});

describe('the moves of the opponent', () => {
  it('draws from either pile to their card backs', () => {
    expect(flights(picture(), picture({ theirs: 4 }))).toEqual([
      { key: 'theirs-3', from: 'draw', back: null, duration: 520 },
    ]);
    expect(flights(picture({ discard: [8, 9] }), picture({ theirs: 4, discard: [8] }))).toEqual([
      { key: 'theirs-3', from: 'card-9', back: null, duration: 520 },
    ]);
  });

  it('discards, lays down and adds a card from their backs', () => {
    expect(flights(picture(), picture({ theirs: 2, discard: [9, 40] }))).toEqual([
      { key: 'card-40', from: 'theirs-2', back: 'theirs-2', duration: 420 },
    ]);
    expect(flights(picture(), picture({ theirs: 1, melds: [40] }))).toEqual([
      { key: 'card-40', from: 'theirs-2', back: 'theirs-2', duration: 420 },
    ]);
  });

  it('takes their lay down back from the melds to their backs', () => {
    const before = picture({ theirs: 1, melds: [40, 41, 42] });
    expect(flights(before, picture({ theirs: 4 }))).toEqual([
      { key: 'theirs-1', from: 'card-42', back: 'card-42', duration: 420 },
      { key: 'theirs-2', from: 'card-41', back: 'card-41', duration: 420 },
      { key: 'theirs-3', from: 'card-40', back: 'card-40', duration: 420 },
    ]);
  });

  it('deals their new hand from the draw pile, not from the old melds', () => {
    const before = picture({ theirs: 1, melds: [40, 41, 42] });
    const after = picture({ hand: [], theirs: 3 });
    after.view.handNumber = before.view.handNumber + 1;
    expect(flights(before, after, true)).toEqual(
      ['theirs-0', 'theirs-1', 'theirs-2'].map((key) => ({
        key,
        from: 'draw',
        back: null,
        duration: 420,
      })),
    );
  });

  it('does not fly the card that a smaller discard pile shows', () => {
    const after = picture({ hand: [1, 2, 3, 9], discard: [8] });
    expect(flights(picture({ discard: [8, 9] }), after).map(({ key }) => key)).toEqual(['card-9']);
  });
});

it('shows several moves at once, as after a reconnect', () => {
  const after = picture({ hand: [1, 3, 4], theirs: 2, melds: [40], discard: [9, 2, 41] });
  expect(flights(picture(), after)).toEqual([
    { key: 'card-41', from: 'theirs-2', back: 'theirs-2', duration: 420 },
    { key: 'card-40', from: 'theirs-2', back: 'theirs-2', duration: 420 },
    { key: 'card-4', from: 'draw', back: 'draw', duration: 520 },
  ]);
});

it('deals a new hand one by one from the draw pile to both players', () => {
  const after = picture({ hand: [1, 2], theirs: 2 });
  const dealt = motionsBetween(picture(), after, true);
  expect(dealt.map((motion) => motion.type === 'fly' && [motion.key, motion.delay])).toEqual([
    ['theirs-0', 0],
    ['theirs-1', 60],
    ['card-1', 0],
    ['card-2', 60],
  ]);
  expect(flights(picture(), after, true).map(({ from, back }) => [from, back])).toEqual([
    ['draw', null],
    ['draw', null],
    ['draw', 'draw'],
    ['draw', 'draw'],
  ]);
});

it('turns every card on the table when the side of Flip changes', () => {
  const turned = motionsBetween(picture(), picture({ side: 'wild' }), false);
  expect(turned.map((motion) => [motion.type, motion.key])).toEqual(
    ['theirs-0', 'theirs-1', 'theirs-2', 'draw', 'card-9', 'card-1', 'card-2', 'card-3'].map(
      (key) => ['turn', key],
    ),
  );
});

it('names the picture anew only when a card moved', () => {
  expect(cardsOf({ ...base, lastEvent: 'Mira drew', secondsLeft: 1 })).toBe(cardsOf(base));
  expect(cardsOf({ ...base, side: 'wild' })).not.toBe(cardsOf(base));
});

describe('the other side of the opponent hand', () => {
  /** A table whose opponent row shows the cards `row`, keyed by face. */
  function shown(row: string[], discard: number[]): Picture {
    const table = picture({ theirs: 0, discard });
    const places = new Map(table.places);
    row.forEach((face, index) => {
      const rect = { left: index * 10, top: 0, width: 8, height: 12 };
      places.set(`theirs-${face}`, { zone: 'theirs', rect });
    });
    const view = {
      ...table.view,
      opponents: [{ ...table.view.opponents[0]!, handCount: row.length }],
    };
    return { view, places };
  }

  it('starts from the card that left the row, and closes the gap', () => {
    const motions = motionsBetween(shown(['a', 'b', 'c'], [9]), shown(['a', 'c'], [9, 4]), false);
    expect(motions).toContainEqual(
      expect.objectContaining({ type: 'fly', key: 'card-4', back: 'theirs-b' }),
    );
    expect(motions.filter((motion) => motion.type === 'slide').map((motion) => motion.key)).toEqual(
      ['theirs-c'],
    );
  });
});

it('takes a draw from the draw pile when a reshuffle shrinks the discard pile', () => {
  const motions = motionsBetween(
    picture({ theirs: 3, discard: [7, 8, 9] }),
    picture({ theirs: 4, discard: [9] }),
    false,
  );
  expect(motions.find((motion) => motion.key === 'theirs-3')).toMatchObject({
    from: { left: 0, top: 100 },
  });
});

describe('the move that ended a hand of a Flip group', () => {
  const view = createFakeGameClient('group-flip-6').view();
  const rect = { left: 0, top: 0, width: 8, height: 12 };
  const before: Picture = {
    view,
    places: new Map([['theirs-0', { zone: 'theirs', rect }]]),
    targets: new Map([['discard', rect]]),
  };
  const after = (wentOut: 0 | 3): TableView => ({
    ...view,
    handSummary: {
      ...createFakeGameClient('group-6-hand-end').view().handSummary!,
      wentOut,
    },
  });

  it('flies no hand of the shown opponent when somebody else may have gone out', () => {
    expect(finalMove(before, after(3))).toEqual([]);
  });

  it('still follows your own cards', () => {
    const own = view.you.hand[0]!;
    const places = new Map([[`card-${own.id}`, { zone: 'hand' as const, rect }]]);
    expect(finalMove({ ...before, places }, after(0))).toHaveLength(1);
  });
});

it('brings a card that somebody of a group played from their tile', () => {
  const view = { ...createFakeGameClient('group-3').view(), turn: 2 as const };
  const seat = { left: 40, top: 0, width: 24, height: 24 };
  const onPile = { left: 50, top: 100, width: 8, height: 12 };
  const before: Picture = { view, places: new Map([['seat-2', { zone: 'seat', rect: seat }]]) };
  const after: Picture = {
    view: { ...view, discardCount: view.discardCount + 1 },
    places: new Map([['card-77', { zone: 'discard', rect: onPile }]]),
  };

  expect(motionsBetween(before, after, false)).toMatchObject([
    { type: 'fly', key: 'card-77', from: seat, back: null },
  ]);
});

it('gives the tiles of a group no motion when the table flips', () => {
  const view = createFakeGameClient('group-flip-6').view();
  const rect = { left: 0, top: 0, width: 8, height: 12 };
  const places: Picture['places'] = new Map([
    ['seat-1', { zone: 'seat', rect }],
    ['card-1', { zone: 'hand', rect }],
  ]);
  const flipped = { ...view, side: view.side === 'color' ? ('wild' as const) : ('color' as const) };

  for (const [from, to] of [
    [view, flipped],
    [flipped, view],
  ] as const) {
    const motions = motionsBetween({ view: from, places }, { view: to, places }, false);
    expect(motions.map((motion) => motion.key)).toEqual(['card-1']);
  }
});

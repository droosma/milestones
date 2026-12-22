import { describe, expect, it } from 'vitest';

import { type Color } from '../cards.js';
import { type ProfileId } from '../profiles.js';
import { type PlayerView, type PublicPlayer, type ViewMeld, type VisibleCard } from '../view.js';
import { chooseDraw } from './draw.js';

// Hand builders: a VisibleCard is the id plus the face that lies up, which is
// all chooseDraw sees. Ids come from a file-local counter so they are unique
// within the file.
let nextCardId = 0;
const num = (color: Color | null, value: number): VisibleCard => ({
  id: nextCardId++,
  face: { kind: 'number', value, color, flip: false },
});
const star = (): VisibleCard => ({
  id: nextCardId++,
  face: { kind: 'wild', color: null, flip: false },
});
const block = (): VisibleCard => ({ id: nextCardId++, face: { kind: 'block' } });

/** A meld on the table, as the view carries it: the cards with the faces that
 *  lie up, and the fields of the laid meld. */
const meld = (
  kind: ViewMeld['kind'],
  cards: VisibleCard[],
  fields: Pick<ViewMeld, 'value' | 'color' | 'start' | 'end'>,
): ViewMeld => ({ kind, cards, faces: cards.map((card) => card.face), ...fields });

const run = (cards: VisibleCard[], start: number, end: number): ViewMeld =>
  meld('run', cards, { value: null, color: null, start, end });

const set = (cards: VisibleCard[], value: number): ViewMeld =>
  meld('set', cards, { value, color: null, start: null, end: null });

const colorRun = (color: Color, cards: VisibleCard[], start: number, end: number): ViewMeld =>
  meld('colorRun', cards, { value: null, color, start, end });

type Setup = {
  hand: VisibleCard[];
  discardTop: VisibleCard | null;
  laidDown?: boolean;
  melds?: ViewMeld[]; // the bot's own melds on the table
  opponentMelds?: ViewMeld[];
  profileId?: ProfileId;
};

/** A hand-built view: chooseDraw is a pure unit on views, so the tests build
 *  the PlayerView directly instead of playing a game. */
function viewOf(setup: Setup): PlayerView {
  const publicPlayerOf = (handCount: number, over: Partial<PublicPlayer>): PublicPlayer => ({
    handCount,
    milestone: 0,
    laidDown: false,
    melds: [],
    penalty: 0,
    ...over,
  });
  return {
    profileId: setup.profileId ?? 'standard',
    you: 0,
    side: 'color',
    hand: setup.hand,
    opponentOtherSide: null,
    drawTopOtherSide: null,
    players: [
      publicPlayerOf(setup.hand.length, {
        laidDown: setup.laidDown ?? false,
        melds: setup.melds ?? [],
      }),
      publicPlayerOf(5, { melds: setup.opponentMelds ?? [] }),
    ],
    discardTop: setup.discardTop,
    discardCount: setup.discardTop === null ? 0 : 1,
    drawCount: 20,
    current: 0,
    step: 'draw',
    handNumber: 1,
    handStarter: 0,
    suddenDeath: false,
    status: 'playing',
    winner: null,
    endReason: null,
  };
}

describe('chooseDraw', () => {
  it('takes a wild face on top of the discard pile', () => {
    const view = viewOf({
      hand: [num('amber', 7), num('teal', 7)],
      discardTop: star(),
    });
    expect(chooseDraw(view)).toEqual({ type: 'draw', source: 'discard' });
  });

  it('takes a wild face on top even once laid down, when no meld can take it', () => {
    // A wild face on top is always taken, even once the milestone is down and
    // no meld on the table can take it. The table stays empty on purpose: a
    // wild that fits a meld would make the test pass even if the bot took the
    // wild only for the hit.
    const view = viewOf({
      hand: [num('amber', 7), num('teal', 7)],
      discardTop: star(),
      laidDown: true,
    });
    expect(chooseDraw(view)).toEqual({ type: 'draw', source: 'discard' });
  });

  it('never takes a block', () => {
    const view = viewOf({
      hand: [num('amber', 7), num('teal', 7), num('violet', 7)],
      discardTop: block(),
    });
    expect(chooseDraw(view)).toEqual({ type: 'draw', source: 'pile' });
  });

  it('never takes a block once laid down', () => {
    const view = viewOf({
      hand: [num('amber', 7)],
      discardTop: block(),
      laidDown: true,
      opponentMelds: [run([num('amber', 3), num('teal', 4), num('violet', 5)], 3, 5)],
    });
    expect(chooseDraw(view)).toEqual({ type: 'draw', source: 'pile' });
  });

  it('draws from the pile when the discard pile is empty', () => {
    const view = viewOf({ hand: [num('amber', 7)], discardTop: null });
    expect(chooseDraw(view)).toEqual({ type: 'draw', source: 'pile' });
  });

  it('takes the discard that completes a set', () => {
    // Standard milestone 1 is 2 sets of 3: the hand holds one complete set
    // and two of a second one, so it misses one card. The discard completes
    // the second set and lowers the miss.
    const view = viewOf({
      hand: [num('amber', 7), num('teal', 7), num('violet', 7), num('amber', 3), num('teal', 3)],
      discardTop: num('violet', 3),
    });
    expect(chooseDraw(view)).toEqual({ type: 'draw', source: 'discard' });
  });

  it('leaves the pile when the discard does not help the plan', () => {
    // The same hand still misses one card: a 10 completes nothing.
    const view = viewOf({
      hand: [num('amber', 7), num('teal', 7), num('violet', 7), num('amber', 3), num('teal', 3)],
      discardTop: num('coral', 10),
    });
    expect(chooseDraw(view)).toEqual({ type: 'draw', source: 'pile' });
  });

  it("takes the discard that hits the high end of the opponent's run once laid down", () => {
    const view = viewOf({
      hand: [num('coral', 9)],
      discardTop: num('amber', 6),
      laidDown: true,
      opponentMelds: [run([num('amber', 3), num('teal', 4), num('violet', 5)], 3, 5)],
    });
    expect(chooseDraw(view)).toEqual({ type: 'draw', source: 'discard' });
  });

  it("takes the discard that hits the low end of the opponent's run once laid down", () => {
    const view = viewOf({
      hand: [num('coral', 9)],
      discardTop: num('coral', 2),
      laidDown: true,
      opponentMelds: [run([num('amber', 3), num('teal', 4), num('violet', 5)], 3, 5)],
    });
    expect(chooseDraw(view)).toEqual({ type: 'draw', source: 'discard' });
  });

  it("takes the discard that hits one of the bot's own melds once laid down", () => {
    const view = viewOf({
      hand: [num('coral', 9)],
      discardTop: num('amber', 5),
      laidDown: true,
      melds: [set([num('amber', 5), num('teal', 5)], 5)],
    });
    expect(chooseDraw(view)).toEqual({ type: 'draw', source: 'discard' });
  });

  it('leaves the pile when the discard fits no meld on the table', () => {
    const view = viewOf({
      hand: [num('coral', 9)],
      discardTop: num('amber', 9),
      laidDown: true,
      opponentMelds: [run([num('amber', 3), num('teal', 4), num('violet', 5)], 3, 5)],
    });
    expect(chooseDraw(view)).toEqual({ type: 'draw', source: 'pile' });
  });

  it('leaves the pile when the discard fits the number but not the color', () => {
    const view = viewOf({
      hand: [num('coral', 9)],
      discardTop: num('teal', 6),
      laidDown: true,
      opponentMelds: [colorRun('amber', [num('amber', 3), num('amber', 4), num('amber', 5)], 3, 5)],
    });
    expect(chooseDraw(view)).toEqual({ type: 'draw', source: 'pile' });
  });

  it('leaves the pile when no meld is on the table yet', () => {
    const view = viewOf({
      hand: [num('coral', 9)],
      discardTop: num('amber', 9),
      laidDown: true,
    });
    expect(chooseDraw(view)).toEqual({ type: 'draw', source: 'pile' });
  });
});

import { describe, expect, it } from 'vitest';

import { chooseDraw } from './draw.js';
import { block, colorRun, num, run, set, star, viewOf } from './test-helpers.js';

describe('chooseDraw', () => {
  it('takes a wild face on top of the discard pile', () => {
    const view = viewOf({
      step: 'draw',
      hand: [num('amber', 7), num('teal', 7)],
      discardTop: star(),
    });
    expect(chooseDraw(view)).toEqual({ type: 'draw', source: 'discard' });
  });

  it('leaves a wild face on top once laid down, when no meld can take it', () => {
    // Two bots that take each other's useless wilds never touch the draw pile,
    // so the hand never ends.
    const view = viewOf({
      step: 'draw',
      hand: [num('amber', 7), num('teal', 7)],
      discardTop: star(),
      laidDown: true,
    });
    expect(chooseDraw(view)).toEqual({ type: 'draw', source: 'pile' });
  });

  it('takes a wild face on top once laid down, when a meld can take it', () => {
    const view = viewOf({
      step: 'draw',
      hand: [num('coral', 9)],
      discardTop: star(),
      laidDown: true,
      melds: [set([num('amber', 5), num('teal', 5)], 5)],
    });
    expect(chooseDraw(view)).toEqual({ type: 'draw', source: 'discard' });
  });

  it('never takes a block', () => {
    const view = viewOf({
      step: 'draw',
      hand: [num('amber', 7), num('teal', 7), num('violet', 7)],
      discardTop: block(),
    });
    expect(chooseDraw(view)).toEqual({ type: 'draw', source: 'pile' });
  });

  it('never takes a block once laid down', () => {
    const view = viewOf({
      step: 'draw',
      hand: [num('amber', 7)],
      discardTop: block(),
      laidDown: true,
      opponentMelds: [run([num('amber', 3), num('teal', 4), num('violet', 5)], 3, 5)],
    });
    expect(chooseDraw(view)).toEqual({ type: 'draw', source: 'pile' });
  });

  it('draws from the pile when the discard pile is empty', () => {
    const view = viewOf({ hand: [num('amber', 7)], discardTop: null, step: 'draw' });
    expect(chooseDraw(view)).toEqual({ type: 'draw', source: 'pile' });
  });

  it('takes the discard that completes a set', () => {
    // Standard milestone 1 is 2 sets of 3: the hand holds one complete set
    // and two of a second one, so it misses one card. The discard completes
    // the second set and lowers the miss.
    const view = viewOf({
      step: 'draw',
      hand: [num('amber', 7), num('teal', 7), num('violet', 7), num('amber', 3), num('teal', 3)],
      discardTop: num('violet', 3),
    });
    expect(chooseDraw(view)).toEqual({ type: 'draw', source: 'discard' });
  });

  it('leaves the pile when the discard does not help the plan', () => {
    // The same hand still misses one card: a 10 completes nothing.
    const view = viewOf({
      step: 'draw',
      hand: [num('amber', 7), num('teal', 7), num('violet', 7), num('amber', 3), num('teal', 3)],
      discardTop: num('coral', 10),
    });
    expect(chooseDraw(view)).toEqual({ type: 'draw', source: 'pile' });
  });

  it("takes the discard that hits the high end of the opponent's run once laid down", () => {
    const view = viewOf({
      step: 'draw',
      hand: [num('coral', 9)],
      discardTop: num('amber', 6),
      laidDown: true,
      opponentMelds: [run([num('amber', 3), num('teal', 4), num('violet', 5)], 3, 5)],
    });
    expect(chooseDraw(view)).toEqual({ type: 'draw', source: 'discard' });
  });

  it("takes the discard that hits the low end of the opponent's run once laid down", () => {
    const view = viewOf({
      step: 'draw',
      hand: [num('coral', 9)],
      discardTop: num('coral', 2),
      laidDown: true,
      opponentMelds: [run([num('amber', 3), num('teal', 4), num('violet', 5)], 3, 5)],
    });
    expect(chooseDraw(view)).toEqual({ type: 'draw', source: 'discard' });
  });

  it("takes the discard that hits one of the bot's own melds once laid down", () => {
    const view = viewOf({
      step: 'draw',
      hand: [num('coral', 9)],
      discardTop: num('amber', 5),
      laidDown: true,
      melds: [set([num('amber', 5), num('teal', 5)], 5)],
    });
    expect(chooseDraw(view)).toEqual({ type: 'draw', source: 'discard' });
  });

  it('leaves the pile when the discard fits no meld on the table', () => {
    const view = viewOf({
      step: 'draw',
      hand: [num('coral', 9)],
      discardTop: num('amber', 9),
      laidDown: true,
      opponentMelds: [run([num('amber', 3), num('teal', 4), num('violet', 5)], 3, 5)],
    });
    expect(chooseDraw(view)).toEqual({ type: 'draw', source: 'pile' });
  });

  it('leaves the pile when the discard fits the number but not the color', () => {
    const view = viewOf({
      step: 'draw',
      hand: [num('coral', 9)],
      discardTop: num('teal', 6),
      laidDown: true,
      opponentMelds: [colorRun('amber', [num('amber', 3), num('amber', 4), num('amber', 5)], 3, 5)],
    });
    expect(chooseDraw(view)).toEqual({ type: 'draw', source: 'pile' });
  });

  it('leaves the pile when no meld is on the table yet', () => {
    const view = viewOf({
      step: 'draw',
      hand: [num('coral', 9)],
      discardTop: num('amber', 9),
      laidDown: true,
    });
    expect(chooseDraw(view)).toEqual({ type: 'draw', source: 'pile' });
  });
});

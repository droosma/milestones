import { describe, expect, it } from 'vitest';

import { chooseDiscard } from './discard.js';
import { chooseAction } from './index.js';
import { block, num, set, star, viewOf } from './test-helpers.js';

describe('chooseDiscard', () => {
  it('discards the Block it holds', () => {
    // A Block makes the opponent lose their next turn, so it goes ahead of
    // every other card, however high its penalty.
    const shield = block();
    const view = viewOf({ hand: [num('amber', 12), shield, num('teal', 5)] });
    expect(chooseDiscard(view)).toEqual({ type: 'discard', cardId: shield.id });
  });

  it('discards the highest-penalty card the plan does not use', () => {
    // Standard milestone 1 is 2 sets of 3: the plan uses the set of 7s and
    // the two 3s, so the 12 and the 5 are the cards it drops, and the 12 has
    // the higher penalty.
    const twelve = num('coral', 12);
    const view = viewOf({
      hand: [
        num('amber', 7),
        num('teal', 7),
        num('violet', 7),
        num('amber', 3),
        num('teal', 3),
        twelve,
        num('coral', 5),
      ],
    });
    expect(chooseDiscard(view)).toEqual({ type: 'discard', cardId: twelve.id });
  });

  it('never discards a wild face while another card can go', () => {
    // The wild has the highest penalty in the hand (25 against 10), but a
    // wild face never goes while a card the plan drops can: the 12 goes and
    // the wild stays.
    const ten = num('coral', 10);
    const view = viewOf({
      hand: [num('amber', 7), num('teal', 7), num('violet', 7), num('amber', 3), star(), ten],
    });
    expect(chooseDiscard(view)).toEqual({ type: 'discard', cardId: ten.id });
  });

  it('discards a plan card only when every other card is a wild face', () => {
    // The hand is one complete set and a wild: the plan uses every card, so
    // the bot lets the first 7 go rather than the wild.
    const first = num('amber', 7);
    const view = viewOf({ hand: [first, num('teal', 7), num('violet', 7), star()] });
    expect(chooseDiscard(view)).toEqual({ type: 'discard', cardId: first.id });
  });

  it('discards a wild face when the hand holds wild faces only', () => {
    const only = star();
    const view = viewOf({ hand: [only] });
    expect(chooseDiscard(view)).toEqual({ type: 'discard', cardId: only.id });
  });
});

describe('chooseAction', () => {
  it('returns a draw in step draw', () => {
    const view = viewOf({ hand: [num('amber', 7)], step: 'draw' });
    expect(chooseAction(view)).toEqual({ type: 'draw', source: 'pile' });
  });

  it('lays the complete milestone down in step play', () => {
    // Standard milestone 1 is 2 sets of 3, and the hand holds both.
    const view = viewOf({
      hand: [
        num('amber', 7),
        num('teal', 7),
        num('violet', 7),
        num('amber', 3),
        num('teal', 3),
        num('violet', 3),
      ],
      step: 'play',
    });
    expect(chooseAction(view).type).toBe('layDown');
  });

  it('returns a hit in step play once laid down', () => {
    const five = num('violet', 5);
    const view = viewOf({
      hand: [five],
      laidDown: true,
      melds: [set([num('amber', 5), num('teal', 5)], 5)],
      step: 'play',
    });
    expect(chooseAction(view)).toEqual({ type: 'hit', cardId: five.id, owner: 0, meldIndex: 0 });
  });

  it('returns a discard in step play when nothing fits', () => {
    // Laid down with no meld on the table to hit: the 12 goes.
    const twelve = num('coral', 12);
    const view = viewOf({ hand: [twelve], laidDown: true, step: 'play' });
    expect(chooseAction(view)).toEqual({ type: 'discard', cardId: twelve.id });
  });
});

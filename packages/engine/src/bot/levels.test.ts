// The habits of the Easy and the Hard bot in fixed positions, and what every
// level may read.

import { describe, expect, it } from 'vitest';

import { applyAction } from '../actions.js';
import { newGame } from '../state.js';
import { PROFILE_IDS } from '../test-helpers.js';
import { viewFor } from '../view.js';
import { chooseAction } from './index.js';
import { BOT_LEVELS, type BotLevel, type BotMemory, notePickups, recall } from './level.js';
import { nextPlayer } from './table.js';
import { bestCpuMs, block, num, run, set, star, viewOf } from './test-helpers.js';

const SEEDS = Array.from({ length: 200 }, (_, index) => `habit-${index}`);

/** How often the level does `what` over the seeds, from 0 to 1. */
function often(
  view: ReturnType<typeof viewOf>,
  level: BotLevel,
  what: (action: ReturnType<typeof chooseAction>) => boolean,
): number {
  const times = SEEDS.filter((seed) =>
    what(chooseAction(view, level, { seed, pickedUp: [] })),
  ).length;
  return times / SEEDS.length;
}

describe('a run of pairs', () => {
  it.each(BOT_LEVELS)('takes the next pair at %s', (level) => {
    const pairs = { ...run([num('amber', 6), num('teal', 6)], 6, 6), kind: 'pairRun' as const };
    const eights = [num('amber', 7), num('teal', 7)];
    const view = viewOf({
      profileId: 'express',
      laidDown: true,
      melds: [pairs],
      hand: [...eights, num('coral', 1)],
    });

    const took = often(view, level, (action) => action.type === 'hit' && !!action.secondCardId);

    // Easy misses it at times.
    expect(took).toBeGreaterThan(level === 'easy' ? 0.3 : 0.99);
  });
});

describe('Easy', () => {
  it('often misses that a card fits a group', () => {
    const view = viewOf({
      laidDown: true,
      melds: [set([num('amber', 4), num('teal', 4), num('coral', 4)], 4)],
      hand: [num('violet', 4), num('amber', 9), num('teal', 11)],
    });

    const hits = often(view, 'easy', (action) => action.type === 'hit');

    expect(hits).toBeGreaterThan(0.3);
    expect(hits).toBeLessThan(0.7);
    expect(often(view, 'normal', (action) => action.type === 'hit')).toBe(1);
  });

  it('rarely takes the discard', () => {
    const view = viewOf({ step: 'draw', discardTop: star(), hand: [num('amber', 1)] });
    const takes = (level: BotLevel) =>
      often(view, level, (action) => action.type === 'draw' && action.source === 'discard');

    expect(takes('easy')).toBeGreaterThan(0.1);
    expect(takes('easy')).toBeLessThan(0.4);
    expect(takes('normal')).toBe(1);
  });

  it('gives away useful cards', () => {
    const sevens = [num('amber', 7), num('teal', 7), num('violet', 7)];
    const view = viewOf({
      hand: [...sevens, num('amber', 3), num('teal', 3), num('violet', 2)],
    });
    const gives = (level: BotLevel) =>
      often(
        view,
        level,
        (action) => action.type === 'discard' && sevens.some((card) => card.id === action.cardId),
      );

    expect(gives('easy')).toBeGreaterThan(0.05);
    expect(gives('normal')).toBe(0);
  });
});

describe('Hard', () => {
  const discardOf = (view: ReturnType<typeof viewOf>, level: BotLevel, memory?: BotMemory) => {
    const action = chooseAction(view, level, memory);
    return action.type === 'discard' ? action.cardId : null;
  };
  const sevens = () => [num('amber', 7), num('teal', 7), num('violet', 7)];
  const threes = () => [num('amber', 3), num('teal', 3)];

  it('does not discard a card that fits their laid groups', () => {
    const [fits, safe] = [num('coral', 12), num('coral', 11)];
    const view = viewOf({
      hand: [...sevens(), ...threes(), fits, safe],
      opponentMelds: [set([num('amber', 12), num('teal', 12), num('violet', 12)], 12)],
    });

    expect(discardOf(view, 'normal')).toBe(fits.id);
    expect(discardOf(view, 'hard')).toBe(safe.id);
  });

  it('does not discard a card that goes with what they picked up', () => {
    const [wanted, safe] = [num('coral', 12), num('coral', 11)];
    const view = viewOf({ hand: [...sevens(), ...threes(), wanted, safe] });
    const memory = { seed: '', pickedUp: [num('amber', 12)] };

    expect(discardOf(view, 'hard', memory)).toBe(safe.id);
    expect(discardOf(view, 'normal', memory)).toBe(wanted.id);
  });

  it('holds a Block for a good moment', () => {
    const stop = block();
    const hand = [stop, num('amber', 1), num('teal', 5), num('violet', 9), num('coral', 12)];
    const calm = viewOf({ hand });
    calm.players[1]!.handCount = 10;
    const urgent = viewOf({ hand });
    urgent.players[1]!.handCount = 2;

    expect(discardOf(calm, 'normal')).toBe(stop.id);
    expect(discardOf(calm, 'hard')).not.toBe(stop.id);
    expect(discardOf(urgent, 'hard')).toBe(stop.id);
  });

  it('plays a Block when the player it would hit is close to going out', () => {
    const stop = block();
    const hand = [stop, num('amber', 1), num('teal', 5), num('violet', 9), num('coral', 12)];
    const view = viewOf({ hand });
    view.players[1]!.handCount = 10;
    view.players.push({ ...view.players[1]!, handCount: 2 });

    expect(chooseAction(view, 'hard')).toEqual({ type: 'discard', cardId: stop.id, target: 2 });
  });

  it('passes over a blocked seat to find who plays next', () => {
    const view = viewOf({ hand: [] });
    view.players.push({ ...view.players[1]! });
    view.players[1]!.blocked = true;
    expect(nextPlayer(view)).toBe(2);
    view.players[2]!.blocked = true;
    expect(nextPlayer(view)).toBe(1);
  });

  it('lays extra cards in the order that lets it go out', () => {
    // The wild must go below the run, so that the 3 fits under it. Normal puts
    // it on top and keeps the 3.
    const wild = star();
    const view = viewOf({
      laidDown: true,
      melds: [run([num('amber', 5), num('teal', 6), num('violet', 7)], 5, 7)],
      hand: [wild, num('coral', 3), num('amber', 11)],
    });

    expect(chooseAction(view, 'normal')).toMatchObject({ cardId: wild.id });
    expect(chooseAction(view, 'normal')).not.toHaveProperty('end');
    expect(chooseAction(view, 'hard')).toMatchObject({ type: 'hit', cardId: wild.id, end: 'low' });
  });
});

describe('what the player picked up', () => {
  it('is kept until it leaves the hand or its face is gone', () => {
    const drew = (cardId: number, source: 'pile' | 'discard', player: 0 | 1 = 0) =>
      ({ type: 'drew', player, source, cardId }) as const;
    const held = notePickups(
      [],
      [drew(1, 'discard'), drew(2, 'pile'), drew(3, 'discard', 1), drew(4, 'discard')],
      0,
    );

    expect(held).toEqual([1, 4]);
    expect(notePickups(held, [{ type: 'discarded', player: 0, cardId: 1 }], 0)).toEqual([4]);
    expect(notePickups(held, [{ type: 'flipped', player: 1, side: 'wild' }], 0)).toEqual([]);
  });

  it('shows with its face, unless it lies on the table', () => {
    const view = viewOf({ hand: [] });
    expect(recall(view, 's', [0]).pickedUp).toMatchObject([{ id: 0, face: { value: 1 } }]);
    view.players[1]!.melds = [set([{ ...num('amber', 1), id: 0 }], 1)];
    expect(recall(view, 's', [0]).pickedUp).toEqual([]);
  });
});

describe('every level', () => {
  it.each(PROFILE_IDS)(
    'moves the same whatever it cannot see in %s',
    (mode) => {
      let state = newGame(mode, 'hidden', 0);
      for (let move = 0; move < 120 && state.status === 'playing'; move++) {
        const player = state.current;
        const view = viewFor(state, player);
        // The same game with the hidden cards of the other places swapped round.
        const them = state.players[player === 0 ? 1 : 0]!;
        const hidden = [...them.hand, ...state.drawPile].reverse();
        const players = [...state.players] as typeof state.players;
        players[player === 0 ? 1 : 0] = { ...them, hand: hidden.slice(0, them.hand.length) };
        const other = { ...state, players, drawPile: hidden.slice(them.hand.length) };
        const memory = { seed: 'hidden', pickedUp: [] };
        for (const level of BOT_LEVELS) {
          // Flip shows the other side of some hidden cards, so only its public
          // view is compared there.
          const seen = mode === 'flip' ? view : viewFor(other, player);
          expect(chooseAction(seen, level, memory)).toEqual(chooseAction(view, level, memory));
        }
        const result = applyAction(state, player, chooseAction(view, 'hard', memory));
        if (!result.ok) throw new Error(result.error);
        state = result.value.state;
      }
    },
    60_000,
  );

  it.each(PROFILE_IDS)(
    'keeps a move of Hard short in %s',
    (mode) => {
      let state = newGame(mode, 'quick', 0);
      const times: number[] = [];
      while (state.status === 'playing') {
        const view = viewFor(state, state.current);
        let action!: ReturnType<typeof chooseAction>;
        times.push(
          bestCpuMs(3, () => {
            action = chooseAction(view, 'hard');
          }),
        );
        const result = applyAction(state, state.current, action);
        if (!result.ok) throw new Error(result.error);
        state = result.value.state;
      }
      // A Durable Object of the free plan may use 30 seconds for an alarm.
      expect(Math.max(...times)).toBeLessThan(3000);
    },
    120_000,
  );
});

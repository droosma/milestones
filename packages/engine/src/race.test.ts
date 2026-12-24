// A race (DESIGN.md sections 4 and 5): the second lay down ends the hand, the
// first through all milestones wins, and no penalty points count.

import { describe, expect, it } from 'vitest';

import { type Action, applyAction } from './actions.js';
import { BOT_LEVELS, chooseAction } from './bot/index.js';
import { type Card, type CardId, createDeck, faceOf } from './cards.js';
import { getProfile } from './profiles.js';
import { simulateGame } from './simulate.js';
import { type GameState, type PlayerIndex, newGame, duelOpponent } from './state.js';
import { PROFILE_IDS, giveHand, layDownSetup, unwrap } from './test-helpers.js';
import { viewFor } from './view.js';

const SEATS = [0, 1] as const;
const LAST = getProfile('express').milestones.length - 1;

/** The ids of the Express cards with these numbers, one card per number asked. */
function numbers(...values: number[]): CardId[] {
  const deck = createDeck('express');
  const used = new Set<CardId>();
  return values.map((value) => {
    const card = deck.find((candidate) => {
      const face = faceOf(candidate, 'color');
      return !used.has(candidate.id) && face.kind === 'number' && face.value === value;
    })!;
    used.add(card.id);
    return card.id;
  });
}

const ODD = () => numbers(1, 3, 5, 7);
const lay = (ids: CardId[]): Action => ({
  type: 'layDown',
  groups: [{ cardIds: ids.slice(0, 4) }],
});

const patch = (
  state: GameState,
  seat: PlayerIndex,
  change: Partial<GameState['players'][0]>,
): GameState => {
  const players: GameState['players'] = [{ ...state.players[0]! }, { ...state.players[1]! }];
  Object.assign(players[seat]!, change);
  return { ...state, players };
};

/** A race in which `player` can lay down the first milestone and keeps a card;
 *  `theirs` says whether the other player is down already. */
function ready(player: PlayerIndex, theirs: boolean, starter: PlayerIndex = 0, race = true) {
  const state = newGame('express', 'race', starter, { race });
  const set = layDownSetup(state, player, numbers(1, 3, 5, 7, 2));
  return patch(set, duelOpponent(player, 2), { laidDown: theirs });
}

const act = (state: GameState, player: PlayerIndex, action: Action) =>
  unwrap(applyAction(state, player, action));

const types = (events: { type: string }[]) => events.map((event) => event.type);

describe('a race', () => {
  it.each(SEATS.flatMap((player) => SEATS.map((starter) => ({ player, starter }))))(
    'ends the hand with the second lay down: seat $player, starter $starter',
    ({ player, starter }) => {
      const { state, events } = act(ready(player, true, starter), player, lay(ODD()));

      expect(types(events)).toEqual(['laidDown', 'handEnded', 'handStarted']);
      expect(events[1]).toMatchObject({
        reason: 'both-laid-down',
        wentOut: null,
        penalties: [0, 0],
        advanced: [true, true],
      });
      expect(state.players.map((p) => [p.milestone, p.penalty, p.laidDown])).toEqual([
        [1, 0, false],
        [1, 0, false],
      ]);
      expect(state.handNumber).toBe(2);
      expect(state.handStarter).toBe(duelOpponent(starter, 2));
      expect(state.race).toBe(true);
      expect(state.beforeLayDown).toBeUndefined();
    },
  );

  it('goes on after the first lay down, which can still change', () => {
    const laid = act(ready(0, false), 0, lay(ODD()));
    expect(types(laid.events)).toEqual(['laidDown']);

    const changed = act(laid.state, 0, {
      type: 'changeLayDown',
      groups: [{ cardIds: ODD() }],
    });
    expect(types(changed.events)).toEqual(['tookBack', 'laidDown']);
    expect(types(act(changed.state, 0, { type: 'takeBack' }).events)).toEqual(['tookBack']);
  });

  it('ends when a player goes out before the other one lays down', () => {
    const laid = act(ready(0, false), 0, lay(ODD())).state;
    const { events, state } = act(laid, 0, { type: 'discard', cardId: numbers(2)[0]! });

    expect(types(events)).toEqual(['discarded', 'wentOut', 'handEnded', 'handStarted']);
    expect(events[2]).toMatchObject({
      reason: 'went-out',
      penalties: [0, 0],
      advanced: [true, false],
    });
    expect(state.players.map((p) => p.milestone)).toEqual([1, 0]);
  });

  it('ends without cards when the draw pile runs out for the second time', () => {
    const dealt = patch(newGame('express', 'race', 0, { race: true }), 1, { laidDown: true });
    const spent: GameState = { ...dealt, current: 0, drawPile: [], reshufflesThisHand: 1 };

    const { events } = act(spent, 0, { type: 'draw', source: 'pile' });

    expect(events[0]).toMatchObject({
      reason: 'no-cards',
      penalties: [0, 0],
      advanced: [false, true],
    });
  });

  it.each(SEATS.flatMap((player) => [false, true].map((theirs) => ({ player, theirs }))))(
    'is won at once by the last milestone: seat $player, other down $theirs',
    ({ player, theirs }) => {
      const state = newGame('express', 'race', 0, { race: true });
      const color = faceOf(createDeck('express')[0]!, 'color');
      const ids = createDeck('express')
        .filter((card: Card) => {
          const face = faceOf(card, 'color');
          return face.kind === 'number' && color.kind === 'number' && face.color === color.color;
        })
        .slice(0, 5)
        .map((card) => card.id);
      let set = layDownSetup(state, player, ids, LAST);
      set = patch(set, duelOpponent(player, 2), { laidDown: theirs, milestone: theirs ? 2 : LAST });

      const { state: won, events } = act(set, player, lay(ids));

      expect(types(events)).toEqual(['laidDown', 'handEnded', 'gameEnded']);
      expect(events[1]).toMatchObject({ reason: 'last-milestone', penalties: [0, 0] });
      expect(won.winner).toBe(player);
      expect(won.status).toBe('finished');
      expect(won.suddenDeath).toBe(false);
      expect(applyAction(won, player, { type: 'takeBack' })).toEqual({
        ok: false,
        error: 'game-over',
      });
    },
  );

  it('ends right after a Block gave the same player the turn', () => {
    const block = createDeck('express').find((card) => card.front.kind === 'block')!.id;
    const state = patch(newGame('express', 'race', 0, { race: true }), 1, { laidDown: true });
    const held = { ...giveHand(state, 0, [...numbers(1, 3, 5, 7), block]), step: 'play' as const };

    const blocked = act(held, 0, { type: 'discard', cardId: block }).state;
    const drawn = act(blocked, 0, { type: 'draw', source: 'pile' }).state;

    expect(act(drawn, 0, lay(ODD())).events[1]).toMatchObject({ reason: 'both-laid-down' });
  });

  it('ends right after a flip', () => {
    const deck = createDeck('flip');
    const wild = (value: number) =>
      deck.find((card) => {
        const face = faceOf(card, 'wild');
        const front = faceOf(card, 'color');
        return face.kind === 'number' && face.value === value && !('flip' in front && front.flip);
      })!.id;
    const flipper = deck.find((card) => {
      const front = faceOf(card, 'color');
      return front.kind === 'number' && front.flip;
    })!.id;
    let state = newGame('flip', 'race', 0, { race: true });
    state = giveHand(state, 1, [wild(1), wild(2), wild(3), wild(4)]);
    state = giveHand(state, 0, [flipper, state.players[0]!.hand[0]!.id]);
    state = { ...patch(state, 0, { laidDown: true }), step: 'play' };

    const flipped = act(state, 0, { type: 'discard', cardId: flipper }).state;
    expect(flipped.side).toBe('wild');
    const drawn = act(flipped, 1, { type: 'draw', source: 'pile' }).state;
    const { events } = act(drawn, 1, {
      type: 'layDown',
      groups: [{ cardIds: [wild(1), wild(2)] }, { cardIds: [wild(3), wild(4)] }],
    });

    expect(events[1]).toMatchObject({ reason: 'both-laid-down', penalties: [0, 0] });
  });

  it('is not the rule of a normal game, nor of a game stored before races', () => {
    const state = ready(0, true, 0, false);
    expect('race' in state).toBe(false);
    expect('race' in viewFor(state, 0)).toBe(false);

    expect(types(act(state, 0, lay(ODD())).events)).toEqual(['laidDown']);
  });

  it('shows in the view of both players', () => {
    const state = newGame('express', 'race', 0, { race: true });
    expect(SEATS.map((seat) => viewFor(state, seat).race)).toEqual([true, true]);
  });

  // Whole games take seconds on a busy machine.
  it.each(PROFILE_IDS)(
    'finishes simulated games in %s, without points',
    { timeout: 60_000 },
    (mode) => {
      BOT_LEVELS.forEach((level) => {
        const result = simulateGame(mode, `race-${level}`, [level, level], undefined, {
          race: true,
        });
        expect(result.final.players.map((p) => p.penalty)).toEqual([0, 0]);
        expect(result.final.suddenDeath).toBe(false);
        expect(result.final.players[result.winner]!.milestone).toBe(
          getProfile(mode).milestones.length,
        );
      });
    },
  );

  it('lets the bot play on to going out once it is down', () => {
    const laid = act(ready(0, false), 0, lay(ODD())).state;

    for (const level of BOT_LEVELS) {
      expect(chooseAction(viewFor(laid, 0), level)).toEqual({
        type: 'discard',
        cardId: numbers(2)[0],
      });
    }
  });
});

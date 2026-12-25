// The rules for more than two players (DESIGN.md section 4): the order of
// play, Blocks, leaving, deciding hands, races, Flip and whole games.

import { describe, expect, it, vi } from 'vitest';

import { type Action, type GameEvent, applyAction } from './actions.js';
import { BOT_LEVELS, chooseAction, recall } from './bot/index.js';
import { block, n, wild, unwrap, sorted, deckIds, PROFILE_IDS } from './test-helpers.js';
import { type Card, faceLabel, faceOf } from './cards.js';
import { type ProfileId, PROFILES } from './profiles.js';
import { endHand } from './scoring.js';
import { simulateGame } from './simulate.js';
import {
  type GameState,
  type PlayerIndex,
  type PlayerState,
  activeSeats,
  allCardIds,
  newGame,
  nextActive,
} from './state.js';
import { applyTimeoutForfeit } from './timeout.js';
import { viewFor } from './view.js';

// Whole games of many players take a while.
vi.setConfig({ testTimeout: 600_000 });

/** The table sizes the rules are checked at, each with a mode that takes it. */
const TABLES = [
  ['express', 3],
  ['standard', 4],
  ['flip', 6],
] as const;

const seatsOf = (count: number): PlayerIndex[] =>
  Array.from({ length: count }, (_, seat) => seat as PlayerIndex);

const table = (mode: ProfileId, players: number, starter: PlayerIndex = 0, race = false) =>
  newGame(mode, 'group', starter, { players, race });

const patch = (state: GameState, seat: number, over: Partial<PlayerState>): GameState => ({
  ...state,
  players: state.players.with(seat, { ...state.players[seat]!, ...over }),
});

const act = (state: GameState, player: PlayerIndex, action: Action) =>
  unwrap(applyAction(state, player, action));

/** `seat` in the play step, holding `hand`. */
const playing = (state: GameState, seat: PlayerIndex, hand: Card[]): GameState => ({
  ...patch(state, seat, { hand }),
  current: seat,
  step: 'play',
});

/** `seat` discards a Block and takes a turn from `target`. */
function discardBlock(state: GameState, seat: PlayerIndex, target?: PlayerIndex) {
  const card = block();
  const set = playing(state, seat, [card, n('amber', 1)]);
  return applyAction(set, seat, {
    type: 'discard',
    cardId: card.id,
    ...(target !== undefined && { target }),
  });
}

/** `seat` draws and discards its first card. */
function turn(state: GameState): { state: GameState; events: GameEvent[] } {
  const seat = state.current;
  const drawn = act(state, seat, { type: 'draw', source: 'pile' }).state;
  const card = drawn.players[seat]!.hand.find((held) => faceOf(held, drawn.side).kind !== 'block')!;
  return act(drawn, seat, { type: 'discard', cardId: card.id });
}

/** A hand of `mode` that ends with these seats having laid down the milestone
 *  at `milestone`, and everybody holding one card worth `cards[seat]`. */
function handOver(
  state: GameState,
  laid: number[],
  penalty: number[],
  milestone = PROFILES[state.profileId].milestones.length - 1,
): GameState {
  return {
    ...state,
    step: 'hand-over',
    players: state.players.map((player, seat) => ({
      ...player,
      hand: [],
      milestone,
      laidDown: laid.includes(seat),
      penalty: penalty[seat]!,
    })),
  };
}

describe.each(TABLES)('%s with %i players', (mode, count) => {
  const seats = seatsOf(count);

  it('deals every seat a hand and plays them in a fixed order', () => {
    let state = table(mode, count, 1);
    for (const seat of seats) {
      expect(state.players[seat]!.hand).toHaveLength(PROFILES[mode].handSize);
    }
    const order: number[] = [];
    state = { ...state, current: 1 };
    for (let turns = 0; turns < count; turns++) {
      order.push(state.current);
      state = turn({ ...state, side: 'color' }).state;
    }
    expect(order).toEqual(seats.map((seat) => (seat + 1) % count));
  });

  it('lets the next seat start each hand', () => {
    let state = table(mode, count, 1);
    for (const starter of [2, 3, 4, 5, 6, 7].map((seat) => seat % count)) {
      state = endHand({ ...state, step: 'hand-over' }).state;
      expect(state.handStarter).toBe(starter);
    }
  });

  it('takes a turn from the chosen player and nobody else', () => {
    const chosen = (count - 1) as PlayerIndex;
    const blocked = unwrap(discardBlock(table(mode, count), 0, chosen));

    expect(blocked.state.current).toBe(1);
    expect(blocked.state.blocked).toEqual([chosen]);
    expect(blocked.events.slice(1)).toEqual([{ type: 'blocked', player: chosen }]);
    expect(viewFor(blocked.state, 0).players.map((player) => player.blocked ?? false)).toEqual(
      seats.map((seat) => seat === chosen),
    );

    let state = blocked.state;
    const turns: number[] = [];
    const skipped: GameEvent[] = [];
    for (let move = 0; move < count - 1; move++) {
      turns.push(state.current);
      const played = turn({ ...state, side: 'color' });
      skipped.push(...played.events.filter((event) => event.type === 'turnSkipped'));
      state = played.state;
    }
    expect(turns).toEqual([...seats.slice(1, -1), 0]);
    expect(skipped).toEqual([{ type: 'turnSkipped', player: chosen }]);
    expect(state).not.toHaveProperty('blocked');
  });

  it('asks for a choice, and refuses one that is not allowed', () => {
    const state = table(mode, count);
    expect(discardBlock(state, 0)).toEqual({ ok: false, error: 'block-target-missing' });
    expect(discardBlock(state, 0, 0)).toEqual({ ok: false, error: 'block-target-not-allowed' });
    expect(discardBlock({ ...state, blocked: [1] }, 0, 1)).toEqual({
      ok: false,
      error: 'block-target-not-allowed',
    });
    const set = playing(state, 0, [n('amber', 1), n('amber', 2)]);
    expect(
      applyAction(set, 0, { type: 'discard', cardId: set.players[0]!.hand[0]!.id, target: 1 }),
    ).toEqual({ ok: false, error: 'block-target-not-allowed' });
  });

  it('is a plain discard when everybody else is blocked', () => {
    const others = seats.slice(1);
    const result = unwrap(discardBlock({ ...table(mode, count), blocked: others }, 0));

    expect(result.events.map((event) => event.type)).toEqual([
      'discarded',
      ...others.map(() => 'turnSkipped'),
    ]);
    // Everybody lost that turn, so the player goes again.
    expect(result.state.current).toBe(0);
    expect(result.state).not.toHaveProperty('blocked');
  });

  it('skips the starter when the first card is a Block', () => {
    if (mode === 'flip') return; // no Blocks in the deck
    for (let seed = 0; ; seed++) {
      const state = newGame(mode, `first-${seed}`, 1, { players: count });
      if (faceOf(state.discardPile[0]!, 'color').kind === 'block') {
        expect(state.current).toBe(2);
        return;
      }
      expect(state.current).toBe(1);
    }
  });

  it('adds cards to the groups of every player', () => {
    const sevens = {
      kind: 'set' as const,
      cards: [n('amber', 7)],
      faces: [n('amber', 7).front],
      value: 7,
      color: null,
      start: null,
      end: null,
    };
    for (const owner of seats) {
      const card = wild();
      let state = patch(table(mode, count), owner, { melds: [sevens] });
      state = playing(patch(state, 0, { laidDown: true }), 0, [card, n('amber', 1)]);
      const hit = act(state, 0, { type: 'hit', cardId: card.id, owner, meldIndex: 0 });
      expect(hit.state.players[owner]!.melds[0]!.cards).toContainEqual(card);
    }
  });

  it('reshuffles once per hand for each player but one', () => {
    let state: GameState = { ...table(mode, count), current: 0 };
    for (let reshuffle = 0; reshuffle < count - 1; reshuffle++) {
      state = { ...state, discardPile: [...state.discardPile, ...state.drawPile], drawPile: [] };
      state = turn({ ...state, side: 'color' }).state;
      expect(state.reshufflesThisHand).toBe(reshuffle + 1);
      expect(state.handNumber).toBe(1);
    }
    state = { ...state, discardPile: [...state.discardPile, ...state.drawPile], drawPile: [] };
    const out = act(state, state.current, { type: 'draw', source: 'pile' });
    expect(out.events[0]).toMatchObject({ type: 'handEnded', reason: 'no-cards' });
    expect(out.state.handNumber).toBe(2);
  });

  it('ends the hand for all when somebody has no cards left', () => {
    const card = n('amber', 1);
    let state = patch(table(mode, count), 1, { laidDown: true });
    state = playing(state, 0, [card]);
    const out = act(state, 0, { type: 'discard', cardId: card.id });
    const ended = out.events.find((event) => event.type === 'handEnded')!;

    expect(ended.advanced).toEqual(seats.map((seat) => seat === 1));
    expect(ended.penalties.map((points) => points > 0)).toEqual(seats.map((seat) => seat > 0));
  });

  describe.each(['draw', 'play', 'laid down'] as const)('leaving in the step %s', (step) => {
    it.each([0, 1])('seat %i, on turn in the game of starter 0 or waiting', (leaver) => {
      let state: GameState = { ...table(mode, count), current: 0 };
      if (step !== 'draw') {
        state = act(state, 0, { type: 'draw', source: 'pile' }).state;
      }
      if (step === 'laid down') {
        state = { ...state, beforeLayDown: { hand: [], melds: [], groups: [] } };
      }
      const hand = state.players[leaver]!.hand;
      const cards = sorted(allCardIds(state));
      const left = act(state, leaver as PlayerIndex, { type: 'leave' });

      expect(left.events).toEqual([{ type: 'left', player: leaver }]);
      expect(left.state.status).toBe('playing');
      expect(left.state.active).toEqual(seats.filter((seat) => seat !== leaver));
      expect(left.state.players[leaver]!.hand).toEqual([]);
      expect(left.state.drawPile.slice(0, hand.length)).toEqual(hand);
      expect(sorted(allCardIds(left.state))).toEqual(cards);
      expect(left.state.current).toBe(leaver === 0 ? 1 : 0);
      expect(left.state.step).toBe(leaver === 0 ? 'draw' : state.step);
      expect('beforeLayDown' in left.state).toBe(leaver !== 0 && step === 'laid down');
      expect(viewFor(left.state, 0).players[leaver]!.out).toBe(true);
      expect(applyAction(left.state, leaver as PlayerIndex, { type: 'resign' })).toEqual({
        ok: false,
        error: 'player-out',
      });
    });
  });

  it('skips a blocked seat when the player on turn leaves', () => {
    const state: GameState = { ...table(mode, count), current: 0, blocked: [1] };
    const left = act(state, 0, { type: 'leave' });

    expect(left.events).toEqual([
      { type: 'left', player: 0 },
      { type: 'turnSkipped', player: 1 },
    ]);
    expect(left.state.current).toBe(2);
    expect(left.state).not.toHaveProperty('blocked');
  });

  it('forgets the block of who leaves', () => {
    const state: GameState = { ...table(mode, count), current: 0, blocked: [1, 2] };
    const left = act(state, 1, { type: 'leave' });

    expect(left.events).toEqual([{ type: 'left', player: 1 }]);
    expect(left.state.blocked).toEqual([2]);
  });

  it('chooses the only opponent for a Block when two are left', () => {
    let state = table(mode, count);
    for (const seat of seats.slice(2)) {
      state = act(state, seat, { type: 'leave' }).state;
    }
    const blocked = unwrap(discardBlock(state, 0));

    expect(blocked.events.slice(1)).toEqual([
      { type: 'blocked', player: 1 },
      { type: 'turnSkipped', player: 1 },
    ]);
    expect(blocked.state.current).toBe(0);
    expect(blocked.state).not.toHaveProperty('blocked');
  });

  it('keeps no lay down to take back when a leave out of turn ends a race', () => {
    let state = table(mode, count, 0, true);
    for (const seat of seats.slice(0, -1)) {
      state = patch(state, seat, { laidDown: true });
    }
    state = {
      ...state,
      current: 0,
      step: 'play',
      beforeLayDown: { hand: [], melds: [], groups: [] },
    };
    const left = act(state, (count - 1) as PlayerIndex, { type: 'leave' });

    expect(left.events[1]).toMatchObject({ type: 'handEnded', reason: 'both-laid-down' });
    expect(left.state.handNumber).toBe(2);
    expect(left.state).not.toHaveProperty('beforeLayDown');
  });

  it('keeps the groups of who left until the hand ends, and deals them no more', () => {
    const meld = {
      kind: 'set' as const,
      cards: [n('amber', 7)],
      faces: [n('amber', 7).front],
      value: 7,
      color: null,
      start: null,
      end: null,
    };
    const state = patch(table(mode, count), 0, { melds: [meld], laidDown: true });
    const left = act(state, 0, { type: 'resign' }).state;
    expect(left.players[0]!.melds).toEqual([meld]);

    const ended = endHand({ ...left, step: 'hand-over' });
    expect(ended.state.players[0]).toMatchObject({ hand: [], melds: [], milestone: 0 });
    expect(ended.events[0]).toMatchObject({ advanced: seats.map(() => false) });
    // The starter left: the next seat starts.
    expect(ended.state.handStarter).toBe(1);
    expect(sorted(allCardIds(ended.state))).toEqual(deckIds(mode));
  });

  it('goes on until one player is left, who wins', () => {
    let state = table(mode, count);
    for (const seat of seats.slice(0, -2)) {
      state = act(state, seat, { type: 'leave' }).state;
      expect(state.status).toBe('playing');
    }
    const last = act(state, (count - 2) as PlayerIndex, { type: 'resign' });
    expect(last.state).toMatchObject({
      status: 'finished',
      winner: count - 1,
      endReason: 'resign',
    });
    expect(last.events.at(-1)).toEqual({ type: 'gameEnded', winner: count - 1 });
  });

  it('goes on without a player who does not respond', () => {
    const state: GameState = { ...table(mode, count), current: 0 };
    const out = unwrap(applyTimeoutForfeit(state));
    expect(out.events).toEqual([{ type: 'left', player: 0 }]);
    expect(out.state).toMatchObject({ status: 'playing', current: 1 });
  });

  it.each([2, 3])('plays a deciding hand between %i equal totals only', (tied) => {
    const done = seats.slice(0, tied);
    const totals = seats.map((seat) => (seat < tied ? 10 : 20));
    const next = endHand(handOver(table(mode, count), [...done], totals));

    expect(next.state.suddenDeath).toBe(true);
    expect(activeSeats(next.state)).toEqual(done);
    for (const seat of seats) {
      const playsOn = seat < tied;
      expect(next.state.players[seat]!.hand.length > 0).toBe(playsOn);
      expect(viewFor(next.state, 0).players[seat]!.out ?? false).toBe(!playsOn);
    }

    // Nobody goes out: the same players again, although the others had
    // completed the last milestone too.
    const again = endHand({ ...next.state, step: 'hand-over' });
    expect(again.state.status).toBe('playing');
    expect(activeSeats(again.state)).toEqual(done);
    expect(again.state.handStarter).toBe(nextActive(next.state.handStarter, done));

    const won = endHand({ ...again.state, step: 'hand-over', wentOut: 1 });
    expect(won.state).toMatchObject({ status: 'finished', winner: 1 });
  });

  it('lets the lowest total win among all who complete the last milestone', () => {
    const won = endHand(
      handOver(
        table(mode, count),
        [...seats],
        seats.map((seat) => 100 - seat),
      ),
    );
    expect(won.state).toMatchObject({ status: 'finished', winner: count - 1 });
  });

  it('ends the hand of a race when everybody has laid down', () => {
    let state = table(mode, count, 0, true);
    for (const seat of seats.slice(1, -1)) {
      state = patch(state, seat, { laidDown: true });
    }
    // One player has not laid down: the hand goes on, until they leave.
    expect(turn({ ...state, current: 0 }).state.handNumber).toBe(1);
    const left = act(state, 0, { type: 'leave' });
    expect(left.state.handNumber).toBe(1);
    const gone = act(state, (count - 1) as PlayerIndex, { type: 'leave' });
    expect(gone.state.handNumber).toBe(1);

    const rest = patch(state, count - 1, { laidDown: true });
    const ended = act(rest, 0, { type: 'leave' });
    expect(ended.events[1]).toMatchObject({ type: 'handEnded', reason: 'both-laid-down' });
    expect(ended.state.players.map((player) => player.milestone)).toEqual(
      seats.map((seat) => (seat === 0 ? 0 : 1)),
    );
  });
});

describe('a race of more than two', () => {
  const sevens = [n('amber', 7), n('teal', 7), n('violet', 7), n('coral', 7)];
  const nines = [n('amber', 9), n('teal', 9), n('violet', 9), n('coral', 9)];
  const groups = [sevens, nines].map((cards) => ({ cardIds: cards.map((card) => card.id) }));
  const last = PROFILES.standard.milestones.length - 1;

  const layDown = (milestone: number, laidBefore: number[]) => {
    let state = table('standard', 4, 0, true);
    for (const seat of laidBefore) {
      state = patch(state, seat, { laidDown: true });
    }
    state = patch(state, 0, { milestone });
    // Milestone 7 and the last but one set of 5 and 3 both take these cards.
    const extra = milestone === last ? [n('amber', 7)] : [];
    const hand = [...sevens, ...extra, ...nines.slice(0, milestone === last ? 3 : 4)];
    const laid =
      milestone === last
        ? [
            { cardIds: [...groups[0]!.cardIds, extra[0]!.id] },
            { cardIds: groups[1]!.cardIds.slice(0, 3) },
          ]
        : groups;
    return act(playing(state, 0, [...hand, n('teal', 1)]), 0, { type: 'layDown', groups: laid });
  };

  it('goes on after the second lay down', () => {
    expect(layDown(6, [1]).state).toMatchObject({ handNumber: 1, step: 'play' });
  });

  it('ends the hand with the last lay down', () => {
    expect(layDown(6, [1, 2, 3]).events[1]).toMatchObject({ reason: 'both-laid-down' });
  });

  it('is won at once by the first to lay down the last milestone', () => {
    expect(layDown(last, []).state).toMatchObject({ status: 'finished', winner: 0 });
  });
});

describe('both sides of Flip', () => {
  it.each(['color', 'wild'] as const)('shows the other side of every opponent (%s)', (side) => {
    const state: GameState = { ...table('flip', 4), side };
    const view = viewFor(state, 1);
    const seen = side === 'color' ? 'wild' : 'color';

    expect(view.opponentOtherSide).toBeNull();
    for (const [seat, player] of view.players.entries()) {
      if (seat === 1) {
        expect(player).not.toHaveProperty('otherSide');
        continue;
      }
      const faces = state.players[seat]!.hand.map((card) => faceLabel(faceOf(card, seen)));
      expect(player.otherSide!.map(faceLabel)).toEqual(faces.sort());
    }
  });
});

describe('the bot at a bigger table', () => {
  const blockView = (hands: number[], blocked: PlayerIndex[] = []) => {
    const card = block();
    let state = table('standard', 4);
    for (const [seat, size] of hands.entries()) {
      state = patch(state, seat + 1, { hand: state.players[seat + 1]!.hand.slice(0, size) });
    }
    state = playing(state, 0, [card, n('amber', 1), n('teal', 5)]);
    return viewFor({ ...state, blocked }, 0);
  };

  it.each(BOT_LEVELS)('%s blocks the player closest to going out', (level) => {
    const view = blockView([8, 2, 5]);
    const action = chooseAction(view, level);
    // Hard may keep the Block for later.
    if (level !== 'hard' || 'target' in action) {
      expect(action).toMatchObject({ type: 'discard', target: 2 });
    }
    expect(chooseAction(blockView([8, 2, 5], [2]), 'normal')).toMatchObject({ target: 3 });
    expect(chooseAction(blockView([8, 2, 5], [1, 2, 3]), 'normal')).not.toHaveProperty('target');
  });
});

/** Every allowed size of every mode. */
const SIZES = PROFILE_IDS.flatMap((mode) =>
  Array.from({ length: PROFILES[mode].maxPlayers - 1 }, (_, index) => [mode, index + 2] as const),
);

/** `GROUP_GAMES=300` plays the full measurement; the suite plays a few. */
const GAMES = Number(process.env['GROUP_GAMES'] ?? 3);

describe.each(SIZES)('whole games of %s with %i players', (mode, count) => {
  it.each([false, true])('finish without a lost card (race: %s)', (race) => {
    let hands = 0;
    let turns = 0;
    for (let game = 0; game < GAMES; game++) {
      const levels = seatsOf(count).map(() => 'normal' as const);
      // Throws on an illegal action, a lost card or a game that does not end.
      const result = simulateGame(mode, `group-${game}`, levels, 100_000, { race });
      expect(result.final.status).toBe('finished');
      hands += result.hands;
      turns += result.turns;
    }
    console.log(
      `[group] ${mode} ${count} players${race ? ' race' : ''}: ${GAMES} games, ` +
        `avg hands ${(hands / GAMES).toFixed(1)}, avg turns ${(turns / GAMES).toFixed(1)}`,
    );
  });
});

describe('a player who leaves midway', () => {
  it.each(TABLES)('lets the rest finish a %s game of %i', (mode, count) => {
    let state = table(mode, count);
    const leaver = (count - 1) as PlayerIndex;
    for (let move = 0; state.status === 'playing'; move++) {
      expect(move).toBeLessThan(100_000);
      if (move === 40) {
        state = act(state, leaver, { type: 'leave' }).state;
        continue;
      }
      const player = state.current;
      const view = viewFor(state, player);
      const level = BOT_LEVELS[player % BOT_LEVELS.length]!;
      state = act(state, player, chooseAction(view, level, recall(view, 'leave', []))).state;
      expect(sorted(allCardIds(state))).toEqual(deckIds(mode));
    }

    expect(state.active).not.toContain(leaver);
    expect(state.winner).not.toBe(leaver);
  });
});

describe('every level at a bigger table', () => {
  it.each(TABLES)('finishes a %s game of %i', (mode, count) => {
    const levels = seatsOf(count).map((seat) => BOT_LEVELS[seat % BOT_LEVELS.length]!);
    expect(simulateGame(mode, 'levels', levels, 100_000).final.status).toBe('finished');
  });
});

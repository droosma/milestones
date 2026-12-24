// The per-player view (DESIGN.md section 4, "The server is authoritative"):
// viewFor returns everything a player may see and nothing else, including the
// Flip other-side rules (DESIGN.md section 5). Pure unit tests: the states
// come from `newGame` and `applyAction` only, so no card ever leaves the game.

import { describe, expect, it } from 'vitest';

import {
  type Action,
  type ActionError,
  type MeldGroup,
  applyAction,
  currentMilestone,
} from './actions.js';
import { type Card, type CardId, faceLabel, faceOf } from './cards.js';
import * as engine from './index.js';
import { type LaidMeld, formMeld } from './melds.js';
import { type ProfileId } from './profiles.js';
import { type Result } from './result.js';
import { type RngState, nextFloat, nextInt, seedRng } from './rng.js';
import { type GameState, type PlayerIndex, newGame, duelOpponent } from './state.js';
import { viewFor } from './view.js';

const PROFILE_IDS: ProfileId[] = ['standard', 'express', 'flip'];

function unwrap<T>(result: Result<T, ActionError>): T {
  if (!result.ok) {
    throw new Error(`unexpected error: ${result.error}`);
  }
  return result.value;
}

/** Returns the players array with `player`'s hand replaced. */
function setHand(state: GameState, player: PlayerIndex, hand: Card[]): GameState['players'] {
  return player === 0
    ? [{ ...state.players[0]!, hand }, state.players[1]!]
    : [state.players[0]!, { ...state.players[1]!, hand }];
}

/** Moves `card` from the draw pile into `player`'s hand: every other card
 *  keeps its place, so all cards stay in the game. */
function moveToHand(state: GameState, player: PlayerIndex, card: Card): GameState {
  const index = state.drawPile.indexOf(card);
  expect(index, 'the card is not in the draw pile').not.toBe(-1);
  const drawPile = [...state.drawPile.slice(0, index), ...state.drawPile.slice(index + 1)];
  return {
    ...state,
    drawPile,
    players: setHand(state, player, [...state.players[player]!.hand, card]),
  };
}

/** The meld as it appears in a view: every field, but each card reduced to
 *  its id and the face that lies up on the table (the face it was laid with). */
function viewMeldOf(meld: LaidMeld) {
  return {
    kind: meld.kind,
    cards: meld.cards.map((card, index) => ({ id: card.id, face: meld.faces[index]! })),
    faces: meld.faces,
    value: meld.value,
    color: meld.color,
    start: meld.start,
    end: meld.end,
  };
}

// --- A deterministic pseudo-random player, to build played states.

/** Every subset of `cards` of `size`, in a fixed order. */
function combinations(cards: Card[], size: number): Card[][] {
  if (size === 0) return [[]];
  if (cards.length < size) return [];
  const [first, ...rest] = cards;
  return [
    ...combinations(rest, size - 1).map((combo) => [first!, ...combo]),
    ...combinations(rest, size),
  ];
}

/** A layDown the current player can make now, or null: the first group per
 *  requirement that `formMeld` accepts, groups disjoint. */
function findLayDown(state: GameState): MeldGroup[] | null {
  const { requirements } = currentMilestone(state, state.current);
  let remaining = state.players[state.current]!.hand;
  const groups: MeldGroup[] = [];
  for (const requirement of requirements) {
    const group = combinations(remaining, requirement.size).find(
      (combo) => formMeld(requirement, combo, state.side).ok,
    );
    if (group === undefined) return null;
    groups.push({ cardIds: group.map((card) => card.id) });
    const used = new Set(group.map((card) => card.id));
    remaining = remaining.filter((card) => !used.has(card.id));
  }
  return groups;
}

/** The next action for the current player, chosen deterministically from
 *  `rng`: on the draw step, take the discard when it matches a card in hand
 *  (this builds melds) or half the time at random, else the draw pile; on the
 *  play step, lay down when the milestone is ready, else discard at random. */
function chooseAction(state: GameState, rng: RngState): { action: Action; rng: RngState } {
  if (state.step === 'draw') {
    const top = state.discardPile[state.discardPile.length - 1];
    let next = rng;
    let source: 'pile' | 'discard' = 'pile';
    if (top !== undefined && faceOf(top, state.side).kind !== 'block') {
      const matches = state.players[state.current]!.hand.some(
        (card) => faceLabel(faceOf(card, state.side)) === faceLabel(faceOf(top, state.side)),
      );
      const [value, after] = nextFloat(next);
      next = after;
      if (matches || value < 0.5) source = 'discard';
    }
    return { action: { type: 'draw', source }, rng: next };
  }

  // step === 'play': lay down when possible, else discard a random card.
  const player = state.players[state.current]!;
  if (!player.laidDown) {
    const groups = findLayDown(state);
    if (groups !== null) {
      return { action: { type: 'layDown', groups }, rng };
    }
  }
  const [index, after] = nextInt(rng, player.hand.length);
  return { action: { type: 'discard', cardId: player.hand[index]!.id }, rng: after };
}

/** Builds `count` played states in `profileId`: the state after every action
 *  of a deterministic pseudo-random game, built with `applyAction`. */
function playStates(profileId: ProfileId, seed: string, count: number): GameState[] {
  let state = newGame(profileId, seed, 0);
  let rng = seedRng(`${seed}:driver`);
  const states: GameState[] = [];
  while (states.length < count && state.status === 'playing') {
    const { action, rng: nextRng } = chooseAction(state, rng);
    rng = nextRng;
    state = unwrap(applyAction(state, state.current, action)).state;
    states.push(state);
  }
  return states;
}

// --- Checks on what a view may carry.

/** Collects every number that sits under an `id` key in `value`. */
function collectIds(value: unknown, into: Set<CardId>): void {
  if (Array.isArray(value)) {
    for (const item of value) collectIds(item, into);
    return;
  }
  if (value !== null && typeof value === 'object') {
    for (const [key, item] of Object.entries(value)) {
      if (key === 'id' && typeof item === 'number') {
        into.add(item);
      } else {
        collectIds(item, into);
      }
    }
  }
}

/** The card ids a view may carry: the cards in melds and the discard top. */
function publicCardIds(state: GameState): Set<CardId> {
  const ids = new Set<CardId>();
  for (const player of state.players) {
    for (const meld of player.melds) {
      for (const card of meld.cards) ids.add(card.id);
    }
  }
  const top = state.discardPile[state.discardPile.length - 1];
  if (top !== undefined) ids.add(top.id);
  return ids;
}

describe('viewFor', () => {
  it('shows your own hand with the side-in-play faces and the hand counts', () => {
    const state = newGame('standard', 'view-hand', 0);
    const view = viewFor(state, 0);
    expect(view.you).toBe(0);
    expect(view.hand).toEqual(
      state.players[0]!.hand.map((card) => ({ id: card.id, face: faceOf(card, state.side) })),
    );
    expect(view.players[0]!.handCount).toBe(state.players[0]!.hand.length);
    expect(view.players[1]!.handCount).toBe(state.players[1]!.hand.length);
  });

  it('passes the public game facts through', () => {
    const state = newGame('standard', 'view-facts', 1);
    const view = viewFor(state, 0);
    expect(view.profileId).toBe('standard');
    expect(view.side).toBe(state.side);
    expect(view.current).toBe(state.current);
    expect(view.step).toBe(state.step);
    expect(view.handNumber).toBe(state.handNumber);
    expect(view.handStarter).toBe(state.handStarter);
    expect(view.suddenDeath).toBe(state.suddenDeath);
    expect(view.status).toBe(state.status);
    expect(view.winner).toBe(state.winner);
    expect(view.endReason).toBe(state.endReason);

    const top = state.discardPile[state.discardPile.length - 1]!;
    expect(view.discardTop).toEqual({ id: top.id, face: faceOf(top, state.side) });
    expect(view.drawCount).toBe(state.drawPile.length);
    expect(view.discardCount).toBe(state.discardPile.length);

    // The public facts of both players, the hand itself excepted.
    expect(view.players).toEqual([
      {
        handCount: state.players[0]!.hand.length,
        milestone: state.players[0]!.milestone,
        laidDown: state.players[0]!.laidDown,
        melds: state.players[0]!.melds.map(viewMeldOf),
        penalty: state.players[0]!.penalty,
      },
      {
        handCount: state.players[1]!.hand.length,
        milestone: state.players[1]!.milestone,
        laidDown: state.players[1]!.laidDown,
        melds: state.players[1]!.melds.map(viewMeldOf),
        penalty: state.players[1]!.penalty,
      },
    ]);
  });

  it('carries exactly the fields of the view and nothing else', () => {
    const state = newGame('flip', 'view-keys', 0);
    const view = viewFor(state, 0);
    expect(Object.keys(view).sort()).toEqual([
      'current',
      'discardCount',
      'discardTop',
      'drawCount',
      'drawTopOtherSide',
      'endReason',
      'hand',
      'handNumber',
      'handStarter',
      'opponentOtherSide',
      'players',
      'profileId',
      'side',
      'status',
      'step',
      'suddenDeath',
      'winner',
      'you',
    ]);
    expect(Object.keys(view.players[0]!).sort()).toEqual([
      'handCount',
      'laidDown',
      'melds',
      'milestone',
      'penalty',
    ]);
  });

  it('does not mutate the state', () => {
    const state = newGame('flip', 'view-pure', 0);
    const before = structuredClone(state);
    viewFor(state, 0);
    viewFor(state, 1);
    expect(state).toEqual(before);
  });

  it('is exported from the package entry point', () => {
    expect(typeof engine.viewFor).toBe('function');
  });

  it('shows laid melds of both players as public information', () => {
    let state = newGame('express', 'view-meld', 0);
    // Express milestone 1 is "4 odd": move four odd cards from the draw pile
    // into the hand, draw, then lay them down.
    const odd = state.drawPile.filter(
      (card) => card.front.kind === 'number' && card.front.value % 2 === 1,
    );
    expect(odd.length, 'the draw pile holds four odd cards').toBeGreaterThanOrEqual(4);
    for (const card of odd.slice(0, 4)) {
      state = moveToHand(state, 0, card);
    }
    state = unwrap(applyAction(state, state.current, { type: 'draw', source: 'pile' })).state;
    const laid = unwrap(
      applyAction(state, 0, {
        type: 'layDown',
        groups: [{ cardIds: odd.slice(0, 4).map((card) => card.id) }],
      }),
    ).state;
    expect(laid.players[0]!.melds).toHaveLength(1);

    const meldIds = laid.players[0]!.melds[0]!.cards.map((card) => card.id);
    for (const viewer of [0, 1] as const) {
      const view = viewFor(laid, viewer);
      expect(view.players[0]!.melds).toEqual(laid.players[0]!.melds.map(viewMeldOf));
      expect(view.players[0]!.laidDown).toBe(true);
      const json = JSON.stringify(view);
      for (const id of meldIds) {
        expect(json).toContain(`"id":${id}`);
      }
    }
  });

  it('in Flip, a meld laid before a flip shows its laid faces, not the other side', () => {
    let state = newGame('flip', 'view-flip-meld', 0);
    // Lay a set of two 7s on the color side: the cards leave the hand and
    // the meld keeps the color faces it was laid with (DESIGN.md 5).
    const sevens: Card[] = [];
    for (let i = 0; i < 2; i++) {
      const card = state.drawPile.find(
        (candidate) => candidate.front.kind === 'number' && candidate.front.value === 7,
      )!;
      state = moveToHand(state, 0, card);
      sevens.push(card);
    }
    const meld = unwrap(formMeld({ kind: 'set', size: 2 }, sevens, 'color'));
    state = {
      ...state,
      players: [
        {
          ...state.players[0]!,
          hand: state.players[0]!.hand.filter((card) => !sevens.includes(card)),
          melds: [meld],
        },
        state.players[1]!,
      ],
    };

    // Discard a flip-marked card: the side in play switches to wild, while
    // the meld keeps the faces it was laid with (flip.test.ts).
    const marked = state.drawPile.find((card) => card.front.kind !== 'block' && card.front.flip)!;
    state = moveToHand(state, 0, marked);
    state = { ...state, step: 'play', current: 0 };
    state = unwrap(applyAction(state, 0, { type: 'discard', cardId: marked.id })).state;
    expect(state.side).toBe('wild');
    expect(state.players[0]!.melds[0]).toEqual(meld);

    // The view shows the laid faces; the face-down wild side of the laid
    // cards never reaches the client, even though the wild side is now in
    // play: faceOf(card, state.side) would be that hidden wild side here,
    // because the meld was laid on the color side.
    const laid = state.players[0]!.melds[0]!;
    for (const viewer of [0, 1] as const) {
      const view = viewFor(state, viewer);
      expect(view.players[0]!.melds).toEqual([viewMeldOf(laid)]);
      for (const card of laid.cards) {
        const shown = view.players[0]!.melds[0]!.cards.find((item) => item.id === card.id)!;
        expect(shown.face).toEqual(card.front);
        expect(JSON.stringify(shown.face)).not.toEqual(JSON.stringify(card.back));
      }
    }
  });
});

describe.each(PROFILE_IDS)('%s', (profileId) => {
  it('hides the opponent hand over 30 played states', () => {
    const states = playStates(profileId, `view-leak:${profileId}`, 30);
    expect(states).toHaveLength(30);
    for (const [index, state] of states.entries()) {
      for (const viewer of [0, 1] as const) {
        const view = viewFor(state, viewer);
        const json = JSON.stringify(view);
        const viewIds = new Set<CardId>();
        collectIds(JSON.parse(json), viewIds);

        // No card id of the opponent hand appears in the view, unless it is
        // also in a meld or the discard top.
        const allowed = publicCardIds(state);
        for (const card of state.players[duelOpponent(viewer, 2)]!.hand) {
          if (!allowed.has(card.id)) {
            expect(viewIds.has(card.id), `state ${index}: opponent card ${card.id}`).toBe(false);
          }
        }
        // The view carries only the ids it may: your own hand, the melds and
        // the discard top.
        const may = new Set<CardId>([
          ...state.players[viewer]!.hand.map((card) => card.id),
          ...allowed,
        ]);
        for (const id of viewIds) {
          expect(may.has(id), `state ${index}: id ${id} has no place in the view`).toBe(true);
        }
        // Your own hand is fully visible, so the checks above are not vacuous.
        for (const card of state.players[viewer]!.hand) {
          expect(viewIds.has(card.id), `state ${index}: own card ${card.id}`).toBe(true);
        }

        expect(view.drawCount).toBe(state.drawPile.length);
        expect(view.discardCount).toBe(state.discardPile.length);
        expect(json).not.toContain('"rng"');
        expect(json).not.toContain('"drawPile"');
        expect(json).not.toContain('"drawnCardId"');
      }
    }
  });
});

describe('the Flip other-side rules', () => {
  it.each(['standard', 'express'] as const)('%s shows no other-side information', (profileId) => {
    const state = newGame(profileId, `view-no-other:${profileId}`, 0);
    for (const viewer of [0, 1] as const) {
      const view = viewFor(state, viewer);
      expect(view.opponentOtherSide).toBeNull();
      expect(view.drawTopOtherSide).toBeNull();
    }
  });

  it('flip on the color side shows the other side of the opponent hand and of the draw top', () => {
    const state = newGame('flip', 'view-flip-color', 0);
    expect(state.side).toBe('color');
    const view = viewFor(state, 0);
    expect(view.side).toBe('color');

    // Your own hand shows front faces only.
    expect(view.hand).toEqual(
      state.players[0]!.hand.map((card) => ({ id: card.id, face: card.front })),
    );

    // The opponent's hand shows its back faces, faces only (no ids), in a
    // fixed order that does not reveal the hand order.
    const backs = state.players[1]!.hand.map((card) => card.back!);
    expect(view.opponentOtherSide).not.toBeNull();
    const shown = view.opponentOtherSide!;
    expect(shown.map(faceLabel)).toEqual(backs.map(faceLabel).sort());
    expect(shown.map((face) => JSON.stringify(face)).sort()).toEqual(
      backs.map((face) => JSON.stringify(face)).sort(),
    );
    expect(JSON.stringify(shown)).not.toContain('"id"');

    // The draw pile shows only the other side of its top card.
    const drawTop = state.drawPile[state.drawPile.length - 1]!;
    expect(view.drawTopOtherSide).toEqual(drawTop.back);

    // For player 1 the mirror holds.
    const mirrored = viewFor(state, 1);
    const otherBacks = state.players[0]!.hand.map((card) => card.back!);
    expect(mirrored.opponentOtherSide!.map(faceLabel)).toEqual(otherBacks.map(faceLabel).sort());
    expect(mirrored.hand).toEqual(
      state.players[1]!.hand.map((card) => ({ id: card.id, face: card.front })),
    );
  });

  it('flip on the wild side shows the front side of the opponent hand', () => {
    let state = newGame('flip', 'view-flip-wild', 0);
    // Move a color-side flip-marked card into the hand, draw and discard it:
    // the side in play switches to wild (DESIGN.md section 5).
    const marked = state.drawPile.find((card) => card.front.kind !== 'block' && card.front.flip);
    expect(marked, 'the draw pile holds a flip-marked card').toBeDefined();
    state = moveToHand(state, 0, marked!);
    state = unwrap(applyAction(state, 0, { type: 'draw', source: 'pile' })).state;
    state = unwrap(applyAction(state, 0, { type: 'discard', cardId: marked!.id })).state;
    expect(state.side).toBe('wild');

    const view = viewFor(state, 0);
    expect(view.side).toBe('wild');
    // Your own hand now shows the wild side, which is the back of the card.
    expect(view.hand).toEqual(
      state.players[0]!.hand.map((card) => ({ id: card.id, face: faceOf(card, 'wild') })),
    );
    // The opponent's hand shows its front faces, in the fixed label order.
    const fronts = state.players[1]!.hand.map((card) => card.front);
    expect(view.opponentOtherSide!.map(faceLabel)).toEqual(fronts.map(faceLabel).sort());
    // The draw top shows its front.
    const drawTop = state.drawPile[state.drawPile.length - 1]!;
    expect(view.drawTopOtherSide).toEqual(drawTop.front);
  });

  it('shows no draw top face when the draw pile is empty', () => {
    const state = newGame('flip', 'view-empty-pile', 0);
    const emptied: GameState = { ...state, drawPile: [] };
    const view = viewFor(emptied, 0);
    expect(view.drawTopOtherSide).toBeNull();
    expect(view.drawCount).toBe(0);
    // The opponent's hand still shows its other side.
    expect(view.opponentOtherSide).not.toBeNull();
  });
});

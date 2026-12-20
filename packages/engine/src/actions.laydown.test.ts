// The lay-down rule. Pure unit tests: every hand is built by editing a copy
// of the `newGame` output and swapping cards between the hand and the draw
// pile, so every card stays in the game and the conservation checks compare
// against the full deck.

import { describe, expect, it } from 'vitest';

import { type ActionError, applyAction, currentMilestone } from './actions.js';
import { type Card, type CardId, createDeck } from './cards.js';
import { type ProfileId, PROFILES } from './profiles.js';
import { type Result } from './result.js';
import { type GameState, type PlayerIndex, allCardIds, newGame, other } from './state.js';

const deckIds = (profileId: ProfileId): CardId[] =>
  createDeck(PROFILES[profileId].deck).map((card) => card.id);

const sorted = (ids: CardId[]): CardId[] => ids.slice().sort((a, b) => a - b);

function unwrap<T>(result: Result<T, ActionError>): T {
  if (!result.ok) {
    throw new Error(`unexpected error: ${result.error}`);
  }
  return result.value;
}

/** A copy of `state` where `player` holds exactly the cards with the ids in
 *  `handIds`, in that order. The cards come from anywhere in the game; a
 *  card that leaves the discard pile or the opponent's hand is replaced
 *  with a card from the top of the draw pile, and the cards the hand gives
 *  up go to the draw pile, so every card of the deck stays in the game.
 *  `player` becomes the current player. */
function giveHand(state: GameState, player: PlayerIndex, handIds: CardId[]): GameState {
  const foe = other(player);
  const hand = state.players[player]!.hand;
  const pile = [...state.drawPile];
  const discard = [...state.discardPile];
  const foeHand = [...state.players[foe]!.hand];
  const wanted = new Set(handIds);

  const newHand: Card[] = [];
  const holes: Array<'discard' | 'foe'> = [];
  for (const id of handIds) {
    const ownIndex = hand.findIndex((card) => card.id === id);
    if (ownIndex !== -1) {
      newHand.push(hand[ownIndex]!);
      continue;
    }
    const pileIndex = pile.findIndex((card) => card.id === id);
    if (pileIndex !== -1) {
      newHand.push(pile[pileIndex]!);
      pile.splice(pileIndex, 1);
      continue;
    }
    const discardIndex = discard.findIndex((card) => card.id === id);
    if (discardIndex !== -1) {
      newHand.push(discard[discardIndex]!);
      discard.splice(discardIndex, 1);
      holes.push('discard');
      continue;
    }
    const foeIndex = foeHand.findIndex((card) => card.id === id);
    if (foeIndex !== -1) {
      newHand.push(foeHand[foeIndex]!);
      foeHand.splice(foeIndex, 1);
      holes.push('foe');
      continue;
    }
    throw new Error(`card ${id} is not in the game`);
  }

  // Fill the holes the lay-down hand left with cards from the top of the pile.
  for (const place of holes) {
    const replacement = pile.pop();
    if (replacement === undefined) {
      throw new Error('the draw pile is too small to fill the hole');
    }
    if (place === 'discard') {
      discard.push(replacement);
    } else {
      foeHand.push(replacement);
    }
  }

  const players: GameState['players'] =
    player === 0
      ? [
          { ...state.players[0]!, hand: newHand },
          { ...state.players[1]!, hand: foeHand },
        ]
      : [
          { ...state.players[0]!, hand: foeHand },
          { ...state.players[1]!, hand: newHand },
        ];
  return {
    ...state,
    players,
    drawPile: [...pile, ...hand.filter((card) => !wanted.has(card.id))],
    discardPile: discard,
    current: player,
  };
}

/** A copy of `state` for `player` in the play step: `player` holds exactly
 *  `handIds`, works on the milestone at index `milestoneIndex` and may lay
 *  down. */
function layDownSetup(
  state: GameState,
  player: PlayerIndex,
  handIds: CardId[],
  milestoneIndex = 0,
): GameState {
  const withHand = giveHand(state, player, handIds);
  const players: GameState['players'] =
    player === 0
      ? [{ ...withHand.players[0]!, milestone: milestoneIndex }, withHand.players[1]!]
      : [withHand.players[0]!, { ...withHand.players[1]!, milestone: milestoneIndex }];
  return { ...withHand, players, step: 'play', drawnCardId: null };
}

/** Up to `count` card ids from `player`'s current hand that are not in
 *  `exclude`: filler cards that are not part of the milestone. */
function fillerFromHand(
  state: GameState,
  player: PlayerIndex,
  exclude: CardId[],
  count: number,
): CardId[] {
  return state.players[player]!.hand.filter((card) => !exclude.includes(card.id))
    .slice(0, count)
    .map((card) => card.id);
}

describe('applyAction layDown', () => {
  it('lays down the standard milestone 1: two sets of 3', () => {
    const state = newGame('standard', 'laydown-two-sets', 0);
    // Classic ids run by color (amber, teal, violet, coral), value 1..12,
    // two copies: id = colorIndex * 24 + (value - 1) * 2 + copy.
    const firstSet = [12, 36, 60]; // amber 7, teal 7, violet 7
    const secondSet = [76, 4, 28]; // coral 3, amber 3, teal 3
    const filler = fillerFromHand(state, 0, [...firstSet, ...secondSet], 4);
    expect(filler).toHaveLength(4);
    const edited = layDownSetup(state, 0, [...firstSet, ...secondSet, ...filler]);
    expect(sorted(allCardIds(edited))).toEqual(sorted(deckIds('standard')));

    const result = unwrap(
      applyAction(edited, 0, {
        type: 'layDown',
        groups: [{ cardIds: firstSet }, { cardIds: secondSet }],
      }),
    );

    expect(result.state.players[0]!.laidDown).toBe(true);
    expect(result.state.players[0]!.melds).toHaveLength(2);
    expect(result.state.players[0]!.melds[0]).toMatchObject({ kind: 'set', value: 7 });
    expect(result.state.players[0]!.melds[1]).toMatchObject({ kind: 'set', value: 3 });
    expect(result.state.players[0]!.hand).toHaveLength(edited.players[0]!.hand.length - 6);
    // Laying down does not end the turn: the player still discards.
    expect(result.state.step).toBe('play');
    expect(result.state.current).toBe(0);
    expect(result.state.wentOut).toBeNull();
    expect(result.events).toEqual([{ type: 'laidDown', player: 0, milestone: 0 }]);
    expect(sorted(allCardIds(result.state))).toEqual(sorted(deckIds('standard')));
  });

  it('lays down the express milestone 1: 4 odd, with a 6-card hand after drawing', () => {
    const state = newGame('express', 'laydown-odd', 0);
    const drawer = state.current;
    const drawn = unwrap(applyAction(state, drawer, { type: 'draw', source: 'pile' }));
    expect(drawn.state.players[drawer]!.hand).toHaveLength(6);
    expect(drawn.state.step).toBe('play');

    // Express ids run by color, value 1..12, one copy: id = colorIndex * 12 + value - 1.
    const odds = [0, 14, 28, 42]; // amber 1, teal 3, violet 5, coral 7
    const kept = [1, 15]; // amber 2, teal 4: stay in hand after the lay down
    const edited = layDownSetup(drawn.state, drawer, [...odds, ...kept]);
    expect(sorted(allCardIds(edited))).toEqual(sorted(deckIds('express')));

    const result = unwrap(
      applyAction(edited, drawer, { type: 'layDown', groups: [{ cardIds: odds }] }),
    );

    expect(result.state.players[drawer]!.laidDown).toBe(true);
    expect(result.state.players[drawer]!.melds).toHaveLength(1);
    expect(result.state.players[drawer]!.melds[0]!.kind).toBe('odd');
    expect(result.state.players[drawer]!.hand.map((card) => card.id)).toEqual(kept);
    expect(result.state.step).toBe('play');
    expect(result.events).toEqual([{ type: 'laidDown', player: drawer, milestone: 0 }]);
    expect(sorted(allCardIds(result.state))).toEqual(sorted(deckIds('express')));
  });

  it('lays down the flip milestone 1: two color runs of 2, on the color side', () => {
    const state = newGame('flip', 'laydown-color-runs', 0);
    expect(state.side).toBe('color');
    // Flip fronts use the classic layout: id = colorIndex * 24 + (value - 1) * 2 + copy.
    const firstRun = [0, 2]; // amber 1, amber 2
    const secondRun = [32, 34]; // teal 5, teal 6
    const filler = fillerFromHand(state, 0, [...firstRun, ...secondRun], 6);
    expect(filler).toHaveLength(6);
    const edited = layDownSetup(state, 0, [...firstRun, ...secondRun, ...filler]);
    expect(sorted(allCardIds(edited))).toEqual(sorted(deckIds('flip')));

    const result = unwrap(
      applyAction(edited, 0, {
        type: 'layDown',
        groups: [{ cardIds: firstRun }, { cardIds: secondRun }],
      }),
    );

    expect(result.state.players[0]!.laidDown).toBe(true);
    expect(result.state.players[0]!.melds).toHaveLength(2);
    expect(result.state.players[0]!.melds[0]).toMatchObject({
      kind: 'colorRun',
      color: 'amber',
      start: 1,
      end: 2,
    });
    expect(result.state.players[0]!.melds[1]).toMatchObject({
      kind: 'colorRun',
      color: 'teal',
      start: 5,
      end: 6,
    });
    expect(result.state.players[0]!.hand).toHaveLength(edited.players[0]!.hand.length - 4);
    expect(result.state.step).toBe('play');
    expect(result.events).toEqual([{ type: 'laidDown', player: 0, milestone: 0 }]);
    expect(sorted(allCardIds(result.state))).toEqual(sorted(deckIds('flip')));
  });

  it('ends the hand when the lay down empties the hand', () => {
    const state = newGame('standard', 'laydown-went-out', 0);
    const firstSet = [12, 36, 60]; // amber 7, teal 7, violet 7
    const secondSet = [76, 4, 28]; // coral 3, amber 3, teal 3
    // No filler: the hand is exactly the six milestone cards.
    const edited = layDownSetup(state, 0, [...firstSet, ...secondSet]);

    const result = unwrap(
      applyAction(edited, 0, {
        type: 'layDown',
        groups: [{ cardIds: firstSet }, { cardIds: secondSet }],
      }),
    );

    // The lay down emptied the hand: player 0 went out and laid down, so
    // player 0 scores 0 and advances; the hand ends and the next hand is
    // dealt with player 1 starting.
    expect(result.state.handNumber).toBe(2);
    expect(result.state.handStarter).toBe(1);
    expect(result.state.step).toBe('draw');
    expect(result.state.wentOut).toBeNull();
    expect(result.state.players[0]!.penalty).toBe(0);
    expect(result.state.players[0]!.milestone).toBe(1);
    expect(result.state.players[1]!.penalty).toBeGreaterThan(0);
    expect(result.state.players[1]!.milestone).toBe(0);
    expect(result.events).toEqual([
      { type: 'laidDown', player: 0, milestone: 0 },
      { type: 'wentOut', player: 0 },
      {
        type: 'handEnded',
        handNumber: 1,
        wentOut: 0,
        penalties: [0, expect.any(Number)],
        advanced: [true, false],
      },
      { type: 'handStarted', handNumber: 2, starter: 1 },
    ]);
    expect(sorted(allCardIds(result.state))).toEqual(sorted(deckIds('standard')));
  });

  it('lays down the standard milestone 4 with a pinned run start', () => {
    const state = newGame('standard', 'laydown-run-start', 0);
    // Milestone 4 (index 3) is a run of 7: teal 5..10 plus a wild. Without a
    // pinned start the run would begin at 4; pinned at 5 it begins at 5.
    const run = [32, 34, 36, 38, 40, 42, 96]; // teal 5..10, then a wild
    const filler = fillerFromHand(state, 0, run, 3);
    expect(filler).toHaveLength(3);
    const edited = layDownSetup(state, 0, [...run, ...filler], 3);
    expect(sorted(allCardIds(edited))).toEqual(sorted(deckIds('standard')));

    const result = unwrap(
      applyAction(edited, 0, {
        type: 'layDown',
        groups: [{ cardIds: run, runStart: 5 }],
      }),
    );

    expect(result.state.players[0]!.melds).toHaveLength(1);
    expect(result.state.players[0]!.melds[0]).toMatchObject({ kind: 'run', start: 5, end: 11 });
    expect(result.events).toEqual([{ type: 'laidDown', player: 0, milestone: 3 }]);
    expect(sorted(allCardIds(result.state))).toEqual(sorted(deckIds('standard')));
  });

  it('refuses one group for a two-requirement milestone', () => {
    const state = newGame('standard', 'laydown-group-count', 0);
    const firstSet = [12, 36, 60];
    const secondSet = [76, 4, 28];
    const filler = fillerFromHand(state, 0, [...firstSet, ...secondSet], 4);
    const edited = layDownSetup(state, 0, [...firstSet, ...secondSet, ...filler]);

    expect(applyAction(edited, 0, { type: 'layDown', groups: [{ cardIds: firstSet }] })).toEqual({
      ok: false,
      error: 'wrong-group-count',
    });
    expect(
      applyAction(edited, 0, {
        type: 'layDown',
        groups: [{ cardIds: firstSet }, { cardIds: secondSet }, { cardIds: filler }],
      }),
    ).toEqual({ ok: false, error: 'wrong-group-count' });
  });

  it('refuses a set with mixed values', () => {
    const state = newGame('standard', 'laydown-mixed-values', 0);
    const badSet = [12, 36, 62]; // amber 7, teal 7, violet 8
    const goodSet = [76, 4, 28]; // coral 3, amber 3, teal 3
    const filler = fillerFromHand(state, 0, [...badSet, ...goodSet], 4);
    const edited = layDownSetup(state, 0, [...badSet, ...goodSet, ...filler]);

    expect(
      applyAction(edited, 0, {
        type: 'layDown',
        groups: [{ cardIds: badSet }, { cardIds: goodSet }],
      }),
    ).toEqual({ ok: false, error: 'mixed-values' });
  });

  it('refuses the same card in both groups', () => {
    const state = newGame('standard', 'laydown-duplicate', 0);
    const firstSet = [12, 36, 60]; // amber 7, teal 7, violet 7
    const secondSet = [12, 76, 4]; // amber 7 again, coral 3, amber 3
    const unique = [...new Set([...firstSet, ...secondSet])];
    const filler = fillerFromHand(state, 0, unique, 4);
    const edited = layDownSetup(state, 0, [...unique, ...filler]);

    expect(
      applyAction(edited, 0, {
        type: 'layDown',
        groups: [{ cardIds: firstSet }, { cardIds: secondSet }],
      }),
    ).toEqual({ ok: false, error: 'duplicate-card' });
  });

  it('refuses a card that is not in hand', () => {
    const state = newGame('standard', 'laydown-not-in-hand', 0);
    const firstSet = [12, 36, 60];
    const secondSet = [76, 4, 28];
    const filler = fillerFromHand(state, 0, [...firstSet, ...secondSet], 4);
    const edited = layDownSetup(state, 0, [...firstSet, ...secondSet, ...filler]);
    const strangerId = edited.players[1]!.hand[0]!.id; // the opponent holds it

    expect(
      applyAction(edited, 0, {
        type: 'layDown',
        groups: [{ cardIds: [12, 36, strangerId] }, { cardIds: secondSet }],
      }),
    ).toEqual({ ok: false, error: 'card-not-in-hand' });
  });

  it('refuses a second lay down in the same hand', () => {
    const state = newGame('standard', 'laydown-twice', 0);
    const firstSet = [12, 36, 60];
    const secondSet = [76, 4, 28];
    const filler = fillerFromHand(state, 0, [...firstSet, ...secondSet], 4);
    const edited = layDownSetup(state, 0, [...firstSet, ...secondSet, ...filler]);

    const first = unwrap(
      applyAction(edited, 0, {
        type: 'layDown',
        groups: [{ cardIds: firstSet }, { cardIds: secondSet }],
      }),
    );
    expect(first.state.players[0]!.laidDown).toBe(true);
    expect(first.state.step).toBe('play');

    expect(
      applyAction(first.state, 0, {
        type: 'layDown',
        groups: [{ cardIds: firstSet }, { cardIds: secondSet }],
      }),
    ).toEqual({ ok: false, error: 'already-laid-down' });
  });

  it('refuses a lay down in the draw step', () => {
    const state = newGame('standard', 'laydown-wrong-step', 0);
    const firstSet = [12, 36, 60];
    const secondSet = [76, 4, 28];
    const filler = fillerFromHand(state, 0, [...firstSet, ...secondSet], 4);
    // giveHand keeps the step: the game is still in the draw step.
    const edited = giveHand(state, state.current, [...firstSet, ...secondSet, ...filler]);
    expect(edited.step).toBe('draw');

    expect(
      applyAction(edited, edited.current, {
        type: 'layDown',
        groups: [{ cardIds: firstSet }, { cardIds: secondSet }],
      }),
    ).toEqual({ ok: false, error: 'wrong-step' });
  });

  it('never mutates the input state', () => {
    const state = newGame('standard', 'laydown-no-mutation', 0);
    const firstSet = [12, 36, 60];
    const secondSet = [76, 4, 28];
    const filler = fillerFromHand(state, 0, [...firstSet, ...secondSet], 4);
    const edited = layDownSetup(state, 0, [...firstSet, ...secondSet, ...filler]);
    const snapshot = structuredClone(edited);

    const groups = [{ cardIds: firstSet }, { cardIds: secondSet }];
    const result = unwrap(applyAction(edited, 0, { type: 'layDown', groups }));
    expect(edited).toEqual(snapshot);
    expect(result.state.players[0]!.melds).toHaveLength(2);

    // A rejected lay down leaves the state untouched too.
    const refused = applyAction(edited, 0, { type: 'layDown', groups: [{ cardIds: firstSet }] });
    expect(refused).toEqual({ ok: false, error: 'wrong-group-count' });
    expect(edited).toEqual(snapshot);
  });
});

describe('currentMilestone', () => {
  it('returns the milestone at the player index', () => {
    const state = newGame('standard', 'current-milestone', 0);
    expect(currentMilestone(state, 0)).toEqual(PROFILES.standard.milestones[0]);
    expect(currentMilestone(state, 0).id).toBe(1);

    const edited: GameState = {
      ...state,
      players: [{ ...state.players[0]!, milestone: 3 }, state.players[1]!],
    };
    expect(currentMilestone(edited, 0).id).toBe(4);
    expect(currentMilestone(edited, 1).id).toBe(1);
  });
});

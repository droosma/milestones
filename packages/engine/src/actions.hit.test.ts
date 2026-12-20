// The hit rule. Pure unit tests: every hand is built by editing a copy of
// the `newGame` output and swapping cards between the hand, the draw pile
// and the discard pile, so every card stays in the game and the conservation
// checks compare against the full deck.

import { describe, expect, it } from 'vitest';

import { type ActionError, type GameEvent, applyAction } from './actions.js';
import { type Card, type CardId, createDeck, faceOf } from './cards.js';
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

  // Fill the holes the hand swap left with cards from the top of the pile.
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

/** Reorders the piles so a scripted draw is never a Block and the hand does
 *  not start with a Block on top of the discard pile: a Block on top would
 *  change who starts, and a Block among the first draws would skip a turn.
 *  Only reordering: every card stays in the game. */
function blockFreeDraws(state: GameState): GameState {
  const isBlock = (card: Card): boolean => faceOf(card, state.side).kind === 'block';
  let drawPile = [...state.drawPile];
  let discardPile = [...state.discardPile];
  if (isBlock(discardPile[discardPile.length - 1]!)) {
    const free = drawPile.findIndex((card) => !isBlock(card));
    if (free === -1) {
      throw new Error('no free card to swap with the discard top');
    }
    const top = discardPile[discardPile.length - 1]!;
    discardPile = [...discardPile.slice(0, -1), drawPile[free]!];
    drawPile = [...drawPile.slice(0, free), top, ...drawPile.slice(free + 1)];
  }
  // Blocks to the bottom of the draw pile (the top is the last element): the
  // first draws are never Blocks.
  const blocks = drawPile.filter(isBlock);
  drawPile = [...blocks, ...drawPile.filter((card) => !isBlock(card))];
  return { ...state, drawPile, discardPile };
}

describe('applyAction hit', () => {
  it("hits the player's own set", () => {
    const state = newGame('standard', 'hit-own-set', 0);
    // Classic ids run by color (amber, teal, violet, coral), value 1..12,
    // two copies: id = colorIndex * 24 + (value - 1) * 2 + copy.
    const firstSet = [12, 36, 60]; // amber 7, teal 7, violet 7
    const secondSet = [76, 4, 28]; // coral 3, amber 3, teal 3
    const hitCard = 13; // amber 7, copy 1: fits the set of 7
    const extra = 80; // coral 5: stays in hand after the lay down
    const edited = layDownSetup(state, 0, [...firstSet, ...secondSet, hitCard, extra]);
    expect(sorted(allCardIds(edited))).toEqual(sorted(deckIds('standard')));

    const laid = unwrap(
      applyAction(edited, 0, {
        type: 'layDown',
        groups: [{ cardIds: firstSet }, { cardIds: secondSet }],
      }),
    );
    expect(laid.state.players[0]!.laidDown).toBe(true);

    const result = unwrap(
      applyAction(laid.state, 0, { type: 'hit', cardId: hitCard, owner: 0, meldIndex: 0 }),
    );

    expect(result.state.players[0]!.melds[0]).toMatchObject({ kind: 'set', value: 7 });
    expect(result.state.players[0]!.melds[0]!.cards.map((card) => card.id)).toEqual([
      ...firstSet,
      hitCard,
    ]);
    expect(result.state.players[0]!.hand.map((card) => card.id)).toEqual([extra]);
    expect(result.state.step).toBe('play');
    expect(result.state.current).toBe(0);
    expect(result.state.wentOut).toBeNull();
    expect(result.events).toEqual([
      { type: 'hit', player: 0, owner: 0, meldIndex: 0, cardId: hitCard },
    ]);
    expect(sorted(allCardIds(result.state))).toEqual(sorted(deckIds('standard')));
  });

  it("hits the opponent's run at the low end", () => {
    const state = newGame('standard', 'hit-opp-run', 0);
    // Player 1 lays down milestone 2: a set of 11 and a coral run of 4.
    const setOf11 = [20, 44, 68]; // amber 11, teal 11, violet 11
    const run = [82, 84, 86, 88]; // coral 6..9
    const filler = [72, 73, 74]; // coral 1, coral 1, coral 2
    const withP1 = layDownSetup(state, 1, [...setOf11, ...run, ...filler], 1);
    const p1Laid = unwrap(
      applyAction(withP1, 1, {
        type: 'layDown',
        groups: [{ cardIds: setOf11 }, { cardIds: run }],
      }),
    );
    expect(p1Laid.state.players[1]!.laidDown).toBe(true);

    // Player 0 lays down milestone 1 and keeps the two cards that hit the run.
    const firstSet = [12, 36, 60];
    const secondSet = [76, 4, 28];
    const lowHit = 80; // coral 5: one below the run
    const wild = 96; // a wild: joins the end `end` picks
    const extra = 13; // amber 7: stays in hand
    const withP0 = layDownSetup(p1Laid.state, 0, [...firstSet, ...secondSet, lowHit, wild, extra]);

    const p0Laid = unwrap(
      applyAction(withP0, 0, {
        type: 'layDown',
        groups: [{ cardIds: firstSet }, { cardIds: secondSet }],
      }),
    );

    // The coral 5 extends the run at the low end: 5..9.
    const first = unwrap(
      applyAction(p0Laid.state, 0, { type: 'hit', cardId: lowHit, owner: 1, meldIndex: 1 }),
    );
    expect(first.state.players[1]!.melds[1]).toMatchObject({ kind: 'run', start: 5, end: 9 });
    expect(first.state.players[1]!.melds[1]!.cards.map((card) => card.id)).toEqual([
      lowHit,
      82,
      84,
      86,
      88,
    ]);
    expect(first.state.players[0]!.hand.map((card) => card.id)).toEqual([wild, extra]);
    expect(first.events).toEqual([
      { type: 'hit', player: 0, owner: 1, meldIndex: 1, cardId: lowHit },
    ]);
    expect(sorted(allCardIds(first.state))).toEqual(sorted(deckIds('standard')));

    // A wild joins the low end when `end` says so: 4..9.
    const second = unwrap(
      applyAction(first.state, 0, {
        type: 'hit',
        cardId: wild,
        owner: 1,
        meldIndex: 1,
        end: 'low',
      }),
    );
    expect(second.state.players[1]!.melds[1]).toMatchObject({ kind: 'run', start: 4, end: 9 });
    expect(second.state.players[1]!.melds[1]!.cards).toHaveLength(6);
    expect(second.state.players[0]!.hand.map((card) => card.id)).toEqual([extra]);
    expect(second.events).toEqual([
      { type: 'hit', player: 0, owner: 1, meldIndex: 1, cardId: wild },
    ]);
    expect(sorted(allCardIds(second.state))).toEqual(sorted(deckIds('standard')));
  });

  it('refuses a hit before the player has laid down', () => {
    const state = newGame('standard', 'hit-before-laydown', 0);
    const player = state.current;
    const edited: GameState = { ...state, step: 'play', drawnCardId: null };
    const cardId = edited.players[player]!.hand[0]!.id;

    // The laid-down check comes first: the opponent has no melds either, but
    // the error is about the acting player, not about the meld.
    expect(
      applyAction(edited, player, { type: 'hit', cardId, owner: other(player), meldIndex: 0 }),
    ).toEqual({ ok: false, error: 'must-lay-down-first' });
  });

  it('refuses a hit in the draw step', () => {
    const state = newGame('standard', 'hit-wrong-step', 0);
    const player = state.current;
    const cardId = state.players[player]!.hand[0]!.id;
    expect(
      applyAction(state, player, { type: 'hit', cardId, owner: player, meldIndex: 0 }),
    ).toEqual({ ok: false, error: 'wrong-step' });
  });

  it('refuses a card that is not in hand', () => {
    const state = newGame('standard', 'hit-not-in-hand', 0);
    const firstSet = [12, 36, 60];
    const secondSet = [76, 4, 28];
    const edited = layDownSetup(state, 0, [...firstSet, ...secondSet, 80]);
    const laid = unwrap(
      applyAction(edited, 0, {
        type: 'layDown',
        groups: [{ cardIds: firstSet }, { cardIds: secondSet }],
      }),
    );
    const strangerId = laid.state.players[1]!.hand[0]!.id; // the opponent holds it

    expect(
      applyAction(laid.state, 0, { type: 'hit', cardId: strangerId, owner: 0, meldIndex: 0 }),
    ).toEqual({ ok: false, error: 'card-not-in-hand' });
  });

  it('refuses a meld index that does not exist', () => {
    const state = newGame('standard', 'hit-no-such-meld', 0);
    const firstSet = [12, 36, 60];
    const secondSet = [76, 4, 28];
    const edited = layDownSetup(state, 0, [...firstSet, ...secondSet, 80]);
    const laid = unwrap(
      applyAction(edited, 0, {
        type: 'layDown',
        groups: [{ cardIds: firstSet }, { cardIds: secondSet }],
      }),
    );
    const cardId = laid.state.players[0]!.hand[0]!.id;

    // The opponent has no melds at all.
    expect(applyAction(laid.state, 0, { type: 'hit', cardId, owner: 1, meldIndex: 0 })).toEqual({
      ok: false,
      error: 'no-such-meld',
    });
    // The player has two melds; index 9 is past the end.
    expect(applyAction(laid.state, 0, { type: 'hit', cardId, owner: 0, meldIndex: 9 })).toEqual({
      ok: false,
      error: 'no-such-meld',
    });
  });

  it('refuses a card that does not fit', () => {
    const state = newGame('standard', 'hit-does-not-fit', 0);
    const firstSet = [12, 36, 60]; // the set of 7
    const secondSet = [76, 4, 28];
    const bad = 38; // teal 8: fits neither set
    const extra = 86; // coral 8: stays in hand
    const edited = layDownSetup(state, 0, [...firstSet, ...secondSet, bad, extra]);
    const laid = unwrap(
      applyAction(edited, 0, {
        type: 'layDown',
        groups: [{ cardIds: firstSet }, { cardIds: secondSet }],
      }),
    );

    expect(
      applyAction(laid.state, 0, { type: 'hit', cardId: bad, owner: 0, meldIndex: 0 }),
    ).toEqual({ ok: false, error: 'card-does-not-fit' });
    // The state is untouched by a refused hit.
    expect(laid.state.players[0]!.hand.map((card) => card.id)).toEqual([bad, extra]);
    expect(sorted(allCardIds(laid.state))).toEqual(sorted(deckIds('standard')));
  });

  it('ends the hand when the hit is the last card', () => {
    const state = newGame('standard', 'hit-went-out', 0);
    const firstSet = [12, 36, 60];
    const secondSet = [76, 4, 28];
    const lastCard = 13; // amber 7: fits the set of 7 and is the only card left
    const edited = layDownSetup(state, 0, [...firstSet, ...secondSet, lastCard]);
    const laid = unwrap(
      applyAction(edited, 0, {
        type: 'layDown',
        groups: [{ cardIds: firstSet }, { cardIds: secondSet }],
      }),
    );
    expect(laid.state.players[0]!.hand.map((card) => card.id)).toEqual([lastCard]);

    const result = unwrap(
      applyAction(laid.state, 0, { type: 'hit', cardId: lastCard, owner: 0, meldIndex: 0 }),
    );

    // The hit emptied the hand: player 0 went out, the hand ended, the hands
    // scored and the next hand was dealt. Scoring saw the empty hand, so
    // player 0 scores 0: the hit card joined the meld before the hand ended.
    expect(result.state.handNumber).toBe(2);
    expect(result.state.handStarter).toBe(1);
    expect(result.state.step).toBe('draw');
    expect(result.state.wentOut).toBeNull();
    expect(result.state.players[0]!.penalty).toBe(0);
    expect(result.state.players[0]!.milestone).toBe(1); // laid down: advances
    expect(result.state.players[1]!.penalty).toBeGreaterThan(0);
    expect(result.events).toEqual([
      { type: 'hit', player: 0, owner: 0, meldIndex: 0, cardId: lastCard },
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

  it('plays a scripted standard hand until a player goes out', () => {
    // Player 0 holds two sets of 3 plus the four cards that hit later.
    // Player 1 holds a set of 11 and a coral run of 4 plus filler, and works
    // on milestone 2. Player 0 goes out on the third turn.
    let state = newGame('standard', 'scripted-hand', 0);
    state = giveHand(state, 0, [12, 36, 60, 76, 4, 28, 13, 5, 96, 80]);
    state = giveHand(state, 1, [20, 44, 68, 82, 84, 86, 88, 72, 73, 74]);
    state = blockFreeDraws({
      ...state,
      players: [
        { ...state.players[0]!, milestone: 0 },
        { ...state.players[1]!, milestone: 1 },
      ],
      step: 'draw',
      current: 0,
      drawnCardId: null,
    });
    expect(sorted(allCardIds(state))).toEqual(sorted(deckIds('standard')));

    const events: GameEvent[] = [];
    const firstSet = [12, 36, 60];
    const secondSet = [76, 4, 28];
    const setOf11 = [20, 44, 68];
    const run = [82, 84, 86, 88];

    // Turn 1, player 0: draw, lay down two sets of 3, discard the drawn card.
    const t1Draw = unwrap(applyAction(state, 0, { type: 'draw', source: 'pile' }));
    events.push(...t1Draw.events);
    const t1Lay = unwrap(
      applyAction(t1Draw.state, 0, {
        type: 'layDown',
        groups: [{ cardIds: firstSet }, { cardIds: secondSet }],
      }),
    );
    events.push(...t1Lay.events);
    const t1Discard = unwrap(
      applyAction(t1Lay.state, 0, { type: 'discard', cardId: t1Draw.state.drawnCardId! }),
    );
    events.push(...t1Discard.events);
    expect(t1Discard.state.current).toBe(1);
    expect(t1Discard.state.step).toBe('draw');

    // Turn 2, player 1: draw, lay down milestone 2, discard the drawn card.
    const t2Draw = unwrap(applyAction(t1Discard.state, 1, { type: 'draw', source: 'pile' }));
    events.push(...t2Draw.events);
    const t2Lay = unwrap(
      applyAction(t2Draw.state, 1, {
        type: 'layDown',
        groups: [{ cardIds: setOf11 }, { cardIds: run }],
      }),
    );
    events.push(...t2Lay.events);
    const t2Discard = unwrap(
      applyAction(t2Lay.state, 1, { type: 'discard', cardId: t2Draw.state.drawnCardId! }),
    );
    events.push(...t2Discard.events);
    expect(t2Discard.state.current).toBe(0);
    expect(t2Discard.state.step).toBe('draw');

    // Turn 3, player 0: draw, hit four cards, discard the drawn card: out.
    const t3Draw = unwrap(applyAction(t2Discard.state, 0, { type: 'draw', source: 'pile' }));
    events.push(...t3Draw.events);
    let current = t3Draw.state;
    for (const [cardId, owner, meldIndex] of [
      [13, 0, 0], // amber 7 onto the own set of 7
      [5, 0, 1], // amber 3 onto the own set of 3
      [96, 1, 0], // a wild onto the opponent's set of 11
      [80, 1, 1], // coral 5 onto the opponent's run at the low end
    ] as Array<[CardId, PlayerIndex, number]>) {
      const result = unwrap(applyAction(current, 0, { type: 'hit', cardId, owner, meldIndex }));
      events.push(...result.events);
      current = result.state;
    }
    // After the last hit, before the discard: the melds hold every hit card.
    expect(current.players[0]!.hand.map((card) => card.id)).toEqual([t3Draw.state.drawnCardId]);
    expect(current.players[0]!.melds[0]!.cards.map((card) => card.id)).toEqual([12, 36, 60, 13]);
    expect(current.players[0]!.melds[1]!.cards.map((card) => card.id)).toEqual([76, 4, 28, 5]);
    expect(current.players[1]!.hand.map((card) => card.id)).toEqual([72, 73, 74]);
    expect(current.players[1]!.melds[0]).toMatchObject({ kind: 'set', value: 11 });
    expect(current.players[1]!.melds[0]!.cards.map((card) => card.id)).toEqual([20, 44, 68, 96]);
    expect(current.players[1]!.melds[1]).toMatchObject({ kind: 'run', start: 5, end: 9 });
    expect(current.players[1]!.melds[1]!.cards.map((card) => card.id)).toEqual([
      80, 82, 84, 86, 88,
    ]);

    const end = unwrap(
      applyAction(current, 0, { type: 'discard', cardId: t3Draw.state.drawnCardId! }),
    );
    events.push(...end.events);

    // The discard emptied the hand: player 0 went out. The hand ended:
    // player 0 scores 0 and advances, player 1 scores the three coral cards
    // (5 + 5 + 5 = 15) and advances too, and the next hand is dealt with
    // player 1 starting.
    expect(end.state.handNumber).toBe(2);
    expect(end.state.handStarter).toBe(1);
    expect(end.state.step).toBe('draw');
    expect(end.state.wentOut).toBeNull();
    expect(end.state.players[0]!.penalty).toBe(0);
    expect(end.state.players[0]!.milestone).toBe(1);
    expect(end.state.players[1]!.penalty).toBe(15);
    expect(end.state.players[1]!.milestone).toBe(2);
    expect(events).toEqual([
      { type: 'drew', player: 0, source: 'pile', cardId: t1Draw.state.drawnCardId },
      { type: 'laidDown', player: 0, milestone: 0 },
      { type: 'discarded', player: 0, cardId: t1Draw.state.drawnCardId },
      { type: 'drew', player: 1, source: 'pile', cardId: t2Draw.state.drawnCardId },
      { type: 'laidDown', player: 1, milestone: 1 },
      { type: 'discarded', player: 1, cardId: t2Draw.state.drawnCardId },
      { type: 'drew', player: 0, source: 'pile', cardId: t3Draw.state.drawnCardId },
      { type: 'hit', player: 0, owner: 0, meldIndex: 0, cardId: 13 },
      { type: 'hit', player: 0, owner: 0, meldIndex: 1, cardId: 5 },
      { type: 'hit', player: 0, owner: 1, meldIndex: 0, cardId: 96 },
      { type: 'hit', player: 0, owner: 1, meldIndex: 1, cardId: 80 },
      { type: 'discarded', player: 0, cardId: t3Draw.state.drawnCardId },
      { type: 'wentOut', player: 0 },
      {
        type: 'handEnded',
        handNumber: 1,
        wentOut: 0,
        penalties: [0, 15],
        advanced: [true, true],
      },
      { type: 'handStarted', handNumber: 2, starter: 1 },
    ]);
    expect(sorted(allCardIds(end.state))).toEqual(sorted(deckIds('standard')));
  });
});

// Taking back and changing the lay down of this turn.

import { describe, expect, it } from 'vitest';

import { type Action, type GameEvent, applyAction } from './actions.js';
import { chooseAction, recall } from './bot/index.js';
import { type CardId, createDeck, faceOf } from './cards.js';
import { type LaidMeld, type MeldRequirement, formMeld } from './melds.js';
import { type ProfileId, PROFILES } from './profiles.js';
import { type GameState, type PlayerIndex, allCardIds, newGame } from './state.js';
import { deckIds, giveHand, layDownSetup, sorted, unwrap } from './test-helpers.js';
import { applyTimeoutForfeit } from './timeout.js';
import { viewFor } from './view.js';

// Classic ids: colorIndex * 24 + (value - 1) * 2 + copy.
const SEVENS = [12, 36, 60];
const THREES = [4, 28, 76];
const SEVEN = 84; // a fourth 7
const NINES = [16, 40, 64]; // the opponent's set
const NINE = 88;
const PAIRS = [48, 49, 50, 51, 52, 53]; // violet 1 1 2 2 3 3
const FOURS = [54, 55]; // violet 4 4
const KEPT = [80, 82];

const groups = (...cards: CardId[][]) => cards.map((cardIds) => ({ cardIds }));
const laid = groups(SEVENS, THREES);

/** Takes `ids` out of the game into a meld of `player`, who has laid down. */
function withMeld(
  state: GameState,
  player: PlayerIndex,
  requirement: MeldRequirement,
  ids: CardId[],
): GameState {
  const held = giveHand(state, player, ids);
  const meld: LaidMeld = unwrap(formMeld(requirement, held.players[player]!.hand, 'color'));
  const players: GameState['players'] = [...held.players];
  players[player] = { ...players[player]!, hand: [], melds: [meld], laidDown: true };
  return { ...held, players };
}

/** Seat 0 in the play step holding `hand`; seat 1 has 9s and a run of pairs. */
function setup(hand: CardId[] = [...SEVENS, ...THREES, SEVEN, NINE, ...FOURS, ...KEPT]) {
  let state = newGame('standard', 'take-back', 0);
  state = withMeld(state, 1, { kind: 'set', size: 3 }, NINES);
  const pairs = withMeld(state, 1, { kind: 'pairRun', size: 6 }, PAIRS);
  const theirs = {
    ...pairs.players[1]!,
    hand: pairs.drawPile.slice(0, 5),
    melds: [...state.players[1]!.melds, ...pairs.players[1]!.melds],
  };
  const used = new Set([...PAIRS, ...theirs.hand.map((card) => card.id)]);
  state = {
    ...pairs,
    players: [pairs.players[0]!, theirs],
    drawPile: pairs.drawPile.filter((card) => !used.has(card.id)),
  };
  const ready = layDownSetup(state, 0, hand);
  expect(sorted(allCardIds(ready))).toEqual(sorted(deckIds('standard')));
  return ready;
}

const act = (state: GameState, action: Action, player: PlayerIndex = 0) =>
  unwrap(applyAction(state, player, action));

const after = (state: GameState, ...actions: Action[]): GameState =>
  actions.reduce((current, action) => act(current, action).state, state);

const layDown: Action = { type: 'layDown', groups: laid };
const hitOwn: Action = { type: 'hit', cardId: SEVEN, owner: 0, meldIndex: 0 };
const hitTheirs: Action = { type: 'hit', cardId: NINE, owner: 1, meldIndex: 0 };
const hitPairs: Action = {
  type: 'hit',
  cardId: FOURS[0]!,
  secondCardId: FOURS[1]!,
  owner: 1,
  meldIndex: 1,
};

/** The table without what the lay down kept. */
const table = (state: GameState) => ({
  players: state.players.map(({ hand, melds, laidDown }) => ({ hand, melds, laidDown })),
  step: state.step,
});

describe('takeBack', () => {
  it.each([
    ['alone', []],
    ['with a card added to your own group', [hitOwn]],
    ['with cards added to both players', [hitOwn, hitTheirs]],
    ['with a pair added', [hitPairs]],
  ])('puts the table back after a lay down %s', (_, hits) => {
    const before = setup();

    const result = act(after(before, layDown, ...hits), { type: 'takeBack' });

    expect(table(result.state)).toEqual(table(before));
    expect(result.state.beforeLayDown).toBeUndefined();
    expect(result.events).toEqual([{ type: 'tookBack', player: 0 }]);
    expect(sorted(allCardIds(result.state))).toEqual(sorted(deckIds('standard')));
  });

  it('has nothing to take back before a lay down, or in a game stored before this', () => {
    const before = setup();
    const old = after(before, layDown);
    delete old.beforeLayDown;

    for (const state of [before, old]) {
      expect(applyAction(state, 0, { type: 'takeBack' })).toEqual({
        ok: false,
        error: 'nothing-to-take-back',
      });
      expect(viewFor(state, 0).takeBack).toBeUndefined();
    }
  });

  it('is over after the discard, also when a Block gives another turn', () => {
    const before = setup();
    const block = createDeck(PROFILES.standard.deck).find((card) => card.front.kind === 'block')!;
    for (const cardId of [KEPT[0]!, block.id]) {
      const hand = [...SEVENS, ...THREES, cardId, KEPT[1]!];
      const state = after(layDownSetup(before, 0, hand), layDown, { type: 'discard', cardId });

      expect(state.beforeLayDown).toBeUndefined();
      expect(applyAction(state, state.current, { type: 'takeBack' })).toEqual({
        ok: false,
        error: 'nothing-to-take-back',
      });
    }
  });

  it('is refused to the opponent and after the end of the game', () => {
    const state = after(setup(), layDown);

    expect(applyAction(state, 1, { type: 'takeBack' })).toEqual({
      ok: false,
      error: 'not-your-turn',
    });
    const over = unwrap(applyTimeoutForfeit(state)).state;
    expect(applyAction(over, 0, { type: 'takeBack' })).toEqual({ ok: false, error: 'game-over' });
    expect(viewFor(over, 0).takeBack).toBeUndefined();
  });

  it('ends with a hand that went out', () => {
    const state = setup([...SEVENS, ...THREES]);

    const result = act(state, layDown);

    expect(result.state.handNumber).toBe(2);
    expect(result.state.beforeLayDown).toBeUndefined();
  });
});

describe('changeLayDown', () => {
  it.each([
    ['other groups', groups(THREES, SEVENS)],
    ['more cards', groups([...SEVENS, SEVEN], THREES)],
  ])('lays %s down in one step', (_, next) => {
    const before = setup();

    const result = act(after(before, layDown, hitTheirs), {
      type: 'changeLayDown',
      groups: next,
    });

    expect(result.state).toEqual(after(before, { type: 'layDown', groups: next }));
    expect(result.events).toEqual<GameEvent[]>([
      { type: 'tookBack', player: 0 },
      { type: 'laidDown', player: 0, milestone: 0 },
    ]);
  });

  it('lays fewer cards down', () => {
    const before = setup();
    const more = after(before, { type: 'layDown', groups: groups([...SEVENS, SEVEN], THREES) });

    const state = after(more, { type: 'changeLayDown', groups: laid });

    expect(state).toEqual(after(before, layDown));
  });

  it('changes nothing for invalid groups, with the error of layDown', () => {
    const state = after(setup(), layDown, hitOwn);

    expect(applyAction(state, 0, { type: 'changeLayDown', groups: groups(SEVENS) })).toEqual({
      ok: false,
      error: 'wrong-group-count',
    });
    expect(
      applyAction(state, 0, { type: 'changeLayDown', groups: groups(SEVENS, [4, 28, NINE]) }),
    ).toEqual({ ok: false, error: 'mixed-values' });
    expect(state.players[0]!.laidDown).toBe(true);
  });

  it('may go out', () => {
    const state = after(setup([...SEVENS, ...THREES, SEVEN]), layDown);

    const result = act(state, {
      type: 'changeLayDown',
      groups: groups([...SEVENS, SEVEN], THREES),
    });

    expect(result.events.map(({ type }) => type)).toEqual([
      'tookBack',
      'laidDown',
      'wentOut',
      'handEnded',
      'handStarted',
    ]);
    expect(result.state.beforeLayDown).toBeUndefined();
    expect(sorted(allCardIds(result.state))).toEqual(sorted(deckIds('standard')));
  });
});

describe('the view of a lay down that can change', () => {
  it('names your own groups and added cards, and tells the opponent nothing', () => {
    const state = after(setup(), layDown, hitTheirs, hitOwn);

    expect(viewFor(state, 0).takeBack).toEqual({
      groups: [SEVENS, THREES],
      added: [SEVEN, NINE],
    });
    expect(viewFor(state, 1).takeBack).toBeUndefined();
    for (const seat of [0, 1] as const) {
      expect(viewFor(state, seat)).not.toHaveProperty('beforeLayDown');
    }
  });
});

describe('Flip', () => {
  it.each(['color', 'wild'] as const)('takes a lay down back on the %s side', (side) => {
    const game = newGame('flip', 'take-back-flip', 0);
    const deck = createDeck(PROFILES.flip.deck);
    const used = new Set<CardId>();
    const pick = (value: number, color: 'amber' | 'teal'): CardId => {
      const card = deck.find((candidate) => {
        const face = faceOf(candidate, side);
        return (
          !used.has(candidate.id) &&
          face.kind === 'number' &&
          face.value === value &&
          (face.color === null || face.color === color)
        );
      })!;
      used.add(card.id);
      return card.id;
    };
    const runs = [
      [pick(1, 'amber'), pick(2, 'amber')],
      [pick(5, 'teal'), pick(6, 'teal')],
    ];
    const hand = [...runs.flat(), pick(9, 'teal')];
    const before = { ...layDownSetup(game, 0, hand), side };

    const state = after(before, { type: 'layDown', groups: groups(...runs) }, { type: 'takeBack' });

    expect(table(state)).toEqual(table(before));
    expect(sorted(allCardIds(state))).toEqual(sorted(deckIds('flip')));
  });
});

describe('games with take backs', () => {
  it.each(['standard', 'express', 'flip'] as ProfileId[])(
    'keep every card (%s)',
    (profileId) => {
      let state = newGame(profileId, `take-back-${profileId}`, 0);
      let taken = 0;
      let changed = false;
      for (let step = 0; step < 20_000 && state.status === 'playing'; step++) {
        const player = state.current;
        const view = viewFor(state, player);
        // Once a turn: change to the same groups, or take back and go on.
        if (state.beforeLayDown && !changed) {
          const { groups: same } = state.beforeLayDown;
          const action: Action =
            taken % 2 === 0
              ? { type: 'takeBack' }
              : { type: 'changeLayDown', groups: groups(...same) };
          state = act(state, action, player).state;
          taken += 1;
          changed = true;
        } else {
          const action = chooseAction(view, 'normal', recall(view, profileId, []));
          state = act(state, action, player).state;
          if (action.type === 'discard') {
            changed = false;
          }
        }
        expect(sorted(allCardIds(state))).toEqual(sorted(deckIds(profileId)));
      }
      expect(state.status).toBe('finished');
      expect(taken).toBeGreaterThan(1);
    },
    30_000,
  );
});

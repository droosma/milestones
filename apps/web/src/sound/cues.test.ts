import { createDeck } from '@milestones/engine';
import { describe, expect, it } from 'vitest';

import {
  createFakeGameClient,
  type GameResult,
  type HandSummary,
  type TableView,
} from '../data/game';
import { cuesBetween, resultCues } from './cues';
import { lengthOf, type SoundName, SOUNDS } from './sounds';

const scene = createFakeGameClient('standard-hand3').view();
/** The table of the scene before anyone laid down. */
const base: TableView = {
  ...scene,
  you: { ...scene.you, laidDown: false, melds: [] },
  opponents: [{ ...scene.opponents[0]!, laidDown: false }],
};
const hand = base.you.hand;
const card = hand[0]!;
const meld = scene.opponents[0]!.melds[0]!;
const summary = { handNumber: base.handNumber, wentOut: 0 } as HandSummary;

const view = (patch: Partial<TableView> = {}): TableView => ({ ...base, step: 'done', ...patch });
const you = (patch: Partial<TableView['you']>) => ({ ...base.you, ...patch });
const them = (patch: Partial<TableView['opponents'][number]>) => ({
  ...base.opponents[0]!,
  ...patch,
});
const names = (was: TableView, now: TableView) =>
  cuesBetween(was, now).map(({ name, level }) => (level === 1 ? name : `soft ${name}`));

describe('the sound of each change', () => {
  const cases: [string, Partial<TableView>, string[]][] = [
    ['your draw', { you: you({ hand: [...hand, card] }) }, ['draw']],
    [
      'the draw of the opponent',
      { opponents: [them({ handCount: base.opponents[0]!.handCount + 1 })] },
      ['soft draw'],
    ],
    [
      'your discard',
      { you: you({ hand: hand.slice(1) }), discardCount: base.discardCount + 1 },
      ['discard'],
    ],
    [
      'the discard of the opponent',
      {
        opponents: [them({ handCount: base.opponents[0]!.handCount - 1 })],
        discardCount: base.discardCount + 1,
      },
      ['soft discard'],
    ],
    [
      'your milestone, one sound for all its cards',
      { you: you({ hand: hand.slice(6), laidDown: true, melds: [meld, meld] }) },
      ['milestone'],
    ],
    [
      'the milestone of the opponent',
      {
        opponents: [
          them({ laidDown: true, handCount: 3, melds: [...base.opponents[0]!.melds, meld] }),
        ],
      },
      ['soft milestone'],
    ],
    ['your card on a meld', { you: you({ hand: hand.slice(1), melds: [meld] }) }, ['add']],
    [
      'a card of the opponent on a meld',
      {
        opponents: [
          them({
            handCount: base.opponents[0]!.handCount - 1,
            melds: [...base.opponents[0]!.melds, meld],
          }),
        ],
      },
      ['soft add'],
    ],
    ['your block', { block: { at: 1, count: 1 } }, ['block']],
    ['your turn', { step: 'draw' }, ['your-turn']],
    ['the end of a hand', { handNumber: base.handNumber + 1, handSummary: summary }, ['hand-end']],
    ['a new hand', { handNumber: base.handNumber + 1 }, ['deal']],
    ['nothing new', {}, []],
  ];

  it.each(cases)('%s', (_, patch, expected) => {
    expect(names(view(), view(patch))).toEqual(expected);
  });

  it('deals when the sheet of the last hand closes', () => {
    expect(names(view({ handSummary: summary }), view())).toEqual(['deal']);
  });

  it.each([
    ['the block of the opponent', 0],
    ['the block of one opponent against another', 2],
  ] as const)('plays %s softer', (_, at) => {
    expect(names(view({ turn: 1 }), view({ turn: 1, block: { at, count: 1 } }))).toEqual([
      'soft block',
    ]);
  });

  it('leaves out the discard sound for a block', () => {
    const block = createDeck('classic').find((c) => c.front.kind === 'block')!;
    expect(names(view(), view({ discardTop: block, discardCount: base.discardCount + 1 }))).toEqual(
      [],
    );
  });

  const empty = view({
    you: you({ hand: [] }),
    opponents: [them({ handCount: 0 })],
    discardCount: 0,
  });
  const firstDeal = view({
    handNumber: 1,
    step: 'draw',
    discardCount: 1,
    opponents: [them({ handCount: hand.length })],
  });

  it('deals the first hand, and nothing for a game in play after a reload', () => {
    expect(names(empty, firstDeal)).toEqual(['deal']);
    expect(names(empty, view({ step: 'draw' }))).toEqual([]);
  });

  it('is silent for the state of a reconnect', () => {
    expect(names(view({ joins: 1 }), view({ joins: 2, step: 'draw', discardCount: 40 }))).toEqual(
      [],
    );
  });
});

describe('the sound of the result', () => {
  const won = { winner: 0 } as GameResult;

  it('tells a win from a loss', () => {
    expect(resultCues(null, won)).toEqual([{ name: 'win', level: 1 }]);
    expect(resultCues(null, { ...won, winner: 1 })).toEqual([{ name: 'lose', level: 1 }]);
  });

  it('is silent for an old result', () => {
    expect(resultCues(won, won)).toEqual([]);
    expect(resultCues(null, { ...won, replay: true })).toEqual([]);
    expect(resultCues(null, { ...won, resumed: true })).toEqual([]);
  });
});

it('keeps every sound short and soft', () => {
  for (const name of Object.keys(SOUNDS) as SoundName[]) {
    expect(lengthOf(name)).toBeLessThan(1);
    for (const voice of SOUNDS[name]) expect(voice.peak).toBeLessThanOrEqual(0.15);
  }
});

describe('the sounds of a group', () => {
  const table = createFakeGameClient('group-3').view();
  const [mira, ben] = table.opponents;

  it('hears the draw of any of the others', () => {
    const drew = { ...table, opponents: [mira!, { ...ben!, handCount: ben!.handCount + 1 }] };
    expect(names(table, drew)).toEqual(['soft draw']);
  });

  it.each([
    [0, 'block'],
    [1, 'soft block'],
  ] as const)('plays the block of seat %i as %s', (turn, sound) => {
    const was = { ...table, turn };
    expect(names(was, { ...was, block: { at: 2, count: 1 } })).toEqual([sound]);
  });
});

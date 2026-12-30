import { type Color, COLORS, type StepupCard } from '@milestones/engine';

import { OPPONENT_COLOR } from './gameConnection';
import type { StepupClient, StepupTableView } from './stepupGame';

const NAMES = ['Mira', 'Ben', 'Noor', 'Sam', 'Ada'];

let nextId = 0;
const card = (value: number, color: Color = COLORS[value % 4]!): StepupCard => ({
  id: nextId++,
  kind: 'number',
  color,
  value,
});
const wild = (): StepupCard => ({ id: nextId++, kind: 'wild' });

const players = (count: number): StepupTableView['opponents'] =>
  NAMES.slice(0, count).map((name, index) => ({
    name,
    avatarColor: OPPONENT_COLOR,
    serverSeat: index + 1,
    pileTop: card(12 - index),
    pileCount: 14 - index,
    discards: [[card(8), card(7)], [card(12)], index % 2 === 0 ? [wild()] : [], [card(2)]],
  }));

function scene(others: number, patch: Partial<StepupTableView> = {}): StepupTableView {
  const fitting = card(4, 'teal');
  const joker = wild();
  return {
    mode: 'stepup',
    connection: { you: 'connected', opponents: players(others).map(() => 'connected') },
    step: 'play',
    turn: 0,
    secondsLeft: 42,
    secondsTotal: 60,
    deadline: null,
    paused: false,
    you: {
      name: 'You',
      pileTop: card(7, 'coral'),
      pileCount: 12,
      discards: [
        [card(11), card(10), card(9), wild(), card(6), card(5), card(4)],
        [card(12), card(11)],
        [],
        [card(2)],
      ],
    },
    opponents: players(others),
    hand: [fitting, card(9, 'violet'), joker, card(1, 'amber'), card(12, 'teal')],
    fits: [
      { from: { kind: 'hand', cardId: fitting.id }, onto: 0 },
      ...[0, 1, 2, 3].map((onto) => ({
        from: { kind: 'hand' as const, cardId: joker.id },
        onto,
      })),
      { from: { kind: 'own' }, onto: 1 },
    ],
    building: [
      { number: 3, top: card(3) },
      { number: 6, top: wild() },
      { number: 0, top: null },
      { number: 10, top: card(10) },
    ],
    drawCount: 74,
    selected: null,
    ending: false,
    held: null,
    winner: null,
    lastEvent: 'Mira played 6 cards, 9 left',
    joins: 1,
    ...patch,
  };
}

function held(others: number): StepupTableView {
  const view = scene(others);
  return { ...view, selected: view.hand[2]!.id };
}

function waiting(others: number): StepupTableView {
  return {
    ...scene(others),
    step: 'done',
    turn: 1,
    fits: [],
    lastEvent: 'Mira played 2 cards, 12 left',
  };
}

export const STEPUP_SCENES: Record<string, () => StepupTableView> = {
  turn: () => scene(1),
  held: () => held(1),
  waiting: () => waiting(1),
  six: () => scene(5),
  sixheld: () => held(5),
  sixwaiting: () => waiting(5),
};

export function createFakeStepupClient(id: string): StepupClient {
  const factory = STEPUP_SCENES[id];
  if (factory === undefined) {
    throw new Error('unknown scene');
  }
  const view = factory();
  const nothing = (): void => {};
  return {
    view: () => view,
    subscribe: () => nothing,
    result: () => null,
    rematch: nothing,
    resign: nothing,
    claimTimeout: nothing,
    tap: nothing,
    pick: nothing,
    drop: nothing,
    build: nothing,
    discard: nothing,
    toggleEnd: nothing,
  };
}

import type { DozenViewSlot } from '@milestones/engine';

import type { DozenClient, DozenTableView } from './dozenGame';
import { OPPONENT_COLOR } from './gameConnection';

const NAMES = ['Mira', 'Ben', 'Noor', 'Sam', 'Ada'];

const card = (value: number): DozenViewSlot => ({ id: value + 2, value });

const grid = (shift: number): DozenViewSlot[] =>
  [5, 'down', -2, 'down', 'down', 12, 'down', 3, 'down', 'down', -1, 'down'].map(
    (_, place, all) => {
      const value = all[(place + shift) % all.length]!;
      return typeof value === 'number' ? card(value) : 'down';
    },
  );

const players = (count: number): DozenTableView['opponents'] =>
  NAMES.slice(0, count).map((name, index) => ({
    name,
    avatarColor: OPPONENT_COLOR,
    grid: index === 1 ? grid(3).map((slot, place) => (place % 4 === 0 ? null : slot)) : grid(index),
    points: 17 * index,
    serverSeat: index + 1,
  }));

function scene(others: number, patch: Partial<DozenTableView> = {}): DozenTableView {
  return {
    mode: 'dozen',
    connection: { you: 'connected', opponents: players(others).map(() => 'connected') },
    handNumber: 2,
    step: 'play',
    turn: 0,
    secondsLeft: 42,
    secondsTotal: 60,
    deadline: null,
    paused: false,
    you: { name: 'You', grid: grid(0), points: 31 },
    opponents: players(others),
    discardTop: { id: 100, value: 4 },
    drawCount: 88,
    held: null,
    discarding: false,
    closer: null,
    lastTurns: [],
    winner: null,
    lastEvent: 'Mira put a 2 from the draw pile for a 9',
    joins: 1,
    handSummary: null,
    ...patch,
  };
}

const HELD: Partial<DozenTableView> = { held: { from: 'draw', card: { id: 101, value: 7 } } };

const WAITING: Partial<DozenTableView> = {
  step: 'done',
  turn: 1,
  closer: 0,
  lastTurns: [1],
  lastEvent: 'Mira drew a card',
};

const SIX_WAITING: Partial<DozenTableView> = {
  step: 'done',
  turn: 2,
  closer: 1,
  lastTurns: [2, 3, 4, 5, 0],
  lastEvent: 'Ben drew a card',
};

const SIX_RECAP: Partial<DozenTableView> = {
  closer: 1,
  lastTurns: [0],
  lastEvent: 'Ada drew a card',
  recap: NAMES.map((name) => `${name} put a 2 from the draw pile for a 9.`).join('\n'),
};

const LONG_NAMES = [
  'Maximiliaan van der Berg',
  'Annemarie Vanderstraeten',
  'Christoffel Oosterhuis',
  'Wilhelmina de Groot',
  'Bartholomeus Janssen',
];

function handEnd(others: number): DozenTableView {
  const rows = [grid(0), ...players(others).map((player) => player.grid)].map((each, seat) => {
    const open = each.map((slot, place) =>
      slot === 'down' ? card(((seat + place) % 3) - 2) : slot,
    );
    const sum = open.reduce((total, slot) => total + (slot && slot !== 'down' ? slot.value : 0), 0);
    const points = seat === 1 ? sum * 2 : sum;
    return { grid: open, points, total: points + 31, turned: each.map((slot) => slot === 'down') };
  });
  return scene(others, {
    closer: 1,
    handSummary: { handNumber: 1, closer: 1, doubled: true, starter: 1, rows },
  });
}

function crowded(): DozenTableView {
  const opponents = players(5).map((player, index) => ({ ...player, name: LONG_NAMES[index]! }));
  return scene(5, {
    ...SIX_WAITING,
    opponents,
    connection: {
      you: 'connected',
      opponents: opponents.map((_, index) => (index === 1 ? 'reconnecting' : 'connected')),
    },
    deadline: 0,
    lastEvent: `${LONG_NAMES[0]!} put a 2 from the draw pile for a 9 and cleared a column of 2`,
  });
}

export const DOZEN_SCENES: Record<string, () => DozenTableView> = {
  turn: () => scene(1),
  held: () => scene(1, HELD),
  waiting: () => scene(1, WAITING),
  six: () => scene(5),
  sixheld: () => scene(5, HELD),
  sixwaiting: () => scene(5, SIX_WAITING),
  sixrecap: () => scene(5, SIX_RECAP),
  sixclosed: () => scene(5, { ...HELD, closer: 1, lastTurns: [0] }),
  sixcrowded: crowded,
  end: () => handEnd(1),
  sixend: () => handEnd(5),
};

export function createFakeDozenClient(id: string): DozenClient {
  const factory = DOZEN_SCENES[id];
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
    draw: nothing,
    hold: nothing,
    putBack: nothing,
    discardDrawn: nothing,
    choose: nothing,
    closeHandSummary: nothing,
  };
}

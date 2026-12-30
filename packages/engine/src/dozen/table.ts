import { nextInt, seedRng, shuffle } from '../rng.js';
import { MIN_PLAYERS, type PlayerIndex, nextActive } from '../state.js';
import { createDozenDeck } from './cards.js';
import {
  DOZEN_COLUMNS,
  DOZEN_MAX_PLAYERS,
  DOZEN_ROWS,
  DOZEN_SLOTS,
  DOZEN_TARGET_POINTS,
  type DozenEvent,
  type DozenGameOptions,
  type DozenSlot,
  type DozenState,
  dozenActiveSeats,
} from './state.js';

export function copyDozen(state: DozenState): DozenState {
  return {
    ...state,
    players: state.players.map((player) => ({ ...player, grid: [...player.grid] })),
    drawPile: [...state.drawPile],
    discardPile: [...state.discardPile],
    lastTurns: [...state.lastTurns],
  };
}

export function clearColumn(
  table: DozenState,
  player: PlayerIndex,
  column: number,
  events: DozenEvent[],
): void {
  const { grid } = table.players[player]!;
  const slots = Array.from({ length: DOZEN_ROWS }, (_, row) => row * DOZEN_COLUMNS + column);
  const open = slots.flatMap((slot) => (grid[slot]?.up ? [grid[slot].card] : []));
  if (open.length < DOZEN_ROWS || open.some((card) => card.value !== open[0]!.value)) {
    return;
  }
  for (const slot of slots) {
    grid[slot] = null;
  }
  table.discardPile.splice(-1, 0, ...open);
  events.push({ type: 'columnCleared', player, column, cards: open });
}

export function endTurn(table: DozenState, events: DozenEvent[]): void {
  const player = table.current;
  const active = dozenActiveSeats(table);
  table.step = 'choose';
  table.drawn = null;
  if (table.closer !== null) {
    table.lastTurns = table.lastTurns.filter((seat) => seat !== player);
  } else if (active.includes(player) && table.players[player]!.grid.every(isOpen)) {
    table.closer = player;
    table.lastTurns = [
      ...active.filter((seat) => seat > player),
      ...active.filter((seat) => seat < player),
    ];
    events.push({ type: 'closed', player });
  }
  events.push({ type: 'turnEnded', player });
  if (table.closer === null) {
    table.current = nextActive(player, active);
  } else if (table.lastTurns.length > 0) {
    table.current = table.lastTurns[0]!;
  } else {
    endHand(table, table.closer, events);
  }
}

function isOpen(slot: DozenSlot): boolean {
  return slot === null || slot.up;
}

function endHand(table: DozenState, closer: PlayerIndex, events: DozenEvent[]): void {
  const active = dozenActiveSeats(table);
  for (const seat of active) {
    const player = table.players[seat]!;
    player.grid = player.grid.map((slot) => slot && { card: slot.card, up: true });
    for (let column = 0; column < DOZEN_COLUMNS; column++) {
      clearColumn(table, seat, column, events);
    }
  }
  const scored = table.players.map((player) =>
    player.grid.reduce((sum, slot) => sum + (slot?.card.value ?? 0), 0),
  );
  const own = scored[closer]!;
  const doubled =
    active.includes(closer) &&
    own > 0 &&
    active.some((seat) => seat !== closer && scored[seat]! <= own);
  if (doubled) {
    scored[closer] = own * 2;
  }
  table.players.forEach((player, seat) => {
    player.points += scored[seat]!;
  });
  events.push({
    type: 'handEnded',
    handNumber: table.handNumber,
    wentOut: closer,
    grids: table.players.map((player) => player.grid.map((slot) => slot?.card ?? null)),
    points: scored,
    doubled,
  });

  const fewest = Math.min(...active.map((seat) => table.players[seat]!.points));
  const leaders = active.filter((seat) => table.players[seat]!.points === fewest);
  const over = table.race || table.players.some((player) => player.points >= DOZEN_TARGET_POINTS);
  if (over && leaders.length === 1) {
    finish(table, leaders[0]!, 'completed', events);
    return;
  }
  const starter = active.includes(closer) ? closer : nextActive(closer, active);
  table.handNumber += 1;
  events.push({ type: 'handStarted', handNumber: table.handNumber, starter });
  deal(table);
  table.current = starter;
  table.handStarter = starter;
}

export function finish(
  table: DozenState,
  winner: PlayerIndex,
  endReason: NonNullable<DozenState['endReason']>,
  events: DozenEvent[],
): void {
  table.status = 'finished';
  table.winner = winner;
  table.endReason = endReason;
  events.push({ type: 'gameEnded', winner });
}

function deal(table: DozenState): void {
  [table.drawPile, table.rng] = shuffle(createDozenDeck(), table.rng);
  const active = dozenActiveSeats(table);
  table.players.forEach((player, seat) => {
    if (!active.includes(seat as PlayerIndex)) {
      player.grid = Array<DozenSlot>(DOZEN_SLOTS).fill(null);
      return;
    }
    const grid = table.drawPile.splice(-DOZEN_SLOTS).map((card) => ({ card, up: false }));
    const slots = [...grid.keys()];
    const first = pick(table, slots);
    const second = pick(
      table,
      slots.filter((slot) => slot % DOZEN_COLUMNS !== first % DOZEN_COLUMNS),
    );
    grid[first]!.up = true;
    grid[second]!.up = true;
    player.grid = grid;
  });
  table.discardPile = [table.drawPile.pop()!];
  table.step = 'choose';
  table.drawn = null;
  table.closer = null;
  table.lastTurns = [];
}

function pick<T>(table: DozenState, items: readonly T[]): T {
  const [index, rng] = nextInt(table.rng, items.length);
  table.rng = rng;
  return items[index]!;
}

export function newDozenGame(
  seed: string,
  { race = false, players = MIN_PLAYERS }: DozenGameOptions = {},
): DozenState {
  if (!Number.isInteger(players) || players < MIN_PLAYERS || players > DOZEN_MAX_PLAYERS) {
    throw new Error(
      `a dozen game has ${MIN_PLAYERS} to ${DOZEN_MAX_PLAYERS} players, not ${players}`,
    );
  }
  const table: DozenState = {
    rng: seedRng(seed),
    players: Array.from({ length: players }, () => ({ grid: [], points: 0 })),
    drawPile: [],
    discardPile: [],
    current: 0,
    step: 'choose',
    drawn: null,
    closer: null,
    lastTurns: [],
    handNumber: 1,
    handStarter: 0,
    status: 'playing',
    winner: null,
    endReason: null,
    ...(race && { race }),
  };
  deal(table);
  const sums = table.players.map((player) =>
    player.grid.reduce((sum, slot) => sum + (slot?.up ? slot.card.value : 0), 0),
  );
  const highest = Math.max(...sums);
  const starter = pick(
    table,
    dozenActiveSeats(table).filter((seat) => sums[seat] === highest),
  );
  table.current = starter;
  table.handStarter = starter;
  return table;
}

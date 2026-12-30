import { type DozenView, type DozenViewSlot } from '../view.js';
import {
  completes,
  faceDown,
  filled,
  mates,
  nextSeat,
  randomLooking,
  total,
  unseenAverage,
  upValue,
} from './seen.js';

const TAKE_GAIN = 4;
const OPENING_COST = 3;
const PAIR_SHARE = 0.5;
const NEEDED_COST = 8;
const WORST_STALL = 12;

export function hardSwap(view: DozenView): number | null {
  const card = view.drawn ?? view.discardTop;
  const { grid } = view.players[view.you]!;
  const average = unseenAverage(view);
  const options = filled(grid)
    .filter((slot) => mayEnd(view, after(grid, slot, card), average))
    .map((slot) => ({ slot, cost: swapCost(view, slot, card.value, average) }))
    .sort((a, b) => a.cost - b.cost);
  const best = options[0];
  if (view.step === 'choose') {
    return best !== undefined && best.cost <= -TAKE_GAIN ? best.slot : null;
  }
  const flips = flipChoices(view, average);
  if (flips.length > 0) {
    const flipCost = nextPlays(view) && needs(view, card.value) ? NEEDED_COST : 0;
    return best !== undefined && best.cost < flipCost ? best.slot : null;
  }
  return best !== undefined && best.cost <= WORST_STALL ? best.slot : null;
}

export function hardFlip(view: DozenView): number {
  const { grid } = view.players[view.you]!;
  const choices = flipChoices(view, unseenAverage(view));
  const down = choices.length > 0 ? choices : faceDown(grid);
  const promise = (slot: number): number => {
    const [a, b] = mates(slot).map((other) => upValue(grid[other]));
    return a !== null && a === b ? a! : 0;
  };
  const best = Math.max(...down.map(promise));
  return randomLooking(
    view,
    down.filter((slot) => promise(slot) === best),
  );
}

function flipChoices(view: DozenView, average: number): number[] {
  const { grid } = view.players[view.you]!;
  return faceDown(grid).filter((slot) =>
    mayEnd(view, after(grid, slot, { id: -1, value: average }), average),
  );
}

function after(
  grid: readonly DozenViewSlot[],
  slot: number,
  card: { id: number; value: number },
): DozenViewSlot[] {
  const next = [...grid];
  next[slot] = card;
  if (completes(next, slot, card.value)) {
    for (const gone of [slot, ...mates(slot)]) {
      next[gone] = null;
    }
  }
  return next;
}

function mayEnd(view: DozenView, grid: DozenViewSlot[], average: number): boolean {
  if (view.closer !== null || faceDown(grid).length > 0) {
    return true;
  }
  const own = total(grid, average);
  return view.players.every(
    (player, seat) => seat === view.you || player.out || own < total(player.grid, average),
  );
}

function swapCost(view: DozenView, slot: number, value: number, average: number): number {
  const { grid } = view.players[view.you]!;
  const next = after(grid, slot, { id: -1, value });
  let cost = total(next, average) - total(grid, average);
  if (view.closer !== null) {
    return cost;
  }
  cost -= pairValue(next, slot) - pairValue(grid, slot);
  cost += grid[slot] === 'down' && next[slot] !== null ? OPENING_COST : 0;
  const out = upValue(grid[slot]);
  if (out !== null && needs(view, out)) {
    cost += NEEDED_COST;
  }
  return cost;
}

function pairValue(grid: readonly DozenViewSlot[], slot: number): number {
  const column = [slot, ...mates(slot)];
  if (column.some((other) => grid[other] === null)) {
    return 0;
  }
  const values = column.flatMap((other) => upValue(grid[other]) ?? []);
  const pair = values.find((value, index) => values.indexOf(value) !== index);
  return pair !== undefined && pair > 0 ? pair * PAIR_SHARE : 0;
}

function nextPlays(view: DozenView): boolean {
  return view.closer === null || view.lastTurns.includes(nextSeat(view));
}

function needs(view: DozenView, value: number): boolean {
  const { grid } = view.players[nextSeat(view)]!;
  return (
    value > 0 &&
    filled(grid).some((slot) => upValue(grid[slot]) !== value && completes(grid, slot, value))
  );
}

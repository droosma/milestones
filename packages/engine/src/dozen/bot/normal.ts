import { type DozenView } from '../view.js';
import { completes, faceDown, filled, randomLooking, unseenAverage, upValue } from './seen.js';

const CLEARLY = 3;
const LOW = 4;

export function normalSwap(view: DozenView): number | null {
  const { value } = view.drawn ?? view.discardTop;
  const { grid } = view.players[view.you]!;
  const column = filled(grid).find(
    (slot) => value > 0 && upValue(grid[slot]) !== value && completes(grid, slot, value),
  );
  if (column !== undefined) {
    return column;
  }
  const average = unseenAverage(view);
  const worth = (slot: number): number => upValue(grid[slot]) ?? average;
  const highest = (slots: number[]): number | undefined =>
    [...slots].sort((a, b) => worth(b) - worth(a))[0];
  if (view.closer !== null) {
    const best = highest(filled(grid));
    return best !== undefined && worth(best) > value ? best : null;
  }
  const open = highest(filled(grid).filter((slot) => upValue(grid[slot]) !== null));
  if (open !== undefined && worth(open) - value >= CLEARLY) {
    return open;
  }
  const down = faceDown(grid);
  return value <= LOW && down.length > 0 ? randomLooking(view, down) : null;
}

export function normalFlip(view: DozenView): number {
  return randomLooking(view, faceDown(view.players[view.you]!.grid));
}

import { type DozenView } from '../view.js';
import { faceDown, filled, randomLooking } from './seen.js';

const WORTH_TAKING = 2;

export function easySwap(view: DozenView): number | null {
  if (view.step === 'choose' && view.discardTop.value > WORTH_TAKING) {
    return null;
  }
  const { grid } = view.players[view.you]!;
  const down = faceDown(grid);
  return randomLooking(view, down.length > 0 ? down : filled(grid));
}

export function easyFlip(view: DozenView): number {
  return randomLooking(view, faceDown(view.players[view.you]!.grid));
}

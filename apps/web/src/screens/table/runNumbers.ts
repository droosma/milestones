import { type Face, type LaidMeld } from '@milestones/engine';

/** The number of the card at `index` of a run; undefined for a meld that is no
 *  run. */
export function runNumberAt(meld: LaidMeld, index: number): number | undefined {
  const { start, end, faces } = meld;
  if (start === null || end === null) {
    return undefined;
  }
  if (meld.kind === 'pairRun') {
    return pairRunNumbers(faces, start, end)[index];
  }
  // Every card of the other runs has its own number.
  const step = meld.kind === 'oddRun' || meld.kind === 'evenRun' ? 2 : 1;
  return start + index * step;
}

/** The numbers of the cards of a run of pairs. A number can be in it more than
 *  twice (a hit adds one card), so the place of a card does not give it. The
 *  cards lie from low to high: a wild fills its number up to two cards, then
 *  goes on to the next number if that one has wilds only. A wild beyond that
 *  stands for the number before it. */
function pairRunNumbers(faces: readonly Face[], start: number, end: number): number[] {
  const printed = faces.flatMap((face) => (face.kind === 'number' ? [face.value] : []));
  const count = new Map<number, number>();
  for (const value of printed) {
    count.set(value, (count.get(value) ?? 0) + 1);
  }
  let current = start;
  return faces.map((face) => {
    if (face.kind === 'number') {
      current = face.value;
      return current;
    }
    if ((count.get(current) ?? 0) >= 2 && current < end && !printed.includes(current + 1)) {
      current += 1;
    }
    count.set(current, (count.get(current) ?? 0) + 1);
    return current;
  });
}

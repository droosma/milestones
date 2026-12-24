import {
  type Card,
  type Color,
  type Face,
  type NumberFace,
  type Side,
  faceOf,
  isNumber,
} from './cards.js';
import { type Result, err, ok } from './result.js';

export type MeldKind =
  'set' | 'run' | 'colorRun' | 'color' | 'odd' | 'even' | 'oddRun' | 'evenRun' | 'pairRun';

export type MeldRequirement = { kind: MeldKind; size: number };

export type LaidMeld = {
  kind: MeldKind;
  cards: Card[]; // display order; runs from low to high
  faces: Face[]; // the face of each card as laid, same order
  value: number | null; // set: its number
  color: Color | null; // color group, color run: its color (null while undecided, Flip only)
  start: number | null; // runs: lowest number
  end: number | null; // runs: highest number
};

export type MeldError =
  | 'too-few-cards' // fewer cards than requirement.size
  | 'contains-block' // a block is never part of a meld
  | 'no-number-card' // every meld needs at least one number face
  | 'mixed-values' // set: number faces with different values
  | 'mixed-colors' // color group, color run: faces with different fixed colors
  | 'wrong-parity' // odd/even group, odd/even run: a number of the wrong parity
  | 'duplicate-value' // runs: two number faces with the same value
  | 'not-consecutive' // runs: the number values do not fit the run
  | 'out-of-range' // runs: no start fits the numbers and the run length
  | 'not-pairs'; // run of pairs: an odd number of cards, or a value three or more times

export type FormOptions = { runStart?: number };

/** Checks the cards, seen from `side`, against `requirement`, and returns the meld.
 *  More cards than requirement.size are allowed if every card fits the meld.
 *  For the run kinds, options.runStart pins the start of the run; without it,
 *  the lowest valid start is chosen. */
export function formMeld(
  requirement: MeldRequirement,
  cards: readonly Card[],
  side: Side,
  options?: FormOptions,
): Result<LaidMeld, MeldError> {
  if (cards.length < requirement.size) {
    return err('too-few-cards');
  }
  const faces: Face[] = cards.map((card) => faceOf(card, side));
  if (faces.some((face) => face.kind === 'block')) {
    return err('contains-block');
  }
  const numberFaces = faces.filter(isNumber);
  if (numberFaces.length === 0) {
    return err('no-number-card');
  }

  switch (requirement.kind) {
    case 'set':
      return formSet(cards, faces, numberFaces);
    case 'color':
      return formColor(cards, faces);
    case 'odd':
    case 'even':
      return formParity(requirement.kind, cards, faces, numberFaces);
    case 'run':
    case 'colorRun':
    case 'oddRun':
    case 'evenRun':
      return formRun(requirement.kind, cards, faces, numberFaces, options);
    case 'pairRun':
      return formPairRun(cards, faces, numberFaces, options);
  }
}

/** A run of pairs: pairs cards of consecutive numbers, such as 6, 6, 7, 7.
 *  The card count must be even; each number value appears at most twice and
 *  the span of the values must fit the pairs. Laid out as
 *  v, v, v+1, v+1, ...; the number cards fill each value slot first, wild
 *  faces fill the rest in the order given. */
function formPairRun(
  cards: readonly Card[],
  faces: Face[],
  numberFaces: readonly NumberFace[],
  options?: FormOptions,
): Result<LaidMeld, MeldError> {
  const len = cards.length;

  // 1. an odd number of cards cannot form pairs.
  if (len % 2 !== 0) {
    return err('not-pairs');
  }
  const pairs = len / 2;

  // 2. each number value appears at most twice.
  const counts = new Map<number, number>();
  for (const face of numberFaces) {
    const count = (counts.get(face.value) ?? 0) + 1;
    if (count > 2) {
      return err('not-pairs');
    }
    counts.set(face.value, count);
  }

  // 3. the span of the values must fit in the pairs.
  const values = numberFaces.map((face) => face.value);
  const min = Math.min(...values);
  const max = Math.max(...values);
  if (max - min + 1 > pairs) {
    return err('not-consecutive');
  }

  // 4. pick the start: the pinned one when given, else the lowest that fits.
  const start = chooseRunStart(1, -1, pairs, min, max, options?.runStart);
  if (start === null) {
    return err('out-of-range');
  }
  const end = start + pairs - 1;

  // 5. lay the cards: number cards at the first free slot of their value
  //    (two slots per value), wild faces fill the rest in the order given.
  const laidCards: (Card | undefined)[] = new Array<Card | undefined>(len).fill(undefined);
  const laidFaces: (Face | undefined)[] = new Array<Face | undefined>(len).fill(undefined);
  cards.forEach((card, index) => {
    const face = faces[index]!;
    if (face.kind === 'number') {
      const slot = (face.value - start) * 2;
      const position = laidCards[slot] === undefined ? slot : slot + 1;
      laidCards[position] = card;
      laidFaces[position] = face;
    }
  });
  fillWildSlots(cards, faces, laidCards, laidFaces);

  return ok({
    kind: 'pairRun',
    cards: laidCards as Card[],
    faces: laidFaces as Face[],
    value: null,
    color: null,
    start,
    end,
  });
}

type RunKind = 'run' | 'colorRun' | 'oddRun' | 'evenRun';

/** The shape of the four run kinds in one table: `step` is the gap between
 *  two consecutive values, `parity` the parity the start pins to (1 odd,
 *  0 even, -1 any). `formRun` and `runGapValues` both read it, so a run rule
 *  change cannot leave one of them behind. Kinds outside the table are no
 *  run. */
const RUN_SHAPES: Partial<Record<MeldKind, { step: number; parity: number }>> = {
  run: { step: 1, parity: -1 },
  colorRun: { step: 1, parity: -1 },
  oddRun: { step: 2, parity: 1 },
  evenRun: { step: 2, parity: 0 },
};

/** One sequence algorithm for the four run kinds. The run covers
 *  start, start + step, ..., start + step * (len - 1), all within 1..12;
 *  step is 1 for run and colorRun, 2 for oddRun and evenRun. */
function formRun(
  kind: RunKind,
  cards: readonly Card[],
  faces: Face[],
  numberFaces: readonly NumberFace[],
  options?: FormOptions,
): Result<LaidMeld, MeldError> {
  // formMeld only calls formRun for the four run kinds, all in the table.
  const shape = RUN_SHAPES[kind]!;
  const step = shape.step;
  const len = cards.length;

  // 1. odd and even runs need the right parity on every number face.
  if (shape.parity >= 0) {
    for (const face of numberFaces) {
      if (face.value % 2 !== shape.parity) {
        return err('wrong-parity');
      }
    }
  }

  // 2. the number values must be distinct.
  const values = numberFaces.map((face) => face.value);
  if (new Set(values).size !== values.length) {
    return err('duplicate-value');
  }

  // 3. the span of the values must fit in the run.
  const min = Math.min(...values);
  const max = Math.max(...values);
  if ((max - min) / step + 1 > len) {
    return err('not-consecutive');
  }

  // 4. a color run needs every fixed color (number or wild face) to be equal.
  let color: Color | null = null;
  if (kind === 'colorRun') {
    const shared = sharedFixedColor(faces);
    if (shared === undefined) {
      return err('mixed-colors');
    }
    color = shared;
  }

  // 5. pick the start: the pinned one when given, else the lowest that fits.
  const start = chooseRunStart(step, shape.parity, len, min, max, options?.runStart);
  if (start === null) {
    return err('out-of-range');
  }
  const end = start + step * (len - 1);

  // 6. lay the cards: number cards at their index, wild faces fill the rest
  //    in the order they were given.
  const laidCards: (Card | undefined)[] = new Array<Card | undefined>(len).fill(undefined);
  const laidFaces: (Face | undefined)[] = new Array<Face | undefined>(len).fill(undefined);
  cards.forEach((card, index) => {
    const face = faces[index]!;
    if (face.kind === 'number') {
      const position = (face.value - start) / step;
      laidCards[position] = card;
      laidFaces[position] = face;
    }
  });
  fillWildSlots(cards, faces, laidCards, laidFaces);

  return ok({
    kind,
    cards: laidCards as Card[],
    faces: laidFaces as Face[],
    value: null,
    color,
    start,
    end,
  });
}

/** Every start `formMeld` accepts as `runStart` for these cards, lowest first:
 *  one for each run the cards can form. Empty for the kinds that are no run,
 *  and when the cards form no run. */
export function possibleStarts(
  requirement: MeldRequirement,
  cards: readonly Card[],
  side: Side,
): number[] {
  if (requirement.kind !== 'pairRun' && RUN_SHAPES[requirement.kind] === undefined) {
    return [];
  }
  return Array.from({ length: 12 }, (_, index) => index + 1).filter(
    (runStart) => formMeld(requirement, cards, side, { runStart }).ok,
  );
}

/** The number values a run kind still misses: of every start that keeps the
 *  run within 1..12 with the kind's parity, the window that misses the fewest
 *  of the values, the lowest start on a tie. Null for the kinds that are no
 *  run, and null when no card shows a number face: without a number card
 *  there is no gap to name, only missing cards. */
export function runGapValues(
  requirement: MeldRequirement,
  cards: readonly Card[],
  side: Side,
): number[] | null {
  const shape = RUN_SHAPES[requirement.kind];
  if (shape === undefined) {
    return null;
  }
  const values = new Set<number>();
  for (const card of cards) {
    const face = faceOf(card, side);
    if (face.kind === 'number') {
      values.add(face.value);
    }
  }
  if (values.size === 0) {
    return null;
  }
  let best: number[] | null = null;
  for (let start = 1; start + shape.step * (requirement.size - 1) <= 12; start++) {
    if (shape.parity >= 0 && start % 2 !== shape.parity) {
      continue;
    }
    const missing: number[] = [];
    for (let index = 0; index < requirement.size; index++) {
      const value = start + shape.step * index;
      if (!values.has(value)) {
        missing.push(value);
      }
    }
    if (best === null || missing.length < best.length) {
      best = missing;
    }
  }
  return best;
}

/** The lowest start with the right parity that keeps the run within 1..12 and
 *  covers every number value, or the pinned start when valid; null when none.
 *  `step` is the step between two consecutive run values; `parity` is 1 for
 *  odd starts, 0 for even starts and -1 for any parity. */
function chooseRunStart(
  step: number,
  parity: number,
  len: number,
  min: number,
  max: number,
  pinned?: number,
): number | null {
  const fits = (start: number): boolean => {
    if (!Number.isInteger(start)) {
      return false;
    }
    if (start < 1 || start + step * (len - 1) > 12) {
      return false;
    }
    if (parity >= 0 && start % 2 !== parity) {
      return false;
    }
    return start <= min && max <= start + step * (len - 1);
  };
  if (pinned !== undefined) {
    return fits(pinned) ? pinned : null;
  }
  for (let start = 1; start <= 12; start++) {
    if (fits(start)) {
      return start;
    }
  }
  return null;
}

/** The fixed color the faces agree on: the first fixed color among them, or
 *  null when no face fixes a color. `undefined` when two faces fix different
 *  colors. Blocks are rejected before this runs, so only number and wild
 *  faces reach the loop; each carries a fixed color, or null when any color
 *  fits. */
function sharedFixedColor(faces: readonly Face[]): Color | null | undefined {
  let color: Color | null = null;
  for (const face of faces) {
    if (face.kind === 'block') {
      continue; // blocks are rejected earlier; this keeps the type narrow
    }
    const faceColor = face.color;
    if (faceColor === null) {
      continue;
    }
    if (color === null) {
      color = faceColor;
    } else if (color !== faceColor) {
      return undefined;
    }
  }
  return color;
}

/** Fills the slots the number cards left free with wild faces, in the order
 *  the wild faces were given. The callers place the number cards first and
 *  only pass melds whose free slots and wild faces match one to one. */
function fillWildSlots(
  cards: readonly Card[],
  faces: Face[],
  laidCards: (Card | undefined)[],
  laidFaces: (Face | undefined)[],
): void {
  let nextWildSlot = 0;
  for (let index = 0; index < laidCards.length; index++) {
    if (laidCards[index] === undefined) {
      while (faces[nextWildSlot]?.kind === 'number') {
        nextWildSlot++;
      }
      laidCards[index] = cards[nextWildSlot]!;
      laidFaces[index] = faces[nextWildSlot]!;
      nextWildSlot++;
    }
  }
}

function formSet(
  cards: readonly Card[],
  faces: Face[],
  numberFaces: readonly NumberFace[],
): Result<LaidMeld, MeldError> {
  const value = numberFaces[0]!.value;
  if (!numberFaces.every((face) => face.value === value)) {
    return err('mixed-values');
  }
  return ok({ kind: 'set', cards: [...cards], faces, value, color: null, start: null, end: null });
}

function formColor(cards: readonly Card[], faces: Face[]): Result<LaidMeld, MeldError> {
  const color = sharedFixedColor(faces);
  if (color === undefined) {
    return err('mixed-colors');
  }
  return ok({
    kind: 'color',
    cards: [...cards],
    faces,
    value: null,
    color,
    start: null,
    end: null,
  });
}

function formParity(
  kind: 'odd' | 'even',
  cards: readonly Card[],
  faces: Face[],
  numberFaces: readonly NumberFace[],
): Result<LaidMeld, MeldError> {
  const parity = kind === 'odd' ? 1 : 0;
  for (const face of numberFaces) {
    if (face.value % 2 !== parity) {
      return err('wrong-parity');
    }
  }
  return ok({ kind, cards: [...cards], faces, value: null, color: null, start: null, end: null });
}

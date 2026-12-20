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
  | 'not-pairs' // run of pairs (later task)
  | 'not-implemented'; // removed when every kind is done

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
    default:
      // pairRun lands in a later task.
      return err('not-implemented');
  }
}

type RunKind = 'run' | 'colorRun' | 'oddRun' | 'evenRun';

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
  const step = kind === 'oddRun' || kind === 'evenRun' ? 2 : 1;
  const len = cards.length;

  // 1. odd and even runs need the right parity on every number face.
  if (step === 2) {
    const parity = kind === 'oddRun' ? 1 : 0;
    for (const face of numberFaces) {
      if (face.value % 2 !== parity) {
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
        return err('mixed-colors');
      }
    }
  }

  // 5. pick the start: the pinned one when given, else the lowest that fits.
  const start = chooseRunStart(kind, step, len, min, max, options?.runStart);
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
  let nextWildSlot = 0;
  for (let index = 0; index < len; index++) {
    if (laidCards[index] === undefined) {
      while (faces[nextWildSlot]?.kind === 'number') {
        nextWildSlot++;
      }
      laidCards[index] = cards[nextWildSlot]!;
      laidFaces[index] = faces[nextWildSlot]!;
      nextWildSlot++;
    }
  }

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

/** The lowest start with the right parity that keeps the run within 1..12 and
 *  covers every number value, or the pinned start when valid; null when none. */
function chooseRunStart(
  kind: RunKind,
  step: number,
  len: number,
  min: number,
  max: number,
  pinned?: number,
): number | null {
  const parity = kind === 'oddRun' ? 1 : kind === 'evenRun' ? 0 : -1;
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
  let color: Color | null = null;
  for (const face of faces) {
    if (face.kind === 'block') {
      continue; // blocks are rejected earlier; this keeps the type narrow
    }
    // Number and wild faces carry a fixed color, or null when any color fits.
    const faceColor = face.color;
    if (faceColor === null) {
      continue;
    }
    if (color === null) {
      color = faceColor;
    } else if (color !== faceColor) {
      return err('mixed-colors');
    }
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

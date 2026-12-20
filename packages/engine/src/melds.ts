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
  | 'duplicate-value' // runs (next task)
  | 'not-consecutive' // runs (next task)
  | 'out-of-range' // runs (next task)
  | 'not-pairs' // run of pairs (later task)
  | 'not-implemented'; // removed when every kind is done

export type FormOptions = { runStart?: number };

/** Checks the cards, seen from `side`, against `requirement`, and returns the meld.
 *  More cards than requirement.size are allowed if every card fits the meld. */
export function formMeld(
  requirement: MeldRequirement,
  cards: readonly Card[],
  side: Side,
  options?: FormOptions,
): Result<LaidMeld, MeldError> {
  // options.runStart is only read by the run kinds, which a later task
  // implements. Referenced here so the signature stays stable meanwhile.
  void options;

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
    default:
      // run, colorRun, oddRun, evenRun and pairRun land in a later task.
      return err('not-implemented');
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

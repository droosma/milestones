import { type Card, type NumberFace, type Side, type WildFace, faceOf } from './cards.js';
import { type LaidMeld } from './melds.js';
import { type Result, err, ok } from './result.js';

export type HitError =
  | 'card-does-not-fit' // the face does not fit the meld
  | 'run-is-full' // a sequence hit with a wild face, but no side has room
  | 'contains-block' // a block is never part of a meld
  | 'invalid-meld'; // a sequence meld has no start or end; formMeld never produces this

export type RunEnd = 'low' | 'high';

/** A face that can join a meld: anything but a block. */
type PlayableFace = NumberFace | WildFace;

/** Returns a new meld with the card (seen from `side`) added. Never mutates
 *  `meld`. For the run kinds, `end` picks the side a wild face joins; number
 *  faces fit on exactly one side and `end` is ignored. A run of pairs also
 *  ignores `end`: it only takes cards of numbers it already has. */
export function hit(
  meld: LaidMeld,
  card: Card,
  side: Side,
  end?: RunEnd,
): Result<LaidMeld, HitError> {
  const face = faceOf(card, side);
  if (face.kind === 'block') {
    return err('contains-block');
  }
  const step = stepOf(meld.kind);
  if (step === null) {
    return hitGroup(meld, card, face);
  }
  return hitSequence(meld, card, face, step, end);
}

/** True when hit() succeeds for some end. hit() without `end` already picks
 *  the side with room (high first, then low), so one call is enough. */
export function canHit(meld: LaidMeld, card: Card, side: Side): boolean {
  return hit(meld, card, side).ok;
}

/** The step between consecutive values of a sequence kind, or null for the
 *  group kinds (set, color, odd, even). */
function stepOf(kind: LaidMeld['kind']): number | null {
  switch (kind) {
    case 'set':
    case 'color':
    case 'odd':
    case 'even':
      return null;
    case 'run':
    case 'colorRun':
    case 'pairRun':
      return 1;
    case 'oddRun':
    case 'evenRun':
      return 2;
  }
}

/** The group kinds: the card is appended when its face fits. A color group
 *  with an undecided color takes the face's color, like a color run. */
function hitGroup(meld: LaidMeld, card: Card, face: PlayableFace): Result<LaidMeld, HitError> {
  if (!groupFits(meld, face)) {
    return err('card-does-not-fit');
  }
  return ok({
    ...meld,
    cards: [...meld.cards, card],
    faces: [...meld.faces, face],
    color: meldColor(meld, face),
  });
}

function groupFits(meld: LaidMeld, face: PlayableFace): boolean {
  switch (meld.kind) {
    case 'set':
      return face.kind === 'wild' || face.value === meld.value;
    case 'color':
      // An undecided meld color (only colorless faces so far) fits any color.
      return meld.color === null || face.color === null || face.color === meld.color;
    case 'odd':
      return face.kind === 'wild' || face.value % 2 === 1;
    case 'even':
      return face.kind === 'wild' || face.value % 2 === 0;
    default:
      return false; // unreachable: hit() routes the sequence kinds to hitSequence
  }
}

/** The sequence kinds (run, colorRun, oddRun, evenRun, pairRun). A pairRun
 *  answers in hitPairRun and never grows. */
function hitSequence(
  meld: LaidMeld,
  card: Card,
  face: PlayableFace,
  step: number,
  end?: RunEnd,
): Result<LaidMeld, HitError> {
  // A color run keeps one color: the face's color must be null or equal.
  if (
    meld.kind === 'colorRun' &&
    face.color !== null &&
    meld.color !== null &&
    face.color !== meld.color
  ) {
    return err('card-does-not-fit');
  }
  // formMeld always sets the bounds of a sequence; guard against a hand-made
  // meld so the arithmetic below never sees null.
  if (meld.start === null || meld.end === null) {
    return err('invalid-meld');
  }
  if (meld.kind === 'pairRun') {
    return hitPairRun(meld, card, face, meld.start, meld.end);
  }
  const front = meld.start - step; // the value one step below the run
  const back = meld.end + step; // the value one step above the run
  // A wild face joins the given end, else the high end when there is room,
  // else the low end; run-is-full when neither side has room.
  if (face.kind === 'wild') {
    if (end === 'high') {
      return back <= 12 ? ok(append(meld, card, face, back)) : err('run-is-full');
    }
    if (end === 'low') {
      return front >= 1 ? ok(prepend(meld, card, face, front)) : err('run-is-full');
    }
    if (back <= 12) {
      return ok(append(meld, card, face, back));
    }
    if (front >= 1) {
      return ok(prepend(meld, card, face, front));
    }
    return err('run-is-full');
  }
  // A number face fits only at start - step (front) or end + step (back),
  // within 1..12.
  if (face.value === front && front >= 1) {
    return ok(prepend(meld, card, face, front));
  }
  if (face.value === back && back <= 12) {
    return ok(append(meld, card, face, back));
  }
  return err('card-does-not-fit');
}

/** A run of pairs takes another card of a number it already has, so `start`
 *  and `end` never change; the next number joins only as a pair. A number card
 *  goes after the last card of its number or a lower one, else before the
 *  first number card, so the numbers stay in ascending order. A wild goes
 *  last. */
function hitPairRun(
  meld: LaidMeld,
  card: Card,
  face: PlayableFace,
  start: number,
  end: number,
): Result<LaidMeld, HitError> {
  let position = meld.cards.length;
  if (face.kind === 'number') {
    if (face.value < start || face.value > end) {
      return err('card-does-not-fit');
    }
    const lastNotHigher = meld.faces.findLastIndex(
      (laid) => laid.kind === 'number' && laid.value <= face.value,
    );
    position =
      lastNotHigher >= 0
        ? lastNotHigher + 1
        : meld.faces.findIndex((laid) => laid.kind === 'number');
  }
  return ok({
    ...meld,
    cards: meld.cards.toSpliced(position, 0, card),
    faces: meld.faces.toSpliced(position, 0, face),
  });
}

/** A new meld with the card added at the high end. */
function append(meld: LaidMeld, card: Card, face: PlayableFace, end: number): LaidMeld {
  return {
    ...meld,
    end,
    cards: [...meld.cards, card],
    faces: [...meld.faces, face],
    color: meldColor(meld, face),
  };
}

/** A new meld with the card added at the low end. */
function prepend(meld: LaidMeld, card: Card, face: PlayableFace, start: number): LaidMeld {
  return {
    ...meld,
    start,
    cards: [card, ...meld.cards],
    faces: [face, ...meld.faces],
    color: meldColor(meld, face),
  };
}

/** The color of a meld after a hit: a color group or color run takes the
 *  face's color when its own color is still undecided; other kinds keep theirs. */
function meldColor(meld: LaidMeld, face: PlayableFace): LaidMeld['color'] {
  return meld.kind === 'color' || meld.kind === 'colorRun'
    ? (meld.color ?? face.color)
    : meld.color;
}

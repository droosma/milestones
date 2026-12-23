import {
  type Card,
  type CardId,
  type NumberFace,
  type Side,
  type WildFace,
  faceOf,
} from './cards.js';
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
 *  ignores `end`: a single card only takes numbers it already has. */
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

/** Returns a new meld with two cards added at once: the next pair below or
 *  above a run of pairs (DESIGN.md 5). Both are numbers of that value, or one
 *  of them is a wild; the number card says which end. Every other kind of meld
 *  refuses a pair, as does the same card twice. Never mutates `meld`. */
export function hitPair(
  meld: LaidMeld,
  cards: readonly [Card, Card],
  side: Side,
): Result<LaidMeld, HitError> {
  const [first, second] = cards;
  const faces = [faceOf(first, side), faceOf(second, side)] as const;
  if (faces.some((face) => face.kind === 'block')) {
    return err('contains-block');
  }
  if (meld.kind !== 'pairRun' || first.id === second.id) {
    return err('card-does-not-fit');
  }
  if (meld.start === null || meld.end === null) {
    return err('invalid-meld');
  }
  // Number cards first, as in a laid run of pairs.
  const pair = [
    { card: first, face: faces[0] as PlayableFace },
    { card: second, face: faces[1] as PlayableFace },
  ].sort((a, b) => Number(a.face.kind === 'wild') - Number(b.face.kind === 'wild'));
  const values = pair.flatMap(({ face }) => (face.kind === 'number' ? [face.value] : []));
  const value = values[0];
  if (value === undefined || values.some((other) => other !== value)) {
    return err('card-does-not-fit');
  }
  const low = value === meld.start - 1 && value >= 1;
  const high = value === meld.end + 1 && value <= 12;
  if (!low && !high) {
    return err('card-does-not-fit');
  }
  const added = pair.map(({ card }) => card);
  const addedFaces = pair.map(({ face }) => face);
  return ok({
    ...meld,
    start: low ? value : meld.start,
    end: high ? value : meld.end,
    cards: low ? [...added, ...meld.cards] : [...meld.cards, ...added],
    faces: low ? [...addedFaces, ...meld.faces] : [...meld.faces, ...addedFaces],
  });
}

/** A pair that the selected card can add to a run of pairs with another card
 *  of the hand. */
export type PairHit = {
  end: RunEnd;
  value: number; // the number the pair adds
  partnerId: CardId;
  withWild: boolean; // one of the two cards is a wild
};

/** The pairs `card` can add to `meld` with a partner from `hand`, low end
 *  first. A wild is never spent when it is not needed: a number card takes a
 *  second number card before a wild, and a wild takes a number card only when
 *  the hand holds no second one of that number. */
export function pairHits(meld: LaidMeld, card: Card, hand: readonly Card[], side: Side): PairHit[] {
  if (meld.kind !== 'pairRun' || meld.start === null || meld.end === null) {
    return [];
  }
  const face = faceOf(card, side);
  if (face.kind === 'block') {
    return [];
  }
  const others = hand.filter((other) => other.id !== card.id);
  const numbers = (value: number): Card[] =>
    others.filter((other) => {
      const otherFace = faceOf(other, side);
      return otherFace.kind === 'number' && otherFace.value === value;
    });
  const ends: [RunEnd, number][] = [
    ['low', meld.start - 1],
    ['high', meld.end + 1],
  ];
  return ends.flatMap(([end, value]) => {
    let partner: Card | undefined;
    if (face.kind === 'wild') {
      const matches = numbers(value);
      partner = matches.length === 1 ? matches[0] : undefined;
    } else if (face.value === value) {
      partner = numbers(value)[0] ?? others.find((other) => faceOf(other, side).kind === 'wild');
    }
    if (partner === undefined || !hitPair(meld, [card, partner], side).ok) {
      return [];
    }
    const withWild = face.kind === 'wild' || faceOf(partner, side).kind === 'wild';
    return [{ end, value, partnerId: partner.id, withWild }];
  });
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

/** A single card on a run of pairs takes a number it already has, so `start`
 *  and `end` never change; the next number joins only as a pair (hitPair). A number card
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

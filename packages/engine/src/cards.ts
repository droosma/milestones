import { seedRng, shuffle } from './rng.js';

export const COLORS = ['amber', 'teal', 'violet', 'coral'] as const;
export type Color = (typeof COLORS)[number];

export type CardId = number;

export type Side = 'color' | 'wild';

// color null: the player picks the color when playing it (Flip wild side)
export type NumberFace = { kind: 'number'; value: number; color: Color | null; flip: boolean };

// any number; color null = any color (classic/Express Wild, Flip wild-side Star);
// color set = that color only (Flip color-side Star)
export type WildFace = { kind: 'wild'; color: Color | null; flip: boolean };

export type BlockFace = { kind: 'block' };

export type Face = NumberFace | WildFace | BlockFace;

export type Card = { id: CardId; front: Face; back: Face | null };
// back is only set in the Flip deck: front = color side, back = wild side

export type DeckId = 'classic' | 'express' | 'flip';

export type ScoringTable = { low: number; high: number; wild: number; block: number };

/** The Flip color side prints a flip mark on copy 1 of these values, per color. */
const FLIP_MARK_VALUES: Record<Color, readonly number[]> = {
  amber: [1, 5, 9],
  teal: [2, 6, 10],
  violet: [3, 7, 11],
  coral: [4, 8, 12],
};

/** Seed of the fixed Flip front-to-back pairing. The pairing is part of the
 *  game's data: changing the seed changes every recorded Flip game. */
const FLIP_PAIRING_SEED = 'milestones-flip-deck-v1';

/** Unshuffled deck, ids from 0 in this order:
 *  classic: number cards by color (COLORS order), value 1..12, copy 1..2 (ids 0..95),
 *           8 wilds (96..103), 4 blocks (104..107). 108 cards.
 *  express: number cards by color, value 1..12, one copy (0..47),
 *           3 wilds (48..50), 3 blocks (51..53). 54 cards.
 *  flip: 104 double-sided cards. Front (color side): number cards by color
 *        (COLORS order), value 1..12, copy 1..2 (ids 0..95, flip: true on copy 1
 *        of the FLIP_MARK_VALUES), then 8 wilds with their color (96..103).
 *        Back (wild side): number cards with color null, value 1..12, copy 1..8
 *        (flip: true on copy 1 of each value), then 8 wilds with color null
 *        (flip: true on the first). The backs are paired to the fronts by a
 *        shuffle with the fixed FLIP_PAIRING_SEED; the pairing never changes.
 *  classic/express: every face has flip: false; wild faces have color: null;
 *  back is null. */
export function createDeck(deck: DeckId): Card[] {
  const cards: Card[] = [];
  const addCard = (front: Face): void => {
    cards.push({ id: cards.length, front, back: null });
  };

  switch (deck) {
    case 'classic': {
      for (const color of COLORS) {
        for (let value = 1; value <= 12; value++) {
          for (let copy = 0; copy < 2; copy++) {
            addCard({ kind: 'number', value, color, flip: false });
          }
        }
      }
      for (let i = 0; i < 8; i++) {
        addCard({ kind: 'wild', color: null, flip: false });
      }
      for (let i = 0; i < 4; i++) {
        addCard({ kind: 'block' });
      }
      break;
    }
    case 'express': {
      for (const color of COLORS) {
        for (let value = 1; value <= 12; value++) {
          addCard({ kind: 'number', value, color, flip: false });
        }
      }
      for (let i = 0; i < 3; i++) {
        addCard({ kind: 'wild', color: null, flip: false });
      }
      for (let i = 0; i < 3; i++) {
        addCard({ kind: 'block' });
      }
      break;
    }
    case 'flip': {
      const fronts: Face[] = [];
      const backs: Face[] = [];

      // Color-side number cards: by color (COLORS order), value 1..12, two
      // copies. The flip mark is on copy 1 of the marked values (DESIGN.md 3).
      for (const color of COLORS) {
        for (let value = 1; value <= 12; value++) {
          for (let copy = 0; copy < 2; copy++) {
            fronts.push({
              kind: 'number',
              value,
              color,
              flip: copy === 0 && FLIP_MARK_VALUES[color].includes(value),
            });
          }
        }
      }
      // Color-side wilds (Stars): two per color, COLORS order, color fixed, no flip mark.
      for (const color of COLORS) {
        for (let copy = 0; copy < 2; copy++) {
          fronts.push({ kind: 'wild', color, flip: false });
        }
      }

      // Wild-side number cards: color null (the player picks the color),
      // value 1..12, eight copies. The flip mark is on copy 1 of each value.
      for (let value = 1; value <= 12; value++) {
        for (let copy = 0; copy < 8; copy++) {
          backs.push({ kind: 'number', value, color: null, flip: copy === 0 });
        }
      }
      // Wild-side wilds (Stars): eight, any number and any color, flip mark on the first.
      for (let copy = 0; copy < 8; copy++) {
        backs.push({ kind: 'wild', color: null, flip: copy === 0 });
      }

      const [shuffledBacks] = shuffle(backs, seedRng(FLIP_PAIRING_SEED));
      return fronts.map((front, i) => ({ id: i, front, back: shuffledBacks[i]! }));
    }
  }

  return cards;
}

/** The face in play: 'color' -> front; 'wild' -> back (front if back is null). */
export function faceOf(card: Card, side: Side): Face {
  if (side === 'wild') {
    return card.back ?? card.front;
  }
  return card.front;
}

/** The kinds of the scoring table. */
export type PointKind = keyof ScoringTable;

/** The cards of one kind among those left in a hand: how many, and the points
 *  each of them counts. */
export type PointPart = { kind: PointKind; count: number; value: number };

/** low: numbers 1-9, high: numbers 10-12, wild: any wild face, block: a block. */
function pointKind(face: Face): PointKind {
  switch (face.kind) {
    case 'number': {
      return face.value <= 9 ? 'low' : 'high';
    }
    case 'wild': {
      return 'wild';
    }
    case 'block': {
      return 'block';
    }
  }
}

/** Penalty for a face left in hand: the value of its kind in `scoring`. */
export function penaltyPoints(face: Face, scoring: ScoringTable): number {
  return scoring[pointKind(face)];
}

/** How the penalty points of `faces` are made up: one part per kind that is
 *  there, the highest value first. The sum of `count * value` over the parts is
 *  the penalty. */
export function penaltyParts(faces: readonly Face[], scoring: ScoringTable): PointPart[] {
  const counts = new Map<PointKind, number>();
  for (const face of faces) {
    const kind = pointKind(face);
    counts.set(kind, (counts.get(kind) ?? 0) + 1);
  }
  return [...counts]
    .map(([kind, count]) => ({ kind, count, value: scoring[kind] }))
    .sort((a, b) => b.value - a.value);
}

export function isNumber(face: Face): face is NumberFace {
  return face.kind === 'number';
}

/** Short label for logs and tests: "amber-7", "any-7" (no color), "wild",
 *  "amber-wild" (wild face with a color), "block". */
export function faceLabel(face: Face): string {
  switch (face.kind) {
    case 'number': {
      return `${face.color ?? 'any'}-${face.value}`;
    }
    case 'wild': {
      return face.color === null ? 'wild' : `${face.color}-wild`;
    }
    case 'block': {
      return 'block';
    }
  }
}

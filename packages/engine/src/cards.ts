export const COLORS = ['amber', 'teal', 'violet', 'coral'] as const;
export type Color = (typeof COLORS)[number];

export type CardId = number;

export type Side = 'color' | 'wild';

export type NumberFace = { kind: 'number'; value: number; color: Color | null; flip: boolean };

// color null: the player picks the color when playing it (Flip wild side)
export type WildFace = { kind: 'wild'; color: Color | null; flip: boolean };

// any number; color null = any color (classic/Express Wild, Flip wild-side Star);
// color set = that color only (Flip color-side Star)
export type BlockFace = { kind: 'block' };

export type Face = NumberFace | WildFace | BlockFace;

export type Card = { id: CardId; front: Face; back: Face | null };
// back is only set in the Flip deck: front = color side, back = wild side

export type DeckId = 'classic' | 'express' | 'flip';

export type ScoringTable = { low: number; high: number; wild: number; block: number };

/** Unshuffled deck, ids from 0 in this order:
 *  classic: number cards by color (COLORS order), value 1..12, copy 1..2 (ids 0..95),
 *           8 wilds (96..103), 4 blocks (104..107). 108 cards.
 *  express: number cards by color, value 1..12, one copy (0..47),
 *           3 wilds (48..50), 3 blocks (51..53). 54 cards.
 *  Every face has flip: false; wild faces have color: null; back is null. */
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
      throw new Error('flip deck not implemented');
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

/** low: numbers 1-9, high: numbers 10-12, wild: any wild face, block: a block. */
export function penaltyPoints(face: Face, scoring: ScoringTable): number {
  switch (face.kind) {
    case 'number': {
      return face.value <= 9 ? scoring.low : scoring.high;
    }
    case 'wild': {
      return scoring.wild;
    }
    case 'block': {
      return scoring.block;
    }
  }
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

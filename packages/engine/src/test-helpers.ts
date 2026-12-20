// Card builders shared by the engine tests. Test-only: this module is not
// part of the public API and is not exported from index.ts. Every built card
// gets its own id from a per-file counter; ids only need to be unique within
// one test.

import { type Card, type Color, type Face, faceLabel } from './cards.js';
import { type MeldKind, type MeldRequirement } from './melds.js';

let idCounter = 0;

/** The next fresh card id, for hand-built cards the builders below do not
 *  cover, such as a double-sided Flip card. */
export const nextId = (): number => idCounter++;

/** Number card with a fixed color, e.g. n('amber', 7). */
export const n = (color: Color, value: number): Card => ({
  id: nextId(),
  front: { kind: 'number', value, color, flip: false },
  back: null,
});

/** Number card with no fixed color (Flip wild side), e.g. anyN(7). */
export const anyN = (value: number): Card => ({
  id: nextId(),
  front: { kind: 'number', value, color: null, flip: false },
  back: null,
});

/** Wild face: wild() is any color, wild('teal') is teal only. */
export const wild = (color: Color | null = null): Card => ({
  id: nextId(),
  front: { kind: 'wild', color, flip: false },
  back: null,
});

/** Block card. */
export const block = (): Card => ({ id: nextId(), front: { kind: 'block' }, back: null });

/** A meld requirement of the given kind and size. */
export const req = (kind: MeldKind, size: number): MeldRequirement => ({ kind, size });

/** The labels of faces, for assertions on how a meld was laid. */
export const faceLabels = (faces: readonly Face[]): string[] =>
  faces.map((face) => faceLabel(face));

/** The labels of the front faces of cards, for display-order assertions. */
export const frontLabels = (cards: readonly Card[]): string[] =>
  cards.map((card) => faceLabel(card.front));

import { type CardId, type Color, COLORS } from '../cards.js';

export type PileFace =
  | { kind: 'number'; color: Color; value: number }
  | { kind: 'block' | 'turn' | 'plusTwo'; color: Color }
  | { kind: 'wild' | 'wildFour'; color: null };

export type PileCard = { id: CardId; face: PileFace };

export function createPileDeck(): PileCard[] {
  const faces: PileFace[] = [];
  for (const color of COLORS) {
    faces.push({ kind: 'number', color, value: 0 });
    for (let copy = 0; copy < 2; copy++) {
      for (let value = 1; value <= 9; value++) {
        faces.push({ kind: 'number', color, value });
      }
      faces.push({ kind: 'block', color }, { kind: 'turn', color }, { kind: 'plusTwo', color });
    }
  }
  for (const kind of ['wild', 'wildFour'] as const) {
    for (let copy = 0; copy < 4; copy++) {
      faces.push({ kind, color: null });
    }
  }
  return faces.map((face, id) => ({ id, face }));
}

export function pilePoints(face: PileFace): number {
  if (face.kind === 'number') {
    return face.value;
  }
  return face.color === null ? 50 : 20;
}

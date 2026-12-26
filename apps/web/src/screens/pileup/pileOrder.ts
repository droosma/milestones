import { COLORS, type PileCard } from '@milestones/engine';

import type { HandOrder } from '../table/handOrder';

const KINDS = ['number', 'block', 'turn', 'plusTwo', 'wild', 'wildFour'] as const;

export function sortPileHand(cards: readonly PileCard[], order: HandOrder): PileCard[] {
  const rank = ({ id, face }: PileCard): number[] => {
    const kind = KINDS.indexOf(face.kind);
    const color = face.color === null ? COLORS.length : COLORS.indexOf(face.color);
    const value = face.kind === 'number' ? face.value : 0;
    const wild = face.color === null ? 1 : 0;
    return order === 'number' ? [wild, kind, value, color, id] : [color, kind, value, id];
  };
  return [...cards].sort((a, b) => {
    const other = rank(b);
    const differences = rank(a).map((value, index) => value - other[index]!);
    return differences.find((difference) => difference !== 0) ?? 0;
  });
}

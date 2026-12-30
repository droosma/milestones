import type { JSX } from 'react';

import type { Color, StepupCard } from '@milestones/engine';

import { Card } from '../../cards/Card';
import { ColorShape, WildMark } from '../../cards/Shapes';
import styles from './StepupTable.module.css';

const INK: Record<Color, string> = {
  amber: 'var(--color-card-ink-amber)',
  teal: 'var(--color-card-ink-teal)',
  violet: 'var(--color-card-ink-violet)',
  coral: 'var(--color-card-ink-coral)',
};

export function StepupCardFace(props: {
  card: StepupCard | null;
  width: number;
  standsFor?: number | undefined;
}): JSX.Element {
  const { card, width, standsFor } = props;
  const face =
    card === null
      ? null
      : card.kind === 'wild'
        ? { kind: 'wild' as const, color: null, flip: false }
        : { kind: 'number' as const, color: card.color, value: card.value, flip: false };
  return (
    <span className={styles.face} aria-hidden="true">
      <Card
        face={face}
        width={width}
        {...(card?.kind === 'wild' && standsFor !== undefined && { standsFor })}
      />
    </span>
  );
}

export function PileTop({ card, width }: { card: StepupCard | null; width: number }): JSX.Element {
  if (card !== null) return <StepupCardFace card={card} width={width} />;
  return (
    <span
      className={styles.emptyPile}
      style={{ width, height: Math.round((width * 80) / 56) }}
      data-empty-pile
      aria-hidden="true"
    />
  );
}

export function MiniCard({ card }: { card: StepupCard | null }): JSX.Element {
  if (card === null) return <span className={`${styles.mini} ${styles.none}`}>–</span>;
  if (card.kind === 'wild') {
    return (
      <span className={`${styles.mini} ${styles.miniWild}`}>
        <WildMark size={12} />
      </span>
    );
  }
  return (
    <span className={styles.mini} style={{ color: INK[card.color] }}>
      {card.value}
      <ColorShape color={card.color} size={8} fill={INK[card.color]} />
    </span>
  );
}

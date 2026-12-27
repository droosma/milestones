import type { CSSProperties, JSX } from 'react';

import type { Color, PileFace } from '@milestones/engine';

import { LIFT } from '../../cards/Card';
import { BlockMark, ColorShape, WildMark } from '../../cards/Shapes';
import { pileCardLabel } from '../../data/pileGame';
import styles from './PileTable.module.css';

const INK: Record<Color, string> = {
  amber: 'var(--color-card-ink-amber)',
  teal: 'var(--color-card-ink-teal)',
  violet: 'var(--color-card-ink-violet)',
  coral: 'var(--color-card-ink-coral)',
};

function TurnArrows({ size }: { size: number }): JSX.Element {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.6"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M4 8 H19 M15 4 L19 8 L15 12 M20 16 H5 M9 12 L5 16 L9 20" />
    </svg>
  );
}

function symbol(face: PileFace, size: number): JSX.Element | string | number {
  switch (face.kind) {
    case 'number':
      return face.value;
    case 'block':
      return <BlockMark size={size} />;
    case 'turn':
      return <TurnArrows size={size} />;
    case 'plusTwo':
      return '+2';
    case 'wild':
      return <WildMark size={size} />;
    case 'wildFour':
      return '+4';
  }
}

export function PileCardFace(props: {
  face: PileFace;
  width: number;
  usable?: boolean;
  selected?: boolean;
  /** The key by which the motion of the table follows this card. */
  motion?: string;
}): JSX.Element {
  const { face, width } = props;
  const ink = face.color === null ? 'var(--color-card-wild-face)' : INK[face.color];
  const corner = Math.max(11, Math.round(width * 0.24));
  const big = Math.round(width * 0.46);
  const mark = Math.max(8, Math.round(width * 0.2));
  const style: CSSProperties = {
    width,
    height: Math.round((width * 80) / 56),
    borderRadius: Math.round(width * 0.12),
    color: ink,
    transform: props.selected ? `translateY(-${LIFT}px)` : undefined,
  };
  return (
    <span
      className={styles.face}
      style={style}
      data-usable={props.usable || undefined}
      data-selected={props.selected || undefined}
      data-card={props.motion}
      aria-hidden="true"
    >
      <span className={styles.corner} style={{ fontSize: corner }}>
        {symbol(face, corner)}
        {face.color !== null && <ColorShape color={face.color} size={mark} fill={ink} />}
      </span>
      <span className={styles.middleMark} style={{ fontSize: big }}>
        {symbol(face, big)}
        {face.kind === 'wildFour' && <WildMark size={mark * 2} />}
      </span>
      {face.color !== null && (
        <span className={styles.foot}>
          <ColorShape color={face.color} size={mark} fill={ink} />
        </span>
      )}
    </span>
  );
}

export const handCardName = (face: PileFace, usable: boolean): string =>
  usable ? `${pileCardLabel(face)}, can be used` : pileCardLabel(face);

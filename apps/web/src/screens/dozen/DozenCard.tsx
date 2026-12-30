import type { JSX } from 'react';

import { type Color, type DozenViewSlot, dozenColor } from '@milestones/engine';

import { ColorShape } from '../../cards/Shapes';
import styles from './DozenTable.module.css';

const INK: Record<Color, string> = {
  amber: 'var(--color-card-ink-amber)',
  teal: 'var(--color-card-ink-teal)',
  violet: 'var(--color-card-ink-violet)',
  coral: 'var(--color-card-ink-coral)',
};

export function slotWord(slot: DozenViewSlot): string {
  if (slot === null) return 'empty';
  return slot === 'down' ? 'face down' : String(slot.value);
}

export function DozenCardFace(props: {
  slot: DozenViewSlot;
  small?: boolean;
  usable?: boolean;
  lifted?: boolean;
}): JSX.Element {
  const { slot, small } = props;
  const kind = slot === null ? styles.gone : slot === 'down' ? styles.back : styles.face;
  const color = slot !== null && slot !== 'down' ? dozenColor(slot.value) : null;
  return (
    <span
      className={`${styles.card} ${kind} ${small ? styles.small : ''}`}
      style={color === null ? undefined : { color: INK[color] }}
      data-usable={props.usable || undefined}
      data-lifted={props.lifted || undefined}
      data-face
      data-value={slot !== null && slot !== 'down' ? slot.value : undefined}
      aria-hidden="true"
    >
      {color !== null && slot !== null && slot !== 'down' && (
        <>
          {slot.value}
          {!small && (
            <span className={styles.shape}>
              <ColorShape color={color} size={12} fill={INK[color]} />
            </span>
          )}
        </>
      )}
    </span>
  );
}

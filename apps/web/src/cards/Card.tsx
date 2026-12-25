import type { CSSProperties, JSX } from 'react';

import { type Color, type Face, type Side } from '@milestones/engine';

import styles from './Card.module.css';
import { BlockMark, ColorShape, FlipMark, StarMark, WildMark } from './Shapes';

/** How a card is drawn: the engine face plus the side in play decides the
 *  style, following the kinds of docs/design/Card.dc.html. */
type CardKind = 'number' | 'star' | 'wildnum' | 'wildstar' | 'wild' | 'block' | 'back';

/** Dark ink per color, for the text and shapes of a paper face. The tokens
 *  hold the values of docs/design/Card.dc.html. */
const INK: Record<Color, string> = {
  amber: 'var(--color-card-ink-amber)',
  teal: 'var(--color-card-ink-teal)',
  violet: 'var(--color-card-ink-violet)',
  coral: 'var(--color-card-ink-coral)',
};

/** Card background per kind, as tokens of docs/design/Card.dc.html. */
const BACKGROUND: Record<CardKind, string> = {
  number: 'var(--color-paper)',
  star: 'var(--color-paper)',
  wild: 'var(--color-card-wild-face)',
  block: 'var(--color-card-block-face)',
  back: 'var(--color-card-back-face)',
  wildnum: 'var(--color-card-wild-side)',
  wildstar: 'var(--color-card-wild-side)',
};

/** The light text and marks on a dark card face. */
const PAPER_INK = 'var(--color-text)';

export type CardProps = {
  /** The face to draw. `null` draws the card back. */
  face: Face | null;
  /** `'wild'` draws the dark wild-side style of a Flip card. Default `'color'`. */
  side?: Side;
  /** The width of the card in px. The height follows width x 80 / 56. Default 56. */
  width?: number;
  raised?: boolean;
  selected?: boolean;
  /** A hand card that can be used now: its name says so. The wrapper of the
   *  card draws the `UsablePointer`. */
  usable?: boolean;
  /** The number a wild stands for in a run: the card shows it. */
  standsFor?: number;
  onClick?: () => void;
  /** A tappable card that cannot be tapped now. */
  disabled?: boolean;
  /** The key of the card on the table, by which motion/ follows it. */
  motion?: string;
};

/** The accessible name of a face: "teal 7", "wild", "block", "card back",
 *  "teal star", "wild 7". A flip face adds ", flip card". */
export function cardLabel(face: Face | null): string {
  if (face === null) {
    return 'card back';
  }
  switch (face.kind) {
    case 'number': {
      const base = face.color === null ? `wild ${face.value}` : `${face.color} ${face.value}`;
      return face.flip ? `${base}, flip card` : base;
    }
    case 'wild': {
      const base = face.color === null ? 'wild' : `${face.color} star`;
      return face.flip ? `${base}, flip card` : base;
    }
    case 'block': {
      return 'block';
    }
  }
}

/** The style of a card: the engine face plus the side in play. */
function kindOf(face: Face | null, side: Side): CardKind {
  if (face === null) {
    return 'back';
  }
  switch (face.kind) {
    case 'number': {
      // A number without a color is only on the wild side of a Flip card.
      return face.color === null ? 'wildnum' : 'number';
    }
    case 'wild': {
      if (face.color !== null) {
        return 'star';
      }
      return side === 'wild' ? 'wildstar' : 'wild';
    }
    case 'block': {
      return 'block';
    }
  }
}

/** How far a raised card and its pointer stand above the others, in px. */
export const LIFT = 14;

/** The small gold pointer above a card that can be used now: a shape of its
 *  own, apart from the gold edge of a selected card. The parent is positioned
 *  and holds the card; `raised` matches the card's. */
export function UsablePointer(props: { raised?: boolean }): JSX.Element {
  return (
    <svg
      className={styles.usablePointer}
      style={{ top: props.raised === true ? -9 - LIFT : -9 }}
      width="12"
      height="8"
      viewBox="0 0 12 8"
      aria-hidden="true"
    >
      <path d="M0 0 H12 L6 8 Z" />
    </svg>
  );
}

export function Card(props: CardProps): JSX.Element {
  const { face, side = 'color', width = 56, raised = false, selected = false, onClick } = props;
  const kind = kindOf(face, side);
  const paper = kind === 'number' || kind === 'star';

  // Sizes follow docs/design/Card.dc.html, at any width.
  const pad = Math.max(2, Math.round(width * 0.08));
  const num = Math.round(width * 0.5);
  const corner = Math.max(8, Math.round(width * 0.2));
  const icon = Math.max(6, Math.round(width * 0.2));
  const mini = Math.max(4, Math.round(width * 0.12));
  const bigIcon = Math.round(width * 0.46);
  const labelSize = Math.max(6, Math.round(width * 0.14));
  const flipSize = Math.max(9, Math.round(width * 0.24));
  const showLabel = width >= 40;

  const rootStyle: CSSProperties = {
    width,
    height: Math.round((width * 80) / 56),
    borderRadius: Math.max(3, Math.round(width * 0.12)),
    background: BACKGROUND[kind],
    borderWidth: selected ? 2 : 1,
    borderStyle: 'solid',
    borderColor: selected
      ? 'var(--color-gold)'
      : paper
        ? 'var(--color-card-border)'
        : 'var(--color-card-border-dark)',
    // A transform lifts the card and moves nothing else.
    transform: raised ? `translateY(-${LIFT}px)` : undefined,
  };

  let content: JSX.Element;
  if (face === null) {
    // The card back: the milestone marker, in gold on ink navy.
    content = (
      <div
        className={styles.backInner}
        aria-hidden="true"
        style={{ inset: pad, borderRadius: Math.max(2, Math.round(width * 0.08)) }}
      >
        <svg
          width={bigIcon}
          height={bigIcon}
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth={1.8}
          strokeLinejoin="round"
        >
          <path d="M7 21 V10 A5 5 0 0 1 17 10 V21 Z" />
          <path d="M4 21 H20" />
          <path d="M10 13 H14" />
        </svg>
      </div>
    );
  } else if (face.kind === 'number') {
    // A number face. Color null is the Flip wild side: the dark face with the
    // white number and the four-shape mark.
    const ink = face.color === null ? PAPER_INK : INK[face.color];
    content = (
      <>
        <div
          className={styles.corner}
          aria-hidden="true"
          style={{ top: pad, left: pad, fontSize: corner, color: ink }}
        >
          <span>{face.value}</span>
          {face.color !== null && <ColorShape color={face.color} size={icon} fill={ink} />}
        </div>
        <div
          className={styles.center}
          aria-hidden="true"
          style={{ fontSize: num, color: ink, letterSpacing: '-0.02em' }}
        >
          <span>{face.value}</span>
        </div>
        <div className={styles.mark} aria-hidden="true" style={{ right: pad, bottom: pad }}>
          {face.color === null ? (
            <WildMark size={mini * 2 + 1} />
          ) : (
            <ColorShape color={face.color} size={icon} fill={ink} />
          )}
        </div>
      </>
    );
  } else if (face.kind === 'wild') {
    if (face.color !== null) {
      // The Flip color-side Star: any number, but its color is fixed.
      const ink = INK[face.color];
      content = (
        <>
          <div className={styles.center} aria-hidden="true" style={{ gap: pad }}>
            <StarMark size={bigIcon} fill={ink} />
            {showLabel && (
              <span className={styles.label} style={{ fontSize: labelSize, color: ink }}>
                STAR
              </span>
            )}
          </div>
          <div className={styles.mark} aria-hidden="true" style={{ top: pad, left: pad }}>
            <ColorShape color={face.color} size={icon} fill={ink} />
          </div>
        </>
      );
    } else if (side === 'wild') {
      // The Flip wild-side Star: any number and any color, on the dark face.
      content = (
        <div className={styles.center} aria-hidden="true" style={{ gap: pad }}>
          <StarMark size={bigIcon} fill={PAPER_INK} />
          {showLabel && (
            <span className={styles.label} style={{ fontSize: labelSize }}>
              STAR
            </span>
          )}
        </div>
      );
    } else {
      // Wild (Classic and Express): all four shapes.
      content = (
        <div className={styles.center} aria-hidden="true" style={{ gap: pad }}>
          <WildMark size={icon * 2 + 2} />
          {showLabel && (
            <span className={styles.label} style={{ fontSize: labelSize }}>
              WILD
            </span>
          )}
        </div>
      );
    }
  } else {
    content = (
      <div className={styles.center} aria-hidden="true" style={{ gap: pad }}>
        <BlockMark size={bigIcon} />
        {showLabel && (
          <span className={styles.label} style={{ fontSize: labelSize }}>
            BLOCK
          </span>
        )}
      </div>
    );
  }

  const badge =
    face !== null && face.kind !== 'block' && face.flip ? (
      <div
        className={styles.flipBadge}
        aria-hidden="true"
        style={{ top: pad, right: pad, width: flipSize, height: flipSize }}
      >
        <FlipMark size={Math.round(flipSize * 0.7)} />
      </div>
    ) : null;

  const { standsFor } = props;
  const stands =
    standsFor === undefined ? null : (
      <span
        className={styles.standsFor}
        data-stands
        aria-hidden="true"
        style={{ fontSize: Math.max(10, Math.round(width * 0.24)) }}
      >
        {standsFor}
      </span>
    );

  const label =
    standsFor === undefined
      ? cardLabel(face)
      : cardLabel(face).replace(/^[^,]*/, (base) => `${base} as ${standsFor}`);
  const name = props.usable === true ? `${label}, can be used` : label;
  if (onClick !== undefined) {
    return (
      <button
        type="button"
        className={`${styles.card} ${styles.button}`}
        style={rootStyle}
        data-card={props.motion}
        aria-label={name}
        aria-pressed={selected}
        disabled={props.disabled}
        onClick={onClick}
      >
        {content}
        {badge}
        {stands}
      </button>
    );
  }
  return (
    <div
      role="img"
      aria-label={name}
      className={styles.card}
      style={rootStyle}
      data-card={props.motion}
    >
      {content}
      {badge}
      {stands}
    </div>
  );
}

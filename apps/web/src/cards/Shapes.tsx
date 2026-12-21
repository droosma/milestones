import { useId } from 'react';
import type { JSX } from 'react';

import { COLORS, type Color } from '@milestones/engine';

export const SHAPE_NAME: Record<Color, 'circle' | 'triangle' | 'diamond' | 'square'> = {
  amber: 'circle',
  teal: 'triangle',
  violet: 'diamond',
  coral: 'square',
};

// Paths come from docs/design/Card.dc.html (24 x 24 viewBox).
export const SHAPE_PATH: Record<Color, string> = {
  amber: 'M12 5 A7 7 0 1 1 11.99 5 Z',
  teal: 'M12 4 L20.5 19 H3.5 Z',
  violet: 'M12 3 L20 12 L12 21 L4 12 Z',
  coral: 'M5 5 H19 V19 H5 Z',
};

// The fills are the card color tokens of styles/tokens.css, so a color lives
// in one place. They go through the style property, which resolves var().
const COLOR_FILL: Record<Color, string> = {
  amber: 'var(--color-card-amber)',
  teal: 'var(--color-card-teal)',
  violet: 'var(--color-card-violet)',
  coral: 'var(--color-card-coral)',
};

const STAR_PATH =
  'M12 2.5 L14.9 8.6 L21.5 9.3 L16.6 13.8 L18 20.4 L12 17 L6 20.4 L7.4 13.8 L2.5 9.3 L9.1 8.6 Z';

// The wild mark gives each color its own quadrant of the 24x24 viewBox, like
// the 2x2 grid in docs/design/Card.dc.html.
const WILD_QUADRANT: Record<Color, { x: number; y: number }> = {
  amber: { x: 0, y: 0 },
  teal: { x: 12, y: 0 },
  violet: { x: 0, y: 12 },
  coral: { x: 12, y: 12 },
};

export function ColorShape(props: {
  color: Color;
  size: number;
  fill?: string;
  title?: string;
}): JSX.Element {
  const { color, size, fill, title } = props;
  const titleId = useId();
  const name = title ?? `${color} ${SHAPE_NAME[color]}`;
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" role="img" aria-labelledby={titleId}>
      <title id={titleId}>{name}</title>
      <path d={SHAPE_PATH[color]} style={{ fill: fill ?? COLOR_FILL[color] }} />
    </svg>
  );
}

export function WildMark(props: { size: number; title?: string }): JSX.Element {
  const { size, title } = props;
  const titleId = useId();
  const name = title ?? 'wild';
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" role="img" aria-labelledby={titleId}>
      <title id={titleId}>{name}</title>
      {COLORS.map((color) => (
        <g
          key={color}
          transform={`translate(${WILD_QUADRANT[color].x} ${WILD_QUADRANT[color].y}) scale(0.5)`}
        >
          <path d={SHAPE_PATH[color]} style={{ fill: COLOR_FILL[color] }} />
        </g>
      ))}
    </svg>
  );
}

export function StarMark(props: { size: number; fill?: string; title?: string }): JSX.Element {
  const { size, fill, title } = props;
  const titleId = useId();
  const name = title ?? 'star';
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" role="img" aria-labelledby={titleId}>
      <title id={titleId}>{name}</title>
      <path d={STAR_PATH} style={{ fill: fill ?? 'currentColor' }} />
    </svg>
  );
}

export function BlockMark(props: { size: number; title?: string }): JSX.Element {
  const { size, title } = props;
  const titleId = useId();
  const name = title ?? 'block';
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      role="img"
      aria-labelledby={titleId}
      fill="none"
      stroke="currentColor"
      strokeWidth={2.4}
      strokeLinecap="round"
    >
      <title id={titleId}>{name}</title>
      <circle cx="12" cy="12" r="8.5" />
      <path d="M6.5 17.5 L17.5 6.5" />
    </svg>
  );
}

export function FlipMark(props: { size: number; title?: string }): JSX.Element {
  const { size, title } = props;
  const titleId = useId();
  const name = title ?? 'flip card';
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      role="img"
      aria-labelledby={titleId}
      fill="none"
      stroke="currentColor"
      strokeWidth={2.6}
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <title id={titleId}>{name}</title>
      <path d="M4.5 11 A7.5 7.5 0 0 1 18 7" />
      <path d="M18.5 3 V7.5 H14" />
      <path d="M19.5 13 A7.5 7.5 0 0 1 6 17" />
      <path d="M5.5 21 V16.5 H10" />
    </svg>
  );
}

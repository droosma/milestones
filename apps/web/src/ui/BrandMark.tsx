import type { JSX } from 'react';

/** The mark of Milestones: a milestone beside a road, in the gold accent. */
export function BrandMark(props: { size: number }): JSX.Element {
  return (
    <svg
      width={props.size}
      height={props.size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="var(--color-gold)"
      strokeWidth="1.8"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M7 21 V10 A5 5 0 0 1 17 10 V21 Z" />
      <path d="M4 21 H20" />
      <path d="M10 13 H14" />
    </svg>
  );
}

import { type JSX } from 'react';

import { type Side } from '@milestones/engine';

import { FlipMark } from '../../cards/Shapes';
import styles from './Table.module.css';

/** The flip status of the table header, as docs/design/Flip.dc.html draws
 *  it: the "WILD SIDE" banner, a gold pill on the dark wild-side colour with
 *  the flip mark. It renders nothing on the color side: only the Flip profile
 *  ever reaches the wild side, so every other mode shows no banner. The last
 *  event of the hand rides along in the banner's accessible name; the event
 *  itself lies on the discard pile. */
export function FlipStatus(props: { side: Side; lastEvent: string | null }): JSX.Element | null {
  if (props.side !== 'wild') {
    return null;
  }
  return (
    <div
      className={styles.flipBanner}
      role="img"
      aria-label={props.lastEvent === null ? 'WILD SIDE' : `WILD SIDE: ${props.lastEvent}`}
    >
      <span aria-hidden="true">
        <FlipMark size={13} />
      </span>
      <span>WILD SIDE</span>
    </div>
  );
}

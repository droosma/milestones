import type { JSX } from 'react';

import type { ListedModeId } from '@milestones/engine';
import { PACE_TEXT, versionTitle } from '@milestones/protocol';

import styles from './GameName.module.css';
import { modeName } from './modes';

/** The tag of the slow game: a calendar mark and its name, so that it is
 *  recognized without its color too. A live game has no tag. */
export function AnytimeTag(): JSX.Element {
  return (
    <span className={styles.tag}>
      <svg
        className={styles.mark}
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2.2"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
      >
        <path d="M4 6 H20 V20 H4 Z M4 10.5 H20 M8.5 3.5 V7.5 M15.5 3.5 V7.5" />
      </svg>
      {PACE_TEXT.relaxed}
    </span>
  );
}

/** How a screen names a game: the mode, "Race" for a race, and the tag of the
 *  slow game, e.g. "Milestones · Express · Race · Anytime". A table header is
 *  `short`: the version alone. */
export function GameName({
  mode,
  race,
  anytime,
  short,
}: {
  mode: ListedModeId;
  race?: boolean | undefined;
  anytime: boolean;
  short?: boolean;
}): JSX.Element {
  return (
    <>
      {short ? versionTitle(mode, race) : modeName(mode, race)}
      {anytime && (
        <>
          {' · '}
          <AnytimeTag />
        </>
      )}
    </>
  );
}

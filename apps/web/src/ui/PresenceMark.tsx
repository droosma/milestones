import type { JSX } from 'react';

import type { Presence } from '@milestones/protocol';

import styles from './PresenceMark.module.css';

const WORDS: Record<Presence, string> = { online: 'Online', 'in-game': 'In a game' };

/** That a friend is online or in a game: a dot, always with its words. */
export function PresenceMark({ presence }: { presence: Presence }): JSX.Element {
  return (
    <span className={styles.mark}>
      <span className={presence === 'online' ? styles.online : styles.inGame} aria-hidden="true" />
      {WORDS[presence]}
    </span>
  );
}

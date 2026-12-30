import { TITLES } from '@milestones/protocol';
import type { JSX } from 'react';

import styles from '../CardsScreen.module.css';
import { DozenRules } from './DozenRules';

export function DozenCards(): JSX.Element {
  return (
    <section className={styles.game} aria-labelledby="dozen-deck">
      <h2 className={styles.sectionTitle} id="dozen-deck">
        {TITLES.games.dozen}
      </h2>
      <DozenRules />
    </section>
  );
}

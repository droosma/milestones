import { TITLES } from '@milestones/protocol';
import type { JSX } from 'react';

import styles from '../CardsScreen.module.css';
import { PileRules } from './PileRules';

export function PileCards(): JSX.Element {
  return (
    <section className={styles.game} aria-labelledby="pileup-deck">
      <h2 className={styles.sectionTitle} id="pileup-deck">
        {TITLES.games.pileup}
      </h2>
      <PileRules />
    </section>
  );
}

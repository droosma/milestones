import { TITLES } from '@milestones/protocol';
import type { JSX } from 'react';

import styles from '../CardsScreen.module.css';
import { StepupRules } from './StepupRules';

export function StepupCards(): JSX.Element {
  return (
    <section className={styles.game} aria-labelledby="stepup-deck">
      <h2 className={styles.sectionTitle} id="stepup-deck">
        {TITLES.games.stepup}
      </h2>
      <StepupRules />
    </section>
  );
}

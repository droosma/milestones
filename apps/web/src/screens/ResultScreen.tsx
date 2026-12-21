import { useMemo, useState } from 'react';
import type { JSX } from 'react';

import { createFakeGameClient } from '../data/game';
import { navigate } from '../router';
import { MODES } from './modes';
import styles from './ResultScreen.module.css';

/** The rating change with its sign: "+14" when the game added rating
 *  points, "-8" when it took them away. */
function formatRatingChange(change: number): string {
  return change > 0 ? `+${change}` : `${change}`;
}

/** The result screen of docs/design/Result.dc.html: the headline, the mode
 *  line, the penalty points per hand with the totals, the rating change and
 *  the two ways out: Rematch, which waits until both players accept, and
 *  Back to home. */
export function ResultScreen(props: { scene: string }): JSX.Element {
  // One fake client per scene, rebuilt only when the scene changes.
  const client = useMemo(() => createFakeGameClient(props.scene), [props.scene]);
  const view = client.view();
  const result = client.result();
  // Rematch only asks: the game restarts when both players accept, so the
  // screen stays and shows the waiting text.
  const [waiting, setWaiting] = useState(false);

  if (result === null) {
    return (
      <div className={styles.screen}>
        <h1 className={styles.title}>No finished game</h1>
        <p className={styles.meta}>This game is still in play.</p>
      </div>
    );
  }

  const youTotal = result.hands.reduce((sum, hand) => sum + hand.you, 0);
  const opponentTotal = result.hands.reduce((sum, hand) => sum + hand.opponent, 0);
  const headline = result.winner === 'you' ? 'You win!' : `${view.opponent.name} wins`;

  return (
    <div className={styles.screen}>
      <section className={styles.headline}>
        <div className={styles.trophy}>
          <svg
            width="38"
            height="38"
            viewBox="0 0 24 24"
            fill="none"
            stroke="var(--color-on-gold)"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <path d="M8 4 H16 V9 A4 4 0 0 1 8 9 Z" />
            <path d="M8 6 H5 A3 3 0 0 0 8 10 M16 6 H19 A3 3 0 0 1 16 10" />
            <path d="M12 13 V17 M8.5 20 H15.5 L14.5 17 H9.5 Z" />
          </svg>
        </div>
        <h1 className={styles.title}>{headline}</h1>
        <p className={styles.meta}>
          {MODES[view.mode].name} · {result.hands.length} hands · {result.minutes} min
        </p>
      </section>

      <section className={styles.hands} aria-label="Penalty points per hand">
        <div className={styles.handHead}>
          <span>Hand</span>
          <span>You</span>
          <span>{view.opponent.name}</span>
        </div>
        <ul className={styles.handList}>
          {result.hands.map((hand, index) => (
            <li className={styles.handRow} key={index}>
              <span>Hand {index + 1}</span>
              <span>{hand.you}</span>
              <span>{hand.opponent}</span>
            </li>
          ))}
        </ul>
        <div className={styles.totalRow}>
          <span>Total</span>
          <span>{youTotal}</span>
          <span>{opponentTotal}</span>
        </div>
      </section>

      <section className={styles.rating} aria-label="Rating change">
        <span className={styles.ratingLabel}>Rating change</span>
        <span className={styles.ratingDelta}>{formatRatingChange(result.ratingChange)}</span>
      </section>

      <div className={styles.spacer} />

      <div className={styles.actions}>
        <button
          type="button"
          className={styles.homeButton}
          onClick={() => {
            navigate({ screen: 'home' });
          }}
        >
          Back to home
        </button>
        <button
          type="button"
          className={styles.rematchButton}
          disabled={waiting}
          onClick={() => {
            setWaiting(true);
          }}
        >
          {waiting ? `Waiting for ${view.opponent.name}…` : 'Rematch'}
        </button>
      </div>
    </div>
  );
}

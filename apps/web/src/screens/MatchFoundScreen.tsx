import { useEffect, useState } from 'react';
import type { JSX } from 'react';

import { type ProfileId, getProfile } from '@milestones/engine';

import { motionSwitch } from '../motion/preference';
import { type PlayerCard, useAccount } from '../data/account';
import { navigate } from '../router';
import { Avatar } from '../ui/Avatar';
import { MODES } from './modes';
import styles from './MatchFoundScreen.module.css';

/** The length of the coin flip in milliseconds: the result shows after a
 *  1.2 s CSS flip, as the design describes. */
const TOSS_MS = 1200;

/** Who takes hand 1 of the fake match, until the server tosses the coin
 *  (DESIGN.md section 2, step 6): Standard and Flip start with you, Express
 *  starts with the opponent. */
export function fakeCoinToss(mode: ProfileId): 'you' | 'opponent' {
  return mode === 'express' ? 'opponent' : 'you';
}

/** True when the user asked the system or the switch on Stats for less motion.
 *  jsdom has no matchMedia, so check that it exists first. */
function prefersReducedMotion(): boolean {
  return (
    !motionSwitch() ||
    (typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches)
  );
}

/** One of the two player cards: the avatar with the initials, the name, the
 *  rating and the Reliability, Pace and Games rows of the design. */
function PlayerCard(props: { player: PlayerCard; highlight: boolean }): JSX.Element {
  const { player, highlight } = props;
  return (
    <div className={highlight ? styles.playerCardHighlight : styles.playerCard}>
      <Avatar initials={player.initials} color={player.avatarColor} size={64} />
      <div className={styles.playerName}>{player.name}</div>
      <div className={styles.playerRating}>{player.rating}</div>
      <div className={styles.statRows}>
        <div className={styles.statRow}>
          <span className={styles.statLabel}>Reliability</span>
          <span className={styles.statValue}>{player.reliability}</span>
        </div>
        <div className={styles.statRow}>
          <span className={styles.statLabel}>Pace</span>
          <span className={styles.statValue}>{player.pace}</span>
        </div>
        <div className={styles.statRow}>
          <span className={styles.statLabel}>Games</span>
          <span className={styles.statValue}>{player.games}</span>
        </div>
      </div>
    </div>
  );
}

/** The match found screen of docs/design/MatchFound.dc.html: the two players
 *  of the fake match, the coin toss that decides who starts, the deal of the
 *  first hand and the way to the table. */
export function MatchFoundScreen(props: { mode: ProfileId }): JSX.Element {
  const { mode } = props;
  const account = useAccount();
  const me = account.me();
  const opponent = account.opponentFor(mode);
  const modeInfo = MODES[mode];
  const handSize = getProfile(mode).handSize;
  const starter = fakeCoinToss(mode);
  const resultText = starter === 'you' ? 'You start' : `${opponent.name} starts`;
  // DESIGN.md section 2, step 6: the starting player alternates each hand, so
  // the player who does not start hand 1 starts hand 2.
  const nextStarter = starter === 'you' ? `${opponent.name} starts hand 2.` : 'You start hand 2.';
  // Reduced motion skips the flip: the result shows at once.
  const [revealed, setRevealed] = useState<boolean>(() => prefersReducedMotion());

  useEffect(() => {
    if (prefersReducedMotion()) {
      return; // nothing to wait for
    }
    const timer = setTimeout(() => {
      setRevealed(true);
    }, TOSS_MS);
    return () => {
      clearTimeout(timer);
    };
  }, []);

  return (
    <div className={styles.screen}>
      <p className={styles.header}>{modeInfo.name} · opponent found</p>

      <section className={styles.players} aria-label="The two players">
        <PlayerCard player={me} highlight />
        <PlayerCard player={opponent} highlight={false} />
      </section>

      <section className={styles.toss} aria-label="Coin toss">
        <div className={styles.tossLabel}>Coin toss</div>
        <div className={revealed ? styles.coin : `${styles.coin} ${styles.coinFlipping}`}>
          <svg
            width="60"
            height="60"
            viewBox="0 0 24 24"
            fill="none"
            stroke="var(--color-on-gold)"
            strokeWidth="1.8"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <path d="M7 21 V10 A5 5 0 0 1 17 10 V21 Z" />
            <path d="M4 21 H20" />
            <path d="M10 13 H14" />
          </svg>
        </div>
        <div className={styles.result} aria-live="polite">
          {revealed ? (
            <>
              <h1 className={styles.resultText}>{resultText}</h1>
              <p className={styles.tossSubtitle}>Stone side up. {nextStarter}</p>
            </>
          ) : (
            <p className={styles.tossing}>Tossing the coin…</p>
          )}
        </div>
      </section>

      <div className={styles.spacer} />

      <div className={styles.dealing}>
        <div className={styles.dealBar}>
          <div className={styles.dealFill} />
        </div>
        <span>Dealing {handSize} cards</span>
      </div>
      <button
        type="button"
        className={styles.tableButton}
        onClick={() => {
          navigate({
            screen: 'table',
            scene: mode === 'flip' ? 'flip-wild' : 'standard-hand3',
            sheet: null,
          });
        }}
      >
        To the table
      </button>
    </div>
  );
}

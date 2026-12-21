import type { JSX } from 'react';

import { useAccount } from '../data/account';
import { MODES } from './modes';
import styles from './ProfileScreen.module.css';

/** The profile screen of docs/design/Profile.dc.html: the signed-in player
 *  with avatar and record line, one rating card per mode, the reliability
 *  card and the stats list. */
export function ProfileScreen(): JSX.Element {
  const account = useAccount();
  const me = account.me();
  const stats = account.profileStats();

  return (
    <div className={styles.screen}>
      <header className={styles.header}>
        <div className={styles.avatar} style={{ backgroundColor: me.avatarColor }}>
          {me.initials}
        </div>
        <div className={styles.identity}>
          <h1 className={styles.name}>{me.name}</h1>
          <p className={styles.meta}>
            {me.gamesPlayed} games · since {me.since} · {me.region}
          </p>
        </div>
      </header>

      <section aria-label="Mode ratings">
        <ul className={styles.ratings}>
          {stats.ratings.map((rating) => (
            <li className={styles.ratingCard} key={rating.mode}>
              <div className={styles.ratingMode}>{MODES[rating.mode].name}</div>
              <div className={styles.ratingValue}>{rating.rating}</div>
              <div className={styles.ratingRecord}>{rating.record}</div>
            </li>
          ))}
        </ul>
      </section>

      <section className={styles.reliability} aria-label="Reliability">
        <div className={styles.reliabilityHead}>
          <span className={styles.reliabilityLabel}>Reliability</span>
          <span className={styles.reliabilityScore}>{me.reliability}</span>
        </div>
        <div className={styles.reliabilityTrack}>
          <div className={styles.reliabilityFill} style={{ width: `${me.reliability}%` }} />
        </div>
        <div className={styles.reliabilityStats}>
          <div>
            <div className={styles.reliabilityStatLabel}>Abandoned</div>
            <div className={styles.reliabilityStatValue}>{stats.reliability.abandoned}</div>
          </div>
          <div>
            <div className={styles.reliabilityStatLabel}>Timeout losses</div>
            <div className={styles.reliabilityStatValue}>{stats.reliability.timeoutLosses}</div>
          </div>
          <div>
            <div className={styles.reliabilityStatLabel}>Reconnects</div>
            <div className={styles.reliabilityStatValue}>{stats.reliability.reconnects}</div>
          </div>
        </div>
      </section>

      <section className={styles.stats} aria-label="Stats">
        <ul className={styles.statsList}>
          {stats.stats.map(([label, value]) => (
            <li className={styles.statRow} key={label}>
              <span className={styles.statLabel}>{label}</span>
              <span className={styles.statValue}>{value}</span>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}

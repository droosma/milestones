import { useState } from 'react';
import type { JSX } from 'react';

import { useAccount } from '../data/account';
import { usePlayer } from '../data/player';
import { Avatar } from '../ui/Avatar';
import { MODES } from './modes';
import { NameSheet } from './NameSheet';
import styles from './ProfileScreen.module.css';

/** The first letters of the first two words of a name. */
function initialsOf(name: string): string {
  return name
    .split(/\s+/)
    .slice(0, 2)
    .map((word) => Array.from(word)[0] ?? '')
    .join('')
    .toUpperCase();
}

/** The profile screen of docs/design/Profile.dc.html: the signed-in player
 *  with avatar and record line, one rating card per mode, the reliability
 *  card and the stats list. */
export function ProfileScreen(): JSX.Element {
  const account = useAccount();
  const me = account.me();
  const stats = account.profileStats();
  const { state, rename, signOut } = usePlayer();
  const [renaming, setRenaming] = useState(false);
  const [signOutFailed, setSignOutFailed] = useState(false);
  // The name is the player's own; the rest is still the sample account.
  const name = state.status === 'signed-in' ? state.player.name : me.name;

  return (
    <div className={styles.screen}>
      <header className={styles.header}>
        <Avatar initials={initialsOf(name)} color={me.avatarColor} size={56} />
        <div className={styles.identity}>
          <h1 className={styles.name}>{name}</h1>
          <p className={styles.meta}>
            {me.gamesPlayed} games · since {me.since} · {me.region}
          </p>
        </div>
        <div className={styles.actions}>
          <button
            type="button"
            className={styles.action}
            onClick={() => {
              setRenaming(true);
            }}
          >
            Change name
          </button>
          <button
            type="button"
            className={styles.action}
            onClick={() => {
              setSignOutFailed(false);
              signOut().catch(() => {
                setSignOutFailed(true);
              });
            }}
          >
            Sign out
          </button>
        </div>
        {signOutFailed && (
          <p className={styles.error} role="alert">
            Sign-out did not work. Try again.
          </p>
        )}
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

      {renaming && (
        <NameSheet
          initial={name}
          hint="This is the name other players see."
          onSubmit={async (entered) => {
            await rename(entered);
            setRenaming(false);
          }}
          onClose={() => {
            setRenaming(false);
          }}
        />
      )}
    </div>
  );
}

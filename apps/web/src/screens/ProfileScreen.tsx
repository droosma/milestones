import { useState } from 'react';
import type { JSX } from 'react';

import { BOT_LEVELS, type ProfileId } from '@milestones/engine';
import { type PlayerStats, versionTitle } from '@milestones/protocol';

import { useAccount } from '../data/account';
import {
  formatPenalty,
  formatPerHand,
  formatRate,
  formatReconnects,
  formatTurnTime,
} from '../data/format';
import { initials } from '../data/game';
import { usePlayer } from '../data/player';
import { setMotionSwitch, useMotionSwitch } from '../motion/preference';
import { InstallOffer } from '../pwa/InstallOffer';
import { SoundSwitch } from '../sound/SoundSwitch';
import { useMyGames, useStats } from '../data/stats';
import { Avatar } from '../ui/Avatar';
import { useSizes } from '../ui/useSizes';
import { DeleteAccountSheet } from './DeleteAccountSheet';
import { LEVELS } from './modes';
import { NameSheet } from './NameSheet';
import { NotificationSetting } from './NotificationSetting';
import styles from './ProfileScreen.module.css';
import { RematchRequests } from './RematchRequests';

/** The order of the mode cards, as in docs/design/Profile.dc.html. */
const MODE_ORDER: ProfileId[] = ['express', 'flip', 'standard'];

const gameCount = (games: number): string => `${games} ${games === 1 ? 'game' : 'games'}`;

const joinMonth = new Intl.DateTimeFormat('en-GB', { month: 'long' });

const statRows = (stats: PlayerStats): [string, string][] => [
  ['Median turn time', formatTurnTime(stats.medianTurnMs)],
  ['Milestones per hand', formatPerHand(stats.milestonesPerHand)],
  ['Avg penalty per hand', formatPenalty(stats.penaltyPerHand)],
  // One decimal, as in the design; `–` when there is nothing to divide by.
  ['Hits per game', stats.hitsPerGame?.toFixed(1) ?? '–'],
  ['Blocks played / received', `${stats.blocksPlayed} / ${stats.blocksReceived}`],
  [
    'Win rate starting first / second',
    `${formatRate(stats.winRateStarting)} / ${formatRate(stats.winRateSecond)}`,
  ],
  ['Longest win streak', String(stats.longestWinStreak)],
];

/** The mode cards and the finishing card of a player with games. */
function Numbers({ stats }: { stats: PlayerStats }): JSX.Element {
  return (
    <>
      <section aria-label="Modes">
        <ul className={styles.modes}>
          {MODE_ORDER.map((mode) => (
            <li className={styles.modeCard} key={mode}>
              <div className={styles.modeName}>{versionTitle(mode)}</div>
              <div className={styles.modeRecord}>
                {stats.modes[mode].wins} W · {stats.modes[mode].losses} L
              </div>
              <div className={styles.modeGames}>{gameCount(stats.modes[mode].games)}</div>
            </li>
          ))}
          {stats.modes.pileup.games > 0 && (
            <li className={`${styles.modeCard} ${styles.modeLine}`}>
              <div className={styles.modeName}>{versionTitle('pileup')}</div>
              <div className={styles.modeRecord}>
                {stats.modes.pileup.wins} W · {stats.modes.pileup.losses} L
              </div>
              <div className={styles.modeGames}>{gameCount(stats.modes.pileup.games)}</div>
            </li>
          )}
        </ul>
      </section>

      <section className={styles.finishing} aria-label="Finishing games">
        <h2 className={styles.finishingLabel}>Finishing games</h2>
        <div className={styles.finishingStats}>
          <div>
            <div className={styles.finishingStatLabel}>Strikes</div>
            <div className={styles.finishingStatValue}>{stats.strikes}</div>
            <div className={styles.finishingStatHint}>
              Games that ended because you did not respond
            </div>
          </div>
          <div>
            <div className={styles.finishingStatLabel}>Reconnects</div>
            <div className={styles.finishingStatValue}>
              {formatReconnects(stats.reconnects, stats.drops)}
            </div>
          </div>
        </div>
      </section>
    </>
  );
}

/** The stats list of a player with games. */
function StatList({ stats }: { stats: PlayerStats }): JSX.Element {
  return (
    <section className={styles.stats} aria-label="Stats">
      <ul className={styles.statsList}>
        {statRows(stats).map(([label, value]) => (
          <li className={styles.statRow} key={label}>
            <span className={styles.statLabel}>{label}</span>
            <span className={styles.statValue}>{value}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** The switch that turns motion and vibration off on this device. */
function MotionSwitch(): JSX.Element {
  const on = useMotionSwitch();
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      className={styles.motion}
      onClick={() => {
        setMotionSwitch(!on);
      }}
    >
      Motion and vibration
      <span className={styles.motionTrack} aria-hidden="true" />
    </button>
  );
}

/** The switch "Show friends when I am online", kept by the server. */
function OnlineSwitch(): JSX.Element | null {
  const { state, setShowOnline } = usePlayer();
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  if (state.status !== 'signed-in') return null;
  const on = state.player.showOnline;

  async function toggle(): Promise<void> {
    setBusy(true);
    setFailed(false);
    try {
      await setShowOnline(!on);
    } catch {
      setFailed(true);
    }
    setBusy(false);
  }

  return (
    <>
      <button
        type="button"
        role="switch"
        aria-checked={on}
        className={styles.motion}
        disabled={busy}
        onClick={() => {
          void toggle();
        }}
      >
        Show friends when I am online
        <span className={styles.motionTrack} aria-hidden="true" />
      </button>
      {failed && (
        <p className={styles.meta} role="alert">
          Could not change it. Try again.
        </p>
      )}
    </>
  );
}

/** The profile screen of docs/design/Profile.dc.html: the signed-in player
 *  with avatar, games count and join month, one record card per mode, the
 *  finishing games card, the stats list and the way to delete the account. */
export function ProfileScreen(): JSX.Element {
  // `useStats()` loads on mount, so a new key is how "Try again" loads again.
  const [attempt, setAttempt] = useState(0);
  return (
    <Profile
      key={attempt}
      onRetry={() => {
        setAttempt((count) => count + 1);
      }}
    />
  );
}

function Profile({ onRetry }: { onRetry: () => void }): JSX.Element {
  const { avatarColor } = useAccount().me();
  const stats = useStats();
  const games = useMyGames();
  const { state, rename, signOut, deleteAccount } = usePlayer();
  const [deleting, setDeleting] = useState(false);
  const [renaming, setRenaming] = useState(false);
  const [signOutFailed, setSignOutFailed] = useState(false);
  // Signed out shows the sign-in screen in place of this one.
  const player = state.status === 'signed-in' ? state.player : null;
  const name = player?.name ?? '';
  const { wide } = useSizes();
  const statList =
    stats.status === 'ready' && stats.data.total.games > 0 ? <StatList stats={stats.data} /> : null;

  return (
    <div className={styles.screen}>
      <RematchRequests games={games} />

      {/* A wide window has the stats list in a column of its own, after the
          column with the rest. */}
      <div className={styles.columns}>
        <div className={styles.column}>
          <header className={styles.header}>
            <Avatar initials={initials(name)} color={avatarColor} size={56} />
            <div className={styles.identity}>
              <h1 className={styles.name}>{name}</h1>
              {stats.status === 'ready' && player !== null && (
                <p className={styles.meta}>
                  {gameCount(stats.data.total.games)} · since {joinMonth.format(player.createdAt)}
                </p>
              )}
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

          {stats.status === 'loading' && (
            <p className={styles.notice} role="status">
              Loading your stats…
            </p>
          )}
          {stats.status === 'failed' && (
            <div className={styles.failed}>
              <p className={styles.notice} role="alert">
                Your stats did not load.
              </p>
              <button type="button" className={styles.action} onClick={onRetry}>
                Try again
              </button>
            </div>
          )}
          {stats.status === 'ready' &&
            (stats.data.total.games === 0 ? (
              <p className={styles.notice}>Play your first game to see your stats.</p>
            ) : (
              <Numbers stats={stats.data} />
            ))}

          {stats.status === 'ready' && stats.data.bot.games > 0 && (
            <p className={styles.bot}>
              Against the bot: {gameCount(stats.data.bot.games)} · {stats.data.bot.wins}{' '}
              {stats.data.bot.wins === 1 ? 'win' : 'wins'}
              <br />
              Wins by level:{' '}
              {BOT_LEVELS.map(
                (level) => `${LEVELS[level].name} ${stats.data.botLevels[level].wins}`,
              ).join(' · ')}
            </p>
          )}

          {stats.status === 'ready' && stats.data.group.games > 0 && (
            <p className={styles.bot}>
              With 3 or more players: {gameCount(stats.data.group.games)} · {stats.data.group.wins}{' '}
              {stats.data.group.wins === 1 ? 'win' : 'wins'}
            </p>
          )}

          {!wide && statList}

          <SoundSwitch className={styles.motion!} track={styles.motionTrack!} />

          <MotionSwitch />
          <OnlineSwitch />

          <NotificationSetting />

          <InstallOffer />

          <button
            type="button"
            className={styles.delete}
            onClick={() => {
              setDeleting(true);
            }}
          >
            Delete account
          </button>

          <a className={styles.privacy} href="/privacy.html">
            Privacy
          </a>
        </div>

        {wide && statList}
      </div>

      {deleting && (
        <DeleteAccountSheet
          onDelete={deleteAccount}
          onClose={() => {
            setDeleting(false);
          }}
        />
      )}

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

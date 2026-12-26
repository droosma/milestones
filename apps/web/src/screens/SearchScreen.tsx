import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import type { JSX } from 'react';

import type { ModeId } from '@milestones/engine';

import { useAccount } from '../data/account';
import { TOO_MANY_GAMES, savedBotLevel } from '../data/friendGame';
import { initials } from '../data/game';
import {
  LIVE_BOT_AFTER_MS,
  type LiveMatch,
  type LiveSearch,
  type Refusal,
  createLiveSearch,
} from '../data/liveSearch';
import { usePlayer } from '../data/player';
import { OPPONENT_COLOR } from '../data/gameConnection';
import { motionSwitch } from '../motion/preference';
import { redirect } from '../router';
import { soundSwitch } from '../sound/preference';
import { play } from '../sound/speaker';
import { Avatar } from '../ui/Avatar';
import { BotAvatar } from '../ui/BotAvatar';
import { modeName } from './modes';
import styles from './SearchScreen.module.css';

/** How long "You play Mia" shows before the table opens. */
export const MATCH_MOMENT_MS = 1500;
const VIBRATION_MS = 35;

/** The radius of the ring in its 220 x 220 box, and its length. */
const RADIUS = 104;
const CIRCUMFERENCE = 2 * Math.PI * RADIUS;

const OFFLINE_TEXT = 'The connection dropped. We connect again.';

const REFUSED_TEXT: Record<Refusal, string> = {
  'too-many-games': TOO_MANY_GAMES,
  replaced: 'You are looking for an opponent in another tab or on another device.',
  'not-joined': 'You did not join in time.',
  unavailable: 'Could not search. Try again.',
};

/** A sound and a short vibration, each when it is on. */
function announce(): void {
  if (soundSwitch()) play('your-turn', 1);
  const still = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches === true;
  // A browser refuses to vibrate before the player touched the page.
  if (motionSwitch() && !still && navigator.userActivation?.hasBeenActive !== false) {
    navigator.vibrate?.(VIBRATION_MS);
  }
}

function useVisible(): boolean {
  return useSyncExternalStore(
    (listener) => {
      document.addEventListener('visibilitychange', listener);
      return () => document.removeEventListener('visibilitychange', listener);
    },
    () => document.visibilityState !== 'hidden',
  );
}

/** The page "Looking for an opponent" of a live game (`#/search`), after
 *  docs/design/Searching.dc.html and MatchFound.dc.html. `onLeft` says that the
 *  player left the page while it searched. */
export function SearchScreen(props: {
  mode: ModeId;
  race: boolean;
  onLeft: () => void;
  /** Lets a test pass a fake socket. */
  socketFactory?: (url: string) => WebSocket;
}): JSX.Element {
  const { mode, race, socketFactory } = props;
  const { state, verify } = usePlayer();
  const player = state.status === 'signed-in' ? state.player : null;
  const playerId = player?.id ?? '';
  const name = player?.name ?? '';
  const [search, setSearch] = useState<LiveSearch | null>(null);
  const onLeft = useRef(props.onLeft);
  useEffect(() => {
    onLeft.current = props.onLeft;
  });

  // An effect, not a memo: the search opens a socket, which must be closed.
  useEffect(() => {
    const created = createLiveSearch({
      mode,
      race,
      level: savedBotLevel(),
      playerId,
      name,
      checkSession: verify,
      ...(socketFactory && { socketFactory }),
    });
    setSearch(created);
    return () => {
      const left = created.waits() && !window.location.hash.startsWith('#/search');
      created.stop();
      if (left) onLeft.current();
    };
  }, [mode, race, playerId, name, verify, socketFactory]);

  return search === null ? <></> : <Search search={search} mode={mode} race={race} name={name} />;
}

function Search({
  search,
  mode,
  race,
  name,
}: {
  search: LiveSearch;
  mode: ModeId;
  race: boolean;
  name: string;
}): JSX.Element {
  const { since, sinceSetAt, offline, missed, match, refused } = useSyncExternalStore(
    search.subscribe,
    search.state,
  );
  const visible = useVisible();
  // Whom the player plays, once that is known.
  const opponent = match?.name ?? null;
  const gameId = match?.gameId ?? null;
  const known = opponent === null ? null : gameId;
  const dealt = match?.dealt === true;
  const bot = match?.bot === true;

  useEffect(() => {
    if (known !== null) announce();
  }, [known]);

  useEffect(() => {
    if (opponent === null || visible) return;
    document.title = `You play ${opponent} · Milestones`;
    // It stays until the player is back to see it.
    return () => {
      document.title = 'Milestones';
    };
  }, [opponent, visible]);

  // A page in the background keeps the match until the player is back.
  const wasHidden = useRef(false);
  useEffect(() => {
    if (!visible) wasHidden.current = true;
    if (!dealt || !visible || gameId === null) return;
    // The bot was announced for some seconds already.
    const wait = bot && !wasHidden.current ? 0 : MATCH_MOMENT_MS;
    const timer = setTimeout(() => redirect({ screen: 'game', gameId }), wait);
    return () => clearTimeout(timer);
  }, [dealt, visible, bot, gameId]);

  const cancel = (): void => {
    search.stop();
    redirect({ screen: 'home' });
  };
  const cancelButton = (
    <button type="button" className={styles.button} onClick={cancel}>
      Cancel
    </button>
  );
  const againButton = (
    <button type="button" className={styles.primary} onClick={search.again}>
      Search again
    </button>
  );

  return (
    <div className={styles.screen}>
      <p className={styles.mode}>{modeName(mode, race)} · Live</p>
      {refused !== null ? (
        <>
          <h1 className={styles.message} role="alert">
            {REFUSED_TEXT[refused]}
          </h1>
          <div className={styles.actions}>
            {refused !== 'too-many-games' && againButton}
            <button
              type="button"
              className={styles.button}
              onClick={() => {
                redirect({ screen: 'home' });
              }}
            >
              Home
            </button>
          </div>
        </>
      ) : match !== null && opponent !== null ? (
        <Found match={match} opponent={opponent}>
          {!dealt && (
            <>
              <p className={styles.news} role="status">
                {offline && OFFLINE_TEXT}
              </p>
              <div className={styles.actions}>
                {bot && !match.joining && againButton}
                {cancelButton}
              </div>
            </>
          )}
        </Found>
      ) : (
        <>
          <Ring since={since} sinceSetAt={sinceSetAt} name={name} />
          <p className={styles.news} role="status">
            {offline ? OFFLINE_TEXT : missed && 'Your opponent did not come. We search on'}
          </p>
          <div className={styles.actions}>
            <p className={styles.hint}>
              If nobody is there within a minute, you play Milo, the bot
            </p>
            {cancelButton}
          </div>
        </>
      )}
    </div>
  );
}

/** The ring that fills in the minute a search waits, and the time waited. */
function Ring({
  since,
  sinceSetAt,
  name,
}: {
  since: number;
  sinceSetAt: number;
  name: string;
}): JSX.Element {
  const account = useAccount();
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(timer);
  }, []);
  // The last tick can be older than the message that set `since`.
  const waited = Math.min(LIVE_BOT_AFTER_MS, Math.max(now, sinceSetAt) - since);
  const seconds = Math.floor(waited / 1000);

  return (
    <div className={styles.search}>
      <div className={styles.ring}>
        <svg viewBox="0 0 220 220" aria-hidden="true">
          <circle className={styles.track} cx="110" cy="110" r={RADIUS} />
          <circle
            className={styles.progress}
            cx="110"
            cy="110"
            r={RADIUS}
            strokeDasharray={CIRCUMFERENCE}
            strokeDashoffset={CIRCUMFERENCE * (1 - (seconds * 1000) / LIVE_BOT_AFTER_MS)}
          />
        </svg>
        <Avatar initials={initials(name)} color={account.me().avatarColor} size={72} ariaHidden />
      </div>
      <h1 className={styles.title}>Looking for an opponent</h1>
      <div className={styles.time} role="timer">
        {Math.floor(seconds / 60)}:{String(seconds % 60).padStart(2, '0')}
      </div>
    </div>
  );
}

/** The moment of a match, and of the bot when nobody came. */
function Found({
  match,
  opponent,
  children,
}: {
  match: LiveMatch;
  opponent: string;
  children: React.ReactNode;
}): JSX.Element {
  return (
    <>
      <div className={styles.search}>
        {match.bot ? (
          <BotAvatar size={72} />
        ) : (
          <Avatar initials={initials(opponent)} color={OPPONENT_COLOR} size={72} ariaHidden />
        )}
        <div role="status">
          <h1 className={styles.title}>
            {match.bot
              ? 'Nobody is searching right now. You play Milo, the bot.'
              : `You play ${opponent}`}
          </h1>
        </div>
      </div>
      {children}
    </>
  );
}

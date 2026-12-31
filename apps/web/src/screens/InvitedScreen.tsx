import { useEffect } from 'react';
import type { JSX } from 'react';

import { gameOf } from '@milestones/engine';
import { likeTitle, PACE_TEXT } from '@milestones/protocol';
import { listNames } from '../data/groupNames';
import { useMyGames } from '../data/stats';
import { type LinkWords, navigate, redirect } from '../router';
import { AnytimeTag, GameName } from './GameName';
import styles from './GameScreen.module.css';
import { raceLine } from './modes';

/** What a game link opens before the game: what the link says about it, with
 *  **Play**, which joins, and **No thanks**. A player who has a seat in the game
 *  already, such as the one who made the link, goes straight to it. */
export function InvitedScreen({
  gameId,
  words,
}: {
  gameId: string;
  words: LinkWords;
}): JSX.Element {
  const games = useMyGames();
  // The lists name only the games in which the player has a seat. Without them
  // the page shows: Play then takes the player to their own seat.
  const seated =
    games.status === 'ready' &&
    [...games.data.open, ...games.data.finished].some((game) => game.gameId === gameId);
  const join = (): void => {
    redirect({ screen: 'game', gameId });
  };
  useEffect(() => {
    if (seated) redirect({ screen: 'game', gameId });
  }, [seated, gameId]);

  if (seated || games.status === 'loading') {
    return (
      <div className={styles.screen}>
        <p className={styles.hint} role="status">
          Opening your game…
        </p>
      </div>
    );
  }
  return (
    <div className={styles.screen}>
      <h1 className={styles.title}>
        {words.from === undefined
          ? 'You are invited to a game'
          : `${words.from} invites you to play${words.with ? ` with ${listNames(words.with)}` : ''}`}
      </h1>
      <p className={styles.timeLeft}>
        {words.mode !== undefined ? (
          <GameName mode={words.mode} race={words.race} anytime={words.pace === 'relaxed'} />
        ) : (
          <>
            Race
            {words.pace === 'relaxed' && (
              <>
                {' · '}
                <AnytimeTag />
              </>
            )}
          </>
        )}
      </p>
      {words.mode !== undefined && (
        <p className={styles.like}>{likeTitle(gameOf(words.mode).id)}</p>
      )}
      {words.pace === 'live' && <p className={styles.hint}>{PACE_TEXT.live}</p>}
      {words.race && <p className={styles.hint}>{raceLine(words.mode ?? 'any')}</p>}
      <button type="button" className={styles.copyButton} onClick={join}>
        Play
      </button>
      <button
        type="button"
        className={styles.homeButton}
        onClick={() => {
          navigate({ screen: 'home' });
        }}
      >
        No thanks
      </button>
    </div>
  );
}

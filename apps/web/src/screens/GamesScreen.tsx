import { useState } from 'react';
import type { JSX } from 'react';

import type { FinishedGameItem, MyGames, OpenGameItem } from '@milestones/protocol';

import { formatEndedAt, strikeText } from '../data/format';
import { firstName, initials } from '../data/game';
import { gameName, groupName, turnText } from '../data/groupNames';
import { forgetInvite, sentInvite } from '../data/invite';
import { useKeptResigns } from '../data/keptResign';
import { RESIGNS_LATER } from '../data/offline';
import { usePlayer } from '../data/player';
import { formatTimeLeft, splitOpenGames } from '../data/relaxed';
import { type Loaded, useMyGames } from '../data/stats';
import { navigate } from '../router';
import { Avatar } from '../ui/Avatar';
import { BotAvatar } from '../ui/BotAvatar';
import { ListRow } from '../ui/ListRow';
import { AddFriend } from './AddFriend';
import { EndGameButton } from './EndGameButton';
import { GameName } from './GameName';
import styles from './GamesScreen.module.css';
import { LEVELS, modeName } from './modes';
import { RematchRequests } from './RematchRequests';
import { Searches, useFollowedSearches } from './Searches';

/** How a finished game names an ending other than a normal one. An abandon, the
 *  end of an older rule, gave a strike too. */
function endText({ endReason, won, opponent }: FinishedGameItem): string | null {
  switch (endReason) {
    case 'completed':
      return null;
    case 'resign':
      return 'resigned';
    case 'timeout-forfeit':
    case 'abandon':
      return strikeText(won, opponent === null ? 'Your opponent' : firstName(opponent));
  }
}

/** Whom a finished game was with. */
function finishedName({ opponent, others, players }: FinishedGameItem): string {
  if (players === undefined) return opponent ?? 'Deleted player';
  if (opponent === null) return `${players - 1} others`;
  // An answer without the array has the joined names only.
  return groupName(others ?? opponent.split(', '), players - 1);
}

/** Real games carry no avatar color. */
const AVATAR_COLOR = 'var(--color-border-strong)';

function useKept(): string[] {
  const { state } = usePlayer();
  return useKeptResigns(state.status === 'signed-in' ? state.player.id : '');
}

/** Ends a game that waits for the second player, under its row: Stop for a
 *  link, which asks first, and Cancel for an invite, as on the waiting page. */
function EndRowButton({
  game,
  onChanged,
}: {
  game: OpenGameItem;
  /** Loads the games again, after one was ended. */
  onChanged: () => void;
}): JSX.Element | null {
  const { state } = usePlayer();
  const playerId = state.status === 'signed-in' ? state.player.id : '';
  if (game.waits === undefined) return null;
  const link = game.waits === 'link';
  return (
    <EndGameButton
      gameId={game.gameId}
      label={link ? 'Stop' : 'Cancel'}
      failedText={link ? 'Could not stop the game. Try again.' : 'Could not cancel. Try again.'}
      className={styles.stopButton!}
      confirm={link}
      onEnded={() => {
        forgetInvite(playerId, game.gameId);
        onChanged();
      }}
      onGone={onChanged}
    />
  );
}

function OpenGames({
  games,
  onChanged,
}: {
  games: OpenGameItem[];
  onChanged: () => void;
}): JSX.Element {
  const kept = useKept();
  return (
    <section className={styles.section} aria-label="Open">
      <h2 className={styles.sectionLabel}>Open</h2>
      <ul className={styles.gameList}>
        {games.map((game) => (
          <li className={styles.openItem} key={game.gameId}>
            <button
              type="button"
              className={styles.waitRow}
              onClick={() => {
                navigate({ screen: 'game', gameId: game.gameId });
              }}
            >
              <ListRow
                avatar={
                  game.bot ? (
                    <BotAvatar size={36} />
                  ) : (
                    <Avatar
                      initials={
                        game.opponent === null ? '?' : initials(game.others?.[0] ?? game.opponent)
                      }
                      color={AVATAR_COLOR}
                      size={36}
                    />
                  )
                }
                title={gameName(game) ?? 'Waiting for a friend'}
                // The bot plays at once while nobody watches, so a game that
                // is listed waits for you.
                subtitle={
                  kept.includes(game.gameId)
                    ? `${modeName(game.mode, game.race)} · ${RESIGNS_LATER}`
                    : game.bot
                      ? `${modeName(game.mode, game.race)} · ${LEVELS[game.level ?? 'normal'].name} · Your turn`
                      : [modeName(game.mode, game.race), turnText(game)].filter(Boolean).join(' · ')
                }
              />
            </button>
            <EndRowButton game={game} onChanged={onChanged} />
          </li>
        ))}
      </ul>
    </section>
  );
}

/** The relaxed games with a friend of one part, with the time left of each. */
function RelaxedGames({
  title,
  games,
  yourTurn,
  onChanged,
}: {
  title: string;
  games: OpenGameItem[];
  yourTurn?: boolean;
  /** Loads the games again, after one was ended. */
  onChanged: () => void;
}): JSX.Element {
  const { state } = usePlayer();
  const playerId = state.status === 'signed-in' ? state.player.id : '';
  const now = Date.now();
  const kept = useKept();
  return (
    <section className={styles.section} aria-label={title}>
      <h2 className={`${styles.sectionLabel} ${yourTurn ? styles.yourTurnLabel : ''}`}>{title}</h2>
      <ul className={styles.gameList}>
        {games.map((game) => {
          // Before the friend accepted, only this browser knows their name.
          const name = gameName(game) ?? sentInvite(playerId, game.gameId)?.name ?? null;
          return (
            <li className={styles.openItem} key={game.gameId}>
              <button
                type="button"
                className={yourTurn ? styles.gameCard : styles.waitRow}
                onClick={() => {
                  navigate({ screen: 'game', gameId: game.gameId });
                }}
              >
                <ListRow
                  avatar={
                    <Avatar
                      initials={name === null ? '?' : initials(game.others?.[0] ?? name)}
                      color={AVATAR_COLOR}
                      size={36}
                    />
                  }
                  title={name ?? (yourTurn ? 'Deleted player' : 'Waiting for a friend')}
                  subtitle={
                    <>
                      <GameName mode={game.mode} race={game.race} anytime />
                      {!yourTurn && turnText(game) !== null && ` · ${turnText(game)}`}
                      {kept.includes(game.gameId) && ` · ${RESIGNS_LATER}`}
                    </>
                  }
                  trailing={
                    game.endsAt !== null && (
                      <span className={styles.waitTime}>{formatTimeLeft(game.endsAt, now)}</span>
                    )
                  }
                />
              </button>
              <EndRowButton game={game} onChanged={onChanged} />
            </li>
          );
        })}
      </ul>
    </section>
  );
}

function FinishedGames({ games }: { games: FinishedGameItem[] }): JSX.Element {
  const now = Date.now();
  return (
    <section className={styles.section} aria-label="Finished">
      <h2 className={styles.sectionLabel}>Finished</h2>
      <ul className={styles.gameList}>
        {games.map((game) => {
          const reason = endText(game);
          return (
            <li className={styles.finishedRow} key={game.gameId}>
              <span className={styles.finishedText}>
                {game.won ? 'Won against' : 'Lost against'} {finishedName(game)} ·{' '}
                <GameName mode={game.mode} race={game.race} anytime={game.pace === 'relaxed'} />
                {game.bot && ` · ${LEVELS[game.level ?? 'normal'].name}`}
                {reason !== null && ` · ${reason}`}
              </span>
              <span className={styles.waitTime}>{formatEndedAt(game.endedAt, now)}</span>
              {game.opponent !== null && !game.bot && game.players === undefined && (
                <div className={styles.finishedFriend}>
                  <AddFriend gameId={game.gameId} status={game.friend} opponent={game.opponent} />
                </div>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}

/** The open and the finished games of the signed-in player, or what stands in
 *  while there are none to show. */
function RealGames({
  games,
  onReload,
}: {
  games: Loaded<MyGames>;
  onReload: () => void;
}): JSX.Element {
  if (games.status === 'loading') {
    return <p className={styles.note}>Loading your games…</p>;
  }
  if (games.status === 'failed') {
    return (
      <div className={styles.empty}>
        <p className={styles.note} role="alert">
          Your games did not load.
        </p>
        <button type="button" className={styles.playButton} onClick={onReload}>
          Try again
        </button>
      </div>
    );
  }
  return <GameLists {...games.data} onChanged={onReload} />;
}

function GameLists({
  open,
  finished,
  onChanged,
}: MyGames & { onChanged: () => void }): JSX.Element {
  if (open.length === 0 && finished.length === 0) {
    return (
      <div className={styles.empty}>
        <p className={styles.note}>No games yet</p>
        <button
          type="button"
          className={styles.playButton}
          onClick={() => {
            navigate({ screen: 'home' });
          }}
        >
          Play
        </button>
      </div>
    );
  }
  const { yourTurn, waiting, other } = splitOpenGames(open);
  return (
    <>
      {yourTurn.length > 0 && (
        <RelaxedGames title="Your turn" games={yourTurn} yourTurn onChanged={onChanged} />
      )}
      {waiting.length > 0 && <RelaxedGames title="Waiting" games={waiting} onChanged={onChanged} />}
      {other.length > 0 && <OpenGames games={other} onChanged={onChanged} />}
      {finished.length > 0 && <FinishedGames games={finished} />}
    </>
  );
}

/** The My games screen of docs/design/Games.dc.html: the player's relaxed games
 *  by whose turn it is, the other open games and the finished games. */
export function GamesScreen(): JSX.Element {
  const [attempt, setAttempt] = useState(0);
  const myGames = useMyGames(attempt);
  const searches = useFollowedSearches(myGames);
  const reload = (): void => {
    setAttempt((count) => count + 1);
  };

  return (
    <div className={styles.screen}>
      <RematchRequests games={myGames} />

      <header className={styles.header}>
        <h1 className={styles.title}>My games</h1>
      </header>

      <Searches followed={searches} onChanged={reload} />

      <RealGames games={myGames} onReload={reload} />
    </div>
  );
}

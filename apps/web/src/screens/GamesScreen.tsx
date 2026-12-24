import { useState } from 'react';
import type { JSX } from 'react';

import type { ProfileId } from '@milestones/engine';
import type { FinishedGameItem, MyGames, OpenGameItem } from '@milestones/protocol';

import { type AsyncGame, type Invite, useAccount } from '../data/account';
import { formatEndedAt, strikeText } from '../data/format';
import { firstName, initials } from '../data/game';
import { type Loaded, useMyGames } from '../data/stats';
import { previewsEnabled } from '../previews';
import { navigate } from '../router';
import { Avatar } from '../ui/Avatar';
import { BotAvatar } from '../ui/BotAvatar';
import { ListRow } from '../ui/ListRow';
import { AddFriend } from './AddFriend';
import styles from './GamesScreen.module.css';
import { MODES } from './modes';
import { RematchRequests } from './RematchRequests';

/** The table scene a game opens: Flip games show the wild side, every other
 *  mode opens the standard hand three. */
export function sceneForMode(mode: ProfileId): string {
  return mode === 'flip' ? 'flip-wild' : 'standard-hand3';
}

function openGame(mode: ProfileId): void {
  navigate({ screen: 'table', scene: sceneForMode(mode), sheet: null });
}

/** The title of a game row: the opponent and the mode, e.g.
 *  "Mira K. · Flip". */
function rowTitle(name: string, mode: ProfileId): string {
  return `${name} · ${MODES[mode].name}`;
}

/** The pace word an invite shows before its mode, e.g. "Async Express". */
function paceLabel(invite: Invite): string {
  return invite.pace === 'async' ? 'Async' : 'Live';
}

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

/** Real games carry no avatar color. */
const AVATAR_COLOR = 'var(--color-border-strong)';

function OpenGames({ games }: { games: OpenGameItem[] }): JSX.Element {
  return (
    <section className={styles.section} aria-label="Open">
      <h2 className={styles.sectionLabel}>Open</h2>
      <ul className={styles.gameList}>
        {games.map((game) => (
          <li key={game.gameId}>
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
                      initials={game.opponent === null ? '?' : initials(game.opponent)}
                      color={AVATAR_COLOR}
                      size={36}
                    />
                  )
                }
                title={game.opponent ?? 'Waiting for a friend'}
                // The bot plays at once while nobody watches, so a game that
                // is listed waits for you.
                subtitle={game.bot ? `${MODES[game.mode].name} · Your turn` : MODES[game.mode].name}
              />
            </button>
          </li>
        ))}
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
                {game.won ? 'Won against' : 'Lost against'}{' '}
                {rowTitle(game.opponent ?? 'Deleted player', game.mode)}
                {reason !== null && ` · ${reason}`}
              </span>
              <span className={styles.waitTime}>{formatEndedAt(game.endedAt, now)}</span>
              {game.opponent !== null && !game.bot && (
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
  onRetry,
}: {
  games: Loaded<MyGames>;
  onRetry: () => void;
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
        <button type="button" className={styles.playButton} onClick={onRetry}>
          Try again
        </button>
      </div>
    );
  }
  return <GameLists {...games.data} />;
}

function GameLists({ open, finished }: MyGames): JSX.Element {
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
  return (
    <>
      {open.length > 0 && <OpenGames games={open} />}
      {finished.length > 0 && <FinishedGames games={finished} />}
    </>
  );
}

/** The My games screen of docs/design/Games.dc.html: the player's open and
 *  finished games. With previews it also shows, from the fake account, the
 *  async count, the "Your turn" games, the games waiting for the opponent and
 *  the invites with Accept and Decline. Accepting an invite turns it into a
 *  waiting game in local state until the account client serves it; declining
 *  removes it. */
export function GamesScreen(): JSX.Element {
  const previews = previewsEnabled();
  const account = useAccount();
  const [attempt, setAttempt] = useState(0);
  const myGames = useMyGames(attempt);
  const asyncGames = account.asyncGames();
  // Accepted async invites live here until the account client serves the games.
  const [accepted, setAccepted] = useState<AsyncGame[]>([]);
  // Invite ids the player already handled, accepted or declined.
  const [handled, setHandled] = useState<string[]>([]);

  const yourTurn = asyncGames.filter((game) => game.yourTurn);
  const waiting = [...asyncGames.filter((game) => !game.yourTurn), ...accepted];
  const invites = account.invites().filter((invite) => !handled.includes(invite.id));

  function accept(invite: Invite): void {
    setHandled((current) => [...current, invite.id]);
    // Only async invites become waiting games; a live invite starts a live
    // game once both players are at the table.
    if (invite.pace !== 'async') {
      return;
    }
    setAccepted((current) => [
      ...current,
      {
        id: invite.id,
        opponent: invite.from,
        mode: invite.mode,
        yourTurn: false,
        summary: `You accepted the ${MODES[invite.mode].name} challenge`,
        timeLeft: '24h',
        progress: 'Waiting for the first turn',
      },
    ]);
  }

  function decline(invite: Invite): void {
    setHandled((current) => [...current, invite.id]);
  }

  return (
    <div className={styles.screen}>
      <RematchRequests games={myGames} />

      <header className={styles.header}>
        <h1 className={styles.title}>My games</h1>
        {previews && (
          <span className={styles.count}>{asyncGames.length + accepted.length} of 10 async</span>
        )}
      </header>

      {previews && (
        <>
          <section className={styles.section} aria-label="Your turn">
            <h2 className={`${styles.sectionLabel} ${styles.yourTurnLabel}`}>Your turn</h2>
            <ul className={styles.gameList}>
              {yourTurn.map((game) => (
                <li key={game.id}>
                  <button
                    type="button"
                    className={styles.gameCard}
                    onClick={() => {
                      openGame(game.mode);
                    }}
                  >
                    <ListRow
                      avatar={
                        <Avatar
                          initials={game.opponent.initials}
                          color={game.opponent.avatarColor}
                          size={40}
                        />
                      }
                      title={rowTitle(game.opponent.name, game.mode)}
                      subtitle={game.summary}
                      trailing={
                        <span className={styles.timeWrap}>
                          <span className={styles.timeLeft}>{game.timeLeft}</span>
                          <span className={styles.timeUnit}>left</span>
                        </span>
                      }
                    />
                    <span className={styles.progressRow}>
                      {game.progress.split(' · Hand ').map((part, index) => (
                        <span key={part} className={index === 1 ? styles.progressHand : undefined}>
                          {index === 1 ? `Hand ${part}` : part}
                        </span>
                      ))}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          </section>

          <section className={styles.section} aria-label="Waiting for them">
            <h2 className={styles.sectionLabel}>Waiting for them</h2>
            <ul className={styles.gameList}>
              {waiting.map((game) => (
                <li key={game.id}>
                  <button
                    type="button"
                    className={styles.waitRow}
                    onClick={() => {
                      openGame(game.mode);
                    }}
                  >
                    <ListRow
                      avatar={
                        <Avatar
                          initials={game.opponent.initials}
                          color={game.opponent.avatarColor}
                          size={36}
                        />
                      }
                      title={rowTitle(game.opponent.name, game.mode)}
                      subtitle={game.summary}
                      trailing={<span className={styles.waitTime}>{game.timeLeft} left</span>}
                    />
                  </button>
                </li>
              ))}
            </ul>
          </section>

          {invites.length > 0 && (
            <section className={styles.section} aria-label="Invites">
              <h2 className={styles.sectionLabel}>Invites</h2>
              {invites.map((invite) => (
                <div className={styles.invite} key={invite.id}>
                  <ListRow
                    avatar={
                      <Avatar
                        initials={invite.from.initials}
                        color={invite.from.avatarColor}
                        size={36}
                      />
                    }
                    title={`${invite.from.name} challenges you`}
                    subtitle={`${paceLabel(invite)} ${MODES[invite.mode].name} · ${invite.detail}`}
                  />
                  <div className={styles.inviteActions}>
                    <button
                      type="button"
                      className={styles.acceptButton}
                      onClick={() => {
                        accept(invite);
                      }}
                    >
                      Accept
                    </button>
                    <button
                      type="button"
                      className={styles.declineButton}
                      onClick={() => {
                        decline(invite);
                      }}
                    >
                      Decline
                    </button>
                  </div>
                </div>
              ))}
            </section>
          )}
        </>
      )}

      <RealGames
        games={myGames}
        onRetry={() => {
          setAttempt((count) => count + 1);
        }}
      />
    </div>
  );
}

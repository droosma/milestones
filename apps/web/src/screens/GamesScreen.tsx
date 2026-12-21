import { useState } from 'react';
import type { JSX } from 'react';

import type { ProfileId } from '@milestones/engine';

import { type AsyncGame, type Invite, useAccount } from '../data/account';
import { navigate } from '../router';
import styles from './GamesScreen.module.css';
import { MODES } from './modes';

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

/** The My games screen of docs/design/Games.dc.html: the title with the async
 *  count, the "Your turn" games, the games waiting for the opponent, the
 *  invites with Accept and Decline, and the finished games. Accepting an
 *  invite turns it into a waiting game in local state until the account
 *  client serves it; declining removes it. */
export function GamesScreen(): JSX.Element {
  const account = useAccount();
  const asyncGames = account.asyncGames();
  // Accepted async invites live here until the account client serves the games.
  const [accepted, setAccepted] = useState<AsyncGame[]>([]);
  // Invite ids the player already handled, accepted or declined.
  const [handled, setHandled] = useState<string[]>([]);

  const yourTurn = asyncGames.filter((game) => game.yourTurn);
  const waiting = [...asyncGames.filter((game) => !game.yourTurn), ...accepted];
  const invites = account.invites().filter((invite) => !handled.includes(invite.id));
  const finished = account.finishedGames();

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
      <header className={styles.header}>
        <h1 className={styles.title}>My games</h1>
        <span className={styles.count}>{asyncGames.length + accepted.length} of 10 async</span>
      </header>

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
                <span className={styles.gameRow}>
                  <span
                    className={styles.avatar}
                    style={{ backgroundColor: game.opponent.avatarColor }}
                  >
                    {game.opponent.initials}
                  </span>
                  <span className={styles.gameInfo}>
                    <span className={styles.gameName}>
                      {rowTitle(game.opponent.name, game.mode)}
                    </span>
                    <span className={styles.gameSummary}>{game.summary}</span>
                  </span>
                  <span className={styles.timeWrap}>
                    <span className={styles.timeLeft}>{game.timeLeft}</span>
                    <span className={styles.timeUnit}>left</span>
                  </span>
                </span>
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
                <span
                  className={styles.avatarSmall}
                  style={{ backgroundColor: game.opponent.avatarColor }}
                >
                  {game.opponent.initials}
                </span>
                <span className={styles.gameInfo}>
                  <span className={styles.waitTitle}>
                    {rowTitle(game.opponent.name, game.mode)}
                  </span>
                  <span className={styles.gameSummary}>{game.summary}</span>
                </span>
                <span className={styles.waitTime}>{game.timeLeft} left</span>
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
              <div className={styles.gameRow}>
                <span
                  className={styles.avatarSmall}
                  style={{ backgroundColor: invite.from.avatarColor }}
                >
                  {invite.from.initials}
                </span>
                <span className={styles.gameInfo}>
                  <span className={styles.waitTitle}>{invite.from.name} challenges you</span>
                  <span className={styles.gameSummary}>
                    {paceLabel(invite)} {MODES[invite.mode].name} · {invite.detail}
                  </span>
                </span>
              </div>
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

      {finished.length > 0 && (
        <section className={styles.section} aria-label="Finished">
          <h2 className={styles.sectionLabel}>Finished</h2>
          <ul className={styles.gameList}>
            {finished.map((game) => (
              <li className={styles.finishedRow} key={game.id}>
                <span>
                  {game.won ? 'Won against' : 'Lost against'}{' '}
                  {rowTitle(game.opponent.name, game.mode)}
                </span>
                <span className={styles.waitTime}>{game.when}</span>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}

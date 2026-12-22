import { useMemo, useSyncExternalStore } from 'react';
import type { JSX } from 'react';

import { getProfile } from '@milestones/engine';

import { type GameClient, createFakeGameClient, firstName } from '../data/game';
import { navigate } from '../router';
import { Avatar } from '../ui/Avatar';
import { MODES } from './modes';
import styles from './ResultScreen.module.css';

/** The rating change with its sign: "+14" when the game added rating
 *  points, "-8" when it took them away. */
function formatRatingChange(change: number): string {
  return change > 0 ? `+${change}` : `${change}`;
}

/** The result screen of one scripted scene, the `#/result` route. */
export function ResultScreen(props: { scene: string }): JSX.Element {
  // One fake client per scene, rebuilt only when the scene changes.
  const client = useMemo(() => createFakeGameClient(props.scene), [props.scene]);
  return <ResultView client={client} />;
}

/** The result of a client's game, as docs/design/Result.dc.html draws it: the headline, the mode
 *  line, one row per player with the avatar, the milestone count and the
 *  total penalty points, the rating before and after with the change, the
 *  six KPI tiles, the fair shuffle line and the two ways out: Home, and
 *  Rematch, which waits until both players accept. Either player sees that
 *  the other one has not answered or has asked. */
export function ResultView({
  client,
  unrated = false,
  offline = false,
}: {
  client: GameClient;
  /** A game with a friend is unrated: no rating and no KPI tiles. */
  unrated?: boolean;
  /** True while a rematch request cannot be sent. */
  offline?: boolean;
}): JSX.Element {
  // Every change of a client makes a new view, also one of the result only.
  const view = useSyncExternalStore(client.subscribe, client.view);
  const result = client.result();

  if (result === null) {
    return (
      <div className={styles.screen}>
        <h1 className={styles.title}>No finished game</h1>
        <p className={styles.meta}>This game is still in play.</p>
      </div>
    );
  }

  const headline = result.winner === 'you' ? 'You win!' : `${view.opponent.name} wins`;
  const milestoneTotal = getProfile(view.mode).milestones.length;
  // Rematch only asks: the game restarts when both players accept, so the
  // screen stays. When both asked and no game opened yet, the button is free
  // again, so a player can retry.
  const { you: asked, opponent: opponentAsked } = result.rematchAsked;
  const waiting = asked && !opponentAsked;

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
          {MODES[view.mode].name} · {result.hands.length}{' '}
          {result.hands.length === 1 ? 'hand' : 'hands'} · {result.minutes} min
        </p>
      </section>

      <section className={styles.players} aria-label="Players">
        {result.players.map((player, index) => (
          // Two friends may give the same name; the rows never reorder.
          <div className={styles.playerRow} key={index}>
            <Avatar initials={player.initials} color={player.avatarColor} size={36} />
            <div className={styles.playerInfo}>
              <div className={styles.playerName}>{player.name}</div>
              <div className={styles.playerMilestones}>
                {player.milestonesDone} of {milestoneTotal} milestones
              </div>
            </div>
            <div className={styles.playerPoints}>
              <div className={styles.pointsValue}>{player.points}</div>
              <div className={styles.pointsLabel}>penalty pts</div>
            </div>
          </div>
        ))}
      </section>

      {!unrated && (
        <>
          <section className={styles.rating} aria-label="Rating">
            <div>
              <div className={styles.ratingLabel}>{MODES[view.mode].name} rating</div>
              <div className={styles.ratingValue}>
                {result.ratingBefore} → {result.ratingAfter}
              </div>
            </div>
            <span className={styles.ratingDelta}>{formatRatingChange(result.ratingChange)}</span>
          </section>

          <section className={styles.kpis} aria-label="Key stats">
            {result.kpis.map((kpi) => (
              <div className={styles.kpi} key={kpi.label}>
                <div className={styles.kpiLabel}>{kpi.label}</div>
                <div className={styles.kpiValue}>{kpi.value}</div>
              </div>
            ))}
          </section>
        </>
      )}

      <section className={styles.fair} aria-label="Fair shuffle">
        <svg
          width="16"
          height="16"
          viewBox="0 0 24 24"
          fill="none"
          stroke="var(--color-reliable)"
          strokeWidth="2.2"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <path d="M12 3 L20 6 V12 C20 16.5 16.5 20 12 21 C7.5 20 4 16.5 4 12 V6 Z" />
          <path d="M8.5 12 L11 14.5 L15.5 9.5" />
        </svg>
        <span>
          {result.fairShuffle.verified ? 'Fair shuffle verified · seed revealed' : 'Fair shuffle'}
        </span>
        {/* The design links Details to the fair shuffle proof, which the
            server serves later (DESIGN.md section 10, Proposed). There is no
            destination yet, so the line draws the link as plain text. */}
        <span className={styles.fairDetails}>Details</span>
      </section>

      <div className={styles.spacer} />

      <p className={styles.rematchNotice} role="status">
        {opponentAsked && !asked ? `${view.opponent.name} asks for a rematch` : null}
      </p>

      <div className={styles.actions}>
        <button
          type="button"
          className={styles.homeButton}
          onClick={() => {
            navigate({ screen: 'home' });
          }}
        >
          Home
        </button>
        <button
          type="button"
          className={styles.rematchButton}
          disabled={waiting || offline}
          onClick={() => {
            client.rematch();
          }}
        >
          {waiting
            ? `Waiting for ${view.opponent.name}…`
            : `Rematch ${firstName(view.opponent.name)}`}
        </button>
      </div>
    </div>
  );
}

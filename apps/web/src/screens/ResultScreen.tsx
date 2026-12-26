import { useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import type { JSX } from 'react';

import { type ModeId, getProfile } from '@milestones/engine';
import type { MyGames } from '@milestones/protocol';

import { strikeText } from '../data/format';
import { TOO_MANY_GAMES } from '../data/friendGame';
import {
  type ConnectionState,
  type FairShuffle,
  type GameClient,
  type GameResult,
  createFakeGameClient,
  firstName,
} from '../data/game';
import { useOffline } from '../data/offline';
import { type ShuffleCheck, checkShuffle } from '../data/shuffle';
import { type Loaded, useMyGames } from '../data/stats';
import { navigate } from '../router';
import { Avatar } from '../ui/Avatar';
import { BotAvatar } from '../ui/BotAvatar';
import { AddFriend } from './AddFriend';
import { BlockButton } from './Block';
import { GameName } from './GameName';
import { modeName } from './modes';
import { RematchRequests } from './RematchRequests';
import styles from './ResultScreen.module.css';
import { ReactionButton } from './table/ReactionButton';

/** The rating change with its sign: "+14" when the game added rating
 *  points, "-8" when it took them away. */
function formatRatingChange(change: number): string {
  return change > 0 ? `+${change}` : `${change}`;
}

/** What the fair shuffle line says: only what the browser compared. */
const SHUFFLE_TEXT: Record<ShuffleCheck | 'checking', string> = {
  checking: 'Checking the shuffle…',
  match: 'Fair shuffle: checked',
  mismatch: 'The shuffle check failed. The cards may have been changed during the game.',
  unchecked: 'The shuffle could not be checked',
};

/** The last sentence of the explanation: what comparing the two values gave. */
const SHUFFLE_VERDICT: Record<ShuffleCheck, string> = {
  match: 'They match, so the order was not changed during the game.',
  mismatch: 'They do not match, so the order may have been changed during the game.',
  unchecked: 'They could not be compared, so the order was not checked.',
};

/** The fair shuffle line with the outcome of the check, and "What is this?" with
 *  the check in plain words and the two values that were compared. */
function ShuffleLine({ seed, seedHash }: FairShuffle): JSX.Element {
  const [checked, setChecked] = useState<{ key: string; outcome: ShuffleCheck } | null>(null);
  const key = `${seed} ${seedHash}`;

  useEffect(() => {
    let current = true;
    void checkShuffle({ seed, seedHash }).then((outcome) => {
      if (current) {
        setChecked({ key: `${seed} ${seedHash}`, outcome });
      }
    });
    return () => {
      current = false;
    };
  }, [seed, seedHash]);

  const outcome = checked?.key === key ? checked.outcome : 'checking';

  return (
    <section
      className={outcome === 'mismatch' ? `${styles.fair} ${styles.fairWarning}` : styles.fair}
      aria-label="Shuffle check"
    >
      <svg
        width="16"
        height="16"
        viewBox="0 0 24 24"
        fill="none"
        stroke={outcome === 'match' ? 'var(--color-reliable)' : 'currentColor'}
        strokeWidth="2.2"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
      >
        <path d="M12 3 L20 6 V12 C20 16.5 16.5 20 12 21 C7.5 20 4 16.5 4 12 V6 Z" />
        {outcome === 'match' && <path d="M8.5 12 L11 14.5 L15.5 9.5" />}
        {outcome === 'mismatch' && <path d="M12 8 V13 M12 16.5 V16.6" />}
      </svg>
      <span className={styles.fairText} role={outcome === 'mismatch' ? 'alert' : undefined}>
        {SHUFFLE_TEXT[outcome]}
      </span>
      <details className={styles.fairDetails}>
        <summary>What is this?</summary>
        <p className={styles.fairExplanation}>
          The order of the cards was fixed before the first card was dealt.{' '}
          {seedHash === null
            ? 'Milestones gave your device the key to it at the end, but this device does not have the fingerprint from the start.'
            : 'Milestones gave your device a fingerprint of it at the start and the key to it at the end.'}
          {outcome !== 'checking' && ` ${SHUFFLE_VERDICT[outcome]}`}
        </p>
        <dl className={styles.fairValues}>
          <dt>Fingerprint at the start</dt>
          <dd>{seedHash ?? 'None'}</dd>
          <dt>Key at the end</dt>
          <dd>{seed}</dd>
        </dl>
      </details>
    </section>
  );
}

/** The points that each player won in each hand. */
function HandPoints({ hands, names }: { hands: GameResult['hands']; names: string[] }) {
  return (
    <table className={styles.hands}>
      <caption>Points per hand</caption>
      <thead>
        <tr>
          <th scope="col">Hand</th>
          {names.map((name, seat) => (
            <th scope="col" key={seat}>
              {firstName(name)}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {hands.map((hand, index) => (
          <tr key={index}>
            <th scope="row">{index + 1}</th>
            {[hand.you, ...hand.opponents].map((points, seat) => (
              <td key={seat}>{points}</td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/** The result screen of one scripted scene, the `#/result` route. */
export function ResultScreen(props: { scene: string }): JSX.Element {
  // One fake client per scene, rebuilt only when the scene changes.
  const client = useMemo(() => createFakeGameClient(props.scene), [props.scene]);
  // The sample game of the fake stats client, so that Add friend shows.
  return <ResultView client={client} gameId="finished-1" />;
}

/** Add friend and Block for the opponent of the game. The list of finished games says
 *  what they are; a game it does not list offers to ask. */
function ResultFriend({
  games,
  gameId,
  opponent,
}: {
  games: Loaded<MyGames>;
  gameId: string;
  opponent: string;
}) {
  if (games.status === 'loading') return null;
  const game =
    games.status === 'ready'
      ? games.data.finished.find((done) => done.gameId === gameId)
      : undefined;
  // Their account is gone.
  if (game?.opponent === null) return null;
  return (
    <div className={styles.opponent}>
      <AddFriend gameId={gameId} status={game?.friend ?? 'none'} opponent={opponent} />
      <BlockButton gameId={gameId} name={firstName(opponent)} />
    </div>
  );
}

/** Why no rematch started. A deleted player is not named. */
function refusalText(
  { reason, player }: NonNullable<GameResult['rematchRefused']>,
  opponentName: string,
): string {
  if (reason === 'player-gone') {
    return player === 0 ? 'Your account no longer exists' : 'Your opponent deleted the account';
  }
  if (reason === 'declined') {
    return player === 0
      ? 'You declined the rematch'
      : `${opponentName} does not want a rematch now`;
  }
  return player === 0 ? TOO_MANY_GAMES : `${opponentName} already has 5 open games`;
}

/** The result of a client's game, as docs/design/Result.dc.html draws it: the headline, the mode
 *  line, one row per player with the avatar, the milestone count and the
 *  total penalty points, the rating before and after with the change when the
 *  game has one, the KPI tiles, the fair shuffle line and the two ways out: Home, and
 *  Rematch, which waits until both players accept. Either player sees that
 *  the other one has not answered or has asked. */
export function ResultView(props: ResultProps): JSX.Element {
  // Only a game on the server loads the games, for its friend and the invites.
  return props.gameId === undefined ? <Result {...props} /> : <ServerResult {...props} />;
}

function ServerResult(props: ResultProps): JSX.Element {
  return <Result {...props} games={useMyGames()} />;
}

/** What the result asks of the table of a game, whatever its mode. */
export type ResultClient = Pick<GameClient, 'subscribe' | 'result' | 'rematch'> & {
  view(): {
    mode: ModeId;
    race?: boolean;
    relaxed?: boolean;
    connection: ConnectionState;
    opponents: readonly { name: string; bot?: true; serverSeat?: number }[];
  };
};

type ResultProps = {
  client: ResultClient;
  /** The game on the server, whose opponent can be added as a friend. */
  gameId?: string;
};

function Result({ client, gameId, games }: ResultProps & { games?: Loaded<MyGames> }): JSX.Element {
  const offline = useOffline();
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

  const group = view.opponents.length > 1;
  // In a game of two the only one; in a group the winner, if it is not you.
  const opponent = view.opponents[Math.max(result.winner, 1) - 1]!;
  const won = result.winner === 0;
  const headline = view.race
    ? won
      ? 'You win the race!'
      : `${opponent.name} wins the race`
    : won
      ? 'You win!'
      : `${opponent.name} wins`;
  // The bot gives no strikes and cannot be a friend.
  const bot = view.opponents.every((other) => other.bot);
  const strike =
    !group && !bot && (result.endReason === 'timeout-forfeit' || result.endReason === 'abandon')
      ? strikeText(won, firstName(opponent.name))
      : null;
  // Pile-up has no milestones; its points are won, not penalties.
  const milestoneTotal = view.mode === 'pileup' ? null : getProfile(view.mode).milestones.length;
  // Rematch only asks: the game restarts when both players accept, so the
  // screen stays. When both asked and no game opened yet, the button is free
  // again, so a player can retry.
  const asked = result.rematchAsked.you;
  const asker = view.opponents[result.rematchAsked.opponents.indexOf(true)];
  // A group opens a new waiting room at the first request: nothing to wait for.
  const waiting = !group && asked && asker === undefined;
  const refused = result.rematchRefused;
  const notice = refused
    ? refusalText(refused, view.opponents[Math.max(refused.player, 1) - 1]!.name)
    : asker !== undefined && !asked
      ? `${asker.name} asks for a rematch`
      : waiting
        ? `${opponent.name} sees your request when they open Milestones`
        : null;
  // You are the first row of the players. A group is listed by place.
  const rows = result.players.map((player, seat) => ({ player, seat }));
  if (group) rows.sort((a, b) => (a.player.place ?? 0) - (b.player.place ?? 0));
  return (
    <div className={styles.screen}>
      {games !== undefined && <RematchRequests games={games} invitesOnly />}

      <section className={styles.headline}>
        {/* Until a player leaves. */}
        {!offline && view.connection.opponents.includes('connected') && (
          <div className={styles.reactions}>
            <ReactionButton />
          </div>
        )}
        <div className={styles.trophy} data-anchor="cup">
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
        {strike !== null && <p className={styles.strike}>{strike}</p>}
        <p className={styles.meta}>
          <GameName mode={view.mode} race={view.race} anytime={view.relaxed === true} /> ·{' '}
          {result.hands.length} {result.hands.length === 1 ? 'hand' : 'hands'}
          {!view.relaxed && ` · ${result.minutes} min`}
        </p>
      </section>

      <section className={styles.players} aria-label="Players">
        {rows.map(({ player, seat }) => (
          // Two friends may give the same name; the rows never reorder.
          <div className={styles.playerRow} key={seat}>
            {group && <span className={styles.place}>{player.place}.</span>}
            <span className={styles.anchor} data-reaction-anchor={seat}>
              {seat > 0 && view.opponents[seat - 1]!.bot ? (
                <BotAvatar size={36} initial={player.initials.charAt(0)} />
              ) : (
                <Avatar initials={player.initials} color={player.avatarColor} size={36} />
              )}
            </span>
            <div className={styles.playerInfo}>
              <div className={styles.playerName}>
                {player.name}
                {player.out && ' · Out'}
              </div>
              {milestoneTotal !== null && (
                <div className={styles.playerMilestones}>
                  {player.milestonesDone} of {milestoneTotal} milestones
                </div>
              )}
            </div>
            {!view.race && (
              <div className={styles.playerPoints}>
                <div className={styles.pointsValue}>{player.points}</div>
                <div className={styles.pointsLabel}>
                  {milestoneTotal === null ? 'points' : 'penalty pts'}
                </div>
              </div>
            )}
          </div>
        ))}
      </section>

      {view.mode === 'pileup' && !view.race && result.hands.length > 0 && (
        <HandPoints hands={result.hands} names={result.players.map((player) => player.name)} />
      )}

      {games !== undefined && gameId !== undefined && !bot && !group && (
        <ResultFriend games={games} gameId={gameId} opponent={opponent.name} />
      )}
      {gameId !== undefined &&
        group &&
        view.opponents
          .filter((other) => !other.bot)
          .map((other, index) => (
            // Two players may have the same name; the list never reorders.
            <div className={styles.opponent} key={other.serverSeat ?? index}>
              <AddFriend
                gameId={gameId}
                seat={other.serverSeat}
                status="none"
                opponent={firstName(other.name)}
              />
              <BlockButton gameId={gameId} seat={other.serverSeat} name={firstName(other.name)} />
            </div>
          ))}

      {result.rating !== null && (
        <section className={styles.rating} aria-label="Rating">
          <div>
            <div className={styles.ratingLabel}>{modeName(view.mode, view.race)} rating</div>
            <div className={styles.ratingValue}>
              {result.rating.before} → {result.rating.after}
            </div>
          </div>
          <span className={styles.ratingDelta}>{formatRatingChange(result.rating.change)}</span>
        </section>
      )}

      {result.kpis.length > 0 && (
        <section className={styles.kpis} aria-label="Key stats">
          {result.kpis.map((kpi) => (
            <div className={styles.kpi} key={kpi.label}>
              <div className={styles.kpiLabel}>{kpi.label}</div>
              <div className={styles.kpiValue}>{kpi.value}</div>
            </div>
          ))}
        </section>
      )}

      <ShuffleLine {...result.fairShuffle} />

      <div className={styles.spacer} />

      <p className={styles.rematchNotice} role="status">
        {notice}
      </p>
      {view.relaxed && (
        <p className={styles.rematchPace}>
          Rematch: <GameName mode={view.mode} race={view.race} anytime />
        </p>
      )}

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
          disabled={waiting || offline || view.connection.you !== 'connected'}
          onClick={() => {
            client.rematch();
          }}
        >
          {waiting
            ? `Waiting for ${opponent.name}…`
            : group
              ? 'Play again'
              : `Rematch ${firstName(opponent.name)}`}
        </button>
      </div>
    </div>
  );
}

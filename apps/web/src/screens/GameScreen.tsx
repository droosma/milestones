import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import type { JSX, ReactNode, Ref } from 'react';

import { gameOf } from '@milestones/engine';
import type { MyGames } from '@milestones/protocol';

import { foundOpponent } from '../data/found';
import { gameName, listNames } from '../data/groupNames';
import { madeLinkWords, rememberBotGame } from '../data/friendGame';
import { type TableView, initials, seatName } from '../data/game';
import { type SentInvite, forgetInvite, sentInvite } from '../data/invite';
import type { DozenTableView } from '../data/dozenGame';
import type { PileTableView } from '../data/pileGame';
import type { StepupTableView } from '../data/stepupGame';
import { formatTimeLeft, splitOpenGames } from '../data/relaxed';
import { usePlayer } from '../data/player';
import { closeTurnNotification } from '../data/push';
import { ReactionContext } from '../data/reactions';
import { noteOpened } from '../data/lostStart';
import { rememberAsked, rememberOpened } from '../data/rematch';
import { BlockContext } from '../data/search';
import { OPPONENT_COLOR, type RoomMessage } from '../data/gameConnection';
import {
  NOTICE_AFTER_MS,
  type Notice,
  NoticeContext,
  OPENING_AFTER_MS,
  useNoticePhase,
  useOffline,
} from '../data/offline';
import { type ServerGameClient, createServerGameClient } from '../data/serverGame';
import { type Loaded, useMyGames } from '../data/stats';
import { useInvite } from '../data/useInvite';
import { useCardMotion } from '../motion/useCardMotion';
import { useDozenMotion } from '../motion/useDozenMotion';
import { usePileMotion } from '../motion/usePileMotion';
import { useStepupMotion } from '../motion/useStepupMotion';
import { formatRoute, navigate, redirect, isModeId } from '../router';
import {
  useDozenSounds,
  useGameSounds,
  usePileSounds,
  useStepupSounds,
} from '../sound/useGameSounds';
import { ConnectionNotice } from './ConnectionNotice';
import { EndGameButton } from './EndGameButton';
import { AnytimeTag, GameName } from './GameName';
import { NewGame } from './NewGame';
import styles from './GameScreen.module.css';
import { WaitingRoom } from './WaitingRoom';
import { RematchRequests } from './RematchRequests';
import { ResultView } from './ResultScreen';
import { GAME_SCREENS } from './games';
import { NO_PASS_ON } from './modes';
import { ReactionPopups } from './table/ReactionPopups';
import tableStyles from './table/Table.module.css';
import { Avatar } from '../ui/Avatar';
import { useCountdown } from '../ui/useCountdown';

type SocketFactory = (url: string) => WebSocket;

/** A game on the server (`#/game/<id>`): the waiting screen until the deal,
 *  then the table, then the result. `playerId` and `name` are those of the signed-in
 *  account.
 *  `socketFactory` lets a test pass a fake socket. */
export function GameScreen(props: {
  gameId: string;
  playerId: string;
  name: string;
  socketFactory?: SocketFactory;
}): JSX.Element {
  const [client, setClient] = useState<ServerGameClient | null>(null);

  const { verify } = usePlayer();

  // An effect, not a memo: the client opens a socket, which must be closed.
  useEffect(() => {
    const created = createServerGameClient(
      props.gameId,
      props.playerId,
      props.name,
      verify,
      props.socketFactory,
    );
    setClient(created);
    return () => {
      created.close();
    };
  }, [props.gameId, props.playerId, props.name, verify, props.socketFactory]);

  return client === null ? <></> : <Game gameId={props.gameId} client={client} />;
}

function Game(props: { gameId: string; client: ServerGameClient }): JSX.Element {
  const { client, gameId } = props;
  const view = useSyncExternalStore(
    client.subscribe,
    (): TableView | PileTableView | DozenTableView | StepupTableView => client.shown().view(),
  );
  const newer = useSyncExternalStore(client.subscribe, client.newGame);
  const shown = client.shown();
  const result = shown.result();
  const lost = view.connection.you !== 'connected' && view.connection.lostSince !== undefined;
  const answered =
    client.joined() ||
    client.room() !== null ||
    client.refusal() !== null ||
    view.lastEvent !== null;
  const phase = useNoticePhase(!answered || lost, answered ? NOTICE_AFTER_MS : OPENING_AFTER_MS);
  const resigning = view.connection.resignKept === true;
  const stopped = view.connection.stopped === true && (client.dealt() || client.refusal() === null);
  const notice: Notice = {
    phase: stopped ? 'stopped' : resigning && lost ? 'offline' : phase,
    resigning,
    retry: client.retryNow,
    undo: client.undoResign,
  };
  const noticed = (screen: JSX.Element): JSX.Element => (
    <NoticeContext.Provider value={notice}>
      <ConnectionNotice />
      {screen}
    </NoticeContext.Provider>
  );
  // Above the table, which draws every hand anew.
  const table = useRef<HTMLDivElement>(null);
  useCardMotion(table, client);
  usePileMotion(table, client);
  useDozenMotion(table, client);
  useStepupMotion(table, client);
  useGameSounds(client);
  usePileSounds(client);
  useDozenSounds(client);
  useStepupSounds(client);
  const rematchGameId = result?.rematchGameId ?? null;
  const { state } = usePlayer();
  const playerId = state.status === 'signed-in' ? state.player.id : null;
  // Home says "ready for the rematch" for a game the player has not seen.
  const asked = result !== null && result.rematchAsked.you && rematchGameId === null;

  const dealt = client.dealt();
  useEffect(() => {
    if (dealt && playerId !== null) {
      rememberOpened(playerId, gameId);
      noteOpened(gameId);
      forgetInvite(playerId, gameId);
    }
  }, [dealt, playerId, gameId]);

  // Its "your turn" goes once the game is seen.
  useEffect(() => {
    const close = () => {
      if (document.visibilityState !== 'hidden') void closeTurnNotification(gameId);
    };
    close();
    document.addEventListener('visibilitychange', close);
    return () => document.removeEventListener('visibilitychange', close);
  }, [gameId]);

  useEffect(() => {
    if (asked && playerId !== null) {
      rememberAsked(playerId, gameId);
    }
  }, [asked, playerId, gameId]);
  const bot = view.opponents.every((opponent) => opponent.bot);
  // The first request of a group opens the new waiting room: who did not ask
  // stays on the result.
  const follows = view.opponents.length === 1 || result?.rematchAsked.you === true;
  useEffect(() => {
    if (rematchGameId === null || !follows) {
      return;
    }
    if (bot) {
      rememberBotGame(rematchGameId);
    }
    redirect({ screen: 'game', gameId: rematchGameId });
  }, [rematchGameId, follows, bot]);

  if (newer) {
    return <NewGame />;
  }

  if (!client.dealt()) {
    // Who was turned away reads why on the waiting screen below.
    const room = client.refusal() === null ? client.room() : null;
    if (room !== null) {
      return noticed(<GroupWaiting client={client} room={room} error={view.lastEvent} />);
    }
    // A game against the bot waits for nobody: it is dealt already.
    if (client.againstBot() && view.lastEvent === null) {
      return noticed(<Opening />);
    }
    return noticed(
      <Waiting
        gameId={gameId}
        playerId={playerId ?? ''}
        waitingFor={client.waitingFor()}
        joined={client.joined()}
        severalDays={client.severalDays()}
        race={client.race()}
        passOn={client.passOn()}
        error={view.lastEvent}
        refusal={client.refusal()}
      />,
    );
  }
  const screen =
    result !== null ? (
      <>
        <ConnectionNotice />
        <ResultView client={shown} gameId={gameId} />
      </>
    ) : (
      <RunningGame gameId={gameId} client={client} view={view} tableRef={table} />
    );
  // Nobody sends the bot a reaction. Around the table and the result, so that a
  // reaction stays when the game ends.
  return (
    <NoticeContext.Provider value={notice}>
      <ReactionContext.Provider value={bot ? null : client.react}>
        <BlockContext.Provider value={bot ? null : gameId}>{screen}</BlockContext.Provider>
        {!bot && (
          <ReactionPopups subscribe={client.onReaction} nameOf={(seat) => seatName(view, seat)} />
        )}
      </ReactionContext.Provider>
    </NoticeContext.Provider>
  );
}

function Opening({ children }: { children?: ReactNode }): JSX.Element {
  const offline = useOffline();
  return (
    <div className={styles.screen}>
      <p className={styles.hint} role="status">
        Opening your game…
      </p>
      {!offline && children}
    </div>
  );
}

/** The frame around the table of a running game, with what the games of the
 *  player add to it: an invite that waits and, after your turn in a relaxed
 *  game, the way to the next game that waits for you. */
function RunningGame(props: {
  gameId: string;
  client: ServerGameClient;
  view: TableView | PileTableView | DozenTableView | StepupTableView;
  tableRef: Ref<HTMLDivElement>;
}): JSX.Element {
  const { view } = props;
  const games = useMyGames();
  const next = view.relaxed === true && view.step === 'done' && (
    <NextGame games={games} current={props.gameId} />
  );
  const { Table } = GAME_SCREENS[gameOf(view.mode).id];
  return (
    <Table
      client={props.client}
      view={view}
      tableRef={props.tableRef}
      before={<InviteLine games={games} />}
      after={next}
    />
  );
}

function NextGame({
  games,
  current,
}: {
  games: Loaded<MyGames>;
  current: string;
}): JSX.Element | null {
  const next =
    games.status === 'ready'
      ? splitOpenGames(games.data.open).yourTurn.find(({ gameId }) => gameId !== current)
      : undefined;
  return next === undefined ? null : (
    <button
      type="button"
      className={`${tableStyles.claimButton} ${tableStyles.nextGame}`}
      onClick={() => {
        navigate({ screen: 'game', gameId: next.gameId });
      }}
    >
      Next: your turn against {gameName(next) ?? 'Deleted player'} ·{' '}
      <GameName mode={next.mode} race={next.race} anytime />
    </button>
  );
}

/** The invite that waits while a game runs: one line in the flow of the table,
 *  which it does not cover. */
function InviteLine({ games }: { games: Loaded<MyGames> }): JSX.Element {
  const invite = games.status === 'ready' ? games.data.invites[0] : undefined;
  return (
    <p className={tableStyles.inviteLine} role="status">
      {invite && (
        <>
          {invite.opponent} invites you
          {invite.others && ` to play with ${listNames(invite.others)}`} ·{' '}
          <GameName mode={invite.mode} race={invite.race} anytime={invite.pace === 'relaxed'} />
        </>
      )}
    </p>
  );
}

/** The waiting room of a group, with the invites to other games. */
function GroupWaiting(props: {
  client: ServerGameClient;
  room: RoomMessage;
  error: string | null;
}): JSX.Element {
  const games = useMyGames();
  return (
    <WaitingRoom
      room={props.room}
      error={props.error}
      onManage={props.client.manage}
      invites={<RematchRequests games={withoutInvite(games, props.room.gameId)} invitesOnly />}
    />
  );
}

/** The games without the invite to this one, which the page takes up. */
function withoutInvite(games: Loaded<MyGames>, gameId: string): Loaded<MyGames> {
  if (games.status !== 'ready') return games;
  const invites = games.data.invites.filter((invite) => invite.gameId !== gameId);
  return { ...games, data: { ...games.data, invites } };
}

/** The screen before the deal: the friend who is invited, else whom a search
 *  found, else the link to send to the friend, once the friend is in the game
 *  whom it waits for, or why the game cannot be joined. */
function Waiting(props: {
  gameId: string;
  playerId: string;
  waitingFor: string | null;
  joined: boolean;
  severalDays: boolean;
  race: boolean;
  passOn: boolean;
  error: string | null;
  refusal: string | null;
}): JSX.Element {
  const games = useMyGames();
  // The invite to this game is being taken up by this page.
  const invites = <RematchRequests games={withoutInvite(games, props.gameId)} invitesOnly />;
  const [sent] = useState(() => sentInvite(props.playerId, props.gameId));
  const [copied, setCopied] = useState<'copied' | 'failed' | null>(null);
  const copy = async (): Promise<void> => {
    try {
      // The clipboard is missing on a page that is not secure.
      await navigator.clipboard.writeText(race ? `Join my Milestones race: ${link}` : link);
      setCopied('copied');
    } catch {
      setCopied('failed');
    }
  };

  // Before the deal only the list of games, or this browser, knows the mode.
  const listed =
    games.status === 'ready'
      ? games.data.open.find(({ gameId }) => gameId === props.gameId)
      : undefined;
  const made = madeLinkWords(props.gameId);
  const mode = listed?.mode ?? sent?.mode ?? made?.mode;
  const race = props.race || listed?.race === true || sent?.race === true || made?.race === true;
  const relaxed = props.severalDays || [listed?.pace, sent?.pace, made?.pace].includes('relaxed');
  // Who opens the link reads first what the game is. While this page knows
  // neither the mode nor a race, the link is bare and joins at once.
  const link =
    location.origin +
    location.pathname +
    formatRoute({
      screen: 'game',
      gameId: props.gameId,
      ...((mode !== undefined || race) && {
        words: {
          ...(mode && isModeId(mode) && { mode }),
          pace: relaxed ? 'relaxed' : 'live',
          ...(race && { race: true as const }),
        },
      }),
    });
  // A live game that is not a race does not name its mode here.
  const name = (
    <>
      {(race || relaxed) && (
        <p className={styles.hint}>
          {mode !== undefined ? (
            <GameName mode={mode} race={race} anytime={relaxed} />
          ) : (
            <>
              {race && 'Race'}
              {race && relaxed && ' · '}
              {relaxed && <AnytimeTag />}
            </>
          )}
        </p>
      )}
      {!props.passOn && <p className={styles.hint}>{NO_PASS_ON}</p>}
    </>
  );

  if (sent !== null && props.waitingFor === null) {
    // `expired`: the room was gone when this page came back to it.
    if (
      props.refusal === 'invite-declined' ||
      props.refusal === 'invite-expired' ||
      props.refusal === 'expired'
    ) {
      return <InviteOver sent={sent} refusal={props.refusal} invites={invites} />;
    }
    if (props.error === null) {
      return <InviteWaiting playerId={props.playerId} sent={sent} invites={invites} name={name} />;
    }
  }

  const found = foundOpponent(props.gameId);
  if (props.error === null) {
    const opponent = found === null ? null : (props.waitingFor ?? (found || null));
    if (opponent !== null) {
      return <Found opponent={opponent} joined={props.joined} />;
    }
    // Until the server answers, only the tab that made the link knows that the
    // game waits for it.
    const unknown = !props.joined && made === undefined && sent === null;
    if (found !== null || unknown) {
      return (
        <Opening>
          <HomeButton />
        </Opening>
      );
    }
  }

  return (
    <div className={styles.screen}>
      {invites}
      {props.error === null && name}
      {props.error !== null ? (
        <h1 className={styles.title} role="alert">
          {props.error}
        </h1>
      ) : props.waitingFor !== null ? (
        <>
          <h1 className={styles.title}>Waiting for {props.waitingFor}</h1>
          <p className={styles.hint}>The game starts when {props.waitingFor} is back.</p>
        </>
      ) : (
        <>
          <h1 className={styles.title}>Waiting for your friend</h1>
          <p className={styles.hint}>Send them this link to start the game.</p>
          {props.severalDays && (
            <p className={styles.hint}>
              The link works for 7 days. You can leave, your game waits here.
            </p>
          )}
          <p className={styles.link}>{link}</p>
          <button
            type="button"
            className={styles.copyButton}
            onClick={() => {
              void copy();
            }}
          >
            Copy
          </button>
          <p className={styles.hint} role="status">
            {copied === 'copied' && 'Link copied'}
            {copied === 'failed' && 'Could not copy. Select the link and copy it.'}
          </p>
          {props.joined && (
            <EndGameButton
              gameId={props.gameId}
              label="Cancel"
              failedText="Could not cancel. Try again."
              className={styles.homeButton!}
              confirm
              onEnded={() => {
                navigate({ screen: 'home' });
              }}
            />
          )}
        </>
      )}
      <HomeButton />
    </div>
  );
}

/** The cards of a game that is dealt follow the answer of the server at once:
 *  only after this long without them is the other one not in the game yet. */
const NOT_JOINED_AFTER_MS = 1000;

/** A game against somebody a search found, until the table is there. `joined`:
 *  the server answered. */
function Found({ opponent, joined }: { opponent: string; joined: boolean }): JSX.Element {
  const [late, setLate] = useState(false);
  useEffect(() => {
    if (!joined) return;
    const timer = setTimeout(() => setLate(true), NOT_JOINED_AFTER_MS);
    return () => clearTimeout(timer);
  }, [joined]);
  return (
    <div className={styles.screen}>
      <Avatar initials={initials(opponent)} color={OPPONENT_COLOR} size={72} ariaHidden />
      <h1 className={styles.title}>You play {opponent}</h1>
      <p className={styles.hint} role="status">
        {late && `Waiting for ${opponent}…`}
      </p>
      <HomeButton />
    </div>
  );
}

function HomeButton(): JSX.Element {
  return (
    <button
      type="button"
      className={styles.homeButton}
      onClick={() => {
        navigate({ screen: 'home' });
      }}
    >
      Home
    </button>
  );
}

/** The wait for an invited friend, with the time left and Cancel. */
function InviteWaiting({
  playerId,
  sent,
  invites,
  name,
}: {
  playerId: string;
  sent: SentInvite;
  invites: JSX.Element;
  name: ReactNode;
}): JSX.Element {
  const left = useCountdown(sent.endsAt, false) ?? 0;
  const relaxed = sent.pace === 'relaxed';

  return (
    <div className={styles.screen}>
      {invites}
      <h1 className={styles.title}>Waiting for {sent.name}.</h1>
      {name}
      <p className={styles.hint}>{sent.name} sees your invite in Milestones.</p>
      {relaxed && <p className={styles.hint}>You can leave, your game waits here.</p>}
      <p className={styles.timeLeft}>
        {relaxed
          ? formatTimeLeft(sent.endsAt, Date.now())
          : `${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')} left`}
      </p>
      <EndGameButton
        gameId={sent.gameId}
        label="Cancel"
        failedText="Could not cancel. Try again."
        className={styles.homeButton!}
        onEnded={() => {
          forgetInvite(playerId, sent.gameId);
          navigate({ screen: 'home' });
        }}
      />
      {relaxed && <HomeButton />}
    </div>
  );
}

/** An invite that did not lead to a game. */
function InviteOver({
  sent,
  refusal,
  invites,
}: {
  sent: SentInvite;
  refusal: string;
  invites: JSX.Element;
}): JSX.Element {
  const { mode } = sent;
  const { invite, busy, message } = useInvite();
  // Decided once, when the refusal arrives: the time goes on after it.
  const [declined] = useState(
    () => refusal === 'invite-declined' || (refusal === 'expired' && Date.now() < sent.endsAt),
  );
  return (
    <div className={styles.screen}>
      {invites}
      <h1 className={styles.title} role="alert">
        {sent.name} {declined ? 'cannot play now' : 'did not answer'}
      </h1>
      {sent.pace === 'relaxed' && (
        <p className={styles.hint}>
          <GameName mode={sent.mode} race={sent.race} anytime />
        </p>
      )}
      {message !== null && (
        <p className={styles.hint} role="alert">
          {message}
        </p>
      )}
      {isModeId(mode) && (
        <button
          type="button"
          className={styles.copyButton}
          disabled={busy}
          onClick={() => {
            void invite(
              { id: sent.friendshipId, name: sent.name },
              mode,
              sent.pace ?? 'live',
              sent.race,
            );
          }}
        >
          Invite {sent.name} again
        </button>
      )}
      <HomeButton />
    </div>
  );
}

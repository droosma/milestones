import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import type { JSX } from 'react';

import { rememberBotGame } from '../data/friendGame';
import { GameContext } from '../data/game';
import { usePlayer } from '../data/player';
import { rememberAsked, rememberOpened } from '../data/rematch';
import { type ServerGameClient, createServerGameClient } from '../data/serverGame';
import { useCardMotion } from '../motion/useCardMotion';
import { formatRoute, navigate, redirect } from '../router';
import { useGameSounds } from '../sound/useGameSounds';
import styles from './GameScreen.module.css';
import { ResultView } from './ResultScreen';
import { LayDownSheet } from './table/LayDownSheet';
import { TableBody } from './table/TableScreen';
import tableStyles from './table/Table.module.css';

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
  const view = useSyncExternalStore(client.subscribe, client.view);
  const result = client.result();
  // Above TableBody, which every hand draws anew.
  const table = useRef<HTMLDivElement>(null);
  useCardMotion(table, client);
  useGameSounds(client);
  const rematchGameId = result?.rematchGameId ?? null;
  const [sheetOpen, setSheetOpen] = useState(false);
  const { state } = usePlayer();
  const playerId = state.status === 'signed-in' ? state.player.id : null;
  // Home says "ready for the rematch" for a game the player has not seen.
  const asked = result !== null && result.rematchAsked.you && rematchGameId === null;

  const dealt = client.dealt();
  useEffect(() => {
    if (dealt && playerId !== null) {
      rememberOpened(playerId, gameId);
    }
  }, [dealt, playerId, gameId]);

  useEffect(() => {
    if (asked && playerId !== null) {
      rememberAsked(playerId, gameId);
    }
  }, [asked, playerId, gameId]);
  const canLayDown = view.step === 'play' && !view.you.laidDown;

  const bot = view.opponent.bot === true;
  useEffect(() => {
    if (rematchGameId === null) {
      return;
    }
    if (bot) {
      rememberBotGame(rematchGameId);
    }
    redirect({ screen: 'game', gameId: rematchGameId });
  }, [rematchGameId, bot]);

  // A sheet of a turn that ended must not come back in the next one.
  useEffect(() => {
    if (!canLayDown) {
      setSheetOpen(false);
    }
  }, [canLayDown]);

  if (!client.dealt()) {
    // A game against the bot waits for nobody: it is dealt already.
    if (client.againstBot() && view.lastEvent === null) {
      return (
        <div className={styles.screen}>
          <p className={styles.hint} role="status">
            Opening your game…
          </p>
        </div>
      );
    }
    return <Waiting gameId={gameId} waitingFor={client.waitingFor()} error={view.lastEvent} />;
  }
  if (result !== null) {
    return (
      <ResultView client={client} offline={view.connection.you !== 'connected'} gameId={gameId} />
    );
  }
  return (
    <GameContext.Provider value={client}>
      <div ref={table} className={tableStyles.screen}>
        <TableBody
          key={view.handNumber}
          onLayDown={() => {
            setSheetOpen(true);
          }}
        />
        {sheetOpen && canLayDown ? (
          <LayDownSheet
            onClose={() => {
              setSheetOpen(false);
            }}
          />
        ) : null}
      </div>
    </GameContext.Provider>
  );
}

/** The screen before the deal: the link to send to the friend, once the friend
 *  is in the game whom it waits for, or why the game cannot be joined. */
function Waiting(props: {
  gameId: string;
  waitingFor: string | null;
  error: string | null;
}): JSX.Element {
  const link =
    location.origin + location.pathname + formatRoute({ screen: 'game', gameId: props.gameId });
  const [copied, setCopied] = useState<'copied' | 'failed' | null>(null);

  const copy = async (): Promise<void> => {
    try {
      // The clipboard is missing on a page that is not secure.
      await navigator.clipboard.writeText(link);
      setCopied('copied');
    } catch {
      setCopied('failed');
    }
  };

  return (
    <div className={styles.screen}>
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
        </>
      )}
      <button
        type="button"
        className={styles.homeButton}
        onClick={() => {
          navigate({ screen: 'home' });
        }}
      >
        Home
      </button>
    </div>
  );
}

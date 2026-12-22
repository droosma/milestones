import { useEffect, useState, useSyncExternalStore } from 'react';
import type { JSX } from 'react';

import { loadName, saveName, tokenKey } from '../data/friendGame';
import { GameContext } from '../data/game';
import { type ServerGameClient, createServerGameClient } from '../data/serverGame';
import { formatRoute, navigate, redirect } from '../router';
import styles from './GameScreen.module.css';
import { NameSheet } from './NameSheet';
import { ResultView } from './ResultScreen';
import { LayDownSheet } from './table/LayDownSheet';
import { TableBody } from './table/TableScreen';
import tableStyles from './table/Table.module.css';

type SocketFactory = (url: string) => WebSocket;

/** A game on the server (`#/game/<id>`): the waiting screen until the deal,
 *  then the table, then the result. A browser without a name gives one first.
 *  `socketFactory` lets a test pass a fake socket. */
export function GameScreen(props: { gameId: string; socketFactory?: SocketFactory }): JSX.Element {
  const [name, setName] = useState(loadName);
  const [client, setClient] = useState<ServerGameClient | null>(null);

  // An effect, not a memo: the client opens a socket, which must be closed.
  useEffect(() => {
    if (name === null) {
      return;
    }
    const created = createServerGameClient(props.gameId, name, props.socketFactory);
    setClient(created);
    return () => {
      created.close();
    };
  }, [props.gameId, name, props.socketFactory]);

  if (name === null) {
    return (
      <NameSheet
        onSubmit={(entered) => {
          saveName(entered);
          setName(entered);
        }}
      />
    );
  }
  return client === null ? <></> : <Game gameId={props.gameId} client={client} />;
}

function Game(props: { gameId: string; client: ServerGameClient }): JSX.Element {
  const { client, gameId } = props;
  const view = useSyncExternalStore(client.subscribe, client.view);
  const result = client.result();
  const rematchGameId = result?.rematchGameId ?? null;
  const [sheetOpen, setSheetOpen] = useState(false);
  const canLayDown = view.step === 'play' && !view.you.laidDown;

  useEffect(() => {
    if (rematchGameId === null) {
      return;
    }
    // The server keeps the tokens of both seats in the rematch.
    const token = sessionStorage.getItem(tokenKey(gameId));
    if (token !== null) {
      sessionStorage.setItem(tokenKey(rematchGameId), token);
    }
    redirect({ screen: 'game', gameId: rematchGameId });
  }, [gameId, rematchGameId]);

  // A sheet of a turn that ended must not come back in the next one.
  useEffect(() => {
    if (!canLayDown) {
      setSheetOpen(false);
    }
  }, [canLayDown]);

  if (!client.dealt()) {
    return <Waiting gameId={gameId} error={view.lastEvent} />;
  }
  if (result !== null) {
    return (
      <ResultView
        client={client}
        unrated
        offline={view.connection.you !== 'connected'}
        onRematch={client.rematch}
      />
    );
  }
  return (
    <GameContext.Provider value={client}>
      <div className={tableStyles.screen}>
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

/** The screen before the deal: the link to send to the friend, or why the game
 *  cannot be joined. */
function Waiting(props: { gameId: string; error: string | null }): JSX.Element {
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
      {props.error === null ? (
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
      ) : (
        <h1 className={styles.title} role="alert">
          {props.error}
        </h1>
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

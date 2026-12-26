import { type JSX, useEffect } from 'react';

import { createGameConnection } from '../data/gameConnection';
import { useKeptResigns } from '../data/keptResign';
import { usePlayer } from '../data/player';

type SocketFactory = (url: string) => WebSocket;

const noTable = () => ({
  state: () => {},
  events: () => {},
  gameOver: () => {},
  expired: () => {},
  changed: () => {},
});

function Send(props: {
  gameId: string;
  playerId: string;
  socketFactory?: SocketFactory | undefined;
}): null {
  const { gameId, playerId, socketFactory } = props;
  const { verify } = usePlayer();
  useEffect(() => {
    const { connection } = createGameConnection(gameId, playerId, verify, noTable, socketFactory);
    return connection.close;
  }, [gameId, playerId, verify, socketFactory]);
  return null;
}

export function KeptResigns(props: {
  playerId: string;
  openGameId: string | null;
  socketFactory?: SocketFactory;
}): JSX.Element {
  return (
    <>
      {useKeptResigns(props.playerId)
        .filter((gameId) => gameId !== props.openGameId)
        .map((gameId) => (
          <Send
            key={gameId}
            gameId={gameId}
            playerId={props.playerId}
            socketFactory={props.socketFactory}
          />
        ))}
    </>
  );
}

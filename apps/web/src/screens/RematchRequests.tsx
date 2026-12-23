import { useEffect, useRef, useState } from 'react';
import type { JSX } from 'react';

import type { ProfileId } from '@milestones/engine';
import type { MyGames } from '@milestones/protocol';

import { TOO_MANY_GAMES } from '../data/friendGame';
import { limitText } from '../data/friends';
import { usePlayer } from '../data/player';
import { type AcceptResult, readyRematches } from '../data/rematch';
import { type Loaded, useStatsClient } from '../data/stats';
import { navigate } from '../router';
import { MODES } from './modes';
import styles from './RematchRequests.module.css';

const NOT_SENT = 'Could not send your answer. Try again.';

/** Why no game started, for an answer other than a new game. */
function refusal(result: Extract<AcceptResult, { ok: false }>, opponent: string): string {
  switch (result.reason) {
    case 'too-many-games':
      return result.player === 'you' ? TOO_MANY_GAMES : `${opponent} already has 5 open games`;
    case 'player-gone':
      return result.player === 'you'
        ? 'Your account no longer exists'
        : `${opponent} deleted the account`;
    case 'over':
      return 'This rematch request is over';
    default:
      return NOT_SENT;
  }
}

function Request(props: {
  text: string;
  /** The mode of the game; a friend request has none. */
  mode?: ProfileId;
  busy?: boolean;
  /** The label of the button that says yes. */
  yes?: string;
  onPlay: () => void;
  onDecline?: () => void;
}): JSX.Element {
  return (
    <div className={styles.request}>
      <p className={styles.text}>{props.text}</p>
      {props.mode && <p className={styles.mode}>{MODES[props.mode].name}</p>}
      <div className={styles.actions}>
        <button type="button" className={styles.play} disabled={props.busy} onClick={props.onPlay}>
          {props.yes ?? 'Play'}
        </button>
        {props.onDecline && (
          <button
            type="button"
            className={styles.decline}
            disabled={props.busy}
            onClick={props.onDecline}
          >
            No thanks
          </button>
        )}
      </div>
    </div>
  );
}

/** The rematch requests that wait for the player, the accepted rematches of
 *  their own that they have not opened and then the friend requests, from the
 *  games of the screen. The region stays in the page while empty, so that a new
 *  request is announced. */
export function RematchRequests({ games }: { games: Loaded<MyGames> }): JSX.Element {
  const client = useStatsClient();
  const { state, expire } = usePlayer();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  // Answered here, before the next load leaves it out.
  const [answered, setAnswered] = useState<string[]>([]);
  // A player who left the screen during an answer stays where they are.
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const data = games.status === 'ready' ? games.data : null;
  const playerId = state.status === 'signed-in' ? state.player.id : '';
  // A later request of the same game has another end.
  const idOf = (request: MyGames['rematches'][number]) => `${request.gameId}:${request.endsAt}`;
  const requests = data?.rematches.filter((request) => !answered.includes(idOf(request))) ?? [];
  const ready = data === null ? [] : readyRematches(playerId, data);
  const friends = data?.friendRequests.filter(({ id }) => !answered.includes(id)) ?? [];

  async function accept(request: MyGames['rematches'][number]): Promise<void> {
    setBusy(true);
    setMessage(null);
    const result = await client.acceptRematch(request.gameId);
    if (!mounted.current) return;
    if (result.ok) {
      navigate({ screen: 'game', gameId: result.gameId });
      return;
    }
    setBusy(false);
    if (result.reason === 'signed-out') {
      expire();
      return;
    }
    setMessage(refusal(result, request.opponent));
    if (result.reason !== 'failed') {
      setAnswered((ids) => [...ids, idOf(request)]);
    }
  }

  async function decline(request: MyGames['rematches'][number]): Promise<void> {
    setBusy(true);
    setMessage(null);
    const result = await client.declineRematch(request.gameId);
    if (!mounted.current) return;
    setBusy(false);
    if (result === 'signed-out') {
      expire();
    } else if (result === 'failed') {
      setMessage(NOT_SENT);
    } else {
      setAnswered((ids) => [...ids, idOf(request)]);
    }
  }

  async function acceptFriend({ id, name }: MyGames['friendRequests'][number]): Promise<void> {
    setBusy(true);
    setMessage(null);
    const result = await client.acceptFriend(id);
    if (!mounted.current) return;
    setBusy(false);
    if (!result.ok && result.reason === 'signed-out') {
      expire();
      return;
    }
    if (result.ok || result.reason === 'over') {
      setAnswered((ids) => [...ids, id]);
    }
    if (result.ok) return;
    // At a limit the request stays: the player can make room and accept it.
    setMessage(
      result.reason === 'limit'
        ? limitText(result, name)
        : result.reason === 'over'
          ? 'This friend request is over'
          : NOT_SENT,
    );
  }

  async function declineFriend(id: string): Promise<void> {
    setBusy(true);
    setMessage(null);
    const result = await client.removeFriend(id);
    if (!mounted.current) return;
    setBusy(false);
    if (result === 'signed-out') {
      expire();
    } else if (result === 'failed') {
      setMessage(NOT_SENT);
    } else {
      setAnswered((ids) => [...ids, id]);
    }
  }

  return (
    <div className={styles.requests} role="status">
      {requests.map((request) => (
        <Request
          key={idOf(request)}
          text={`${request.opponent} wants a rematch`}
          mode={request.mode}
          busy={busy}
          onPlay={() => {
            void accept(request);
          }}
          onDecline={() => {
            void decline(request);
          }}
        />
      ))}
      {ready.map((game) => (
        <Request
          key={game.gameId}
          text={`${game.opponent} is ready for the rematch`}
          mode={game.mode}
          onPlay={() => {
            navigate({ screen: 'game', gameId: game.gameId });
          }}
        />
      ))}
      {friends.map((request) => (
        <Request
          key={request.id}
          text={`${request.name} wants to be friends`}
          yes="Accept"
          busy={busy}
          onPlay={() => {
            void acceptFriend(request);
          }}
          onDecline={() => {
            void declineFriend(request.id);
          }}
        />
      ))}
      {message !== null && <p className={styles.message}>{message}</p>}
    </div>
  );
}

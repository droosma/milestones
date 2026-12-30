import { useEffect, useRef, useState } from 'react';
import type { JSX } from 'react';

import type { ListedModeId } from '@milestones/engine';
import type { MyGames, Pace } from '@milestones/protocol';

import { MAX_OPEN_GAMES, TOO_MANY_GAMES } from '../data/friendGame';
import { limitText } from '../data/friends';
import { listNames } from '../data/groupNames';
import { useOffline } from '../data/offline';
import { usePlayer } from '../data/player';
import { PUSH_OFFERED_KEY } from '../data/push';
import { type AcceptResult, readyRematches } from '../data/rematch';
import { isAnytime } from '../data/relaxed';
import { type Loaded, useStatsClient } from '../data/stats';
import { navigate } from '../router';
import { GameName } from './GameName';
import { NotificationOffer } from './NotificationSetting';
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
  mode?: ListedModeId;
  race?: boolean | undefined;
  /** The pace of an invite, or of a rematch over several days. */
  pace?: Pace;
  busy?: boolean;
  /** The label of the button that says yes. */
  yes?: string;
  onPlay: () => void;
  onDecline?: () => void;
}): JSX.Element {
  const offline = useOffline();
  return (
    <div className={styles.request}>
      <p className={styles.text}>{props.text}</p>
      {props.mode && (
        <p className={styles.mode}>
          <GameName mode={props.mode} race={props.race} anytime={props.pace === 'relaxed'} />
        </p>
      )}
      <div className={styles.actions}>
        <button
          type="button"
          className={styles.play}
          disabled={props.busy || offline}
          onClick={props.onPlay}
        >
          {props.yes ?? 'Play'}
        </button>
        {props.onDecline && (
          <button
            type="button"
            className={styles.decline}
            disabled={props.busy || offline}
            onClick={props.onDecline}
          >
            No thanks
          </button>
        )}
      </div>
    </div>
  );
}

/** The invites to a game, the rematch requests that wait for the player, the
 *  accepted rematches of their own that they have not opened and then the friend
 *  requests, from the games of the screen. With `invitesOnly`, only the
 *  invites. The region stays in the page while empty, so that a new request is
 *  announced. */
export function RematchRequests({
  games,
  invitesOnly = false,
}: {
  games: Loaded<MyGames>;
  invitesOnly?: boolean;
}): JSX.Element {
  const client = useStatsClient();
  const { state, expire } = usePlayer();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [offer, setOffer] = useState(false);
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
  const invites = data?.invites.filter((invite) => !answered.includes(invite.gameId)) ?? [];
  // The others do not show on a screen for invites.
  const rest = invitesOnly ? null : data;
  const playerId = state.status === 'signed-in' ? state.player.id : '';
  // A later request of the same game has another end.
  const idOf = (request: MyGames['rematches'][number]) => `${request.gameId}:${request.endsAt}`;
  const requests = rest?.rematches.filter((request) => !answered.includes(idOf(request))) ?? [];
  const ready = rest === null ? [] : readyRematches(playerId, rest);
  const friends = rest?.friendRequests.filter(({ id }) => !answered.includes(id)) ?? [];

  // The game page takes the seat; the server has the last word.
  function join({ gameId, endsAt }: MyGames['invites'][number]): void {
    setMessage(null);
    if (endsAt <= Date.now()) {
      setMessage('This invite is over');
      setAnswered((ids) => [...ids, gameId]);
    } else if ((data?.open.length ?? 0) + (data?.searches.length ?? 0) >= MAX_OPEN_GAMES) {
      setMessage(TOO_MANY_GAMES);
    } else {
      navigate({ screen: 'game', gameId });
    }
  }

  async function turnDown({ gameId }: MyGames['invites'][number]): Promise<void> {
    setBusy(true);
    setMessage(null);
    const result = await client.endInvite(gameId);
    if (!mounted.current) return;
    setBusy(false);
    if (result === 'signed-out') {
      expire();
    } else if (result === 'failed') {
      setMessage(NOT_SENT);
    } else {
      setAnswered((ids) => [...ids, gameId]);
    }
  }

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
    if (result.ok) {
      if (await isFirstFriend()) setOffer(true);
      return;
    }
    // At a limit the request stays: the player can make room and accept it.
    setMessage(
      result.reason === 'limit'
        ? limitText(result, name)
        : result.reason === 'over'
          ? 'This friend request is over'
          : NOT_SENT,
    );
  }

  /** Whether to offer notifications now: once, after the first friend. */
  async function isFirstFriend(): Promise<boolean> {
    if (localStorage.getItem(PUSH_OFFERED_KEY) !== null) return false;
    const list = await client.friends().catch(() => null);
    if (!mounted.current || list?.friends.length !== 1) return false;
    localStorage.setItem(PUSH_OFFERED_KEY, '1');
    return true;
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
      {invites.map((invite) => (
        <Request
          key={invite.gameId}
          text={`${invite.opponent} invites you${
            invite.others ? ` to play with ${listNames(invite.others)}` : ''
          }`}
          mode={invite.mode}
          race={invite.race}
          pace={invite.pace}
          busy={busy}
          onPlay={() => {
            join(invite);
          }}
          onDecline={() => {
            void turnDown(invite);
          }}
        />
      ))}
      {requests.map((request) => (
        <Request
          key={idOf(request)}
          text={`${request.opponent} wants a rematch`}
          mode={request.mode}
          race={request.race}
          pace={request.pace}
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
          race={game.race}
          pace={isAnytime(game) ? game.pace : undefined}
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
      {offer && (
        <NotificationOffer
          onClose={() => {
            setOffer(false);
          }}
        />
      )}
      {message !== null && <p className={styles.message}>{message}</p>}
    </div>
  );
}

// Inviting a friend from a screen: the request, what the player reads when no
// invite went out, and the way to the waiting page.

import { useEffect, useRef, useState } from 'react';

import type { ProfileId } from '@milestones/engine';
import type { FriendItem, Pace } from '@milestones/protocol';

import { navigate } from '../router';
import { NO_CONNECTION } from './api';
import { TOO_MANY_GAMES } from './friendGame';
import { inviteTtlMs, rememberInvite, sentInvite } from './invite';
import { MAY_HAVE_MADE, guardedStart } from './lostStart';
import { usePlayer } from './player';
import { useStatsClient } from './stats';

const NOT_SENT = 'Could not send the invite. Try again.';

export function useInvite(): {
  invite: (friend: FriendItem, mode: ProfileId, pace: Pace, race?: boolean) => Promise<void>;
  busy: boolean;
  /** Why the last invite did not go out. */
  message: string | null;
  clearMessage: () => void;
} {
  const client = useStatsClient();
  const { state, expire } = usePlayer();
  const playerId = state.status === 'signed-in' ? state.player.id : '';
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  // A player who left the screen meanwhile stays where they are.
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  /** What the waiting page of the game needs to name the friend. */
  function remember(
    gameId: string,
    friend: FriendItem,
    mode: ProfileId,
    pace: Pace,
    endsAt: number,
    race: boolean,
  ): void {
    rememberInvite(playerId, {
      pace,
      ...(race && { race: true as const }),
      gameId,
      friendshipId: friend.id,
      name: friend.name,
      mode,
      endsAt,
    });
  }

  /** Opens the waiting page of the game. */
  function wait(
    gameId: string,
    friend: FriendItem,
    mode: ProfileId,
    pace: Pace,
    endsAt: number,
    race: boolean,
  ): void {
    remember(gameId, friend, mode, pace, endsAt, race);
    navigate({ screen: 'game', gameId });
  }

  /** The two have an open invite: opens the own one, or says who asked. */
  async function openInvite(
    gameId: string,
    friend: FriendItem,
    mode: ProfileId,
    pace: Pace,
    race: boolean,
  ): Promise<void> {
    const games = await client.games().catch(() => undefined);
    if (!mounted.current) return;
    if (games === null) return expire();
    if (games === undefined) {
      setBusy(false);
      setMessage(NOT_SENT);
      return;
    }
    if (games.invites.some((invite) => invite.gameId === gameId)) {
      setBusy(false);
      setMessage(`${friend.name} invites you already. Answer that invite first.`);
      return;
    }
    const known = sentInvite(playerId, gameId);
    const opened = games.open.find((game) => game.gameId === gameId);
    const openPace = known?.pace ?? opened?.pace ?? pace;
    wait(
      gameId,
      friend,
      known?.mode ?? opened?.mode ?? mode,
      openPace,
      // Before the deal, the server's end of the game is that of the invite.
      known?.endsAt ?? opened?.endsAt ?? (opened?.openedAt ?? Date.now()) + inviteTtlMs(openPace),
      // The open invite keeps its own option, also when this one has another.
      known || opened ? (known ?? opened)?.race === true : race,
    );
  }

  async function invite(
    friend: FriendItem,
    mode: ProfileId,
    pace: Pace,
    race = false,
  ): Promise<void> {
    setBusy(true);
    setMessage(null);
    const result = await guardedStart(client, () =>
      client.sendInvite(mode, friend.id, pace, race),
    );
    // Remembered also after the player left: the friend has the invite, and the
    // waiting page of the game must name them and offer Cancel.
    if (result.ok) {
      remember(result.gameId, friend, mode, pace, Date.now() + inviteTtlMs(pace), race);
    }
    if (!mounted.current) return;
    if (result.ok) return navigate({ screen: 'game', gameId: result.gameId });
    if (result.reason === 'signed-out') return expire();
    if (result.reason === 'already-invited')
      return openInvite(result.gameId, friend, mode, pace, race);
    setBusy(false);
    setMessage(
      result.reason === 'too-many-games'
        ? TOO_MANY_GAMES
        : result.reason === 'not-a-friend'
          ? `${friend.name} is not your friend anymore`
          : result.reason === 'may-have-made'
            ? MAY_HAVE_MADE
            : result.reason === 'no-answer'
              ? `${NO_CONNECTION}. ${NOT_SENT}`
              : NOT_SENT,
    );
  }

  const clearMessage = (): void => {
    setMessage(null);
  };

  return { invite, busy, message, clearMessage };
}

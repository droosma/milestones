// Inviting a friend from a screen: the request, what the player reads when no
// invite went out, and the way to the waiting page.

import { useEffect, useRef, useState } from 'react';

import type { ProfileId } from '@milestones/engine';
import type { FriendItem } from '@milestones/protocol';

import { navigate } from '../router';
import { TOO_MANY_GAMES } from './friendGame';
import { INVITE_TTL_MS, rememberInvite, sentInvite } from './invite';
import { usePlayer } from './player';
import { useStatsClient } from './stats';

const NOT_SENT = 'Could not send the invite. Try again.';

export function useInvite(): {
  invite: (friend: FriendItem, mode: ProfileId) => Promise<void>;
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
  function remember(gameId: string, friend: FriendItem, mode: ProfileId, endsAt: number): void {
    rememberInvite(playerId, {
      gameId,
      friendshipId: friend.id,
      name: friend.name,
      mode,
      endsAt,
    });
  }

  /** Opens the waiting page of the game. */
  function wait(gameId: string, friend: FriendItem, mode: ProfileId, endsAt: number): void {
    remember(gameId, friend, mode, endsAt);
    navigate({ screen: 'game', gameId });
  }

  /** The two have an open invite: opens the own one, or says who asked. */
  async function openInvite(gameId: string, friend: FriendItem, mode: ProfileId): Promise<void> {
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
    wait(
      gameId,
      friend,
      known?.mode ?? opened?.mode ?? mode,
      known?.endsAt ?? (opened?.openedAt ?? Date.now()) + INVITE_TTL_MS,
    );
  }

  async function invite(friend: FriendItem, mode: ProfileId): Promise<void> {
    setBusy(true);
    setMessage(null);
    const result = await client.sendInvite(mode, friend.id);
    // Remembered also after the player left: the friend has the invite, and the
    // waiting page of the game must name them and offer Cancel.
    if (result.ok) remember(result.gameId, friend, mode, Date.now() + INVITE_TTL_MS);
    if (!mounted.current) return;
    if (result.ok) return navigate({ screen: 'game', gameId: result.gameId });
    if (result.reason === 'signed-out') return expire();
    if (result.reason === 'already-invited') return openInvite(result.gameId, friend, mode);
    setBusy(false);
    setMessage(
      result.reason === 'too-many-games'
        ? TOO_MANY_GAMES
        : result.reason === 'not-a-friend'
          ? `${friend.name} is not your friend anymore`
          : NOT_SENT,
    );
  }

  const clearMessage = (): void => {
    setMessage(null);
  };

  return { invite, busy, message, clearMessage };
}

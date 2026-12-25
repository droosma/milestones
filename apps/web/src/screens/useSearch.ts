// Starting a search for an opponent from a screen: the request, what the player
// reads when it failed, and the way to the game found at once.

import { useEffect, useRef, useState } from 'react';

import type { ProfileId } from '@milestones/engine';

import { NO_CONNECTION } from '../data/api';
import { rememberFound } from '../data/found';
import { TOO_MANY_GAMES } from '../data/friendGame';
import { MAY_HAVE_MADE, guardedStart } from '../data/lostStart';
import { usePlayer } from '../data/player';
import { forgetSearch, rememberSearch } from '../data/search';
import { useStatsClient } from '../data/stats';
import { navigate } from '../router';

export function useSearch(): {
  /** Calls `onWaiting` when the player has to wait. */
  search: (mode: ProfileId, race: boolean, onWaiting: () => void) => Promise<void>;
  busy: boolean;
  /** Why the last search did not start. */
  message: string | null;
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

  async function search(mode: ProfileId, race: boolean, onWaiting: () => void): Promise<void> {
    setBusy(true);
    setMessage(null);
    const result = await guardedStart(client, () => client.search(mode, race), { mode, race });
    // Remembered also after the player left: the search waits all the same.
    if (result.ok) {
      if (result.reply.state === 'waiting') {
        const { endsAt } = result.reply;
        rememberSearch(playerId, { mode, ...(race && { race: true as const }), endsAt });
      } else {
        forgetSearch(playerId, mode, race);
      }
    }
    if (!mounted.current) return;
    if (!result.ok) {
      if (result.reason === 'signed-out') return expire();
      setBusy(false);
      setMessage(
        result.reason === 'too-many-games'
          ? TOO_MANY_GAMES
          : result.reason === 'may-have-made'
            ? MAY_HAVE_MADE
            : result.reason === 'no-answer'
              ? `${NO_CONNECTION}. Could not search. Try again.`
              : 'Could not search. Try again.',
      );
      return;
    }
    if (result.reply.state === 'matched') {
      rememberFound(result.reply.gameId, '');
      navigate({ screen: 'game', gameId: result.reply.gameId });
      return;
    }
    setBusy(false);
    onWaiting();
  }

  return { search, busy, message };
}

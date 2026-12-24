// The signed-in player: the client seam, its real and fake implementations,
// and the React provider that loads the player once.

import {
  createContext,
  createElement,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import type { ReactNode } from 'react';

import { createFakeAccountClient } from './account';
import { apiUrl, forgetTestPlayer, isSignedOut } from './api';
import { dropSubscription } from './push';
import { refreshMotionSwitch } from '../motion/preference';
import { refreshSoundSwitch } from '../sound/preference';

export type SignedInPlayer = {
  id: string;
  name: string;
  nameChosen: boolean;
  createdAt: number;
  /** "Show friends when I am online". */
  showOnline: boolean;
};

export interface PlayerClient {
  me(): Promise<SignedInPlayer | null>; // null: signed out; throws: unreachable, or no answer in time
  rename(name: string): Promise<SignedInPlayer | null>; // null: signed out
  setShowOnline(on: boolean): Promise<SignedInPlayer | null>; // as `rename`
  signOut(): Promise<void>;
  deleteAccount(): Promise<'deleted' | 'open-games' | 'signed-out'>; // throws: unreachable
}

export type PlayerState =
  | { status: 'loading' }
  | { status: 'signed-out' }
  | { status: 'unreachable' }
  | { status: 'signed-in'; player: SignedInPlayer };

/** How long `me()` waits for the server before it counts as unreachable. */
const ME_TIMEOUT_MS = 10_000;

async function playerFrom(response: Response): Promise<SignedInPlayer> {
  if (!response.ok) {
    throw new Error(`/api/me answered HTTP ${response.status}`);
  }
  return (await response.json()) as SignedInPlayer;
}

/** The client of the server's `/api/me` and `/api/auth/signout`. */
export function createPlayerClient(): PlayerClient {
  async function change(body: { name: string } | { showOnline: boolean }) {
    const response = await fetch(apiUrl('/api/me'), {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    return isSignedOut(response) ? null : playerFrom(response);
  }
  return {
    async me() {
      const response = await fetch(apiUrl('/api/me'), {
        signal: AbortSignal.timeout(ME_TIMEOUT_MS),
      });
      return isSignedOut(response) ? null : playerFrom(response);
    },
    rename: (name) => change({ name }),
    setShowOnline: (showOnline) => change({ showOnline }),
    async signOut() {
      const response = await fetch(apiUrl('/api/auth/signout'), { method: 'POST' });
      if (!response.ok) {
        throw new Error(`/api/auth/signout answered HTTP ${response.status}`);
      }
      forgetTestPlayer();
    },
    async deleteAccount() {
      const response = await fetch(apiUrl('/api/me'), { method: 'DELETE' });
      if (isSignedOut(response)) {
        return 'signed-out';
      }
      if (response.status === 409) {
        return 'open-games';
      }
      if (!response.ok) {
        throw new Error(`/api/me answered HTTP ${response.status}`);
      }
      return 'deleted';
    },
  };
}

/** A client without a server, so the app runs alone, as for screenshots. It
 *  signs in the player of the fake account, unless `signedIn` is false. */
export function createFakePlayerClient(signedIn = true): PlayerClient {
  const { id, name } = createFakeAccountClient().me();
  // "Member since March", as the account screens show it.
  let player: SignedInPlayer | null = signedIn
    ? { id, name, nameChosen: true, createdAt: Date.UTC(2026, 2, 1), showOnline: true }
    : null;
  return {
    me: async () => player,
    async rename(newName) {
      if (player === null) {
        throw new Error('Signed out');
      }
      player = { ...player, name: newName, nameChosen: true };
      return player;
    },
    async setShowOnline(on) {
      if (player === null) {
        throw new Error('Signed out');
      }
      player = { ...player, showOnline: on };
      return player;
    },
    async signOut() {
      player = null;
    },
    async deleteAccount() {
      player = null;
      return 'deleted';
    },
  };
}

export type Player = {
  state: PlayerState;
  /** Loads the player again, through `loading`. */
  reload(): void;
  /** Rejects, and keeps the state, when the client fails. Shows signed out
   *  when the session ended. */
  rename(name: string): Promise<void>;
  /** As `rename`. */
  setShowOnline(on: boolean): Promise<void>;
  /** Rejects, and keeps the state, when the client fails. */
  signOut(): Promise<void>;
  /** Once deleted, clears what the app stored and shows signed out. Keeps the
   *  state with open games, and rejects when the client fails. Shows signed out
   *  when the session ended. */
  deleteAccount(): Promise<'deleted' | 'open-games' | 'signed-out'>;
  /** The server no longer knows this session: shows signed out, without a call. */
  expire(): void;
  /** Asks the server whether the session still stands, and shows signed out
   *  when it does not. Resolves false, and changes nothing, when the server
   *  gave no answer. Stable across renders. */
  verify(): Promise<boolean>;
};

const PlayerContext = createContext<Player | null>(null);

/** Removes every key of the app from the storage of this browser. */
function clearStoredKeys(): void {
  for (const storage of [sessionStorage, localStorage]) {
    for (const key of Object.keys(storage)) {
      if (key.startsWith('milestones.')) {
        storage.removeItem(key);
      }
    }
  }
}

export function PlayerProvider({
  client,
  children,
}: {
  client: PlayerClient;
  children: ReactNode;
}) {
  const [state, setState] = useState<PlayerState>({ status: 'loading' });
  // Counts the reloads, so that each one runs the effect below.
  const [attempt, setAttempt] = useState(0);
  // Kept across the second effect run of StrictMode, so `me()` is called once.
  const loading = useRef<Promise<PlayerState> | null>(null);

  useEffect(() => {
    loading.current ??= client.me().then(
      (player): PlayerState =>
        player === null ? { status: 'signed-out' } : { status: 'signed-in', player },
      (): PlayerState => ({ status: 'unreachable' }),
    );
    let mounted = true;
    void loading.current.then((loaded) => {
      if (mounted) setState(loaded);
    });
    return () => {
      mounted = false;
    };
  }, [client, attempt]);

  const verify = useCallback(
    () =>
      client.me().then(
        (player) => {
          if (player === null) setState({ status: 'signed-out' });
          return true;
        },
        () => false,
      ),
    [client],
  );

  const value = useMemo<Player>(
    () => ({
      state,
      reload() {
        loading.current = null;
        setState({ status: 'loading' });
        setAttempt((count) => count + 1);
      },
      async rename(name) {
        const player = await client.rename(name);
        setState(player === null ? { status: 'signed-out' } : { status: 'signed-in', player });
      },
      async setShowOnline(on) {
        const player = await client.setShowOnline(on);
        setState(player === null ? { status: 'signed-out' } : { status: 'signed-in', player });
      },
      async signOut() {
        await client.signOut();
        void dropSubscription();
        setState({ status: 'signed-out' });
      },
      async deleteAccount() {
        const outcome = await client.deleteAccount();
        if (outcome === 'deleted') {
          clearStoredKeys();
          void dropSubscription();
          refreshMotionSwitch();
          refreshSoundSwitch();
        }
        if (outcome !== 'open-games') {
          setState({ status: 'signed-out' });
        }
        return outcome;
      },
      expire() {
        setState({ status: 'signed-out' });
      },
      verify,
    }),
    [client, state, verify],
  );

  return createElement(PlayerContext.Provider, { value }, children);
}

/** The signed-in player and what can change it. Throws outside a provider. */
export function usePlayer(): Player {
  const player = useContext(PlayerContext);
  if (!player) {
    throw new Error('usePlayer() must be used within a PlayerProvider');
  }
  return player;
}

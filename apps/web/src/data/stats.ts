// The stats and the games of the signed-in player: the client seam, its real and
// fake implementations, and the hooks that load them for a screen.

import type { ListedModeId, ModeId } from '@milestones/engine';
import { createContext, createElement, useCallback, useContext, useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import {
  type FriendStatus,
  type MyBlocks,
  MyFriendLinks,
  MyFriends,
  MyGames,
  type Pace,
  PlayerStats,
} from '@milestones/protocol';

import { apiFetch, isNoAnswer, isSignedOut } from './api';
import {
  type AcceptLinkResult,
  type LinkChangeResult,
  type MakeLinkResult,
  type OpenLinkResult,
  acceptFriendLink,
  extendFriendLink,
  makeFriendLink,
  openFriendLink,
  ownFriendLinkId,
  renameFriendLink,
  stopFriendLink,
  stopFriendLinks,
} from './friendLink';
import {
  type AcceptFriendResult,
  type AskResult,
  type RemoveResult,
  acceptFriend,
  askFriend,
  friendStatus,
  removeFriend,
} from './friends';
import { type EndInviteResult, type SendInviteResult, endInvite, sendInvite } from './invite';
import { onResignDropped } from './keptResign';
import { rememberListed } from './lostStart';
import { usePlayer } from './player';
import { closeOverNotifications } from './push';
import { splitOpenGames } from './relaxed';
import { type AcceptResult, type DeclineResult, acceptRematch, declineRematch } from './rematch';
import {
  type BlockResult,
  type SearchResult,
  type StopSearchResult,
  type UnblockResult,
  blockPlayer,
  loadBlocks,
  searchOpponent,
  stopSearch,
  unblockPlayer,
} from './search';

export interface StatsClient {
  stats(): Promise<PlayerStats | null>; // null: signed out; throws: failed
  games(): Promise<MyGames | null>; // the same
  acceptRematch(gameId: string): Promise<AcceptResult>;
  declineRematch(gameId: string): Promise<DeclineResult>;
  sendInvite(
    mode: ModeId,
    friendshipId: string,
    pace: Pace,
    race?: boolean,
  ): Promise<SendInviteResult>;
  /** Declines an invite to a game, or takes it back. */
  endInvite(gameId: string): Promise<EndInviteResult>;
  friends(): Promise<MyFriends | null>; // as `games()`
  /** Searches for a stranger to play an Anytime game. */
  search(mode: ListedModeId, race?: boolean): Promise<SearchResult>;
  stopSearch(mode: ListedModeId, race?: boolean): Promise<StopSearchResult>;
  /** Blocks the other player of a game. */
  block(gameId: string, seat?: number): Promise<BlockResult>;
  blocks(): Promise<MyBlocks | null>; // as `games()`
  unblock(id: string): Promise<UnblockResult>;
  askFriend(gameId: string, seat?: number): Promise<AskResult>;
  /** What the player and the one at `seat` of a group are. */
  friendStatus(gameId: string, seat: number): Promise<FriendStatus>;
  acceptFriend(id: string): Promise<AcceptFriendResult>;
  /** Also declines a request. */
  removeFriend(id: string): Promise<RemoveResult>;
  friendLinks(): Promise<MyFriendLinks | null>; // as `games()`
  makeFriendLink(): Promise<MakeLinkResult>;
  renameFriendLink(id: string, name: string): Promise<LinkChangeResult>;
  /** 7 days from now. */
  extendFriendLink(id: string): Promise<LinkChangeResult>;
  stopFriendLink(id: string): Promise<LinkChangeResult>;
  stopFriendLinks(): Promise<LinkChangeResult>;
  /** The id of the own link with that code, or null; throws: failed. */
  ownFriendLinkId(code: string): Promise<string | null>;
  openFriendLink(code: string): Promise<OpenLinkResult>;
  acceptFriendLink(code: string): Promise<AcceptLinkResult>;
}

export type Loaded<T> =
  | { status: 'loading' }
  | { status: 'failed'; noConnection?: boolean }
  /** `noConnection`: the last load again got no answer. */
  | { status: 'ready'; data: T; noConnection?: boolean };

/** The client of the server's `/api/me/stats` and `/api/me/games`. */
export function createStatsClient(): StatsClient {
  async function load<T>(
    path: string,
    schema: { parse(body: unknown): T },
    init?: RequestInit,
  ): Promise<T | null> {
    const response = await apiFetch(path, init);
    if (isSignedOut(response)) return null;
    if (!response.ok) {
      throw new Error(`${path} answered HTTP ${response.status}`);
    }
    return schema.parse(await response.json());
  }
  return {
    stats: () => load('/api/me/stats', PlayerStats),
    // A visible page says that the player is there; a hidden one says nothing.
    games: () =>
      load(
        '/api/me/games',
        MyGames,
        document.visibilityState === 'hidden'
          ? undefined
          : { headers: { 'X-Milestones-Visible': '1' } },
      ),
    acceptRematch,
    declineRematch,
    sendInvite,
    endInvite,
    friends: () => load('/api/me/friends', MyFriends),
    search: searchOpponent,
    stopSearch,
    block: blockPlayer,
    blocks: loadBlocks,
    unblock: unblockPlayer,
    askFriend,
    friendStatus,
    acceptFriend,
    removeFriend,
    friendLinks: () => load('/api/me/friend-links', MyFriendLinks),
    makeFriendLink,
    renameFriendLink,
    extendFriendLink,
    stopFriendLink,
    stopFriendLinks,
    ownFriendLinkId,
    openFriendLink,
    acceptFriendLink,
  };
}

/** The sample numbers of docs/design/Profile.dc.html. */
const SAMPLE_STATS: PlayerStats = {
  total: { games: 212, wins: 123, losses: 89 },
  bot: { games: 14, wins: 9, losses: 5 },
  botLevels: {
    easy: { games: 4, wins: 4, losses: 0 },
    normal: { games: 7, wins: 4, losses: 3 },
    hard: { games: 3, wins: 1, losses: 2 },
  },
  modes: {
    express: { games: 106, wins: 62, losses: 44 },
    // The design shows an old "Duo" mode; Flip replaces it.
    flip: { games: 60, wins: 29, losses: 31 },
    standard: { games: 46, wins: 32, losses: 14 },
    pileup: { games: 0, wins: 0, losses: 0 },
    dozen: { games: 0, wins: 0, losses: 0 },
    stepup: { games: 0, wins: 0, losses: 0 },
  },
  group: { games: 8, wins: 3, losses: 5 },
  winRate: 123 / 212,
  streak: { won: true, length: 3 },
  longestWinStreak: 7,
  strikes: 1,
  drops: 4,
  reconnects: 4,
  medianTurnMs: 6400,
  milestonesPerHand: 0.62,
  penaltyPerHand: 18,
  hitsPerGame: 9.1,
  blocksPlayed: 41,
  blocksReceived: 37,
  winRateStarting: 0.61,
  winRateSecond: 0.55,
};

const HOUR_MS = 60 * 60 * 1000;

const SAMPLE_REQUESTS = [{ id: 'request-1', name: 'Ben' }];

const SAMPLE_FRIENDS: MyFriends['friends'] = [
  { id: 'friend-1', name: 'Jonas V.', presence: 'online' },
  { id: 'friend-2', name: 'Noor A.', presence: 'in-game' },
];

/** The people of docs/design/Games.dc.html, with times counted back from `now`. */
function sampleGames(now: number): MyGames {
  return {
    open: [
      {
        gameId: 'open-1',
        mode: 'standard',
        openedAt: now - 2 * HOUR_MS,
        opponent: 'Jonas V.',
        pace: 'live',
        yourTurn: true,
        endsAt: null,
      },
      {
        gameId: 'open-2',
        mode: 'express',
        openedAt: now - 30 * HOUR_MS,
        opponent: 'Ben',
        pace: 'relaxed',
        yourTurn: true,
        endsAt: now + 50 * HOUR_MS,
      },
      {
        gameId: 'open-3',
        mode: 'flip',
        openedAt: now - 70 * HOUR_MS,
        opponent: 'Noor A.',
        pace: 'relaxed',
        yourTurn: false,
        endsAt: now + 20 * HOUR_MS,
      },
    ],
    finished: [
      {
        gameId: 'finished-1',
        mode: 'standard',
        endedAt: now - 48 * HOUR_MS,
        won: true,
        endReason: 'completed',
        opponent: 'Mira K.',
        friend: 'none',
      },
      {
        gameId: 'finished-2',
        mode: 'express',
        endedAt: now - 72 * HOUR_MS,
        won: false,
        endReason: 'timeout-forfeit',
        opponent: 'Priya S.',
        friend: 'none',
      },
      {
        gameId: 'finished-3',
        mode: 'flip',
        endedAt: now - 96 * HOUR_MS,
        won: true,
        endReason: 'resign',
        opponent: null,
        friend: 'none',
      },
    ],
    rematches: [
      {
        gameId: 'finished-1',
        mode: 'standard',
        opponent: 'Mira K.',
        endsAt: now + 9 * 60 * 1000,
      },
    ],
    friendRequests: SAMPLE_REQUESTS,
    invites: [],
    searches: [],
  };
}

/** A client without a server, so the app runs alone, as for screenshots. */
export function createFakeStatsClient(): StatsClient {
  return {
    stats: async () => SAMPLE_STATS,
    games: async () => sampleGames(Date.now()),
    acceptRematch: async () => ({ ok: true, gameId: 'open-1' }),
    declineRematch: async () => 'declined',
    sendInvite: async () => ({ ok: true, gameId: 'open-1' }),
    endInvite: async () => 'ended',
    friends: async () => ({ friends: SAMPLE_FRIENDS, requests: SAMPLE_REQUESTS }),
    search: async () => ({
      ok: true,
      reply: { state: 'waiting', endsAt: Date.now() + 7 * 24 * HOUR_MS },
    }),
    stopSearch: async () => 'stopped',
    block: async () => 'blocked',
    blocks: async () => ({ blocks: [] }),
    unblock: async () => 'unblocked',
    askFriend: async () => ({ ok: true, friend: 'asked' }),
    friendStatus: async () => 'none',
    acceptFriend: async () => ({ ok: true }),
    removeFriend: async () => 'removed',
    friendLinks: async () => ({ links: [] }),
    makeFriendLink: async () => ({
      ok: true,
      link: { id: 'link-1', code: 'sample', endsAt: Date.now() + 7 * 24 * HOUR_MS },
    }),
    renameFriendLink: async () => 'done',
    extendFriendLink: async () => 'done',
    stopFriendLink: async () => 'done',
    stopFriendLinks: async () => 'done',
    ownFriendLinkId: async () => null,
    openFriendLink: async () => ({ ok: true, view: { state: 'ask', name: 'Ana' } }),
    acceptFriendLink: async () => ({ ok: true }),
  };
}

const StatsContext = createContext<StatsClient | null>(null);

/** How many games wait for the player, as the last load of a screen said, for
 *  the tab bar. */
const WaitingContext = createContext(0);
const SetWaitingContext = createContext<(count: number) => void>(() => {});

export const useWaitingCount = (): number => useContext(WaitingContext);

export function StatsProvider({ client, children }: { client: StatsClient; children: ReactNode }) {
  const [waiting, setWaiting] = useState(0);
  return createElement(
    StatsContext.Provider,
    { value: client },
    createElement(
      SetWaitingContext.Provider,
      { value: setWaiting },
      createElement(WaitingContext.Provider, { value: waiting }, children),
    ),
  );
}

export function useStatsClient(): StatsClient {
  const client = useContext(StatsContext);
  if (!client) {
    throw new Error(
      'useStats(), useMyGames() and useFriends() must be used within a StatsProvider',
    );
  }
  return client;
}

/** Calls `again` when the browser says that it is online. */
function useOnline(again: () => void): void {
  useEffect(() => {
    window.addEventListener('online', again);
    return () => {
      window.removeEventListener('online', again);
    };
  }, [again]);
}

/** While `failed`, calls `again` when the browser is online again, when the
 *  page becomes visible, and every `GAMES_REFRESH_MS` while it is visible. */
export function useRetry(failed: boolean, again: () => void): void {
  useEffect(() => {
    if (!failed) return;
    const visible = () => {
      if (document.visibilityState !== 'hidden') again();
    };
    const timer = setInterval(visible, GAMES_REFRESH_MS);
    window.addEventListener('online', again);
    document.addEventListener('visibilitychange', visible);
    return () => {
      clearInterval(timer);
      window.removeEventListener('online', again);
      document.removeEventListener('visibilitychange', visible);
    };
  }, [failed, again]);
}

/** Loads on every mount, so that opening a screen shows fresh data, and again
 *  after a failure (`useRetry`). A session the server no longer knows signs the
 *  player out. */
function useLoaded<T>(load: (client: StatsClient) => Promise<T | null>): Loaded<T> {
  const client = useStatsClient();
  const { expire } = usePlayer();
  const [state, setState] = useState<Loaded<T>>({ status: 'loading' });
  const [attempt, setAttempt] = useState(0);
  const again = useCallback(() => {
    setAttempt((count) => count + 1);
  }, []);
  useRetry(state.status === 'failed', again);

  useEffect(() => {
    let mounted = true;
    void load(client).then(
      (data) => {
        if (!mounted) return;
        if (data === null) expire();
        else setState({ status: 'ready', data });
      },
      (error: unknown) => {
        if (mounted) setState({ status: 'failed', noConnection: isNoAnswer(error) });
      },
    );
    return () => {
      mounted = false;
    };
    // `expire` is new after each change of the player, which must not load again.
  }, [client, load, attempt]);

  return state;
}

const loadStats = (client: StatsClient) => client.stats();

export const useStats = (): Loaded<PlayerStats> => useLoaded(loadStats);

/** How often a visible page loads the friends again, for who is online. */
export const FRIENDS_REFRESH_MS = 30_000;

const unmarked = ({ friends, requests }: MyFriends): MyFriends => ({
  friends: friends.map(({ id, name }) => ({ id, name })),
  requests,
});

/** The friends of the player, loaded on mount, unless `first` has them already,
 *  then every `FRIENDS_REFRESH_MS` while the page is visible and at once when
 *  it becomes visible again. A failed load keeps the friends, without who is
 *  online: that is about now. */
export function useFriends(first?: MyFriends): Loaded<MyFriends> {
  const client = useStatsClient();
  const { expire } = usePlayer();
  const [state, setState] = useState<Loaded<MyFriends>>(
    first ? { status: 'ready', data: first } : { status: 'loading' },
  );

  const [online, setOnline] = useState(0);
  useOnline(
    useCallback(() => {
      setOnline((count) => count + 1);
    }, []),
  );

  useEffect(() => {
    let mounted = true;
    // As for the games, an older answer never replaces a newer one.
    let sent = 0;
    let shown = 0;
    let timer: ReturnType<typeof setInterval> | undefined;

    const load = () => {
      const request = ++sent;
      const newer = () => mounted && request > shown;
      void client.friends().then(
        (data) => {
          if (!newer()) return;
          shown = request;
          if (data === null) expire();
          else setState({ status: 'ready', data });
        },
        () => {
          if (!newer()) return;
          shown = request;
          setState((current) =>
            current.status === 'ready'
              ? { status: 'ready', data: unmarked(current.data) }
              : { status: 'failed' },
          );
        },
      );
    };
    const follow = () => {
      clearInterval(timer);
      if (document.visibilityState === 'hidden') return;
      load();
      timer = setInterval(load, FRIENDS_REFRESH_MS);
    };

    if (!first || online > 0) load();
    if (document.visibilityState !== 'hidden') timer = setInterval(load, FRIENDS_REFRESH_MS);
    document.addEventListener('visibilitychange', follow);
    return () => {
      mounted = false;
      clearInterval(timer);
      document.removeEventListener('visibilitychange', follow);
    };
    // `expire` is new after each change of the player, and `first` only counts
    // on mount: neither must load again.
  }, [client, online]);

  return state;
}

/** How often a visible screen loads the games again. */
export const GAMES_REFRESH_MS = 10_000;

/** How often a hidden page loads them, for the title of its browser tab. */
export const HIDDEN_REFRESH_MS = 30_000;

/** "(1) Milestones" while a turn, an invite or a rematch request waits. */
export function tabTitle({ open, invites, rematches }: MyGames): string {
  const waiting = splitOpenGames(open).yourTurn.length + invites.length + rematches.length;
  return waiting === 0 ? 'Milestones' : `(${waiting}) Milestones`;
}

/** The games of the player, loaded on mount, every `GAMES_REFRESH_MS` while
 *  the page is visible, every `HIDDEN_REFRESH_MS` while it is hidden and at
 *  once when it becomes visible again. Each answer sets the title of the
 *  browser tab. Loading again
 *  keeps what is shown until the answer, and also when it fails. A new
 *  `attempt` tries a failed first load again, through `loading`. */
export function useMyGames(attempt = 0): Loaded<MyGames> {
  const client = useStatsClient();
  const { expire } = usePlayer();
  const setWaiting = useContext(SetWaitingContext);
  const [state, setState] = useState<Loaded<MyGames>>({ status: 'loading' });

  useEffect(() => {
    let mounted = true;
    // Answers can overtake each other: an older one never replaces a newer one.
    let sent = 0;
    let shown = 0;
    let timer: ReturnType<typeof setInterval> | undefined;

    const load = () => {
      const request = ++sent;
      const newer = () => mounted && request > shown;
      void client.games().then(
        (data) => {
          if (!newer()) return;
          shown = request;
          if (data === null) expire();
          else {
            rememberListed(client, data);
            document.title = tabTitle(data);
            void closeOverNotifications(data);
            setWaiting(splitOpenGames(data.open).yourTurn.length);
            setState({ status: 'ready', data });
          }
        },
        (error: unknown) => {
          if (!newer()) return;
          shown = request;
          const noConnection = isNoAnswer(error);
          setState((current) =>
            current.status === 'ready'
              ? { ...current, noConnection }
              : { status: 'failed', noConnection },
          );
        },
      );
    };
    const follow = () => {
      clearInterval(timer);
      const hidden = document.visibilityState === 'hidden';
      if (!hidden) load();
      timer = setInterval(load, hidden ? HIDDEN_REFRESH_MS : GAMES_REFRESH_MS);
    };

    setState((current) => (current.status === 'failed' ? { status: 'loading' } : current));
    follow();
    document.addEventListener('visibilitychange', follow);
    window.addEventListener('online', load);
    const unfollow = onResignDropped(load);
    return () => {
      unfollow();
      mounted = false;
      clearInterval(timer);
      document.removeEventListener('visibilitychange', follow);
      window.removeEventListener('online', load);
    };
    // `expire` is new after each change of the player, which must not load again.
  }, [client, attempt]);

  return state;
}

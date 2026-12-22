import { createContext, createElement, useContext } from 'react';
import type { ReactNode } from 'react';
import type { ProfileId } from '@milestones/engine';

export type PlayerCard = {
  id: string;
  name: string;
  initials: string;
  avatarColor: string;
  rating: number;
  reliability: number;
  /** The pace label: the median seconds per turn (DESIGN.md section 8). */
  pace: string;
  /** Games played, shown as the Games row of MatchFound.dc.html. */
  games: number;
};

export type Me = PlayerCard & {
  /** Percentage of games won, 0 to 100. */
  winRate: number;
  streak: string;
  gamesPlayed: number;
  since: string;
  region: string;
};

export type Presence = 'online' | 'in-game' | 'offline';

export type Buddy = PlayerCard & {
  presence: Presence;
  status: string;
  recordAgainstYou: string;
};

export type BuddyRequest = { from: PlayerCard };

export type ModeRating = { mode: ProfileId; rating: number; record: string };

export type ProfileStats = {
  reliability: { abandoned: number; timeoutLosses: number; reconnects: string };
  stats: [string, string][];
  ratings: ModeRating[];
};

export type AsyncGame = {
  id: string;
  opponent: PlayerCard;
  mode: ProfileId;
  yourTurn: boolean;
  summary: string;
  timeLeft: string;
  progress: string;
};

export type Invite = {
  id: string;
  from: PlayerCard;
  mode: ProfileId;
  pace: 'live' | 'async';
  detail: string;
};

export type FinishedGame = {
  id: string;
  opponent: PlayerCard;
  mode: ProfileId;
  won: boolean;
  when: string;
};

export interface AccountClient {
  me(): Me;
  profileStats(): ProfileStats;
  /** The buddy list. Synchronous by contract: it returns the current list,
   *  never a promise, so screens can rely on it on their first render. A
   *  real client serves it from its local store. */
  buddies(): Buddy[];
  buddyRequests(): BuddyRequest[];
  inviteCode(): string;
  asyncGames(): AsyncGame[];
  invites(): Invite[];
  finishedGames(): FinishedGame[];
  /** The fake match for a mode, until real matchmaking exists. */
  opponentFor(mode: ProfileId): PlayerCard;
}

/** The signed-in player: Home.dc.html and Profile.dc.html. */
const ME: Me = {
  id: 'alex',
  name: 'Alex R.',
  initials: 'AR',
  avatarColor: '#1F4A47',
  rating: 1540,
  reliability: 98,
  // MatchFound.dc.html: You, pace Fast, 212 games.
  pace: 'Fast',
  games: 212,
  winRate: 58,
  streak: 'W3',
  gamesPlayed: 212,
  since: 'March',
  region: 'EU West',
};

/** Fictional people, sample numbers from the design files. */
// MatchFound.dc.html: Mira, pace Fast, 167 games.
const MIRA: PlayerCard = {
  id: 'mira',
  name: 'Mira K.',
  initials: 'MK',
  avatarColor: '#3A2E5C',
  rating: 1512,
  reliability: 95,
  pace: 'Fast',
  games: 167,
};

const JONAS: PlayerCard = {
  id: 'jonas',
  name: 'Jonas V.',
  initials: 'JV',
  avatarColor: '#4A3324',
  rating: 1604,
  reliability: 91,
  pace: 'Steady',
  games: 289,
};

const PRIYA: PlayerCard = {
  id: 'priya',
  name: 'Priya S.',
  initials: 'PS',
  avatarColor: '#23415E',
  rating: 1487,
  reliability: 88,
  pace: 'Steady',
  games: 128,
};

const RUBEN: PlayerCard = {
  id: 'ruben',
  name: 'Ruben D.',
  initials: 'RD',
  avatarColor: '#2F4A2A',
  rating: 1523,
  reliability: 96,
  pace: 'Fast',
  games: 205,
};

const SAM: PlayerCard = {
  id: 'sam',
  name: 'Sam T.',
  initials: 'ST',
  avatarColor: '#5C3A2E',
  rating: 1466,
  reliability: 84,
  pace: 'Slow',
  games: 64,
};

/** Buddies.dc.html. */
const BUDDIES: Buddy[] = [
  {
    ...MIRA,
    presence: 'online',
    status: 'Online · 4 W · 3 L against you',
    recordAgainstYou: '4 W · 3 L',
  },
  {
    ...JONAS,
    presence: 'in-game',
    status: 'In a game · Standard',
    recordAgainstYou: '9 W · 11 L',
  },
  {
    ...PRIYA,
    presence: 'offline',
    status: 'Last seen 2 h ago',
    recordAgainstYou: '3 W · 5 L',
  },
  {
    ...RUBEN,
    presence: 'offline',
    status: 'Last seen yesterday',
    recordAgainstYou: '1 W · 2 L',
  },
];

/** Profile.dc.html. The design shows an old "Duo" mode; Flip replaces it. */
const PROFILE_STATS: ProfileStats = {
  reliability: { abandoned: 1, timeoutLosses: 0, reconnects: '4 of 4' },
  stats: [
    ['Median turn time', '6.4 s'],
    ['Milestones per hand', '0.62'],
    ['Avg penalty per hand', '18 pts'],
    ['Hits per game', '9.1'],
    ['Blocks played / received', '41 / 37'],
    ['Win rate starting first / second', '61% / 55%'],
    ['Longest win streak', '7'],
  ],
  ratings: [
    { mode: 'express', rating: 1540, record: '62 W · 44 L' },
    { mode: 'flip', rating: 1488, record: '29 W · 31 L' },
    { mode: 'standard', rating: 1616, record: '32 W · 14 L' },
  ],
};

/** Games.dc.html: one game on your turn, two waiting for the opponent. */
const ASYNC_GAMES: AsyncGame[] = [
  {
    id: 'async-1',
    opponent: MIRA,
    mode: 'flip',
    yourTurn: true,
    summary: 'Mira discarded a flip card · wild side now',
    timeLeft: '18h',
    progress: 'You: milestone 3 · Mira: milestone 2 · Hand 2',
  },
  {
    id: 'async-2',
    opponent: JONAS,
    mode: 'standard',
    yourTurn: false,
    summary: 'You laid down milestone 6',
    timeLeft: '22h',
    progress: 'You: milestone 6 · Jonas: milestone 5 · Hand 3',
  },
  {
    id: 'async-3',
    opponent: PRIYA,
    mode: 'express',
    yourTurn: false,
    summary: 'You played your turn 3 h ago',
    timeLeft: '21h',
    progress: 'You: milestone 2 · Priya: milestone 3 · Hand 1',
  },
];

/** Games.dc.html: a challenge from Ruben. */
const INVITES: Invite[] = [
  {
    id: 'invite-1',
    from: RUBEN,
    mode: 'express',
    pace: 'async',
    detail: '24 h per turn · expires in 6 days',
  },
];

/** Games.dc.html. */
const FINISHED_GAMES: FinishedGame[] = [
  { id: 'finished-1', opponent: MIRA, mode: 'standard', won: true, when: '2 days ago' },
];

/** Fictional opponents for the fake match, one per mode. */
const OPPONENTS: Record<ProfileId, PlayerCard> = {
  standard: {
    id: 'nora',
    name: 'Nora B.',
    initials: 'NB',
    avatarColor: '#5C3A44',
    rating: 1588,
    reliability: 93,
    pace: 'Fast',
    games: 176,
  },
  express: {
    id: 'tomas',
    name: 'Tomas W.',
    initials: 'TW',
    avatarColor: '#3A4A2E',
    rating: 1512,
    reliability: 95,
    pace: 'Fast',
    games: 143,
  },
  flip: {
    id: 'ines',
    name: 'Ines C.',
    initials: 'IC',
    avatarColor: '#2E3A5C',
    rating: 1467,
    reliability: 90,
    pace: 'Steady',
    games: 88,
  },
};

/** The fake thresholds of the Matching-on panel of Searching.dc.html, with
 *  the widening rules of DESIGN.md section 8: the skill window grows with the
 *  wait, pace is dropped after 20 seconds and region after 40. They sit next
 *  to the fake account client so real matchmaking can replace them later. */
export const MATCHING_CRITERIA_RULES = {
  /** The starting skill window: the rating ± this. */
  skillWindow: 120,
  /** The window grows by this many rating points… */
  skillWindowStep: 20,
  /** …every this many seconds waited. */
  skillWindowStepSeconds: 10,
  /** DESIGN.md section 8: pace is ignored after this many seconds. */
  paceDroppedAt: 20,
  /** DESIGN.md section 8: region is ignored after this many seconds. */
  regionDroppedAt: 40,
} as const;

/**
 * The fake account client. It serves the sample data of the account screens in
 * `docs/design/`; the accounts goal replaces it with a real client.
 */
export function createFakeAccountClient(): AccountClient {
  return {
    me: () => ME,
    profileStats: () => PROFILE_STATS,
    buddies: () => BUDDIES,
    buddyRequests: () => [{ from: SAM }],
    inviteCode: () => 'K7Q2MX',
    asyncGames: () => ASYNC_GAMES,
    invites: () => INVITES,
    finishedGames: () => FINISHED_GAMES,
    opponentFor: (mode: ProfileId) => OPPONENTS[mode],
  };
}

export const AccountContext = createContext<AccountClient | null>(null);

export function AccountProvider({
  client,
  children,
}: {
  client: AccountClient;
  children: ReactNode;
}) {
  return createElement(AccountContext.Provider, { value: client }, children);
}

/** The account client for the signed-in player. Throws outside a provider. */
export function useAccount(): AccountClient {
  const client = useContext(AccountContext);
  if (!client) {
    throw new Error('useAccount() must be used within an AccountProvider');
  }
  return client;
}

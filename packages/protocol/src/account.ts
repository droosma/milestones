// The replies of `/api/me/stats`, `/api/me/games` and `/api/me/friends`, of
// asking a player to be a friend, and the numbers of one seat in a game: the one definition of their shape, shared by the server and the web app. The type-level tests in
// account.test.ts keep the mode and the end reason in step with the engine.

import { type ListedModeId, MODE_IDS, type ModeId } from '@milestones/engine';
import { z } from 'zod';

import { PlayerIndex } from './seats.js';

/** The id of a mode: the milestone modes, Pile-up, Blind Dozen and Step-up. */
export const Mode = z.enum(MODE_IDS as [ModeId, ...ModeId[]]);

const ListedMode = z.custom<ListedModeId>((value) => typeof value === 'string');

/** How strong the bot plays. */
export const BotLevel = z.enum(['easy', 'normal', 'hard']);
export type BotLevel = z.infer<typeof BotLevel>;

const Record3 = z.object({ games: z.number(), wins: z.number(), losses: z.number() });

/** The numbers of one seat in one game, as saved with the game and sent with
 *  `gameOver`. */
export const SeatSummary = z.object({
  hands: z.number(),
  milestones: z.number(),
  penalty: z.number(),
  hits: z.number(),
  blocksPlayed: z.number(),
  blocksReceived: z.number(),
  timeouts: z.number(),
  drops: z.number(),
  reconnects: z.number(),
  turnMs: z.array(z.number()),
});
export type SeatSummary = z.infer<typeof SeatSummary>;

/** The body of `GET /api/me/stats`. Rates are fractions from 0 to 1. A number
 *  with nothing to divide by is null. Every number but `bot` counts the games
 *  against people only. */
export const PlayerStats = z.object({
  total: Record3,
  /** The games against the bot. */
  bot: Record3,
  /** The same games, by the level of the bot. */
  botLevels: z.record(BotLevel, Record3),
  modes: z.object({
    ...(Object.fromEntries(MODE_IDS.map((mode) => [mode, Record3])) as Record<
      ModeId,
      typeof Record3
    >),
    dozen: Record3.default({ games: 0, wins: 0, losses: 0 }),
    stepup: Record3.default({ games: 0, wins: 0, losses: 0 }),
  }),
  /** The games of three and more players, which count in no other number here
   *  but `strikes`. */
  group: Record3,
  winRate: z.number().nullable(),
  /** The current run of equal results. */
  streak: z.object({ won: z.boolean(), length: z.number() }).nullable(),
  longestWinStreak: z.number(),
  /** Games lost by not responding: `timeout-forfeit` or `abandon`. */
  strikes: z.number(),
  drops: z.number(),
  reconnects: z.number(),
  /** Over all turns of the last 20 games (DESIGN.md section 8). */
  medianTurnMs: z.number().nullable(),
  milestonesPerHand: z.number().nullable(),
  penaltyPerHand: z.number().nullable(),
  hitsPerGame: z.number().nullable(),
  blocksPlayed: z.number(),
  blocksReceived: z.number(),
  winRateStarting: z.number().nullable(),
  winRateSecond: z.number().nullable(),
});
export type PlayerStats = z.infer<typeof PlayerStats>;

/** The names of the bots of a group, in the order in which they are given out. */
export const BOT_NAMES = ['Milo', 'Luna', 'Otto', 'Pip', 'Fern'] as const;

/** The name of the next bot of a group: the first that nobody on a seat has. */
export function nextBotName(taken: readonly (string | null)[]): string {
  // More bots than names cannot sit, but a player may have taken one.
  for (let number = 1; ; number++) {
    const name = BOT_NAMES.map((bot) => (number === 1 ? bot : `${bot} ${number}`)).find(
      (bot) => !taken.includes(bot),
    );
    if (name !== undefined) return name;
  }
}

/** `relaxed` has turns of days, or no turn timer against the bot. */
export const Pace = z.enum(['live', 'relaxed']);
export type Pace = z.infer<typeof Pace>;

/** The name of each pace, on every screen and in every notification. */
export const PACE_TEXT: Record<Pace, string> = {
  live: 'Live',
  relaxed: 'Anytime',
};

/** An open game as `GET /api/me/games` lists it. */
export const OpenGameItem = z.object({
  gameId: z.string(),
  mode: ListedMode,
  openedAt: z.number(),
  /** Null while nobody else has a seat, or when their account is gone. */
  opponent: z.string().nullable(),
  /** In a group with two or more others who sit: their names, the bots of a
   *  dealt game last. */
  others: z.array(z.string()).optional(),
  /** In such a group, the name of the person on turn when that is another one. */
  turnName: z.string().optional(),
  /** The opponent is the bot, not a person. */
  bot: z.literal(true).optional(),
  /** The level of the bot, when the opponent is the bot. */
  level: BotLevel.optional(),
  /** A race: the first through all milestones wins, without penalty points. */
  race: z.literal(true).optional(),
  pace: Pace,
  /** What a game without a second player waits for: whoever opens its link, or
   *  the invited friend. This player can then end it. */
  waits: z.enum(['link', 'invite']).optional(),
  /** False while the game is not dealt. */
  yourTurn: z.boolean(),
  /** When the time of the turn is over, which can be past, or before the deal
   *  when the invite ends; null without either. */
  endsAt: z.number().nullable(),
});
export type OpenGameItem = z.infer<typeof OpenGameItem>;

/** What the player and an opponent are: friends, asked by the player, or
 *  neither. A declined request still reads as asked. */
export const FriendStatus = z.enum(['friend', 'asked', 'none']);
export type FriendStatus = z.infer<typeof FriendStatus>;

/** A finished game as `GET /api/me/games` lists it. */
export const FinishedGameItem = z.object({
  gameId: z.string(),
  mode: ListedMode,
  /** When the cards were dealt. */
  startedAt: z.number().optional(),
  endedAt: z.number(),
  won: z.boolean(),
  endReason: z.enum(['completed', 'resign', 'timeout-forfeit', 'abandon']),
  /** The name the opponent has now, or null when their account is gone. */
  opponent: z.string().nullable(),
  friend: FriendStatus,
  /** The opponent is the bot, not a person. */
  bot: z.literal(true).optional(),
  /** The level of the bot, when the opponent is the bot. */
  level: BotLevel.optional(),
  /** Set for a relaxed game between two players. */
  pace: z.literal('relaxed').optional(),
  race: z.literal(true).optional(),
  /** How many seats a game of three or more had; `opponent` then names all
   *  the others who have an account. */
  players: z.number().optional(),
  /** In such a game, the names that `opponent` joins, one by one. */
  others: z.array(z.string()).optional(),
});
export type FinishedGameItem = z.infer<typeof FinishedGameItem>;

/** A rematch request that waits for this player, as `GET /api/me/games` lists
 *  it. `gameId` is the finished game. */
export const RematchItem = z.object({
  gameId: z.string(),
  mode: ListedMode,
  /** The name of the player who asks. */
  opponent: z.string(),
  endsAt: z.number(),
  /** Set when the rematch is played over several days, as its game was. */
  pace: Pace.optional(),
  race: z.literal(true).optional(),
});
export type RematchItem = z.infer<typeof RematchItem>;

/** An invite to a game that waits for this player, as `GET /api/me/games`
 *  lists it: the shape of a rematch request, with the waiting game and its
 *  pace. */
export const InviteItem = RematchItem.extend({
  pace: Pace,
  /** In a group: who else is asked or sits already. */
  others: z.array(z.string()).optional(),
});
export type InviteItem = z.infer<typeof InviteItem>;

/** The reply with status 409 of `POST /api/games` when the two players have an
 *  open invite already, whoever asked. `gameId` is its game. */
export const AlreadyInvited = z.object({
  error: z.literal('already-invited'),
  gameId: z.string(),
});
export type AlreadyInvited = z.infer<typeof AlreadyInvited>;

/** A friend, or a friend request that waits for this player: the id of the
 *  friendship and the name the other player has now. */
export const FriendItem = z.object({ id: z.string(), name: z.string() });
export type FriendItem = z.infer<typeof FriendItem>;

/** What a friend who is online does: `in-game` when they are connected to a
 *  running live game. */
export const Presence = z.enum(['online', 'in-game']);
export type Presence = z.infer<typeof Presence>;

/** A friend in the list: without `presence` while they are away, or do not show
 *  that they are online. It holds no time. */
export const ListedFriend = FriendItem.extend({ presence: Presence.optional() });
export type ListedFriend = z.infer<typeof ListedFriend>;

/** The body of `GET /api/me/friends`: the friends who are online first, then by
 *  name. */
export const MyFriends = z.object({
  friends: z.array(ListedFriend),
  requests: z.array(FriendItem),
});
export type MyFriends = z.infer<typeof MyFriends>;

/** The reply of `GET /api/games/:id/friend`. */
export const FriendState = z.object({ friend: FriendStatus });
export type FriendState = z.infer<typeof FriendState>;

/** The reply of `POST /api/games/:id/friend`. */
export const FriendAsked = z.object({ friend: FriendStatus.exclude(['none']) });
export type FriendAsked = z.infer<typeof FriendAsked>;

/** The reply with status 409 when a limit stops a request or an accept. */
export const FriendLimit = z.object({
  error: z.enum(['too-many-friends', 'too-many-requests']),
  /** Who is at the limit. */
  player: z.enum(['you', 'opponent']),
});
export type FriendLimit = z.infer<typeof FriendLimit>;

/** The code of a friend link: the body of `POST /api/friend-link/open` and
 *  `accept`, and of `POST /api/me/friend-links/own`. */
export const FriendLinkCode = z.object({ code: z.string().min(1).max(100) });

/** The id of a friend link: not its code, so it cannot open the link. The reply
 *  of `POST /api/me/friend-links/own`. */
export const FriendLinkId = z.object({ id: z.string() });
export type FriendLinkId = z.infer<typeof FriendLinkId>;

/** The reply of `POST /api/me/friend-links`, the only one with a code. */
export const FriendLink = FriendLinkId.extend(FriendLinkCode.shape).extend({ endsAt: z.number() });
export type FriendLink = z.infer<typeof FriendLink>;

/** The most characters of the name of a friend link. */
export const MAX_LINK_NAME = 30;

/** The body of `PATCH /api/me/friend-links/:id`; an empty name takes it away. */
export const FriendLinkName = z.object({ name: z.string().trim().max(MAX_LINK_NAME) });

/** A working friend link of the player: the name they gave it, when it was made
 *  and ends, and how many became their friend through it. */
export const FriendLinkItem = FriendLinkId.extend({
  name: z.string().nullable(),
  madeAt: z.number(),
  endsAt: z.number(),
  joins: z.number().int().nonnegative(),
});
export type FriendLinkItem = z.infer<typeof FriendLinkItem>;

/** The reply of `GET /api/me/friend-links`: the newest first. */
export const MyFriendLinks = z.object({ links: z.array(FriendLinkItem) });
export type MyFriendLinks = z.infer<typeof MyFriendLinks>;

/** The reply of `POST /api/friend-link/open`: what the link of another player,
 *  or the own one, means to this player. `name` is that of its owner. */
export const FriendLinkView = z.discriminatedUnion('state', [
  z.object({ state: z.literal('ask'), name: z.string() }),
  z.object({ state: z.literal('own') }),
  z.object({ state: z.literal('friends'), name: z.string() }),
  z.object({ state: z.literal('full'), name: z.string(), player: FriendLimit.shape.player }),
]);
export type FriendLinkView = z.infer<typeof FriendLinkView>;

/** The body of `POST` and `DELETE /api/search`: a search for an Anytime game
 *  against a stranger. */
export const SearchRequest = z.object({ mode: Mode, race: z.boolean().optional() });
export type SearchRequest = z.infer<typeof SearchRequest>;

/** The reply of `POST /api/search`: the game that started, or the end of the
 *  search that waits. */
export const SearchReply = z.discriminatedUnion('state', [
  z.object({ state: z.literal('matched'), gameId: z.string() }),
  z.object({ state: z.literal('waiting'), endsAt: z.number() }),
]);
export type SearchReply = z.infer<typeof SearchReply>;

/** A search that waits, as `GET /api/me/games` lists it. */
export const SearchItem = z.object({
  mode: ListedMode,
  race: z.literal(true).optional(),
  endsAt: z.number(),
});
export type SearchItem = z.infer<typeof SearchItem>;

/** The body of `POST` and `DELETE /api/me/blocks`: a game with the player to
 *  block or to unblock. */
export const BlockRequest = z.object({
  gameId: z.string().min(1).max(100),
  /** Which player of a group; absent in a game of two. */
  seat: PlayerIndex.optional(),
});
export type BlockRequest = z.infer<typeof BlockRequest>;

/** A block of the player as `GET /api/me/blocks` lists it. The id is of the
 *  block, not of the blocked player. */
export const BlockItem = z.object({ id: z.string(), name: z.string(), blockedAt: z.number() });
export type BlockItem = z.infer<typeof BlockItem>;

/** The body of `GET /api/me/blocks`: newest first. */
export const MyBlocks = z.object({ blocks: z.array(BlockItem) });
export type MyBlocks = z.infer<typeof MyBlocks>;

/** The body of `GET /api/me/games`. */
export const MyGames = z.object({
  open: z.array(OpenGameItem),
  finished: z.array(FinishedGameItem),
  rematches: z.array(RematchItem),
  friendRequests: z.array(FriendItem),
  invites: z.array(InviteItem),
  searches: z.array(SearchItem),
});
export type MyGames = z.infer<typeof MyGames>;

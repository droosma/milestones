// The searches for a live game against a stranger, held by one `Matchmaker`
// (DESIGN.md section 8). Each page has a WebSocket for its search, which
// hibernates. The searches are in the storage of the object, so that a restart
// keeps the time waited. `choose` decides who plays whom; this file keeps the
// list and the sockets, and makes the games.

import type { BotLevel, ProfileId } from '@milestones/engine';
import { LiveSearchQuery, type LiveSearchMessage } from '@milestones/protocol';

import { LIVE_BOT_AFTER_MS, LIVE_JOIN_MS, LIVE_RESUME_MS, LIVE_RETRY_MS } from './clock.js';
import type { Env } from './env.js';
import { choose, nextChange } from './livePairs.js';
import {
  MAX_OPEN_GAMES,
  claimMatch,
  claimOpenGame,
  openGamesOf,
  removeOpenGame,
} from './openGames.js';
import { answerPings } from './pings.js';
import { type Player, getPlayer } from './players.js';
import type { InitBody, JoinCheck } from './room.js';
import { isStruck, rememberStrangers } from './searches.js';

/** The close code of a socket whose search ended with an error or was
 *  replaced: the client does not connect again. */
const REFUSED_CLOSE_CODE = 4000;

/** The close codes of a page that stops its search: a normal close, a page that
 *  goes away and a close without a code. */
const STOPPED_CLOSE_CODES = [1000, 1001, 1005];

/** A search as it is stored, under `search:<playerId>`. */
type Entry = {
  playerId: string;
  mode: ProfileId;
  race: boolean;
  level: BotLevel;
  struck: boolean;
  askedAt: number;
  /** The socket of the search. */
  socket: string;
  /** The game of its match, until that started or ended. */
  gameId?: string;
};

/** A match that waits for its players to join, under `match:<gameId>`. */
type Match = {
  gameId: string;
  joinBy: number;
  /** The level of the bot; absent in a match of two players. */
  level?: BotLevel;
  playerIds: string[];
};

type Attachment = { playerId: string; socket: string; version: string };

type Refusal = Extract<LiveSearchMessage, { type: 'refused' }>['code'];

const searchKey = (playerId: string) => `search:${playerId}`;
const matchKey = (gameId: string) => `match:${gameId}`;

const attachmentOf = (ws: WebSocket) => ws.deserializeAttachment() as Attachment;

const send = (ws: WebSocket, message: LiveSearchMessage) => ws.send(JSON.stringify(message));

function refuse(ws: WebSocket, code: Refusal): void {
  send(ws, { type: 'refused', code });
  ws.close(REFUSED_CLOSE_CODE, code);
}

const searching = (askedAt: number): LiveSearchMessage => ({
  type: 'searching',
  waitedMs: Date.now() - askedAt,
  pings: true,
});

const matched = ({ gameId, level }: Match): LiveSearchMessage => ({
  type: 'matched',
  gameId,
  pings: true,
  ...(level ? { bot: true, level } : { bot: false }),
});

/** Waits for all the work, also when a part fails, so that no round overlaps
 *  the next one. Then throws the first failure. */
async function all(work: Promise<void>[]): Promise<void> {
  const failed = (await Promise.allSettled(work)).find((result) => result.status === 'rejected');
  if (failed) throw failed.reason;
}

export class LiveQueue {
  /** The round that runs or ran last, and the one that waits for it. */
  private running: Promise<void> = Promise.resolve();
  private queued: Promise<void> | null = null;

  constructor(
    private readonly ctx: DurableObjectState,
    private readonly env: Env,
  ) {
    answerPings(ctx);
  }

  /** The WebSocket upgrade of a search, forwarded by the Worker. */
  async connect(request: Request): Promise<Response> {
    const playerId = request.headers.get('X-Player-Id')!;
    const query = LiveSearchQuery.parse(Object.fromEntries(new URL(request.url).searchParams));
    const { 0: client, 1: server } = new WebSocketPair();
    const reply = () => new Response(null, { status: 101, webSocket: client });
    let count: number;
    let struck: boolean;
    try {
      [count, struck] = await Promise.all([
        openGamesOf(this.env.DB, playerId, Date.now()),
        isStruck(this.env.DB, playerId),
      ]);
    } catch (error) {
      console.error('could not search', error);
      server.accept();
      refuse(server, 'unavailable');
      return reply();
    }
    const { mode, level = 'normal' } = query;
    const race = query.race === '1';
    const key = searchKey(playerId);
    const old = await this.ctx.storage.get<Entry>(key);
    const same = old?.mode === mode && old.race === race ? old : undefined;
    // A search that waits for its match to start holds a place already.
    if (count >= MAX_OPEN_GAMES && same?.gameId === undefined) {
      server.accept();
      refuse(server, 'too-many-games');
      return reply();
    }
    const socket = crypto.randomUUID();
    const askedAt = same?.askedAt ?? Date.now();
    const entry: Entry = { playerId, mode, race, level, struck, askedAt, socket };
    if (same?.gameId !== undefined) entry.gameId = same.gameId;
    const replaced = this.ctx.getWebSockets(playerId);
    this.ctx.acceptWebSocket(server, [playerId]);
    const version = this.env.CF_VERSION.id;
    server.serializeAttachment({ playerId, socket, version } satisfies Attachment);
    await this.ctx.storage.put(key, entry);
    for (const ws of replaced) {
      if (ws.readyState === WebSocket.READY_STATE_OPEN) refuse(ws, 'replaced');
    }
    if (entry.gameId === undefined) {
      send(server, searching(askedAt));
    } else {
      const match = await this.ctx.storage.get<Match>(matchKey(entry.gameId));
      send(server, matched(match!));
    }
    this.ctx.waitUntil(this.round());
    return reply();
  }

  /** A socket that the page closed ends its search. One that was lost, with no
   *  `code` or another one, or that a deploy closed does not: the page connects
   *  again. */
  async close(ws: WebSocket, code?: number): Promise<void> {
    const { playerId, socket, version } = attachmentOf(ws);
    const key = searchKey(playerId);
    const entry = await this.ctx.storage.get<Entry>(key);
    const stopped = code !== undefined && STOPPED_CLOSE_CODES.includes(code);
    if (stopped && entry?.socket === socket && version === this.env.CF_VERSION.id) {
      await this.ctx.storage.delete(key);
    }
    await this.round();
  }

  /** Does what is due: checks the matches, makes new ones and sets the alarm.
   *  One round runs at a time, and at most one more waits for it. */
  round(): Promise<void> {
    this.queued ??= this.running
      .catch(() => undefined)
      .then(() => {
        this.queued = null;
        this.running = this.run().catch(async (error: unknown) => {
          console.error('could not match the live searches', error);
          await this.ctx.storage.setAlarm(Date.now() + LIVE_RETRY_MS);
        });
        return this.running;
      });
    return this.queued;
  }

  /** The open socket of the search; a closing one is none. */
  private socketOf({ playerId, socket }: Entry): WebSocket | undefined {
    return this.ctx
      .getWebSockets(playerId)
      .find(
        (ws) => ws.readyState === WebSocket.READY_STATE_OPEN && attachmentOf(ws).socket === socket,
      );
  }

  private async entries(): Promise<Entry[]> {
    return [...(await this.ctx.storage.list<Entry>({ prefix: 'search:' })).values()];
  }

  private async matches(): Promise<Match[]> {
    return [...(await this.ctx.storage.list<Match>({ prefix: 'match:' })).values()];
  }

  private async run(): Promise<void> {
    const due = (await this.matches()).filter((match) => match.joinBy <= Date.now());
    try {
      await all(due.map((match) => this.checkJoins(match)));
    } catch (error) {
      // Its alarm comes again; the other searches are matched all the same.
      console.error('could not check a match', error);
    }

    const now = Date.now();
    const waiting: Entry[] = [];
    for (const entry of await this.entries()) {
      if (this.socketOf(entry)) {
        if (entry.gameId === undefined) waiting.push(entry);
      } else if (entry.askedAt + LIVE_BOT_AFTER_MS + LIVE_RESUME_MS <= now) {
        // Its page never came back after a restart.
        await this.ctx.storage.delete(searchKey(entry.playerId));
      }
    }
    if (waiting.length > 0) {
      const { pairs, bots } = choose(await this.facts(waiting), now);
      await all([
        ...pairs.map((pair) => this.startPair(pair)),
        ...bots.map((search) => this.startBot(search)),
      ]);
    }
    await this.schedule(now);
  }

  /** The searches with what D1 knows now: blocks and last strangers. Ends the
   *  search of a deleted account. */
  private async facts(waiting: Entry[]) {
    const ids = JSON.stringify(waiting.map((entry) => entry.playerId));
    const listed = 'SELECT value FROM json_each(?1)';
    const [players, blocks] = await this.env.DB.batch<{ id: string; other: string | null }>([
      this.env.DB.prepare(
        `SELECT id, last_stranger_id AS other FROM players WHERE id IN (${listed})`,
      ).bind(ids),
      this.env.DB.prepare(
        `SELECT blocker_id AS id, blocked_id AS other FROM blocks
         WHERE blocker_id IN (${listed}) AND blocked_id IN (${listed})`,
      ).bind(ids),
    ]);
    const lasts = new Map(players!.results.map(({ id, other }) => [id, other]));
    const found = [];
    for (const entry of waiting) {
      if (!lasts.has(entry.playerId)) {
        await this.end(entry, 'unavailable');
        continue;
      }
      found.push({
        ...entry,
        lastStranger: lasts.get(entry.playerId)!,
        blocked: blocks!.results.flatMap(({ id, other }) =>
          id === entry.playerId ? [other!] : [],
        ),
      });
    }
    return found;
  }

  private async end(entry: Entry, code: Refusal): Promise<void> {
    const ws = this.socketOf(entry);
    const key = searchKey(entry.playerId);
    // A new connection may have replaced the search since `entry` was read.
    if ((await this.ctx.storage.get<Entry>(key))?.socket === entry.socket) {
      await this.ctx.storage.delete(key);
    }
    if (ws) refuse(ws, code);
  }

  /** The stored searches, when each still waits as it did when it was chosen;
   *  else null: it was closed or replaced meanwhile. */
  private async stillWaiting(searches: Entry[]): Promise<[Entry, WebSocket][] | null> {
    const stored = await this.ctx.storage.get<Entry>(searches.map((s) => searchKey(s.playerId)));
    const found: [Entry, WebSocket][] = [];
    for (const { playerId, socket } of searches) {
      const entry = stored.get(searchKey(playerId));
      const ws = entry?.socket === socket ? this.socketOf(entry) : undefined;
      if (!entry || !ws) return null;
      found.push([entry, ws]);
    }
    return found;
  }

  private async startPair(pair: [Entry, Entry]): Promise<void> {
    if (!(await this.stillWaiting(pair))) return;
    const id = this.env.GAME_ROOM.newUniqueId();
    const gameId = id.toString();
    const [{ mode, race }] = pair;
    const ids = [pair[0].playerId, pair[1].playerId] as const;
    const now = Date.now();
    if (!(await claimMatch(this.env.DB, gameId, ids, mode, race, now))) {
      // One of them reached the limit of open games since the search started.
      for (const search of pair) {
        if ((await openGamesOf(this.env.DB, search.playerId, now)) >= MAX_OPEN_GAMES) {
          await this.end(search, 'too-many-games');
          this.ctx.waitUntil(this.round());
        }
      }
      return;
    }
    await this.open(id, pair, undefined, async () => {
      const [first, second] = await Promise.all(
        ids.map((player) => getPlayer(this.env.DB, player)),
      );
      const seat = ({ id: playerId, name }: Player) => ({ playerId, name });
      return {
        mode,
        seats: [seat(first!), seat(second!)],
        rematchOf: null,
        ...(race && { race }),
      };
    });
  }

  private async startBot(search: Entry): Promise<void> {
    if (!(await this.stillWaiting([search]))) return;
    const id = this.env.GAME_ROOM.newUniqueId();
    const gameId = id.toString();
    const { playerId, mode, race, level } = search;
    const row = { gameId, playerId, mode, openedAt: Date.now(), bot: true, level, race };
    if (!(await claimOpenGame(this.env.DB, row))) {
      await this.end(search, 'too-many-games');
      return;
    }
    await this.open(id, [search], level, async () => {
      const { name } = (await getPlayer(this.env.DB, playerId))!;
      return {
        mode,
        seats: [{ playerId, name }],
        rematchOf: null,
        bot: true,
        level,
        ...(race && { race }),
      };
    });
  }

  /** Sets up the room of a match and tells its players. When the room cannot be
   *  set up, the game goes and this throws, so that the round is tried again
   *  soon. When a search ended meanwhile, the game goes
   *  and the other one waits on. */
  private async open(
    id: DurableObjectId,
    searches: Entry[],
    level: BotLevel | undefined,
    init: () => Promise<InitBody>,
  ): Promise<void> {
    const gameId = id.toString();
    try {
      const response = await this.env.GAME_ROOM.get(id).fetch('https://room/init', {
        method: 'POST',
        body: JSON.stringify(await init()),
      });
      if (!response.ok) throw new Error(`the room answered ${response.status}`);
    } catch (error) {
      await removeOpenGame(this.env.DB, gameId);
      throw new Error('could not set up the matched game', { cause: error });
    }
    const playerIds = searches.map((search) => search.playerId);
    const joinBy = Date.now() + LIVE_JOIN_MS;
    const match: Match = { gameId, joinBy, ...(level && { level }), playerIds };
    const found = await this.stillWaiting(searches);
    if (!found) {
      // Kept until the room is gone, should the check fail.
      await this.ctx.storage.put(matchKey(gameId), match);
      await this.checkJoins(match);
      this.ctx.waitUntil(this.round());
      return;
    }
    // No other await: the match and its searches are stored together.
    await this.ctx.storage.put<Match | Entry>({
      [matchKey(gameId)]: match,
      ...Object.fromEntries(
        found.map(([entry]) => [searchKey(entry.playerId), { ...entry, gameId }]),
      ),
    });
    for (const [, ws] of found) {
      send(ws, matched(match));
    }
  }

  /** Asks the room of a match whether its game started. A game that did not is
   *  gone: who joined waits on with the time already waited, and the search of
   *  who did not ends. */
  private async checkJoins({ gameId, level, playerIds }: Match): Promise<void> {
    const room = this.env.GAME_ROOM.get(this.env.GAME_ROOM.idFromString(gameId));
    const response = await room.fetch('https://room/join-check', { method: 'POST' });
    if (!response.ok) throw new Error(`the room answered ${response.status}`);
    const { started, joined } = await response.json<JoinCheck>();
    if (started && level === undefined) {
      await rememberStrangers(this.env.DB, playerIds[0]!, playerIds[1]!);
    }
    for (const playerId of playerIds) {
      const entry = await this.ctx.storage.get<Entry>(searchKey(playerId));
      // Closed, or replaced by another search.
      if (entry?.gameId !== gameId) continue;
      const ws = this.socketOf(entry);
      if (!started && joined.includes(playerId)) {
        delete entry.gameId;
        await this.ctx.storage.put(searchKey(playerId), entry);
        if (ws) send(ws, searching(entry.askedAt));
      } else if (!started) {
        await this.end(entry, 'not-joined');
      } else {
        await this.ctx.storage.delete(searchKey(playerId));
        ws?.close(1000, 'started');
      }
    }
    await this.ctx.storage.delete(matchKey(gameId));
  }

  /** Sets the one alarm to whatever is due next after `now`, the time of the
   *  choice of this round. What was due then already failed: it is tried again a
   *  little later. */
  private async schedule(now: number): Promise<void> {
    const times = (await this.matches()).map((match) => match.joinBy);
    for (const entry of await this.entries()) {
      if (!this.socketOf(entry)) {
        times.push(entry.askedAt + LIVE_BOT_AFTER_MS + LIVE_RESUME_MS);
      } else if (entry.gameId === undefined) {
        times.push(nextChange(entry, now));
      }
    }
    if (times.length === 0) {
      await this.ctx.storage.deleteAlarm();
      return;
    }
    const at = Math.min(...times);
    // What came due since `now` is done at once.
    const present = Date.now();
    await this.ctx.storage.setAlarm(at > now ? Math.max(at, present) : present + LIVE_RETRY_MS);
  }
}

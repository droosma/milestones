// Live games against strangers (DESIGN.md section 8), through the API.
import {
  SELF,
  evictDurableObject,
  runDurableObjectAlarm,
  runInDurableObject,
} from 'cloudflare:test';
import { env } from 'cloudflare:workers';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { type LiveSearchMessage, MyGames, parseLiveSearchMessage } from '@milestones/protocol';

import { addBlock } from '../src/blocks.js';
import { saveGame } from '../src/games.js';
import * as openGames from '../src/openGames.js';
import * as playerStore from '../src/players.js';
import {
  ORIGIN,
  START,
  type SignedIn,
  connectAs,
  nextOf,
  readStorage,
  setClock,
  signIn,
} from './helpers.js';

let now = START;
const advance = (ms: number) => setClock((now += ms));

const matchmaker = () => env.MATCHMAKER.get(env.MATCHMAKER.idFromName('live'));
const alarm = () => runDurableObjectAlarm(matchmaker());
const stored = () =>
  runInDurableObject(matchmaker(), async (_, state) => ({
    keys: [...(await state.storage.list()).keys()],
    alarm: await state.storage.getAlarm(),
  }));

beforeEach(async () => {
  setClock((now = START));
  // The sockets and searches of the last test go.
  await runInDurableObject(matchmaker(), async (_, state) => {
    for (const ws of state.getWebSockets()) ws.close(1000);
    await state.storage.deleteAll();
    await state.storage.deleteAlarm();
  });
  await evictDurableObject(matchmaker());
  for (const table of ['searches', 'blocks', 'open_games']) {
    await env.DB.prepare(`DELETE FROM ${table}`).run();
  }
});

afterEach(() => {
  vi.restoreAllMocks();
});

const upgrade = ({ cookie }: SignedIn, query = 'mode=express', origin = ORIGIN) =>
  SELF.fetch(`${ORIGIN}/api/search/live?${query}`, {
    headers: { Upgrade: 'websocket', Origin: origin, cookie },
  });

/** The search of a page: `next` resolves with the messages in order. */
async function search(player: SignedIn, query?: string) {
  const response = await upgrade(player, query);
  expect(response.status).toBe(101);
  const ws = response.webSocket!;
  const inbox: LiveSearchMessage[] = [];
  const waiting: ((message: LiveSearchMessage) => void)[] = [];
  ws.addEventListener('message', (event) => {
    const parsed = parseLiveSearchMessage(event.data as string);
    if (!parsed.ok) throw new Error(`not a search message: ${String(event.data)}`);
    const resolve = waiting.shift();
    if (resolve) resolve(parsed.value);
    else inbox.push(parsed.value);
  });
  const closed = new Promise<number>((resolve) => {
    ws.addEventListener('close', (event) => resolve(event.code));
  });
  ws.accept();
  return {
    inbox,
    closed,
    close: () => ws.close(1000),
    next: () =>
      new Promise<LiveSearchMessage>((resolve) => {
        const message = inbox.shift();
        if (message) resolve(message);
        else waiting.push(resolve);
      }),
  };
}

type Search = Awaited<ReturnType<typeof search>>;

async function waits(player: SignedIn, query?: string) {
  const client = await search(player, query);
  expect(await client.next()).toMatchObject({ type: 'searching' });
  // So that the next search waits less long.
  advance(1);
  return client;
}

async function matched(client: Search) {
  const message = await client.next();
  expect(message.type).toBe('matched');
  return message as Extract<LiveSearchMessage, { type: 'matched' }>;
}

/** Two searches that found each other. */
async function pair(names = ['Ana', 'Bo']) {
  const [ana, bo] = await players(...names);
  const first = await waits(ana!);
  const second = await waits(bo!);
  const { gameId } = await matched(first);
  expect(await matched(second)).toEqual({ type: 'matched', gameId, bot: false, pings: true });
  return { ana: ana!, bo: bo!, first, second, gameId };
}

const players = (...names: string[]) => Promise.all(names.map((name) => signIn(name)));

/** The connection of the player drops: no close of the page arrives. */
const lose = ({ id }: SignedIn) =>
  runInDurableObject(matchmaker(), async (instance, state) => {
    const [ws] = state.getWebSockets(id);
    ws!.close(4001);
    await instance.webSocketClose(ws!, 1006);
  });

const stubOf = (gameId: string) => env.GAME_ROOM.get(env.GAME_ROOM.idFromString(gameId));

const roomOf = async (gameId: string) => (await readStorage(stubOf(gameId))).room;

const seated = async (gameId: string) => (await roomOf(gameId)).seats.map((seat) => seat.playerId);

const openIds = async ({ id }: SignedIn) =>
  (await openGames.listOpenGames(env.DB, id, now)).map((game) => game.gameId);

async function join(gameId: string, player: SignedIn) {
  const client = await connectAs(gameId, player);
  client.join();
  await nextOf(client, 'joined');
  return client;
}

/** Waits until the searches of these players are gone from the matchmaker. */
const gone = (...searchers: SignedIn[]) =>
  vi.waitFor(async () => {
    const { keys } = await stored();
    for (const { id } of searchers) expect(keys).not.toContain(`search:${id}`);
  });

/** Waits until a round has set the alarm to `at`. A search hears `searching`
 *  before its round ran, so an alarm run at once could find none. */
const alarmAt = (at: number) => vi.waitFor(async () => expect((await stored()).alarm).toBe(at));

/** Gives the player 3 games lost by not responding. */
async function strike(player: SignedIn) {
  for (let i = 0; i < 3; i++) {
    await saveGame(env.DB, {
      gameId: crypto.randomUUID(),
      mode: 'express',
      startedAt: START - 1000,
      endedAt: START - 500,
      starter: 0,
      winner: 1,
      endReason: 'timeout-forfeit',
      hands: 1,
      seed: 'seed',
      rematchOf: null,
      playerIds: [player.id, null],
      bot: false,
      log: [{ at: START - 1000, entry: { type: 'deal', starter: 0 } }],
    });
  }
}

/** Gives the player `count` open games. */
async function fill({ id }: SignedIn, count = openGames.MAX_OPEN_GAMES) {
  for (let i = 0; i < count; i++) {
    const row = {
      gameId: crypto.randomUUID(),
      playerId: id,
      mode: 'express',
      openedAt: now,
    } as const;
    expect(await openGames.claimOpenGame(env.DB, row)).toBe(true);
  }
}

describe('the upgrade of a live search', () => {
  it('needs a sign-in, the own origin and a mode', async () => {
    const [ana] = await players('Ana');

    expect((await upgrade({ ...ana!, cookie: '' })).status).toBe(401);
    expect((await upgrade(ana!, 'mode=express', 'https://elsewhere.example')).status).toBe(403);
    expect((await upgrade(ana!, 'mode=chess')).status).toBe(400);
  });
});

describe('a search for Pile-up', () => {
  it('gets one live game with a stranger', async () => {
    const [ana, bo] = await players('Ana', 'Bo');
    const first = await waits(ana!, 'mode=pileup');
    await waits(bo!, 'mode=pileup');

    const { gameId } = await matched(first);

    expect(await roomOf(gameId)).toMatchObject({ mode: 'pileup' });
    expect(await seated(gameId)).toEqual([ana!.id, bo!.id]);
  });

  it('gets the bot after 60 seconds, with passing on', async () => {
    const [ana] = await players('Ana');
    const client = await waits(ana!, 'mode=pileup');
    await alarmAt(START + 60_000);
    advance(60_000);
    await alarm();

    const reply = await matched(client);

    expect(reply).toMatchObject({ bot: true, level: 'normal' });
    const room = await roomOf(reply.gameId);
    expect(room).toMatchObject({ mode: 'pileup' });
    expect(room.passOn).toBeUndefined();
  });
});

describe('two searches', () => {
  it('get one live game, which is dealt when both joined', async () => {
    const { ana, bo, first, second, gameId } = await pair();

    expect(await seated(gameId)).toEqual([ana.id, bo.id]);
    expect((await roomOf(gameId)).pace).toBeUndefined();
    expect(await openIds(ana)).toEqual([gameId]);
    expect(await openIds(bo)).toEqual([gameId]);

    const a = await join(gameId, ana);
    const b = await join(gameId, bo);
    expect((await nextOf(a, 'state')).deadline).toBeGreaterThan(now);
    await nextOf(b, 'state');

    advance(15_000);
    await alarm();
    expect(await Promise.all([first.closed, second.closed])).toEqual([1000, 1000]);
    await gone(ana, bo);
    expect(await openIds(ana)).toEqual([gameId]);
    expect((await stored()).alarm).toBeNull();
  });

  it('that start at the same moment get one game', async () => {
    const [ana, bo] = await players('Ana', 'Bo');

    const [first, second] = await Promise.all([search(ana!), search(bo!)]);
    await first.next();
    await second.next();

    expect((await matched(first)).gameId).toBe((await matched(second)).gameId);
    expect(await openIds(ana!)).toHaveLength(1);
  });

  it('give the longer waiting of three the game first', async () => {
    const [ana, bo, cas] = await players('Ana', 'Bo', 'Cas');
    await strike(cas!);
    const c = await waits(cas!);
    advance(1000);
    const a = await waits(ana!);
    const b = await waits(bo!);

    const { gameId } = await matched(a);
    await matched(b);

    expect(await seated(gameId)).toEqual([ana!.id, bo!.id]);
    expect(c.inbox).toEqual([]);
  });

  it('for another mode or race do not meet', async () => {
    const [ana, bo, cas, dee] = await players('Ana', 'Bo', 'Cas', 'Dee');
    const a = await waits(ana!);
    await waits(bo!, 'mode=standard');
    await waits(cas!, 'mode=express&race=1');
    const d = await waits(dee!, 'mode=express&race=1');

    const { gameId } = await matched(d);

    expect(await seated(gameId)).toEqual([cas!.id, dee!.id]);
    expect((await roomOf(gameId)).race).toBe(true);
    expect(a.inbox).toEqual([]);
  });

  it('do not meet when one blocked the other', async () => {
    const [ana, bo, cas] = await players('Ana', 'Bo', 'Cas');
    await addBlock(env.DB, bo!.id, ana!.id, now);
    const a = await waits(ana!);
    await waits(bo!);
    const c = await waits(cas!);

    const { gameId } = await matched(c);

    expect(await seated(gameId)).toEqual([ana!.id, cas!.id]);
    await matched(a);
  });

  it('take somebody else than the last stranger', async () => {
    const { ana, bo, gameId } = await pair();
    await join(gameId, ana);
    await join(gameId, bo);
    advance(15_000);
    await alarm();
    await gone(ana, bo);
    const [cas] = await players('Cas');
    // Blocked for a moment, so that all three wait together: Ana, who chooses
    // first, then Bo, who would be next without the rule.
    await addBlock(env.DB, ana.id, bo.id, now);
    await addBlock(env.DB, ana.id, cas!.id, now);
    await addBlock(env.DB, bo.id, cas!.id, now);
    const a = await waits(ana);
    const b = await waits(bo);
    const c = await waits(cas!);
    await env.DB.prepare('DELETE FROM blocks').run();
    await alarm();

    const next = await matched(a);

    expect(await seated(next.gameId)).toEqual([ana.id, cas!.id]);
    await matched(c);
    expect(b.inbox).toEqual([]);
  });

  it('of the last strangers meet when nobody else waits', async () => {
    const { ana, bo, gameId } = await pair();
    await join(gameId, ana);
    await join(gameId, bo);
    advance(15_000);
    await alarm();
    await gone(ana, bo);

    const a = await waits(ana);
    await waits(bo);

    await matched(a);
  });

  it('match a player with strikes with everybody after 20 seconds', async () => {
    const [ana, bo] = await players('Ana', 'Bo');
    await strike(ana!);
    const a = await waits(ana!);
    const b = await waits(bo!);
    await alarmAt(START + 20_000);
    expect(a.inbox).toEqual([]);

    advance(20_000);
    await alarm();

    expect((await matched(a)).gameId).toBe((await matched(b)).gameId);
  });
});

describe('a search alone', () => {
  it('gets the bot after 60 seconds, and says so', async () => {
    const [ana] = await players('Ana');
    const a = await waits(ana!);
    await alarmAt(START + 60_000);
    advance(59_998);
    await alarm();
    expect(a.inbox).toEqual([]);

    advance(1);
    await alarm();
    const reply = await matched(a);

    expect(reply).toMatchObject({ bot: true, level: 'normal' });
    const client = await connectAs(reply.gameId, ana!);
    client.join();
    expect(await nextOf(client, 'joined')).toMatchObject({ opponentBot: true });
    advance(15_000);
    await alarm();
    expect(await a.closed).toBe(1000);
    expect(await openIds(ana!)).toEqual([reply.gameId]);
  });

  it('gets the bot at the chosen level, for the same mode and race', async () => {
    const [ana] = await players('Ana');
    const a = await waits(ana!, 'mode=flip&race=1&level=hard');
    await alarmAt(START + 60_000);
    advance(60_000);
    await alarm();

    const reply = await matched(a);

    expect(reply).toMatchObject({ bot: true, level: 'hard' });
    expect(await roomOf(reply.gameId)).toMatchObject({ mode: 'flip', race: true, level: 'hard' });
  });

  it('gets no bot game that stays when the player does not join it', async () => {
    const [ana] = await players('Ana');
    const a = await waits(ana!);
    await alarmAt(START + 60_000);
    advance(60_000);
    await alarm();
    await matched(a);

    advance(15_000);
    await alarm();

    expect(await a.next()).toEqual({ type: 'refused', code: 'not-joined' });
    expect(await openIds(ana!)).toEqual([]);
  });

  it('ends as soon as its socket closes', async () => {
    const [ana, bo] = await players('Ana', 'Bo');
    const a = await waits(ana!);

    a.close();
    await gone(ana!);
    const b = await waits(bo!);

    expect(b.inbox).toEqual([]);
    expect(await openIds(bo!)).toEqual([]);
  });

  it('keeps the time waited when its connection is lost', async () => {
    const [ana] = await players('Ana');
    await waits(ana!);

    await lose(ana!);
    advance(10_000);
    const again = await search(ana!);

    expect(await again.next()).toEqual({ type: 'searching', waitedMs: 10_001, pings: true });
  });

  it('that closes just before a match gives no game', async () => {
    const [ana, bo] = await players('Ana', 'Bo');
    const a = await waits(ana!);
    const claim = openGames.claimMatch;
    // Holds the match back until the test has closed the other search. Both
    // sides poll: a promise would carry one side into the context of the other.
    let claiming = false;
    let closed = false;
    let claimed = false;
    vi.spyOn(openGames, 'claimMatch').mockImplementationOnce(async (...args) => {
      claiming = true;
      await vi.waitFor(() => expect(closed).toBe(true));
      const ok = await claim(...args);
      claimed = true;
      return ok;
    });

    const b = await waits(bo!);
    await vi.waitFor(() => expect(claiming).toBe(true));
    a.close();
    await gone(ana!);
    closed = true;
    // The end state: the match was claimed, and its game and match are gone
    // again. Until the claim, the searches alone look like this too.
    await vi.waitFor(async () => {
      expect(claimed).toBe(true);
      expect((await stored()).keys).toEqual([`search:${bo!.id}`]);
      expect(await openIds(bo!)).toEqual([]);
    });
    expect(b.inbox).toEqual([]);
  });
});

describe('a match that does not start', () => {
  it('keeps its game for a player whose connection is lost', async () => {
    const { ana, gameId } = await pair();

    await lose(ana);
    const again = await search(ana);

    expect(await matched(again)).toEqual({ type: 'matched', gameId, bot: false, pings: true });
    expect(await openIds(ana)).toEqual([gameId]);
  });

  it('is tried again soon when its room cannot be set up', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const claim = openGames.claimMatch;
    vi.spyOn(openGames, 'claimMatch').mockImplementationOnce(async (...args) => {
      vi.spyOn(playerStore, 'getPlayer').mockRejectedValueOnce(new Error('D1 is away'));
      return claim(...args);
    });
    const [ana, bo] = await players('Ana', 'Bo');
    const a = await waits(ana!);
    const b = await waits(bo!);
    await vi.waitFor(async () => expect((await stored()).alarm).toBeLessThanOrEqual(now + 5000));
    expect([await openIds(ana!), await openIds(bo!)]).toEqual([[], []]);
    expect([a.inbox, b.inbox]).toEqual([[], []]);

    advance(5000);
    await alarm();

    expect((await matched(a)).gameId).toBe((await matched(b)).gameId);
  });

  it('leaves who joined in the queue with the time waited, and ends the other search', async () => {
    const [ana, bo] = await players('Ana', 'Bo');
    const a = await waits(ana!);
    advance(5000);
    const b = await waits(bo!);
    const { gameId } = await matched(a);
    await matched(b);
    const client = await join(gameId, ana!);

    advance(15_000);
    await alarm();

    expect(await a.next()).toEqual({ type: 'searching', waitedMs: 20_002, pings: true });
    expect(await b.next()).toEqual({ type: 'refused', code: 'not-joined' });
    expect(await nextOf(client, 'error')).toMatchObject({ code: 'expired' });
    expect([await openIds(ana!), await openIds(bo!)]).toEqual([[], []]);
    const stats = await env.DB.prepare(
      'SELECT COUNT(*) AS games FROM game_players WHERE player_id IN (?, ?)',
    )
      .bind(ana!.id, bo!.id)
      .first();
    expect(stats).toEqual({ games: 0 });

    // 40 more seconds make 60.
    advance(39_998);
    await alarm();
    expect(await matched(a)).toMatchObject({ bot: true });
  });

  it('ends both searches when nobody joined', async () => {
    const { ana, bo, first, second } = await pair();

    advance(15_000);
    await alarm();

    for (const client of [first, second]) {
      expect(await client.next()).toEqual({ type: 'refused', code: 'not-joined' });
    }
    expect([await openIds(ana), await openIds(bo)]).toEqual([[], []]);
    await gone(ana, bo);
  });
});

describe('one search per player', () => {
  it('is replaced by a new one, which keeps the time waited for the same game', async () => {
    const [ana] = await players('Ana');
    const phone = await waits(ana!);
    advance(10_000);

    const laptop = await search(ana!);

    expect(await laptop.next()).toEqual({ type: 'searching', waitedMs: 10_001, pings: true });
    expect(await phone.next()).toEqual({ type: 'refused', code: 'replaced' });
    expect(await phone.closed).toBe(4000);
    const other = await search(ana!, 'mode=flip');
    expect(await other.next()).toEqual({ type: 'searching', waitedMs: 0, pings: true });
    expect((await stored()).keys).toEqual([`search:${ana!.id}`]);
    expect(await openIds(ana!)).toEqual([]);
  });

  it('can wait beside a search for an Anytime game', async () => {
    const [ana] = await players('Ana');
    await SELF.fetch(`${ORIGIN}/api/search`, {
      method: 'POST',
      headers: { cookie: ana!.cookie, origin: ORIGIN },
      body: JSON.stringify({ mode: 'express' }),
    });

    await waits(ana!);

    const response = await SELF.fetch(`${ORIGIN}/api/me/games`, {
      headers: { cookie: ana!.cookie },
    });
    const games = MyGames.parse(await response.json());
    expect(games.searches).toHaveLength(1);
    expect(games.open).toEqual([]);
  });
});

describe('the limit of open games', () => {
  it('refuses a search with 5 open games', async () => {
    const [ana] = await players('Ana');
    await fill(ana!);

    const a = await search(ana!);

    expect(await a.next()).toEqual({ type: 'refused', code: 'too-many-games' });
    expect(await a.closed).toBe(4000);
  });

  it('that a search reaches meanwhile leaves the other one waiting', async () => {
    const [ana, bo] = await players('Ana', 'Bo');
    const a = await waits(ana!);
    await fill(ana!);

    const b = await waits(bo!);

    expect(await a.next()).toEqual({ type: 'refused', code: 'too-many-games' });
    expect(await openIds(bo!)).toEqual([]);
    expect(b.inbox).toEqual([]);
  });
});

describe('a restart', () => {
  it('that keeps the sockets keeps the search', async () => {
    const [ana] = await players('Ana');
    const a = await waits(ana!);
    await alarmAt(START + 60_000);
    await evictDurableObject(matchmaker(), { webSockets: 'hibernate' });

    advance(60_000);
    await alarm();

    expect(await matched(a)).toMatchObject({ bot: true });
  });

  it('that closes them keeps the time waited for when the page connects again', async () => {
    const [ana, bo] = await players('Ana', 'Bo');
    await waits(ana!);
    env.CF_VERSION.id = 'next-version';
    await evictDurableObject(matchmaker(), { webSockets: 'close' });
    advance(30_000);

    // Nobody gets a game with a page that is not there.
    const b = await waits(bo!, 'mode=flip');
    const again = await search(ana!);

    expect(await again.next()).toEqual({ type: 'searching', waitedMs: 30_002, pings: true });
    expect(b.inbox).toEqual([]);
  });

  it('forgets a search whose page never comes back', async () => {
    const [ana] = await players('Ana');
    await waits(ana!);
    await alarmAt(START + 60_000);
    env.CF_VERSION.id = 'later-version';
    await evictDurableObject(matchmaker(), { webSockets: 'close' });

    advance(120_000);
    await alarm();

    await gone(ana!);
    expect((await stored()).alarm).toBeNull();
  });

  it('during a match tells the page of it again', async () => {
    const { ana, gameId } = await pair();
    env.CF_VERSION.id = 'newest-version';
    await evictDurableObject(matchmaker(), { webSockets: 'close' });

    const again = await search(ana);

    expect(await matched(again)).toEqual({ type: 'matched', gameId, bot: false, pings: true });
  });
});

describe('200 searches at once', () => {
  it('get 100 games, each player one', { timeout: 120_000 }, async () => {
    const many = await players(...Array.from({ length: 200 }, (_, i) => `P${i}`));
    const started = performance.now();

    const clients = await Promise.all(many.map((player) => search(player)));
    const games = await Promise.all(
      clients.map(async (client) => {
        await client.next();
        return (await matched(client)).gameId;
      }),
    );

    console.info(`200 searches matched in ${Math.round(performance.now() - started)} ms`);
    expect(new Set(games).size).toBe(100);
    for (const gameId of new Set(games)) {
      expect(games.filter((id) => id === gameId)).toHaveLength(2);
    }
    const rows = await env.DB.prepare(
      'SELECT COUNT(*) AS rows, COUNT(DISTINCT player_id) AS players FROM open_games',
    ).first();
    expect(rows).toEqual({ rows: 200, players: 200 });
  });
});

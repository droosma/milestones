// Relaxed games between two friends (DESIGN.md sections 6 and 7).
import { SELF, runDurableObjectAlarm, runInDurableObject } from 'cloudflare:test';
import { env } from 'cloudflare:workers';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { type PlayerIndex, faceOf, duelOpponent } from '@milestones/engine';
import { MyGames } from '@milestones/protocol';

import { RELAXED_IDLE_GAME_MS, RELAXED_INVITE_TTL_MS, RELAXED_TURN_MS } from '../src/clock.js';
import { askFriend } from '../src/friends.js';
import { MAX_OPEN_GAMES, claimOpenGame, listOpenGames } from '../src/openGames.js';
import type { GameRoom } from '../src/room.js';
import { putGame } from '../src/storage.js';
import {
  FIFTH_ODD,
  KEPT,
  ODDS,
  ORIGIN,
  START,
  type SignedIn,
  connectAs,
  giveOdds,
  nextOf,
  readLog,
  readStorage,
  setClock,
  signIn,
  getGame,
} from './helpers.js';
import { listStatsRows } from './referenceStats.js';

const DAY = 24 * 60 * 60 * 1000;

const version = env.CF_VERSION.id;
let now = START;
const advance = (ms: number) => setClock((now += ms));

beforeEach(async () => {
  setClock((now = START));
  await env.DB.prepare('DELETE FROM game_invites').run();
});

afterEach(() => {
  env.CF_VERSION.id = version;
  vi.restoreAllMocks();
});

const call = (method: string, path: string, { cookie }: SignedIn, body?: object) =>
  SELF.fetch(`${ORIGIN}${path}`, {
    method,
    headers: { cookie, origin: ORIGIN },
    ...(body && { body: JSON.stringify(body) }),
  });

const gamesOf = async (player: SignedIn) =>
  MyGames.parse(await (await call('GET', '/api/me/games', player)).json());

const openIds = async ({ id }: SignedIn) =>
  (await listOpenGames(env.DB, id, now)).map((game) => game.gameId);

const stubOf = (gameId: string) => env.GAME_ROOM.get(env.GAME_ROOM.idFromString(gameId));

async function friends() {
  const [ana, bo] = [await signIn('Ana'), await signIn('Bo')];
  await askFriend(env.DB, ana.id, bo.id, 0);
  await askFriend(env.DB, bo.id, ana.id, 0);
  const { id: friendshipId } = (await env.DB.prepare(
    'SELECT id FROM friendships WHERE asker_id = ?',
  )
    .bind(ana.id)
    .first<{ id: string }>())!;
  return { ana, bo, friendshipId };
}

/** Ana invited Bo to a relaxed game; nobody is connected. */
async function invited() {
  const two = await friends();
  const response = await call('POST', '/api/games', two.ana, {
    mode: 'express',
    friendshipId: two.friendshipId,
    pace: 'relaxed',
  });
  expect(response.status).toBe(201);
  const { gameId } = await response.json<{ gameId: string }>();
  return { ...two, gameId, stub: stubOf(gameId) };
}

const accept = (gameId: string, player: SignedIn) =>
  call('POST', `/api/games/${gameId}/invite`, player);

async function dealt() {
  const game = await invited();
  expect((await accept(game.gameId, game.bo)).status).toBe(200);
  return game;
}

type Game = Awaited<ReturnType<typeof dealt>>;

const seatOf = (game: Game, seat: PlayerIndex) => [game.ana, game.bo][seat]!;
const onTurn = async (game: Game) => (await readStorage(game.stub)).game!.state.current;

/** Connects, reads `joined` and the state. */
async function sit(game: Game, player: SignedIn) {
  const client = await connectAs(game.gameId, player);
  client.join();
  await nextOf(client, 'joined');
  const state = await nextOf(client, 'state');
  return { ...client, state };
}
type Client = Awaited<ReturnType<typeof sit>>;

async function send(client: Client, intent: object) {
  client.send(JSON.stringify(intent));
  await nextOf(client, 'events');
  return nextOf(client, 'state');
}

/** The player on turn comes alone, draws, discards and leaves. */
async function turn(game: Game) {
  const seat = await onTurn(game);
  const client = await sit(game, seatOf(game, seat));
  await send(client, { type: 'draw', source: 'pile' });
  const { hand } = (await readStorage(game.stub)).game!.state.players[seat]!;
  const card = hand.find((one) => faceOf(one, 'color').kind !== 'block')!;
  await send(client, { type: 'discard', cardId: card.id });
  client.close();
  return seat;
}

/** What the list of each player says about the game. */
async function listed(game: Game) {
  const lists = [await gamesOf(game.ana), await gamesOf(game.bo)];
  return lists.map(({ open }) => open.find(({ gameId }) => gameId === game.gameId));
}

/** Waits until both lists say whose turn it is, until the time of the room. */
async function expectListed(game: Game) {
  const stored = (await readStorage(game.stub)).game!;
  await vi.waitFor(async () => {
    const [ana, bo] = await listed(game);
    for (const [seat, item] of [ana, bo].entries()) {
      expect(item).toMatchObject({
        pace: 'relaxed',
        yourTurn: seat === stored.state.current,
        endsAt: stored.deadline,
      });
    }
  });
}

describe('a relaxed invite', () => {
  it('shows for 7 days, and counts for the one who asked', async () => {
    const game = await invited();
    const { ana, bo, gameId } = game;
    const endsAt = START + RELAXED_INVITE_TTL_MS;
    advance(RELAXED_INVITE_TTL_MS - 1);

    expect((await gamesOf(bo)).invites).toEqual([
      { gameId, mode: 'express', opponent: 'Ana', endsAt, pace: 'relaxed' },
    ]);
    expect((await gamesOf(ana)).open).toMatchObject([
      { gameId, pace: 'relaxed', yourTurn: false, endsAt },
    ]);
    expect(await openIds(bo)).toEqual([]);
    expect((await readStorage(game.stub)).alarm).toBe(endsAt);
    expect((await gamesOf(ana)).open[0]?.waits).toBe('invite');
  });

  it('deals when the friend accepts after days, with nobody connected', async () => {
    const game = await invited();
    advance(6 * DAY);

    const response = await accept(game.gameId, game.bo);

    expect(await response.json()).toEqual({ gameId: game.gameId });
    const { room, game: stored } = await readStorage(game.stub);
    expect(room.seats.map((seat) => seat.connected)).toEqual([false, false]);
    expect(stored!.deadline).toBe(now + RELAXED_TURN_MS);
    expect((await gamesOf(game.bo)).invites).toEqual([]);
    await expectListed(game);
    // A repeat changes nothing.
    expect((await accept(game.gameId, game.bo)).status).toBe(200);
    expect((await readStorage(game.stub)).game!.seed).toBe(stored!.seed);
  });

  it('deals also when the friend joins with a socket', async () => {
    const game = await invited();

    const client = await sit(game, game.bo);

    expect(client.state.deadline).toBe(START + RELAXED_TURN_MS);
    await expectListed(game);
  });

  it('is over after 7 days', async () => {
    const game = await invited();
    advance(RELAXED_INVITE_TTL_MS);

    expect((await accept(game.gameId, game.bo)).status).toBe(404);
    expect(await openIds(game.ana)).toEqual([]);
  });

  it('is accepted by the invited friend only, and not at the limit of 5', async () => {
    const game = await invited();
    expect((await accept(game.gameId, game.ana)).status).toBe(404);
    expect((await accept('not-an-id', game.bo)).status).toBe(404);
    for (let place = 0; place < MAX_OPEN_GAMES; place += 1) {
      const row = { gameId: crypto.randomUUID(), playerId: game.bo.id, mode: 'flip' } as const;
      await claimOpenGame(env.DB, { ...row, openedAt: now });
    }

    const response = await accept(game.gameId, game.bo);

    expect(response.status).toBe(409);
    expect(await response.json()).toEqual({ error: 'too-many-games' });
    expect((await readStorage(game.stub)).game).toBeUndefined();
  });

  it('needs a friend, and a live invite cannot be accepted this way', async () => {
    const { ana, bo, friendshipId } = await friends();
    const bot = await call('POST', '/api/games', ana, {
      mode: 'express',
      opponent: 'bot',
      pace: 'relaxed',
    });
    expect(bot.status).toBe(400);

    const live = await call('POST', '/api/games', ana, { mode: 'express', friendshipId });
    const { gameId } = await live.json<{ gameId: string }>();

    expect((await accept(gameId, bo)).status).toBe(404);
  });
});

describe('a relaxed link', () => {
  async function linked() {
    const [ana, bo] = [await signIn('Ana'), await signIn('Bo')];
    const response = await call('POST', '/api/games', ana, { mode: 'express', pace: 'relaxed' });
    expect(response.status).toBe(201);
    const { gameId } = await response.json<{ gameId: string }>();
    return { ana, bo, gameId, stub: stubOf(gameId) };
  }

  /** The creator opens the game and leaves it. */
  async function visit(gameId: string, player: SignedIn) {
    const client = await connectAs(gameId, player);
    client.join();
    expect(await nextOf(client, 'joined')).toMatchObject({ relaxed: true, opponentName: null });
    client.close();
  }

  it('counts as an open game and waits 7 days, also after its creator left', async () => {
    const { ana, gameId, stub } = await linked();
    const endsAt = START + RELAXED_INVITE_TTL_MS;

    await visit(gameId, ana);

    await vi.waitFor(async () => {
      expect((await readStorage(stub)).room.seats[0]!.connected).toBe(false);
    });
    expect((await readStorage(stub)).alarm).toBe(endsAt);
    expect((await gamesOf(ana)).open).toMatchObject([
      { gameId, pace: 'relaxed', waits: 'link', opponent: null, yourTurn: false, endsAt },
    ]);
    // Your own link, again: the same seat.
    advance(DAY);
    await visit(gameId, ana);
    expect((await readStorage(stub)).room.seats[1]!.playerId).toBeNull();
  });

  it('starts when the other one joins after 6 days, and the seat is then taken', async () => {
    const { ana, bo, gameId, stub } = await linked();
    await visit(gameId, ana);
    advance(6 * DAY);

    const client = await connectAs(gameId, bo);
    client.join();
    await nextOf(client, 'joined');

    expect((await nextOf(client, 'state')).deadline).toBe(now + RELAXED_TURN_MS);
    expect(await openIds(bo)).toEqual([gameId]);
    const late = await connectAs(gameId, await signIn('Cas'));
    late.join();
    expect(await nextOf(late, 'error')).toMatchObject({ code: 'room-full' });
    expect((await readStorage(stub)).room.seats[1]!.playerId).toBe(bo.id);
  });

  it('does not work after 8 days, also when the alarm is late', async () => {
    const { ana, bo, gameId } = await linked();
    advance(8 * DAY);

    const client = await connectAs(gameId, bo);
    client.join();

    expect(await nextOf(client, 'error')).toMatchObject({ code: 'expired' });
    expect(await openIds(ana)).toEqual([]);
  });

  it('is taken back by its creator only, which frees the place', async () => {
    const { ana, bo, gameId } = await linked();
    const end = (player: SignedIn) => call('DELETE', `/api/games/${gameId}/invite`, player);

    expect((await end(bo)).status).toBe(404);
    expect((await end(ana)).status).toBe(204);

    expect(await openIds(ana)).toEqual([]);
    const late = await connectAs(gameId, bo);
    late.join();
    expect(await nextOf(late, 'error')).toMatchObject({ code: 'expired' });
  });

  it('ends for one of the two when somebody joins at the same moment', async () => {
    const { ana, bo, gameId } = await linked();
    const client = await connectAs(gameId, bo);

    client.join();
    const { status } = await call('DELETE', `/api/games/${gameId}/invite`, ana);

    // Stopped: the guest is turned away. Refused: the guest has the seat.
    if (status === 204) {
      expect(await nextOf(client, 'error')).toMatchObject({ code: 'expired' });
      expect(await openIds(bo)).toEqual([]);
    } else {
      expect(status).toBe(404);
      await nextOf(client, 'joined');
      expect(await openIds(bo)).toEqual([gameId]);
    }
  });

  it('cannot be taken back once the game has started', async () => {
    const { ana, bo, gameId } = await linked();
    await visit(gameId, ana);
    const client = await connectAs(gameId, bo);
    client.join();
    await nextOf(client, 'joined');
    await nextOf(client, 'state');

    expect((await call('DELETE', `/api/games/${gameId}/invite`, ana)).status).toBe(404);
    expect((await gamesOf(ana)).open[0]?.waits).toBeUndefined();
  });

  it('is taken back also when it is live', async () => {
    const [ana, bo] = [await signIn('Ana'), await signIn('Bo')];
    const response = await call('POST', '/api/games', ana, { mode: 'express' });
    const { gameId } = await response.json<{ gameId: string }>();
    expect((await gamesOf(ana)).open[0]?.waits).toBe('link');

    expect((await call('DELETE', `/api/games/${gameId}/invite`, bo)).status).toBe(404);
    expect((await call('DELETE', `/api/games/${gameId}/invite`, ana)).status).toBe(204);

    expect(await openIds(ana)).toEqual([]);
    const late = await connectAs(gameId, bo);
    late.join();
    expect(await nextOf(late, 'error')).toMatchObject({
      code: 'expired',
      message: 'This game is over',
    });
  });

  it('cannot be taken back once the other one joined', async () => {
    const { ana, bo, gameId } = await linked();
    const client = await connectAs(gameId, bo);
    client.join();
    await nextOf(client, 'joined');

    const response = await call('DELETE', `/api/games/${gameId}/invite`, ana);

    expect(response.status).toBe(404);
    expect(await openIds(bo)).toEqual([gameId]);
  });

  it('cannot be taken back once the other one joined a live game', async () => {
    const [ana, bo] = [await signIn('Ana'), await signIn('Bo')];
    const response = await call('POST', '/api/games', ana, { mode: 'express' });
    const { gameId } = await response.json<{ gameId: string }>();
    const client = await connectAs(gameId, bo);
    client.join();
    await nextOf(client, 'joined');

    expect((await call('DELETE', `/api/games/${gameId}/invite`, ana)).status).toBe(404);

    expect(await openIds(ana)).toEqual([gameId]);
    expect(await openIds(bo)).toEqual([gameId]);
    expect((await gamesOf(ana)).open[0]?.waits).toBeUndefined();
  });

  it('is refused at the limit of 5 open games', async () => {
    const ana = await signIn('Ana');
    for (let place = 0; place < MAX_OPEN_GAMES; place += 1) {
      const row = { gameId: crypto.randomUUID(), playerId: ana.id, mode: 'flip' } as const;
      await claimOpenGame(env.DB, { ...row, openedAt: now });
    }

    const response = await call('POST', '/api/games', ana, { mode: 'express', pace: 'relaxed' });

    expect(response.status).toBe(409);
  });
});

describe('a relaxed game', () => {
  it('is played without the two ever being online together, and lists each turn', async () => {
    const game = await dealt();

    for (let count = 0; count < 4; count += 1) {
      advance(2 * DAY);
      await turn(game);
      await expectListed(game);
    }
    // Closing the app is no drop.
    expect((await readLog(game.stub)).map(({ type }) => type)).not.toContain('drop');
    expect((await readLog(game.stub)).map(({ type }) => type)).not.toContain('rejoin');
  });

  it('shows the moves to both when they are connected', async () => {
    const game = await dealt();
    const seat = await onTurn(game);
    const mover = await sit(game, seatOf(game, seat));
    const watcher = await sit(game, seatOf(game, duelOpponent(seat, 2)));
    // The other one sees that the mover is there, and the mover the watcher.
    await nextOf(mover, 'state');

    await send(mover, { type: 'draw', source: 'pile' });

    await nextOf(watcher, 'events');
    expect((await nextOf(watcher, 'state')).view.current).toBe(seat);
  });

  it('makes no move after 3 days, and takes a late one', async () => {
    const game = await dealt();
    const { game: before } = await readStorage(game.stub);
    advance(RELAXED_TURN_MS + DAY);
    await runDurableObjectAlarm(game.stub);
    expect((await readStorage(game.stub)).game!.state).toEqual(before!.state);

    const seat = await onTurn(game);
    const client = await sit(game, seatOf(game, seat));
    const state = await send(client, { type: 'draw', source: 'pile' });

    expect(state.view).toMatchObject({ status: 'playing', current: seat });
    expect(state.deadline).toBe(now + RELAXED_TURN_MS);
    await expectListed(game);
  });

  it('lets the other player claim it after 3 days, not before', async () => {
    const game = await dealt();
    const seat = await onTurn(game);
    advance(RELAXED_TURN_MS - 1);
    const client = await sit(game, seatOf(game, duelOpponent(seat, 2)));
    client.send(JSON.stringify({ type: 'claimTimeout' }));
    expect(await nextOf(client, 'error')).toMatchObject({ code: 'claim-too-early' });

    advance(1);
    client.send(JSON.stringify({ type: 'claimTimeout' }));

    await nextOf(client, 'events');
    await nextOf(client, 'state');
    expect(await nextOf(client, 'gameOver')).toMatchObject({ endReason: 'timeout-forfeit' });
    await vi.waitFor(async () => expect(await openIds(game.ana)).toEqual([]));
    const [row] = await listStatsRows(env.DB, seatOf(game, seat).id);
    expect(row).toMatchObject({ won: false, relaxed: true, bot: false });
    expect((await gamesOf(game.ana)).finished).toMatchObject([{ pace: 'relaxed' }]);
  });

  it('ends without a result after 14 days without a move', async () => {
    const game = await dealt();
    advance(RELAXED_IDLE_GAME_MS - 1);
    expect(await openIds(game.bo)).toEqual([game.gameId]);
    await runDurableObjectAlarm(game.stub);
    expect((await readStorage(game.stub)).game).toBeDefined();

    advance(1);
    await runDurableObjectAlarm(game.stub);

    await vi.waitFor(async () => expect(await openIds(game.ana)).toEqual([]));
    expect(await openIds(game.bo)).toEqual([]);
    expect(await listStatsRows(env.DB, game.ana.id)).toEqual([]);
  });

  it('goes on after a deploy between turns, with the same time', async () => {
    const game = await dealt();
    await turn(game);
    const { game: before } = await readStorage(game.stub);
    env.CF_VERSION.id = 'next-version';
    advance(DAY);

    await turn(game);

    expect((await readStorage(game.stub)).game!.state.current).not.toBe(before!.state.current);
    await expectListed(game);
  });

  it('writes the list again after a failed write', async () => {
    const game = await dealt();
    await expectListed(game);
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
    await env.DB.prepare('ALTER TABLE open_games RENAME TO open_games_away').run();
    const seat = await onTurn(game);
    const client = await sit(game, seatOf(game, seat)).catch(() => undefined);
    await send(client!, { type: 'draw', source: 'pile' });
    const { hand } = (await readStorage(game.stub)).game!.state.players[seat]!;
    const card = hand.find((one) => faceOf(one, 'color').kind !== 'block')!;
    await send(client!, { type: 'discard', cardId: card.id });
    await vi.waitFor(async () => {
      expect(logged).toHaveBeenCalled();
      expect((await readStorage(game.stub)).game!.rowDue?.attempts).toBe(1);
    });
    await env.DB.prepare('ALTER TABLE open_games_away RENAME TO open_games').run();

    advance(60_000);
    await runDurableObjectAlarm(game.stub);

    await expectListed(game);
    expect((await readStorage(game.stub)).game!.rowDue).toBeUndefined();
  });

  it('keeps the save retry when a player resigns while the alarm writes the list', async () => {
    const game = await dealt();
    await expectListed(game);
    await sit(game, game.ana);
    vi.spyOn(console, 'error').mockImplementation(() => {});

    await runInDurableObject(game.stub, async (room: GameRoom, ctx) => {
      const stored = (await getGame(ctx.storage))!;
      await putGame(ctx.storage, { ...stored, rowDue: { at: now, attempts: 1 } });
      const [socket] = ctx.getWebSockets();
      const prepare = env.DB.prepare.bind(env.DB);
      const failing = (run: () => Promise<never>) =>
        ({ bind: () => ({ run }) }) as unknown as D1PreparedStatement;
      const down = () => Promise.reject(new Error('D1 is down'));
      vi.spyOn(env.DB, 'prepare').mockImplementation((sql) => {
        if (sql.includes('UPDATE open_games SET moved_at')) {
          return failing(async () => {
            await room.webSocketMessage(socket!, JSON.stringify({ type: 'resign' }));
            return down();
          });
        }
        return sql.includes('DELETE FROM open_games') ? failing(down) : prepare(sql);
      });
      await room.alarm();
    });

    const { room, alarm } = await readStorage(game.stub);
    expect(room.ending).toMatchObject({ saved: false });
    expect(alarm).toBe(room.ending!.nextSaveAt);
  });

  it('resigns as a live game does, and a rematch stays relaxed and deals at once', async () => {
    const game = await dealt();
    const client = await sit(game, game.ana);
    await send(client, { type: 'resign' });
    expect(await nextOf(client, 'gameOver')).toMatchObject({ endReason: 'resign', winner: 1 });
    client.send(JSON.stringify({ type: 'rematch' }));
    await nextOf(client, 'gameOver');
    client.close();
    await vi.waitFor(async () => {
      expect((await gamesOf(game.bo)).rematches).toMatchObject([{ pace: 'relaxed' }]);
    });

    const response = await call('POST', `/api/games/${game.gameId}/rematch`, game.bo);

    expect(response.status).toBe(200);
    const { gameId } = await response.json<{ gameId: string }>();
    const next = { ...game, gameId, stub: stubOf(gameId) };
    const { room, game: stored } = await readStorage(next.stub);
    expect(room.pace).toBe('relaxed');
    expect(stored!.deadline).toBe(now + RELAXED_TURN_MS);
    await expectListed(next);
  });

  it('counts toward the limit of 5 of both', async () => {
    const game = await dealt();
    advance(10 * DAY);

    expect(await openIds(game.ana)).toEqual([game.gameId]);
    expect(await openIds(game.bo)).toEqual([game.gameId]);
  });
});

describe('coming back to a relaxed game', () => {
  it('tells only what stayed of a turn with take backs', async () => {
    const game = await dealt();
    const first = await onTurn(game);
    await giveOdds(game.stub);
    const client = await sit(game, seatOf(game, first));
    const groups = [{ cardIds: ODDS }];
    await send(client, { type: 'layDown', groups });
    await send(client, { type: 'hit', cardId: FIFTH_ODD, owner: first, meldIndex: 0 });
    await send(client, { type: 'takeBack' });
    await send(client, { type: 'layDown', groups });
    await send(client, { type: 'changeLayDown', groups });
    await send(client, { type: 'discard', cardId: KEPT });
    client.close();

    const back = await sit(game, seatOf(game, duelOpponent(first, 2)));

    expect(back.state.lastMoves!.map(({ type }) => type)).toEqual(['laidDown', 'discarded']);
  });

  it('says that the game is relaxed, and what the other player did since your turn', async () => {
    const game = await dealt();
    const first = await turn(game);
    const second = first === 0 ? 1 : 0;

    const client = await connectAs(game.gameId, seatOf(game, second));
    client.join();
    expect(await nextOf(client, 'joined')).toMatchObject({ relaxed: true });
    const state = await nextOf(client, 'state');
    expect(state.lastMoves).toMatchObject([
      { type: 'drew', player: first, source: 'pile' },
      { type: 'discarded', player: first },
    ]);
    // The card drawn from the pile stays hidden.
    expect(state.lastMoves![0]).not.toHaveProperty('cardId');
    client.close();

    // The one who moved sees no moves of the other yet.
    const back = await sit(game, seatOf(game, first));
    expect(back.state).not.toHaveProperty('lastMoves');
  });
});

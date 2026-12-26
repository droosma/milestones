// A game for a group (DESIGN.md sections 4, 6 and 7), through the API.
import { SELF, runDurableObjectAlarm, runInDurableObject } from 'cloudflare:test';
import { env } from 'cloudflare:workers';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { type PlayerIndex, chooseAction, viewFor } from '@milestones/engine';
import { MyGames, PlayerStats, type ServerMessage } from '@milestones/protocol';

import { addBlock } from '../src/blocks.js';
import {
  JOIN_TIMEOUT_MS,
  LIVE_JOIN_MS,
  RELAXED_INVITE_TTL_MS,
  RELAXED_TURN_MS,
} from '../src/clock.js';
import { askFriend } from '../src/friends.js';
import { listOpenGames } from '../src/openGames.js';
import { deletePlayer } from '../src/players.js';
import { isStruck } from '../src/searches.js';
import { putGame } from '../src/storage.js';
import {
  ORIGIN,
  START,
  type SignedIn,
  connectAs,
  nextOf,
  readLog,
  readStorage,
  setClock,
  signIn,
  getGame,
} from './helpers.js';

const GAME_TIMEOUT_MS = 180_000;

let now = START;
const advance = (ms: number) => setClock((now += ms));

afterEach(() => vi.restoreAllMocks());

type Client = Awaited<ReturnType<typeof connectAs>>;

const post = (player: SignedIn, path: string, body?: unknown, method = 'POST') =>
  SELF.fetch(`${ORIGIN}${path}`, {
    method,
    headers: { cookie: player.cookie, origin: ORIGIN },
    ...(body !== undefined && { body: JSON.stringify(body) }),
  });

const get = async (player: SignedIn, path: string) =>
  (await SELF.fetch(`${ORIGIN}${path}`, { headers: { cookie: player.cookie } })).json();

const myGames = async (player: SignedIn) => MyGames.parse(await get(player, '/api/me/games'));
const myStats = async (player: SignedIn) => PlayerStats.parse(await get(player, '/api/me/stats'));

/** Sets the clock first: a session from an earlier time would be over. */
const players = (...names: string[]) => {
  setClock((now = START));
  return Promise.all(names.map((name) => signIn(name)));
};

async function group(host: SignedIn, body: Record<string, unknown>) {
  const response = await post(host, '/api/games', { mode: 'express', seats: 3, ...body });
  expect(response.status).toBe(201);
  const { gameId } = await response.json<{ gameId: string }>();
  return { gameId, stub: env.GAME_ROOM.get(env.GAME_ROOM.idFromString(gameId)) };
}

type Group = Awaited<ReturnType<typeof group>>;

/** Reads `client` until a message of that type. */
async function until<T extends ServerMessage['type']>(client: Client, type: T) {
  for (;;) {
    const message = await client.next();
    if (message.type === type) {
      return message as Extract<ServerMessage, { type: T }>;
    }
  }
}

async function join({ gameId }: Group, player: SignedIn) {
  const client = await connectAs(gameId, player);
  client.join();
  await until(client, 'joined');
  return client;
}

const send = (client: Client, message: unknown) => client.send(JSON.stringify(message));

async function friendOf(host: SignedIn, friend: SignedIn): Promise<string> {
  await askFriend(env.DB, host.id, friend.id, 0);
  await askFriend(env.DB, friend.id, host.id, 0);
  const row = await env.DB.prepare('SELECT id FROM friendships WHERE asker_id = ? AND asked_id = ?')
    .bind(host.id, friend.id)
    .first<{ id: string }>();
  return row!.id;
}

/** A group of these players, all joined and dealt. */
async function dealt(names: string[], body: Record<string, unknown> = {}) {
  return dealtTo(await players(...names), body);
}

/** `dealt`, for players who are signed in already. */
async function dealtTo(who: SignedIn[], body: Record<string, unknown> = {}) {
  const room = await group(who[0]!, { seats: who.length, ...body });
  const clients: Client[] = [];
  for (const player of who) {
    clients.push(await join(room, player));
  }
  for (const client of clients) {
    await until(client, 'state');
  }
  return { ...room, who, clients };
}

const open = async ({ id }: SignedIn) =>
  (await listOpenGames(env.DB, id, Date.now())).map(({ gameId }) => gameId);

/** Plays the game to its end: `chooseAction` moves for every person through
 *  their socket, and the alarm for every bot. `clients` are by seat; who has
 *  none is gone on without once their time is over. */
async function playOut(room: Group, clients: (Client | undefined)[]) {
  let moves = 0;
  let seen = (await readLog(room.stub)).length;
  for (;;) {
    const { game, room: stored } = await readStorage(room.stub);
    if (game!.state.status === 'finished') {
      return moves;
    }
    const seat = game!.state.current;
    if (stored.seats[seat]!.bot) {
      advance(1000);
      await runDurableObjectAlarm(room.stub);
    } else {
      const client = clients[seat]!;
      send(client, chooseAction(viewFor(game!.state, seat)));
      // The state of this move; earlier ones of others are skipped.
      for (;;) {
        const message = await client.next();
        expect(message.type).not.toBe('error');
        if (message.type === 'state' && (await readLog(room.stub)).length > seen) {
          break;
        }
      }
    }
    seen = (await readLog(room.stub)).length;
    moves += 1;
  }
}

/** No frame holds the hand, or a card drawn from the pile, of another seat. */
function expectNoOtherHand(client: Client) {
  let you: PlayerIndex | undefined;
  for (const frame of client.frames) {
    const message = JSON.parse(frame) as ServerMessage;
    if (message.type === 'state') {
      you = message.view.you;
      for (const player of message.view.players) {
        expect(Object.keys(player)).not.toContain('hand');
      }
    }
    if (message.type === 'events') {
      for (const event of message.events) {
        if (event.type === 'drew' && event.source === 'pile' && event.player !== you) {
          expect(event.cardId).toBeUndefined();
        }
      }
    }
  }
}

describe('the waiting room', () => {
  it('shows who joined and who is invited, and lets only its maker manage it', async () => {
    const [ana, bo, cy, di] = await players('Ana', 'Bo', 'Cy', 'Di');
    const friendshipId = await friendOf(ana!, cy!);
    const room = await group(ana!, { mode: 'standard', seats: 4, friendshipIds: [friendshipId] });
    expect((await myGames(cy!)).invites).toMatchObject([{ gameId: room.gameId, opponent: 'Ana' }]);

    const host = await connectAs(room.gameId, ana!);
    host.join();
    expect(await nextOf(host, 'joined')).toMatchObject({ seat: 0, opponentName: null });
    expect(await nextOf(host, 'room')).toMatchObject({
      size: 4,
      you: 0,
      host: 0,
      seats: [
        { state: 'joined', name: 'Ana', connected: true },
        { state: 'invited', name: 'Cy' },
      ],
    });
    send(host, { type: 'start' });
    expect(await nextOf(host, 'error')).toMatchObject({ code: 'too-few-players' });

    const guest = await join(room, bo!);
    send(guest, { type: 'start' });
    expect(await until(guest, 'error')).toMatchObject({ code: 'not-host' });

    send(host, { type: 'addBot', level: 'hard' });
    await until(host, 'room');
    await until(host, 'room');
    // Bo, the bot and the seat kept for Cy: Di finds no seat.
    const late = await connectAs(room.gameId, di!);
    late.join();
    expect(await nextOf(late, 'error')).toMatchObject({
      code: 'room-full',
      message: 'This game is full',
    });
    send(host, { type: 'addBot' });
    expect(await until(host, 'error')).toMatchObject({ code: 'no-free-seat' });

    // Removes Bo, then takes back the invite of Cy.
    send(host, { type: 'removeSeat', seat: 1, revision: 2 });
    expect(await until(guest, 'error')).toMatchObject({ code: 'removed' });
    expect(await open(bo!)).toEqual([]);
    await until(host, 'room');
    send(host, { type: 'removeSeat', seat: 2, revision: 3 });
    expect((await until(host, 'room')).seats.map(({ state }) => state)).toEqual(['joined', 'bot']);
    expect((await myGames(cy!)).invites).toEqual([]);
    send(host, { type: 'removeSeat', seat: 1, revision: 4 });
    expect((await until(host, 'room')).seats).toHaveLength(1);

    const again = await connectAs(room.gameId, bo!);
    again.join();
    expect(await nextOf(again, 'error')).toMatchObject({ code: 'room-full' });
  });

  it('gives the last seat to one of two, and starts when every seat is taken', async () => {
    const [ana, bo, cy, di] = await players('Ana', 'Bo', 'Cy', 'Di');
    const room = await group(ana!, {});
    const host = await join(room, ana!);
    await join(room, bo!);
    const last = [await connectAs(room.gameId, cy!), await connectAs(room.gameId, di!)];
    last.forEach((client) => client.join());

    const answers = await Promise.all(last.map((client) => client.next()));

    expect(answers.map(({ type }) => type).toSorted()).toEqual(['error', 'joined']);
    expect((await until(host, 'state')).view.players).toHaveLength(3);
  });

  it('keeps a blocked player out, who only hears that the game is full', async () => {
    const [ana, bo, cy] = await players('Ana', 'Bo', 'Cy');
    const room = await group(ana!, {});
    await join(room, bo!);
    await addBlock(env.DB, bo!.id, cy!.id, 0);

    const blocked = await connectAs(room.gameId, cy!);
    blocked.join();

    expect(await nextOf(blocked, 'error')).toEqual({
      type: 'error',
      code: 'room-full',
      message: 'This game is full',
    });
    expect(await open(cy!)).toEqual([]);
  });

  it('takes out who is not there 15 seconds after the start, without a loss', async () => {
    const [ana, bo, cy] = await players('Ana', 'Bo', 'Cy');
    const room = await group(ana!, { mode: 'standard', seats: 4 });
    const host = await join(room, ana!);
    await join(room, bo!);
    const gone = await join(room, cy!);
    gone.close();
    await vi.waitFor(async () =>
      expect((await readStorage(room.stub)).room.seats[2]!.connected).toBe(false),
    );

    send(host, { type: 'start' });
    for (;;) {
      if ((await until(host, 'room')).startsAt === START + LIVE_JOIN_MS) break;
    }
    expect((await readStorage(room.stub)).game).toBeUndefined();
    advance(LIVE_JOIN_MS);
    await runDurableObjectAlarm(room.stub);

    expect((await until(host, 'state')).view.players).toHaveLength(2);
    expect(await open(cy!)).toEqual([]);
    expect((await myStats(cy!)).strikes).toBe(0);
  });

  it('refuses to free a seat by an index from before the seats changed', async () => {
    const [ana, bo] = await players('Ana', 'Bo');
    const room = await group(ana!, { seats: 4, mode: 'standard' });
    const host = await join(room, ana!);
    send(host, { type: 'addBot' });
    const before = await until(host, 'room');
    const seen = before.seats.length === 1 ? await until(host, 'room') : before;
    await join(room, bo!);

    send(host, { type: 'removeSeat', seat: 1, revision: seen.revision - 1 });

    expect(await until(host, 'error')).toMatchObject({ code: 'seats-changed' });
    expect((await readStorage(room.stub)).room.seats).toHaveLength(3);
  });

  it('tells who leaves by themselves that they left', async () => {
    const [ana, bo] = await players('Ana', 'Bo');
    const room = await group(ana!, {});
    await join(room, ana!);
    const guest = await join(room, bo!);

    await post(bo!, `/api/games/${room.gameId}/invite`, undefined, 'DELETE');

    expect(await until(guest, 'error')).toMatchObject({ code: 'left' });
  });

  it('ends a live one 10 minutes after the last player sat down', async () => {
    const [ana, bo] = await players('Ana', 'Bo');
    const room = await group(ana!, {});
    advance(60_000);
    const host = await join(room, ana!);
    await join(room, bo!);
    const sat = now;

    expect((await readStorage(room.stub)).alarm).toBe(sat + JOIN_TIMEOUT_MS);
    advance(JOIN_TIMEOUT_MS);
    await runDurableObjectAlarm(room.stub);

    expect(await until(host, 'error')).toMatchObject({ code: 'expired' });
    expect((await readStorage(room.stub)).room).toBeUndefined();
    expect(await open(ana!)).toEqual([]);
    expect(await open(bo!)).toEqual([]);
  });

  it('ends an Anytime one after 7 days', async () => {
    const [ana] = await players('Ana');
    const room = await group(ana!, { pace: 'relaxed' });

    expect((await readStorage(room.stub)).alarm).toBe(START + RELAXED_INVITE_TTL_MS);
    advance(RELAXED_INVITE_TTL_MS);
    await runDurableObjectAlarm(room.stub);

    expect((await readStorage(room.stub)).room).toBeUndefined();
    expect(await open(ana!)).toEqual([]);
  });

  it('ends the invites in time and keeps who sits', async () => {
    const [ana, bo, cy] = await players('Ana', 'Bo', 'Cy');
    const room = await group(ana!, { friendshipIds: [await friendOf(ana!, cy!)] });
    advance(60_000);
    await join(room, bo!);

    advance(JOIN_TIMEOUT_MS - 60_000);
    await runDurableObjectAlarm(room.stub);

    const { room: stored, alarm } = await readStorage(room.stub);
    expect(stored.group!.invited).toEqual([]);
    expect(stored.seats).toHaveLength(2);
    expect(alarm).toBe(START + 60_000 + JOIN_TIMEOUT_MS);
    expect((await myGames(cy!)).invites).toEqual([]);
  });

  it('waits only for the deal while it counts down', async () => {
    const [ana, bo, cy] = await players('Ana', 'Bo', 'Cy');
    const room = await group(ana!, { seats: 4, mode: 'standard' });
    const host = await join(room, ana!);
    await join(room, bo!);
    const gone = await join(room, cy!);
    gone.close();
    await vi.waitFor(async () =>
      expect((await readStorage(room.stub)).room.seats[2]!.connected).toBe(false),
    );
    advance(JOIN_TIMEOUT_MS - 1000);
    send(host, { type: 'start' });

    await vi.waitFor(async () =>
      expect((await readStorage(room.stub)).alarm).toBe(now + LIVE_JOIN_MS),
    );
  });

  it('keeps the seat of its maker when fewer than two are there to start', async () => {
    const [ana, bo] = await players('Ana', 'Bo');
    const room = await group(ana!, {});
    const host = await join(room, ana!);
    const gone = await join(room, bo!);
    gone.close();
    await vi.waitFor(async () =>
      expect((await readStorage(room.stub)).room.seats[1]!.connected).toBe(false),
    );
    send(host, { type: 'start' });
    await vi.waitFor(async () =>
      expect((await readStorage(room.stub)).room.group!.startsAt).toBeDefined(),
    );

    advance(LIVE_JOIN_MS);
    await runDurableObjectAlarm(room.stub);

    const { room: stored, game } = await readStorage(room.stub);
    expect(game).toBeUndefined();
    expect(stored.seats.map(({ name }) => name)).toEqual(['Ana']);
    expect(stored.group!.startsAt).toBeUndefined();
    expect(await open(bo!)).toEqual([]);
  });

  it('deals no game of bots when no person is there to start', async () => {
    const [ana, bo] = await players('Ana', 'Bo');
    const room = await group(ana!, { seats: 4, mode: 'standard', bots: ['easy', 'easy'] });
    const host = await join(room, ana!);
    host.close();
    await vi.waitFor(async () =>
      expect((await readStorage(room.stub)).room.seats[0]!.connected).toBe(false),
    );
    const last = await join(room, bo!);
    last.close();
    await vi.waitFor(async () =>
      expect((await readStorage(room.stub)).room.seats[3]!.connected).toBe(false),
    );

    advance(LIVE_JOIN_MS);
    await runDurableObjectAlarm(room.stub);

    const { room: stored, game } = await readStorage(room.stub);
    expect(game).toBeUndefined();
    expect(stored.seats.map(({ name }) => name)).toEqual(['Ana', 'Milo', 'Luna']);
  });

  it('ends with the invites when its maker takes it back', async () => {
    const [ana, bo] = await players('Ana', 'Bo');
    const room = await group(ana!, { friendshipIds: [await friendOf(ana!, bo!)] });

    const response = await post(ana!, `/api/games/${room.gameId}/invite`, undefined, 'DELETE');

    expect(response.status).toBe(204);
    expect(await open(ana!)).toEqual([]);
    expect((await myGames(bo!)).invites).toEqual([]);
  });

  it('refuses fields that do not fit', async () => {
    const [ana] = await players('Ana');
    for (const body of [
      { mode: 'express', seats: 4 },
      { mode: 'standard', seats: 7 },
      { mode: 'standard', bots: ['easy'] },
      { mode: 'standard', seats: 3, bots: ['easy', 'easy', 'easy'] },
      { mode: 'standard', seats: 3, opponent: 'bot' },
    ]) {
      expect((await post(ana!, '/api/games', body)).status).toBe(400);
    }
  });
});

describe('a whole game of a group', () => {
  it(
    'of 3, live, with a reconnect, places and group stats',
    async () => {
      const table = await dealt(['Ana', 'Bo', 'Cy']);
      table.clients[1]!.close();
      await vi.waitFor(async () =>
        expect((await readStorage(table.stub)).room.seats[1]!.connected).toBe(false),
      );
      table.clients[1] = await join(table, table.who[1]!);
      await until(table.clients[1], 'state');

      await playOut(table, table.clients);

      const over = await until(table.clients[0]!, 'gameOver');
      expect(over.places).toHaveLength(3);
      expect(over.places![over.winner]).toBe(1);
      table.clients.forEach(expectNoOtherHand);
      for (const [seat, player] of table.who.entries()) {
        await vi.waitFor(async () => expect((await myStats(player)).group.games).toBe(1));
        const stats = await myStats(player);
        expect(stats.group.wins).toBe(seat === over.winner ? 1 : 0);
        expect(stats).toMatchObject({ total: { games: 0 }, winRate: null, streak: null });
        expect(await open(player)).toEqual([]);
        const [finished] = (await myGames(player)).finished;
        const names = ['Ana', 'Bo', 'Cy'].filter((_, other) => other !== seat);
        expect(finished).toMatchObject({ players: 3, friend: 'none' });
        expect([...finished!.others!].sort()).toEqual(names);
        expect(finished!.opponent).toBe(finished!.others!.join(', '));
        expect(over.left).toBeUndefined();
      }
    },
    GAME_TIMEOUT_MS,
  );

  it(
    'of 6',
    async () => {
      const table = await dealt(['Ana', 'Bo', 'Cy', 'Di', 'Ed', 'Flo'], {
        mode: 'flip',
        race: true,
      });

      const moves = await playOut(table, table.clients);

      console.info(`a game of 6 (flip, race): ${moves} moves`);
      expect((await until(table.clients[5]!, 'gameOver')).places).toHaveLength(6);
      table.clients.forEach(expectNoOtherHand);
    },
    GAME_TIMEOUT_MS,
  );

  it.each(['live', 'relaxed'])(
    'of two people and two bots, %s',
    async (pace) => {
      const [ana, bo] = await players('Ana', 'Bo');
      const room = await group(ana!, {
        mode: 'standard',
        seats: 4,
        bots: ['normal', 'hard'],
        pace,
        race: true,
      });
      const clients = [undefined, undefined, undefined, undefined] as (Client | undefined)[];
      // The bots sit from the start, so the people are seats 0 and 3.
      clients[0] = await join(room, ana!);
      clients[3] = await join(room, bo!);
      await until(clients[0], 'state');
      await until(clients[3], 'state');

      await playOut(room, clients);

      await vi.waitFor(async () => expect((await myStats(bo!)).group.games).toBe(1));
    },
    GAME_TIMEOUT_MS,
  );

  it(
    'of one person and two bots has no clock and counts as a bot game',
    async () => {
      const [ana] = await players('Ana');
      const room = await group(ana!, { bots: ['easy', 'easy'], race: true });
      const host = await join(room, ana!);
      expect((await until(host, 'state')).deadline).toBeNull();
      expect((await myGames(ana!)).open).toMatchObject([{ bot: true, yourTurn: true }]);

      await playOut(room, [host]);

      await vi.waitFor(async () => expect((await myStats(ana!)).bot.games).toBe(1));
      expect((await myStats(ana!)).group.games).toBe(0);
    },
    GAME_TIMEOUT_MS,
  );

  it('ends when its only person resigns', async () => {
    const [ana] = await players('Ana');
    const room = await group(ana!, { bots: ['easy', 'easy'] });
    const host = await join(room, ana!);
    await until(host, 'state');

    send(host, { type: 'resign' });

    expect((await until(host, 'gameOver')).winner).not.toBe(0);
    expect((await readStorage(room.stub)).game!.state.status).toBe('finished');
  });
});

describe('a player who leaves or does not respond', () => {
  it(
    'is gone on without, with a loss and a strike, and the others play on',
    async () => {
      const table = await dealt(['Ana', 'Bo', 'Cy']);
      const absent = (await readStorage(table.stub)).game!.state.current;
      const claimer = table.clients[(absent + 1) % 3]!;
      send(claimer, { type: 'claimTimeout' });
      expect(await nextOf(claimer, 'error')).toMatchObject({ code: 'claim-too-early' });
      advance(60_000);

      send(claimer, { type: 'claimTimeout' });

      const state = await until(claimer, 'state');
      expect(state.view.players[absent]!.out).toBe(true);
      expect(state.view.status).toBe('playing');
      await vi.waitFor(async () => expect(await open(table.who[absent]!)).toEqual([]));
      expect(await open(table.who[(absent + 1) % 3]!)).toEqual([table.gameId]);

      // Who is out cannot move or claim any more.
      send(table.clients[absent]!, { type: 'resign' });
      expect(await until(table.clients[absent]!, 'error')).toMatchObject({ code: 'player-out' });

      // Their account can go while the others play.
      await deletePlayer(env.DB, table.who[absent]!.id);
      await playOut(table, table.clients);
      expect((await until(claimer, 'gameOver')).left).toEqual([absent]);
      for (const [seat, player] of table.who.entries()) {
        if (seat === absent) continue;
        await vi.waitFor(async () => expect((await myStats(player)).group.games).toBe(1));
        expect((await myStats(player)).strikes).toBe(0);
      }
    },
    GAME_TIMEOUT_MS,
  );

  it('counts one strike, and the last one left wins after two in a row', async () => {
    const table = await dealt(['Ana', 'Bo', 'Cy']);
    const first = (await readStorage(table.stub)).game!.state.current;
    const second = ((first + 1) % 3) as PlayerIndex;
    const third = (first + 2) % 3;
    const winner = table.clients[third]!;
    advance(60_000);
    send(winner, { type: 'claimTimeout' });
    await until(winner, 'state');
    const { deadline } = (await readStorage(table.stub)).game!;
    expect(deadline).toBe(now + 60_000);

    send(table.clients[second]!, { type: 'resign' });

    expect((await until(winner, 'gameOver')).winner).toBe(third);
    await vi.waitFor(async () => expect((await myStats(table.who[first]!)).strikes).toBe(1));
    expect((await myStats(table.who[second]!)).strikes).toBe(0);
    expect((await myStats(table.who[third]!)).group.wins).toBe(1);
  });

  it('leaves the clock of the turn when they resign out of turn', async () => {
    const table = await dealt(['Ana', 'Bo', 'Cy']);
    const current = (await readStorage(table.stub)).game!.state.current;
    const other = table.clients[(current + 1) % 3]!;
    advance(70_000);

    send(other, { type: 'resign' });
    await until(other, 'state');

    expect((await readStorage(table.stub)).game!.deadline).toBe(START + 60_000);
  });

  it('is gone on without in an Anytime game after 3 days, with nobody online', async () => {
    const [ana, bo, cy] = await players('Ana', 'Bo', 'Cy');
    const friendshipIds = [await friendOf(ana!, bo!), await friendOf(ana!, cy!)];
    const room = await group(ana!, { pace: 'relaxed', friendshipIds });
    for (const friend of [bo!, cy!]) {
      expect((await post(friend, `/api/games/${room.gameId}/invite`)).status).toBe(200);
    }
    const { game } = await readStorage(room.stub);
    expect(game!.state.players).toHaveLength(3);
    const everybody = [ana!, bo!, cy!];
    const current = game!.state.current;
    advance(RELAXED_TURN_MS);

    const other = await join(room, everybody[(current + 1) % 3]!);
    send(other, { type: 'claimTimeout' });

    expect((await until(other, 'state')).view.status).toBe('playing');
    await vi.waitFor(async () => expect(await open(everybody[current]!)).toEqual([]));
    expect((await myGames(everybody[(current + 1) % 3]!)).open).toHaveLength(1);
  });

  it('gets the full time again after a deploy, and the game goes on', async () => {
    const table = await dealt(['Ana', 'Bo', 'Cy']);
    const current = (await readStorage(table.stub)).game!.state.current;
    await runInDurableObject(table.stub, async (_room, { storage }) => {
      const room = (await storage.get<{ seats: { version: string }[] }>('room'))!;
      room.seats[current]!.version = 'before';
      await storage.put('room', room);
    });
    advance(30_000);

    table.clients[current]!.close();

    await vi.waitFor(async () =>
      expect((await readStorage(table.stub)).game!.deadline).toBe(now + 60_000),
    );
  });
});

/** Gives the player on turn a Block in place of a card, ready to discard it. */
const giveBlock = (stub: Group['stub']) =>
  runInDurableObject(stub, async (_room, { storage }) => {
    const game = (await getGame(storage))!;
    const { state } = game;
    const first = state.players[state.current]!.hand[0]!;
    const hands = state.players.flatMap(({ hand }) => hand);
    const block = [...state.drawPile, ...state.discardPile, ...hands].find(
      (card) => card.front.kind === 'block',
    )!;
    const swapped = (cards: typeof hands) =>
      cards.map((card) => (card === block ? first : card === first ? block : card));
    await putGame(storage, {
      ...game,
      state: {
        ...state,
        drawPile: swapped(state.drawPile),
        discardPile: swapped(state.discardPile),
        players: state.players.map((player) => ({ ...player, hand: swapped(player.hand) })),
        step: 'play',
      },
    });
    return block.id;
  });

/** Swaps every Block of the draw pile for another card of a hand: a rare deal. */
const takeBlocksFromDrawPile = (stub: Group['stub']) =>
  runInDurableObject(stub, async (_room, { storage }) => {
    const game = (await getGame(storage))!;
    const { state } = game;
    const spare = state.players
      .flatMap(({ hand }) => hand)
      .filter((card) => card.front.kind !== 'block');
    const swaps = new Map<number, (typeof spare)[number]>();
    const drawPile = state.drawPile.map((card) => {
      if (card.front.kind !== 'block') {
        return card;
      }
      const other = spare.pop()!;
      swaps.set(other.id, card);
      return other;
    });
    const players = state.players.map((player) => ({
      ...player,
      hand: player.hand.map((card) => swaps.get(card.id) ?? card),
    }));
    await putGame(storage, { ...game, state: { ...state, drawPile, players } });
  });

describe('the recap of an Anytime game after a Block', () => {
  it.each([
    {
      names: ['Ana', 'Bo', 'Cy'],
      types: ['discarded', 'blocked'],
      deal: 'a random deal',
    },
    { names: ['Ana', 'Bo'], types: ['discarded'], deal: 'a random deal' },
    { names: ['Ana', 'Bo'], types: ['discarded'], deal: 'a Block-free draw pile' },
  ])('of $names with $deal tells the blocked player $types', async ({ names, types, deal }) => {
    const table = await dealt(names, { pace: 'relaxed' });
    if (deal !== 'a random deal') {
      await takeBlocksFromDrawPile(table.stub);
    }
    const { current } = (await readStorage(table.stub)).game!.state;
    const blocked = (current + 1) % names.length;
    const cardId = await giveBlock(table.stub);
    send(table.clients[current]!, {
      type: 'discard',
      cardId,
      ...(names.length > 2 && { target: blocked }),
    });
    await until(table.clients[current]!, 'state');
    table.clients[blocked]!.close();

    const back = await join(table, table.who[blocked]!);
    const { lastMoves } = await until(back, 'state');

    expect(lastMoves!.map(({ type }) => type)).toEqual(types);
    if (names.length > 2) {
      expect(lastMoves![1]).toMatchObject({ player: blocked });
    }
  });
});

describe('the list of games of a running group', () => {
  /** A dealt group of these people with bots behind the first of them. */
  async function withBots(names: string[], bots: string[]) {
    const who = await players(...names);
    const room = await group(who[0]!, {
      mode: 'standard',
      seats: names.length + bots.length,
      bots,
    });
    const clients: Client[] = [];
    for (const player of who) {
      clients.push(await join(room, player));
    }
    for (const client of clients) {
      await until(client, 'state');
    }
    return { ...room, who, clients };
  }

  const listed = async (player: SignedIn) => (await myGames(player)).open;

  it.each([
    { bots: ['easy'], before: 'Bo, Milo (bot)', after: 'Milo (bot)' },
    {
      bots: ['easy', 'hard'],
      before: 'Bo, Milo (bot), Luna (bot)',
      after: 'Milo (bot), Luna (bot)',
    },
  ])('names who is left of two people and $bots.length bots', async ({ bots, before, after }) => {
    const table = await withBots(['Ana', 'Bo'], bots);
    const [ana, bo] = table.who as [SignedIn, SignedIn];
    await vi.waitFor(async () =>
      expect(await listed(ana)).toMatchObject([{ opponent: before, pace: 'live' }]),
    );

    send(table.clients[1]!, { type: 'resign' });

    await vi.waitFor(async () => {
      expect(await listed(bo)).toEqual([]);
      const [game] = await listed(ana);
      expect(game).toMatchObject({ opponent: after });
      expect(game).not.toHaveProperty('waits');
    });
  });

  it('names the others and who is on turn', async () => {
    const table = await dealt(['Ana', 'Bo', 'Cy']);
    const names = ['Ana', 'Bo', 'Cy'];
    const { current } = (await readStorage(table.stub)).game!.state;

    for (const [seat, player] of table.who.entries()) {
      await vi.waitFor(async () => {
        const [game] = await listed(player);
        expect(game!.others?.toSorted()).toEqual(names.filter((_, other) => other !== seat));
        expect(game!.yourTurn).toBe(seat === current);
        expect(game!.turnName).toBe(seat === current ? undefined : names[current]);
      });
    }
  });

  it('names the bots last among the others', async () => {
    const table = await withBots(['Ana', 'Bo'], ['easy']);

    await vi.waitFor(async () =>
      expect(await listed(table.who[0]!)).toMatchObject([{ others: ['Bo', 'Milo (bot)'] }]),
    );
  });

  it('names no others in a game of two', async () => {
    const table = await dealt(['Ana', 'Bo']);

    for (const player of table.who) {
      await vi.waitFor(async () => {
        const [game] = await listed(player);
        expect(game).toBeDefined();
        expect(game).not.toHaveProperty('others');
        expect(game).not.toHaveProperty('turnName');
      });
    }
  });

  it('names the two who are left of three people', async () => {
    const table = await dealt(['Ana', 'Bo', 'Cy']);
    const [ana, bo] = table.who as [SignedIn, SignedIn, SignedIn];

    send(table.clients[2]!, { type: 'resign' });

    await vi.waitFor(async () => {
      const [game] = await listed(ana);
      expect(game).toMatchObject({ opponent: 'Bo' });
      expect(game).not.toHaveProperty('waits');
      expect(await listed(bo)).toMatchObject([{ opponent: 'Ana' }]);
    });
  });
});

describe('an invite to a game', () => {
  it('names who else is asked or sits in a group', async () => {
    const [ana, bo, cy, di] = (await players('Ana', 'Bo', 'Cy', 'Di')) as [
      SignedIn,
      SignedIn,
      SignedIn,
      SignedIn,
    ];
    const friendshipIds = [await friendOf(ana, bo), await friendOf(ana, cy)];
    const room = await group(ana, { mode: 'standard', seats: 4, friendshipIds });
    await join(room, ana);
    await join(room, di);

    await vi.waitFor(async () => {
      const [invite] = (await myGames(bo)).invites;
      expect(invite).toMatchObject({ opponent: 'Ana' });
      expect(invite!.others?.toSorted()).toEqual(['Cy', 'Di']);
    });
  });

  it('names no others in a game of two', async () => {
    const [ana, bo] = (await players('Ana', 'Bo')) as [SignedIn, SignedIn];
    const friendshipId = await friendOf(ana, bo);
    const response = await post(ana, '/api/games', { mode: 'express', friendshipId });
    expect(response.status).toBe(201);

    const { invites } = await myGames(bo);

    expect(invites).toMatchObject([{ opponent: 'Ana' }]);
    expect(invites[0]).not.toHaveProperty('others');
  });
});

describe('the strikes of a group', () => {
  it('counts who was gone on without, and nobody else of that game', async () => {
    const who = await players('Ana', 'Bo', 'Cy');
    const [ana, bo, cy] = who as [SignedIn, SignedIn, SignedIn];
    for (let played = 1; played <= 3; played++) {
      const table = await dealtTo(who);
      // It is the turn of Ana, so that she is the one who is gone on without.
      await runInDurableObject(table.stub, async (_room, { storage }) => {
        const game = (await storage.get<{ state: { current: number } }>('game'))!;
        game.state.current = 0;
        await storage.put('game', game);
      });
      // Bo loses too, and the game ends by a timeout: neither strikes him.
      send(table.clients[1]!, { type: 'resign' });
      await until(table.clients[2]!, 'state');
      advance(60_000);
      send(table.clients[2]!, { type: 'claimTimeout' });
      expect(await until(table.clients[2]!, 'gameOver')).toMatchObject({
        winner: 2,
        endReason: 'timeout-forfeit',
      });
      await vi.waitFor(async () => expect((await myStats(cy)).group.games).toBe(played));
      await vi.waitFor(async () => expect(await open(cy)).toEqual([]));

      expect(await isStruck(env.DB, ana.id)).toBe(played === 3);
    }
    expect(await isStruck(env.DB, bo.id)).toBe(false);
    expect(await isStruck(env.DB, cy.id)).toBe(false);
  });
});

describe('the rematch of a group', () => {
  it('opens a waiting room where everybody can come back', async () => {
    const table = await dealt(['Ana', 'Bo', 'Cy']);
    const [ana, bo, cy] = table.who as [SignedIn, SignedIn, SignedIn];
    send(table.clients[0]!, { type: 'resign' });
    await until(table.clients[1]!, 'state');
    send(table.clients[1]!, { type: 'resign' });
    await until(table.clients[2]!, 'gameOver');
    await vi.waitFor(async () => expect(await open(cy)).toEqual([]));

    send(table.clients[2]!, { type: 'rematch' });
    const { rematchGameId, rematchVotes } = await until(table.clients[2]!, 'gameOver');

    expect(rematchVotes).toEqual([false, false, true]);
    await vi.waitFor(async () => expect((await myGames(ana)).rematches).toHaveLength(1));
    const own = await post(cy, `/api/games/${table.gameId}/rematch`, undefined, 'DELETE');
    expect(own.status).toBe(404);
    const accepted = await post(ana, `/api/games/${table.gameId}/rematch`);
    expect(await accepted.json()).toEqual({ gameId: rematchGameId });
    const declined = await post(bo, `/api/games/${table.gameId}/rematch`, undefined, 'DELETE');
    expect(declined.status).toBe(204);
    expect((await myGames(bo)).rematches).toEqual([]);

    const next = { ...table, gameId: rematchGameId! };
    const back = await connectAs(next.gameId, ana);
    back.join();
    await until(back, 'joined');
    expect(await until(back, 'room')).toMatchObject({
      size: 3,
      seats: [
        { state: 'joined', name: 'Cy' },
        { state: 'joined', name: 'Ana' },
      ],
    });
    expect((await myGames(ana)).rematches).toEqual([]);
  });

  it('befriends and blocks one player of a group, by seat', async () => {
    const table = await dealt(['Ana', 'Bo', 'Cy']);
    const [ana] = table.who as [SignedIn, SignedIn, SignedIn];
    const path = `/api/games/${table.gameId}/friend`;

    expect((await post(ana, path)).status).toBe(404);
    expect((await post(ana, `${path}?seat=0`)).status).toBe(404);
    for (const seat of ['', 'abc', '-1', '1.0', '9']) {
      expect((await post(ana, `${path}?seat=${seat}`)).status).toBe(400);
    }
    expect(await get(ana, `${path}?seat=2`)).toEqual({ friend: 'none' });
    expect(await (await post(ana, `${path}?seat=2`)).json()).toEqual({ friend: 'asked' });
    expect(await get(ana, `${path}?seat=2`)).toEqual({ friend: 'asked' });
    const cy = table.who[2]!;
    expect(await get(cy, `${path}?seat=0`)).toEqual({ friend: 'none' });
    await post(cy, `${path}?seat=0`);
    expect(await get(ana, `${path}?seat=2`)).toEqual({ friend: 'friend' });
    expect(
      (await SELF.fetch(`${ORIGIN}${path}?seat=0`, { headers: { cookie: ana.cookie } })).status,
    ).toBe(404);
    const blocked = await post(ana, '/api/me/blocks', { gameId: table.gameId, seat: 1 });
    expect(blocked.status).toBe(204);
    const { blocks } = await get(ana, '/api/me/blocks').then(
      (body) => body as { blocks: object[] },
    );
    expect(blocks).toMatchObject([{ name: 'Bo' }]);
  });

  it('answers 404 when the account of the named player is gone', async () => {
    const table = await dealt(['Ana', 'Bo', 'Cy']);
    const [ana, , cy] = table.who as [SignedIn, SignedIn, SignedIn];
    // The room still holds the id of the account.
    await deletePlayer(env.DB, cy.id);

    const response = await SELF.fetch(`${ORIGIN}/api/games/${table.gameId}/friend?seat=2`, {
      headers: { cookie: ana.cookie },
    });

    expect(response.status).toBe(404);
  });

  it('withdraws the requests when the new room is taken back, and opens another', async () => {
    const table = await dealt(['Ana', 'Bo', 'Cy']);
    const [ana, , cy] = table.who as [SignedIn, SignedIn, SignedIn];
    send(table.clients[0]!, { type: 'resign' });
    await until(table.clients[1]!, 'state');
    send(table.clients[1]!, { type: 'resign' });
    await until(table.clients[2]!, 'gameOver');
    await vi.waitFor(async () => expect(await open(cy)).toEqual([]));
    send(table.clients[2]!, { type: 'rematch' });
    const { rematchGameId } = await until(table.clients[2]!, 'gameOver');
    await vi.waitFor(async () => expect((await myGames(ana)).rematches).toHaveLength(1));

    await post(cy, `/api/games/${rematchGameId}/invite`, undefined, 'DELETE');

    expect((await myGames(ana)).rematches).toEqual([]);
    send(table.clients[2]!, { type: 'rematch' });
    const again = await until(table.clients[2]!, 'gameOver');
    expect(again.rematchGameId).not.toBeNull();
    expect(again.rematchGameId).not.toBe(rematchGameId);
  });
});

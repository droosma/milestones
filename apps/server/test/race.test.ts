// A race through the API (DESIGN.md sections 4 and 5): created, listed, played,
// saved and played again.
import { SELF, runDurableObjectAlarm, runInDurableObject } from 'cloudflare:test';
import { env } from 'cloudflare:workers';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { type PlayerIndex, getProfile, duelOpponent } from '@milestones/engine';
import { MyGames, PlayerStats } from '@milestones/protocol';

import { BOT_DELAY_MS } from '../src/clock.js';
import { askFriend } from '../src/friends.js';
import { replay } from '../src/replay.js';
import { putGame } from '../src/storage.js';
import {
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
  type ServerMessage,
} from './helpers.js';

let now = START;
const advance = (ms: number) => setClock((now += ms));

beforeEach(async () => {
  setClock((now = START));
  await env.DB.prepare('DELETE FROM game_invites').run();
});

afterEach(() => vi.restoreAllMocks());

const call = (method: string, path: string, { cookie }: SignedIn, body?: object) =>
  SELF.fetch(`${ORIGIN}${path}`, {
    method,
    headers: { cookie, origin: ORIGIN },
    ...(body && { body: JSON.stringify(body) }),
  });

const gamesOf = async (player: SignedIn) =>
  MyGames.parse(await (await call('GET', '/api/me/games', player)).json());

const statsOf = async (player: SignedIn) =>
  PlayerStats.parse(await (await call('GET', '/api/me/stats', player)).json());

const stubOf = (gameId: string) => env.GAME_ROOM.get(env.GAME_ROOM.idFromString(gameId));

async function create(player: SignedIn, body: object) {
  const response = await call('POST', '/api/games', player, { mode: 'express', ...body });
  expect(response.status).toBe(201);
  const { gameId } = await response.json<{ gameId: string }>();
  return { gameId, stub: stubOf(gameId) };
}

type Client = Awaited<ReturnType<typeof connectAs>>;

/** The next message of that type; the ones before it are skipped. */
async function until<T extends ServerMessage['type']>(client: Client, type: T) {
  for (;;) {
    const message = await client.next();
    expect(message.type).not.toBe('error');
    if (message.type === type) return message as Extract<ServerMessage, { type: T }>;
  }
}

const send = (client: Client, message: object) => client.send(JSON.stringify(message));
const layDown = { type: 'layDown', groups: [{ cardIds: ODDS }] };

/** A dealt race by link, with both at the table. */
async function linkRace() {
  const [ana, bo] = [await signIn('Ana'), await signIn('Bo')];
  const room = await create(ana, { race: true });
  const clients = [await connectAs(room.gameId, ana), await connectAs(room.gameId, bo)] as const;
  clients[0].join();
  const hosted = await nextOf(clients[0], 'joined');
  clients[1].join();
  const joined = await nextOf(clients[1], 'joined');
  const states = [await nextOf(clients[0], 'state'), await nextOf(clients[1], 'state')] as const;
  return { ...room, ana, bo, players: [ana, bo] as const, clients, hosted, joined, states };
}

type Race = Awaited<ReturnType<typeof linkRace>>;

/** The player on turn gets a hand that lays down the first milestone; `down`
 *  and `milestones` change the two players before that. */
async function prepare(
  race: Race,
  down: (seat: PlayerIndex) => boolean,
  milestone = 0,
): Promise<PlayerIndex> {
  await giveOdds(race.stub);
  return runInDurableObject(race.stub, async (_room, { storage }) => {
    const game = (await getGame(storage))!;
    const { state } = game;
    for (const seat of [0, 1] as const) {
      state.players[seat]! = { ...state.players[seat]!, laidDown: down(seat), milestone };
    }
    state.players[state.current]!.laidDown = false;
    await putGame(storage, game);
    return state.current;
  });
}

const saved = (stub: DurableObjectStub) =>
  vi.waitFor(async () =>
    expect((await readStorage(stub as ReturnType<typeof stubOf>)).room.ending!.saved).toBe(true),
  );

describe('a race by link', () => {
  it('shows as a race in the join, the view and the list', async () => {
    const race = await linkRace();

    expect(race.hosted.race).toBe(true);
    expect(race.joined.race).toBe(true);
    expect(race.states.map((state) => state.view.race)).toEqual([true, true]);
    for (const player of race.players) {
      expect((await gamesOf(player)).open).toMatchObject([{ gameId: race.gameId, race: true }]);
    }
    expect((await readLog(race.stub))[0]).toMatchObject({ type: 'deal', race: true });
  });

  it('ends the hand with the second lay down, without points', async () => {
    const race = await linkRace();
    const first = await prepare(race, () => true);

    send(race.clients[first as 0 | 1], layDown);

    for (const client of race.clients) {
      const { events } = await until(client, 'events');
      expect(events.map((event) => event.type)).toEqual(['laidDown', 'handEnded', 'handStarted']);
      expect(events[1]).toMatchObject({ reason: 'both-laid-down', penalties: [0, 0] });
      const { view } = await until(client, 'state');
      expect(view.handNumber).toBe(2);
      expect(view.players.map((player) => [player.milestone, player.penalty])).toEqual([
        [1, 0],
        [1, 0],
      ]);
    }
    // The turn that the lay down ended is timed.
    const late = await connectAs(race.gameId, race.players[first as 0 | 1]);
    late.join();
    await nextOf(late, 'joined');
    expect((await nextOf(late, 'state')).lastHandEnd).toEqual([
      expect.objectContaining({ type: 'handEnded', reason: 'both-laid-down' }),
      expect.objectContaining({ type: 'handStarted' }),
    ]);
  });

  it('is won by the last milestone, saved, counted and played again', async () => {
    const race = await linkRace();
    const last = getProfile('express').milestones.length - 1;
    const winner = await prepare(race, () => false, last);
    // The last milestone of Express takes four cards of one color. Amber is the
    // first color of the deck, ids 0 to 11; a teal card stays in hand.
    await runInDurableObject(race.stub, async (_room, { storage }) => {
      const game = (await getGame(storage))!;
      const cards = game.state.players[winner]!.hand.concat(game.state.drawPile);
      const amber = cards.filter((card) => card.front.kind === 'number' && card.id < 12);
      const hand = [...amber.slice(0, 4), cards.find((card) => card.id === ODDS[1])!];
      const held = new Set(hand.map((card) => card.id));
      game.state.players[winner]!.hand = hand;
      game.state.drawPile = game.state.drawPile.filter((card) => !held.has(card.id));
      await putGame(storage, game);
    });
    const { game } = await readStorage(race.stub);
    const cardIds = game!.state.players[winner]!.hand.slice(0, 4).map((card) => card.id);

    send(race.clients[winner as 0 | 1], { type: 'layDown', groups: [{ cardIds }] });

    const over = await until(race.clients[winner as 0 | 1], 'gameOver');
    expect(over).toMatchObject({ winner, endReason: 'completed', race: true });
    expect(over.handPenalties).toEqual([[0, 0]]);
    await saved(race.stub);
    expect(
      await env.DB.prepare('SELECT race, winner FROM games WHERE id = ?').bind(race.gameId).first(),
    ).toEqual({ race: 1, winner });

    const player = race.players[winner as 0 | 1];
    expect((await gamesOf(player)).finished[0]).toMatchObject({ race: true, won: true });
    const stats = await statsOf(player);
    expect(stats.modes.express).toEqual({ games: 1, wins: 1, losses: 0 });
    expect(stats.longestWinStreak).toBe(1);
    expect(stats.penaltyPerHand).toBeNull();

    // A rematch: the request and the new game are races.
    send(race.clients[winner as 0 | 1], { type: 'rematch' });
    const asked = race.players[duelOpponent(winner, 2) as 0 | 1];
    await vi.waitFor(async () =>
      expect((await gamesOf(asked)).rematches).toMatchObject([{ race: true }]),
    );
    send(race.clients[duelOpponent(winner, 2) as 0 | 1], { type: 'rematch' });
    let rematchId: string | null = null;
    while (rematchId === null) {
      rematchId = (await until(race.clients[winner as 0 | 1], 'gameOver')).rematchGameId;
    }
    expect((await readStorage(stubOf(rematchId))).room.race).toBe(true);
    expect((await gamesOf(player)).open).toMatchObject([{ gameId: rematchId, race: true }]);
  });

  it('replays from its log', async () => {
    const race = await linkRace();
    const { game } = await readStorage(race.stub);

    expect(replay('express', game!.seed, await readLog(race.stub))).toEqual({
      ok: true,
      value: game!.state,
    });
  });
});

describe('an invite to a race', () => {
  it.each(['live', 'relaxed'])('carries it: %s', async (pace) => {
    const [ana, bo] = [await signIn('Ana'), await signIn('Bo')];
    await askFriend(env.DB, ana.id, bo.id, 0);
    await askFriend(env.DB, bo.id, ana.id, 0);
    const { id: friendshipId } = (await env.DB.prepare(
      'SELECT id FROM friendships WHERE asker_id = ?',
    )
      .bind(ana.id)
      .first<{ id: string }>())!;

    const room = await create(ana, { friendshipId, pace, race: true });

    expect((await gamesOf(bo)).invites).toMatchObject([{ gameId: room.gameId, race: true }]);
    if (pace === 'relaxed') {
      expect((await call('POST', `/api/games/${room.gameId}/invite`, bo)).status).toBe(200);
      expect((await readStorage(room.stub)).game!.state.race).toBe(true);
      expect((await gamesOf(bo)).open).toMatchObject([{ race: true, pace: 'relaxed' }]);
    }
  });
});

describe('a race against the bot', () => {
  it('is played by the bot', async () => {
    const ana = await signIn('Ana');
    const room = await create(ana, { opponent: 'bot', race: true });
    const client = await connectAs(room.gameId, ana);
    client.join();
    expect((await nextOf(client, 'joined')).race).toBe(true);
    expect((await nextOf(client, 'state')).view.race).toBe(true);
    await runInDurableObject(room.stub, async (_room, { storage }) => {
      const game = (await getGame(storage))!;
      // The bot takes the turn.
      game.state.current = 1;
      await putGame(storage, { ...game, botAt: now });
    });

    advance(BOT_DELAY_MS);
    expect(await runDurableObjectAlarm(room.stub)).toBe(true);

    expect((await until(client, 'state')).view.race).toBe(true);
    expect((await gamesOf(ana)).open).toMatchObject([{ bot: true, race: true }]);
  });
});

describe('a normal game', () => {
  it('is none unless asked', async () => {
    const ana = await signIn('Ana');
    const room = await create(ana, { opponent: 'bot' });

    expect((await readStorage(room.stub)).game!.state).not.toHaveProperty('race');
    expect((await gamesOf(ana)).open[0]).not.toHaveProperty('race');
  });

  it('refuses a race that is no true or false', async () => {
    const ana = await signIn('Ana');

    const response = await call('POST', '/api/games', ana, { mode: 'express', race: 'yes' });

    expect(response.status).toBe(400);
  });
});

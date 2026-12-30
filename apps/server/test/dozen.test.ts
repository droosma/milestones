import { SELF, runDurableObjectAlarm, runInDurableObject } from 'cloudflare:test';
import { env } from 'cloudflare:workers';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  type DozenState,
  type PlayerIndex,
  chooseDozenAction,
  dozenViewFor,
  newDozenGame,
} from '@milestones/engine';
import {
  MyGames,
  PlayerStats,
  SearchReply,
  type ServerMessage,
  parseLiveSearchMessage,
} from '@milestones/protocol';

import { bot, playBot } from '../src/bot.js';
import { BOT_DELAY_MS } from '../src/clock.js';
import { replay } from '../src/replay.js';
import { type StoredGame, getGame, getRoom, listEvents, putGame } from '../src/storage.js';
import { ORIGIN, START, type SignedIn, connectAs, setClock, signIn } from './helpers.js';
import { saveRows, statsGame } from './statsGames.js';

const DAY_MS = 24 * 60 * 60 * 1000;

let now = START;
const advance = (ms: number) => setClock((now += ms));

beforeEach(() => {
  setClock((now = START));
});

afterEach(() => vi.restoreAllMocks());

type Client = Awaited<ReturnType<typeof connectAs>>;
type Message<T extends ServerMessage['type']> = Extract<ServerMessage, { type: T }>;

const call = (method: string, path: string, { cookie }: SignedIn, body?: object) =>
  SELF.fetch(`${ORIGIN}${path}`, {
    method,
    headers: { cookie, origin: ORIGIN },
    ...(body && { body: JSON.stringify(body) }),
  });

const read = async <T>(player: SignedIn, path: string, schema: { parse(body: unknown): T }) =>
  schema.parse(await (await call('GET', path, player)).json());

const stubOf = (gameId: string) => env.GAME_ROOM.get(env.GAME_ROOM.idFromString(gameId));

const stored = (gameId: string) =>
  runInDurableObject(stubOf(gameId), async (_room, { storage }) => {
    const game = await getGame(storage);
    return {
      room: (await getRoom(storage))!,
      game,
      state: game?.state as DozenState,
      log: listEvents(storage).map((row) => row.entry),
    };
  });

async function until<T extends ServerMessage['type']>(client: Client, type: T) {
  for (;;) {
    const message = (await client.next()) as ServerMessage;
    expect(message.type === 'error' ? message.code : null).toBeNull();
    if (message.type === type) return message as Message<T>;
  }
}

const send = (client: Client, message: object) => client.send(JSON.stringify(message));

async function refusal(client: Client, message: object) {
  send(client, message);
  for (;;) {
    const reply = (await client.next()) as ServerMessage;
    if (reply.type === 'error') return reply.code;
  }
}

async function rejoin(gameId: string, player: SignedIn) {
  const client = await connectAs(gameId, player);
  client.join();
  const state = await until(client, 'state');
  return { client, state };
}

type Table = { gameId: string; players: SignedIn[]; clients: Client[] };

async function seated(names: string[], body: object = {}, bots = 0): Promise<Table> {
  const players = await Promise.all(names.map((name) => signIn(name)));
  const seats = names.length + bots;
  const response = await call('POST', '/api/games', players[0]!, {
    mode: 'dozen',
    ...body,
    ...(seats > 2 && { seats, bots: Array.from({ length: bots }, () => 'normal') }),
    ...(seats === 2 && bots === 1 && { opponent: 'bot' }),
  });
  expect(response.status).toBe(201);
  const { gameId } = await response.json<{ gameId: string }>();
  const clients: Client[] = [];
  for (const player of players) {
    const client = await connectAs(gameId, player);
    client.join();
    clients[(await until(client, 'joined')).seat] = client;
  }
  for (const client of Object.values(clients)) {
    await until(client, 'state');
  }
  return { gameId, players, clients };
}

async function move(clients: Client[], seat: number, message: object) {
  send(clients[seat]!, message);
  return Promise.all(Object.values(clients).map((client) => until(client, 'state')));
}

const idsIn = (value: unknown) =>
  [...JSON.stringify(value).matchAll(/"(?:id|cardId)":(\d+)/g)].map((match) => Number(match[1]));

const hiddenFrom = (state: DozenState, seat: number) =>
  new Set(
    [
      ...state.players.flatMap(({ grid }) =>
        grid.flatMap((slot) => (slot && !slot.up ? [slot.card] : [])),
      ),
      ...state.drawPile,
      ...(state.drawn && state.current !== seat ? [state.drawn] : []),
    ].map((card) => card.id),
  );

function checkFrames(frames: string[], seat: number, state: DozenState) {
  const hidden = hiddenFrom(state, seat);
  const leaked = (value: unknown) => idsIn(value).filter((id) => hidden.has(id));
  for (const frame of frames) {
    const message = JSON.parse(frame) as ServerMessage;
    const events =
      message.type === 'events'
        ? message.events
        : message.type === 'state'
          ? [...(message.lastHandEnd ?? []), ...(message.lastMoves ?? [])]
          : [];
    for (const event of events) {
      if (event.type === 'drew' && event.player !== seat) {
        expect(event).not.toHaveProperty('cardId');
      }
    }
    if (message.type === 'state') {
      expect(leaked(message.view)).toEqual([]);
    }
    if (message.type === 'events' && !events.some((event) => event.type === 'handStarted')) {
      expect(leaked(events)).toEqual([]);
    }
  }
}

const moveOf = (state: DozenState, seat: PlayerIndex) =>
  chooseDozenAction(dozenViewFor(state, seat))!;

async function playOut({ gameId, clients }: Table) {
  const checked: number[] = [];
  for (let moves = 0; moves < 4000; moves++) {
    const { state } = await stored(gameId);
    for (const [index, client] of Object.entries(clients)) {
      const seat = Number(index);
      checkFrames(client.frames.slice(checked[seat] ?? 0), seat, state);
      checked[seat] = client.frames.length;
    }
    if (state.status === 'finished') return state;
    const seat = state.current;
    if (clients[seat]) {
      await move(clients, seat, moveOf(state, seat));
    } else {
      advance(BOT_DELAY_MS);
      expect(await runDurableObjectAlarm(stubOf(gameId))).toBe(true);
      await Promise.all(Object.values(clients).map((client) => until(client, 'state')));
    }
  }
  throw new Error('the game did not end');
}

async function expectReplay(gameId: string) {
  const { room, game, log } = await stored(gameId);
  expect(replay(room.mode, game!.seed, log)).toEqual({ ok: true, value: game!.state });
}

describe('a whole game of Blind Dozen', () => {
  it('is played to the end by two people, and can be replayed', async () => {
    const table = await seated(['Ana', 'Bo']);
    const state = await playOut(table);
    expect(state.endReason).toBe('completed');
    expect(Math.max(...state.players.map((player) => player.points))).toBeGreaterThanOrEqual(100);
    await expectReplay(table.gameId);
  }, 120_000);

  it('is played to the end against the bot', async () => {
    const table = await seated(['Ana'], {}, 1);
    const state = await playOut(table);
    expect(state.endReason).toBe('completed');
    await expectReplay(table.gameId);
  }, 120_000);

  it('is played to the end by four, with places and the points of each hand', async () => {
    const table = await seated(['Ana', 'Bo'], {}, 2);
    const state = await playOut(table);
    expect(state.players).toHaveLength(4);
    const over = await until(Object.values(table.clients)[0]!, 'gameOver');
    const points = state.players.map((player) => player.points);
    expect(over.places![state.winner!]).toBe(1);
    expect(over.places![points.indexOf(Math.max(...points))]).toBe(
      1 + points.filter((other) => other < Math.max(...points)).length,
    );
    expect(
      points.map((_, seat) => over.handPenalties.reduce((sum, hand) => sum + hand[seat]!, 0)),
    ).toEqual(points);
    expect(over).not.toHaveProperty('handWinners');
    expect(over.summary).toMatchObject({
      hands: state.handNumber,
      milestones: 0,
      penalty: 0,
      hits: 0,
      blocksPlayed: 0,
      blocksReceived: 0,
    });
    expect(over.summary.turnMs.length).toBeGreaterThan(0);
    await expectReplay(table.gameId);
  }, 120_000);

  it('ends a race after one hand', async () => {
    const table = await seated(['Ana', 'Bo'], { race: true });
    const state = await playOut(table);
    const points = state.players.map((player) => player.points);
    expect(points[state.winner!]).toBe(Math.min(...points));
    await expectReplay(table.gameId);
  }, 120_000);

  it('logs who the engine chose as the starter', async () => {
    for (let game = 0; game < 4; game++) {
      const { gameId } = await seated(['Ana', 'Bo']);
      const { state, log } = await stored(gameId);
      expect(log[0]).toMatchObject({ type: 'deal', starter: state.current });
    }
  });
});

describe('a running game of Blind Dozen', () => {
  it('keeps the drawn card over a reconnect, for its player only', async () => {
    const { gameId, players, clients } = await seated(['Ana', 'Bo']);
    const { current } = (await stored(gameId)).state;
    const other = (1 - current) as PlayerIndex;
    await move(clients, current, { type: 'draw' });
    const { state } = await stored(gameId);
    clients[current]!.close();
    await until(clients[other]!, 'state');

    const back = await rejoin(gameId, players[current]!);
    expect(back.state.view).toMatchObject({ drawn: state.drawn, step: 'drawn', current });
    checkFrames(back.client.frames, current, state);
    const watching = await rejoin(gameId, players[other]!);
    expect(watching.state.view).toMatchObject({ drawn: null });
    checkFrames(watching.client.frames, other, state);
  });

  it('tells how the last hand ended after a reconnect, without hidden cards', async () => {
    const table = await seated(['Ana', 'Bo']);
    for (;;) {
      const { state } = await stored(table.gameId);
      if (state.handNumber > 1) break;
      await move(table.clients, state.current, moveOf(state, state.current));
    }
    const { state } = await stored(table.gameId);

    const back = await rejoin(table.gameId, table.players[0]!);

    const types = back.state.lastHandEnd!.map((event) => event.type);
    expect(types).toContain('handEnded');
    expect(types.at(-1)).toBe('handStarted');
    checkFrames(back.client.frames, 0, state);
  }, 120_000);

  it('can be claimed after the turn time', async () => {
    const { gameId, clients } = await seated(['Ana', 'Bo']);
    const { state } = await stored(gameId);
    const waiting = clients[1 - state.current]!;
    expect(await refusal(waiting, { type: 'claimTimeout' })).toBe('claim-too-early');
    advance(60_000);
    send(waiting, { type: 'claimTimeout' });
    expect((await until(waiting, 'gameOver')).endReason).toBe('timeout-forfeit');
    await expectReplay(gameId);
  });

  it('goes on when somebody leaves a group on their turn', async () => {
    const { gameId, clients } = await seated(['Ana', 'Bo', 'Cy'], { seats: 3 });
    const { state } = await stored(gameId);
    await move(clients, state.current, { type: 'draw' });
    await move(clients, state.current, { type: 'resign' });
    const after = (await stored(gameId)).state;
    expect(after).toMatchObject({ status: 'playing', step: 'choose', drawn: null });
    expect(after.active).toHaveLength(2);
    expect(after.current).not.toBe(state.current);
    await expectReplay(gameId);
  });

  it('places who left a group last, whatever their points', async () => {
    const table = await seated(['Ana', 'Bo', 'Cy'], { seats: 3, race: true });
    const dealt = (await stored(table.gameId)).state;
    const leaver = dealt.current;
    await runInDurableObject(stubOf(table.gameId), async (_room, { storage }) => {
      const game = (await getGame(storage))!;
      const state = game.state as DozenState;
      state.players[leaver]!.points = -100;
      await putGame(storage, game);
    });
    await move(table.clients, leaver, { type: 'resign' });
    delete table.clients[leaver];
    let state = (await stored(table.gameId)).state;
    while (state.status !== 'finished') {
      await move(table.clients, state.current, moveOf(state, state.current));
      state = (await stored(table.gameId)).state;
    }

    const over = await until(Object.values(table.clients)[0]!, 'gameOver');

    const points = state.players.map((player) => player.points);
    expect(points[leaver]).toBeLessThan(Math.min(...points.filter((_, seat) => seat !== leaver)));
    expect(over.places![leaver]).toBe(3);
  }, 120_000);

  it('has turns of days, and the moves of the others without hidden cards', async () => {
    const { gameId, players, clients } = await seated(['Ana', 'Bo', 'Cy'], {
      seats: 3,
      pace: 'relaxed',
    });
    const first = (await stored(gameId)).state.current;
    await move(clients, first, { type: 'draw' });
    const second = (await stored(gameId)).state;
    const slot = second.players[first]!.grid.findIndex((held) => held && !held.up);
    await move(clients, first, { type: 'flip', slot });
    const next = (await stored(gameId)).state.current;
    await move(clients, next, { type: 'draw' });
    const { state, game } = await stored(gameId);
    expect(game!.deadline! - now).toBe(3 * DAY_MS);
    const watcher = ((next + 1) % 3) as PlayerIndex;

    const back = await rejoin(gameId, players[watcher]!);

    expect(back.state.lastMoves!.map((event) => event.type)).toEqual([
      'drew',
      'turnedUp',
      'turnEnded',
      'drew',
    ]);
    expect(back.state.lastMoves![0]).toEqual({ type: 'drew', player: first, source: 'pile' });
    checkFrames(back.client.frames, watcher, state);
  });

  it('starts a rematch of the same game', async () => {
    const { gameId, players, clients } = await seated(['Ana', 'Bo'], { race: true });
    await move(clients, 0, { type: 'resign' });
    send(clients[0]!, { type: 'rematch' });
    send(clients[1]!, { type: 'rematch' });
    const rematchId = await vi.waitFor(async () => {
      const id = (await stored(gameId)).room.rematchGameId;
      expect(id).not.toBeNull();
      return id!;
    });
    expect((await stored(rematchId)).room).toMatchObject({ mode: 'dozen', race: true });
    const again: Client[] = [];
    for (const player of players) {
      const client = await connectAs(rematchId, player);
      client.join();
      again.push(client);
    }
    expect((await until(again[0]!, 'state')).view).toMatchObject({
      profileId: 'dozen',
      race: true,
    });
  });
});

describe('the move of a bot that fails', () => {
  it.each(['choose', 'drawn'] as const)('is a plain move in the step %s', (step) => {
    vi.spyOn(bot, 'chooseDozen').mockReturnValue(null);
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
    const dealt = newDozenGame('seed');
    const state: DozenState = {
      ...dealt,
      current: 1,
      step,
      drawn: step === 'drawn' ? dealt.drawPile.at(-1)! : null,
    };
    const game: StoredGame = {
      state,
      seed: 'seed',
      seedHash: 'a'.repeat(64),
      deadline: null,
      movedAt: START,
    };

    expect(playBot('dozen', game, 'normal').intent).toEqual(
      step === 'choose' ? { type: 'draw' } : { type: 'place', slot: 0 },
    );
    expect(logged).toHaveBeenCalledOnce();
  });
});

describe('a search for a stranger', () => {
  it('makes an Anytime game of Blind Dozen', async () => {
    const [ana, bo] = await Promise.all([signIn('Ana'), signIn('Bo')]);
    await call('POST', '/api/search', ana, { mode: 'dozen' });
    const response = await call('POST', '/api/search', bo, { mode: 'dozen' });
    const reply = SearchReply.parse(await response.json());
    expect(reply.state).toBe('matched');
    const gameId = reply.state === 'matched' ? reply.gameId : '';
    expect((await stored(gameId)).room).toMatchObject({ mode: 'dozen', pace: 'relaxed' });
  });

  it('makes a live game of Blind Dozen', async () => {
    const found = async (player: SignedIn) => {
      const response = await SELF.fetch(`${ORIGIN}/api/search/live?mode=dozen`, {
        headers: { Upgrade: 'websocket', Origin: ORIGIN, cookie: player.cookie },
      });
      const ws = response.webSocket!;
      const gameId = new Promise<string>((resolve) => {
        ws.addEventListener('message', (event) => {
          const parsed = parseLiveSearchMessage(event.data as string);
          if (parsed.ok && parsed.value.type === 'matched') resolve(parsed.value.gameId);
        });
      });
      ws.accept();
      return gameId;
    };
    const [ana, bo] = await Promise.all([signIn('Ana'), signIn('Bo')]);
    const first = found(ana);
    const second = found(bo);
    const gameId = await second;
    expect(await first).toBe(gameId);
    expect((await stored(gameId)).room.mode).toBe('dozen');
  });
});

describe('a finished game of Blind Dozen', () => {
  it('counts in the total and its own line, not in the averages of Milestones', async () => {
    const table = await seated(['Ana', 'Bo']);
    const [ana] = table.players as [SignedIn];
    const summary = {
      hands: 2,
      milestones: 1,
      penalty: 30,
      hits: 4,
      blocksPlayed: 0,
      blocksReceived: 0,
      timeouts: 0,
      drops: 0,
      reconnects: 0,
      turnMs: [],
    };
    const row = { won: true, startedFirst: true, endReason: 'completed' as const };
    await saveRows(
      (['express', 'pileup'] as const).map((mode) =>
        statsGame(ana.id, { ...row, mode, bot: false, relaxed: false, summary }, START - 1000),
      ),
    );
    const before = await read(ana, '/api/me/stats', PlayerStats);

    send(table.clients[1]!, { type: 'resign' });
    await vi.waitFor(async () =>
      expect((await stored(table.gameId)).room.ending?.saved).toBe(true),
    );

    const after = await read(ana, '/api/me/stats', PlayerStats);
    const { finished } = await read(ana, '/api/me/games', MyGames);
    expect(finished.map((game) => game.mode)).toContain('dozen');
    expect(after.total.games).toBe(before.total.games + 1);
    expect(after.modes.dozen).toEqual({ games: 1, wins: 1, losses: 0 });
    expect(after.modes.express).toEqual(before.modes.express);
    expect(after.modes.pileup).toEqual(before.modes.pileup);
    for (const field of ['milestonesPerHand', 'penaltyPerHand', 'hitsPerGame'] as const) {
      expect(after[field]).toEqual(before[field]);
    }
  });
});

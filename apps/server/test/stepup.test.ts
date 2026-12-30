import { SELF, runDurableObjectAlarm, runInDurableObject } from 'cloudflare:test';
import { env } from 'cloudflare:workers';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  type PlayerIndex,
  type StepupState,
  allStepupCardIds,
  chooseStepupAction,
  newStepupGame,
  stepupViewFor,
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
import { type StoredGame, getGame, getRoom, listEvents } from '../src/storage.js';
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
      state: game?.state as StepupState,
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
    mode: 'stepup',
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
  [...JSON.stringify(value).matchAll(/"(?:id|cardId)":(\d+)|"cardIds":\[([\d,]*)\]/g)].flatMap(
    ([, id, ids]) => (id ?? ids)!.split(',').filter(Boolean).map(Number),
  );

const hiddenFrom = (state: StepupState, seat: number) => [
  ...state.players.flatMap((player, other) => [
    ...player.pile.slice(0, -1),
    ...(other === seat ? [] : player.hand),
  ]),
];

function checkFrames(frames: string[], seat: number, state: StepupState) {
  const leaked = (value: unknown, ...hidden: StepupState['drawPile'][]) => {
    const ids = new Set(hidden.flat().map((card) => card.id));
    return idsIn(value).filter((id) => ids.has(id));
  };
  for (const frame of frames) {
    const message = JSON.parse(frame) as ServerMessage;
    const events =
      message.type === 'events'
        ? message.events
        : message.type === 'state'
          ? [...(message.lastHandEnd ?? []), ...(message.lastMoves ?? [])]
          : [];
    for (const event of events) {
      if (event.type === 'drewCards' && event.player !== seat) {
        expect(event).not.toHaveProperty('cardIds');
      }
    }
    const reshuffled = events.some((event) => event.type === 'reshuffled');
    const named = reshuffled ? events.filter((event) => event.type !== 'built') : events;
    expect(leaked(named, hiddenFrom(state, seat), state.drawPile)).toEqual([]);
    if (message.type === 'state') {
      expect(leaked(message.view, hiddenFrom(state, seat), state.drawPile, state.aside)).toEqual(
        [],
      );
    }
  }
}

const moveOf = (state: StepupState, seat: PlayerIndex) =>
  chooseStepupAction(stepupViewFor(state, seat))!;

async function playOut({ gameId, clients }: Table, checked: number[] = []) {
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

async function endTurn(gameId: string, clients: Client[]) {
  const { state } = await stored(gameId);
  const seat = state.current;
  const cardId = state.players[seat]!.hand[0]!.id;
  await move(clients, seat, { type: 'endTurn', cardId, pile: 0 });
  return seat;
}

describe('a whole game of Step-up', () => {
  it.each([
    ['two people', ['Ana', 'Bo'], 0],
    ['two with a bot', ['Ana'], 1],
    ['four with bots', ['Ana', 'Bo'], 2],
  ])(
    'is played to the end by %s, and can be replayed',
    async (_who, names, bots) => {
      const table = await seated(names, {}, bots);

      const state = await playOut(table);

      expect(state.players).toHaveLength(names.length + bots);
      expect(state.endReason).toBe('completed');
      const over = await until(Object.values(table.clients)[0]!, 'gameOver');
      expect(over.winner).toBe(state.winner);
      expect(over.handPenalties).toEqual([]);
      expect(over).not.toHaveProperty('handWinners');
      expect(over.summary).toMatchObject({
        hands: 1,
        milestones: 0,
        penalty: 0,
        hits: 0,
        blocksPlayed: 0,
        blocksReceived: 0,
      });
      expect(over.summary.turnMs.length).toBeGreaterThan(0);
      if (state.players.length > 2) {
        const piles = state.players.map((player) => player.pile.length);
        expect(over.places![state.winner!]).toBe(1);
        const last = Math.max(...piles);
        expect(over.places![piles.indexOf(last)]).toBe(
          1 + piles.filter((pile) => pile < last).length,
        );
      }
      await expectReplay(table.gameId);
    },
    120_000,
  );

  it('is shorter as a race', async () => {
    const table = await seated(['Ana', 'Bo'], { race: true });
    const dealt = (await stored(table.gameId)).state;
    expect(dealt.players.map((player) => player.pile.length)).toEqual([10, 10]);

    const state = await playOut(table);

    expect(state.endReason).toBe('completed');
    await expectReplay(table.gameId);
  }, 120_000);

  it('logs who the engine chose as the starter', async () => {
    for (let game = 0; game < 4; game++) {
      const { gameId } = await seated(['Ana', 'Bo']);
      const { state, log } = await stored(gameId);
      expect(log[0]).toMatchObject({ type: 'deal', starter: state.handStarter });
    }
  });
});

describe('a running game of Step-up', () => {
  it('keeps a turn over a reconnect, without hidden cards', async () => {
    const { gameId, players, clients } = await seated(['Ana', 'Bo']);
    let played = false;
    while (!played) {
      const { state } = await stored(gameId);
      const action = moveOf(state, state.current);
      await move(clients, state.current, action);
      played = action.type === 'build' && (await stored(gameId)).state.current === state.current;
    }
    const { state } = await stored(gameId);
    const { current } = state;
    const other = (1 - current) as PlayerIndex;
    clients[current]!.close();
    await until(clients[other]!, 'state');

    const back = await rejoin(gameId, players[current]!);

    expect(back.state.view).toEqual(stepupViewFor(state, current));
    checkFrames(back.client.frames, current, state);
    const watching = await rejoin(gameId, players[other]!);
    expect(watching.state.view).toEqual(stepupViewFor(state, other));
    checkFrames(watching.client.frames, other, state);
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

  it('refuses a move that breaks a rule', async () => {
    const { gameId, clients } = await seated(['Ana', 'Bo']);
    const { state } = await stored(gameId);
    const client = clients[state.current]!;
    expect(await refusal(client, { type: 'endTurnEmpty' })).toBe('hand-not-empty');
    expect(
      await refusal(client, { type: 'build', from: { kind: 'discard', pile: 0 }, onto: 0 }),
    ).toBe('pile-empty');
    expect(await refusal(client, { type: 'build', from: { kind: 'own' }, onto: 9 })).toBe(
      'no-such-pile',
    );
    expect((await stored(gameId)).state).toEqual(state);
  });

  it('goes on when somebody leaves a group on their turn', async () => {
    const table = await seated(['Ana', 'Bo', 'Cy'], { seats: 3, race: true });
    const { state } = await stored(table.gameId);
    const leaver = state.current;

    await move(table.clients, leaver, { type: 'resign' });

    const after = (await stored(table.gameId)).state;
    expect(after.status).toBe('playing');
    expect(after.active).toHaveLength(2);
    expect(after.current).not.toBe(leaver);
    expect(after.players[leaver]).toMatchObject({ hand: [], pile: [] });
    expect(allStepupCardIds(after)).toHaveLength(160);
    delete table.clients[leaver];
    const seen: number[] = [];
    for (const [seat, client] of Object.entries(table.clients)) {
      seen[Number(seat)] = client.frames.length;
    }
    const ended = await playOut(table, seen);
    const over = await until(Object.values(table.clients)[0]!, 'gameOver');
    expect(over.places![ended.winner!]).toBe(1);
    expect(over.places![leaver]).toBe(3);
    await expectReplay(table.gameId);
  }, 120_000);

  it('has turns of days, and the moves of the others without hidden cards', async () => {
    const { gameId, players, clients } = await seated(['Ana', 'Bo', 'Cy'], {
      seats: 3,
      pace: 'relaxed',
    });
    const first = await endTurn(gameId, clients);
    await endTurn(gameId, clients);
    const { state, game } = await stored(gameId);
    expect(game!.deadline! - now).toBe(3 * DAY_MS);
    const watcher = ((first + 2) % 3) as PlayerIndex;

    const back = await rejoin(gameId, players[watcher]!);

    const moves = back.state.lastMoves!;
    expect(moves.filter((event) => event.type === 'discarded')).toHaveLength(2);
    expect(moves.map((event) => event.type)).toContain('drewCards');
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
    expect((await stored(rematchId)).room).toMatchObject({ mode: 'stepup', race: true });
    const again: Client[] = [];
    for (const player of players) {
      const client = await connectAs(rematchId, player);
      client.join();
      again.push(client);
    }
    expect((await until(again[0]!, 'state')).view).toMatchObject({
      profileId: 'stepup',
      race: true,
    });
  });
});

describe('the move of a bot of Step-up that fails', () => {
  it.each(['cards', 'no cards'])('is a plain move with %s in the hand', (held) => {
    vi.spyOn(bot, 'chooseStepup').mockReturnValue(null);
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
    const dealt = newStepupGame('seed');
    const seat = dealt.current;
    if (held === 'no cards') {
      dealt.players[seat]!.hand = [];
    }
    const game: StoredGame = {
      state: dealt,
      seed: 'seed',
      seedHash: 'a'.repeat(64),
      deadline: null,
      movedAt: START,
    };

    expect(playBot('stepup', game, 'normal', seat).intent).toEqual(
      held === 'cards'
        ? { type: 'endTurn', cardId: dealt.players[seat]!.hand[0]!.id, pile: 0 }
        : { type: 'endTurnEmpty' },
    );
    expect(logged).toHaveBeenCalledOnce();
  });
});

describe('a search for a stranger', () => {
  it('makes an Anytime game of Step-up', async () => {
    const [ana, bo] = await Promise.all([signIn('Ana'), signIn('Bo')]);
    await call('POST', '/api/search', ana, { mode: 'stepup' });
    const response = await call('POST', '/api/search', bo, { mode: 'stepup' });
    const reply = SearchReply.parse(await response.json());
    expect(reply.state).toBe('matched');
    const gameId = reply.state === 'matched' ? reply.gameId : '';
    expect((await stored(gameId)).room).toMatchObject({ mode: 'stepup', pace: 'relaxed' });
  });

  it('makes a live game of Step-up', async () => {
    const found = async (player: SignedIn) => {
      const response = await SELF.fetch(`${ORIGIN}/api/search/live?mode=stepup`, {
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
    expect((await stored(gameId)).room.mode).toBe('stepup');
  });
});

describe('a finished game of Step-up', () => {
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
      (['express', 'pileup', 'dozen'] as const).map((mode) =>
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
    expect(finished.map((game) => game.mode)).toContain('stepup');
    expect(after.total.games).toBe(before.total.games + 1);
    expect(after.modes.stepup).toEqual({ games: 1, wins: 1, losses: 0 });
    expect(after.modes.express).toEqual(before.modes.express);
    expect(after.modes.pileup).toEqual(before.modes.pileup);
    expect(after.modes.dozen).toEqual(before.modes.dozen);
    for (const field of ['milestonesPerHand', 'penaltyPerHand', 'hitsPerGame'] as const) {
      expect(after[field]).toEqual(before[field]);
    }
  });
});

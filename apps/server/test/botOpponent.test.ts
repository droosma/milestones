import {
  SELF,
  evictDurableObject,
  runDurableObjectAlarm,
  runInDurableObject,
} from 'cloudflare:test';
import { env } from 'cloudflare:workers';
import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  type Card,
  type GameEvent,
  PROFILES,
  type ProfileId,
  createDeck,
  faceOf,
  getProfile,
  viewFor,
} from '@milestones/engine';
import type { MyGames, PlayerStats } from '@milestones/protocol';

import { bot } from '../src/bot.js';
import { BOT_DELAY_MS, BOT_IDLE_GAME_MS } from '../src/clock.js';
import { MAX_OPEN_GAMES, listOpenGames } from '../src/openGames.js';
import { replay } from '../src/replay.js';
import { putGame } from '../src/storage.js';
import { GAME_TIMEOUT_MS } from './botClient.js';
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
  type MilestoneGame as StoredGame,
  type ServerMessage,
} from './helpers.js';

const chooses = bot.choose;

afterEach(() => {
  vi.restoreAllMocks();
});

/** The time of the room, which only the test moves. */
let now = START;
const advance = (ms: number) => setClock((now += ms));

/** The longest time that one move of the bot took, in real milliseconds. */
let longestBotMove = 0;

const post = ({ cookie }: SignedIn, body: object) =>
  SELF.fetch(`${ORIGIN}/api/games`, {
    method: 'POST',
    headers: { cookie, origin: ORIGIN },
    body: JSON.stringify(body),
  });

const stubOf = (gameId: string) => env.GAME_ROOM.get(env.GAME_ROOM.idFromString(gameId));

async function botGame(mode: ProfileId = 'express', player?: SignedIn) {
  setClock((now = START));
  const host = player ?? (await signIn('Ana'));
  const response = await post(host, { mode, opponent: 'bot' });
  expect(response.status).toBe(201);
  const { gameId } = await response.json<{ gameId: string }>();
  return { gameId, host, stub: stubOf(gameId) };
}

type BotGame = Awaited<ReturnType<typeof botGame>>;

/** A bot game with the same seed and starter on every run, so that a full game
 *  plays the same way. The player signs in first: cookies are random too. */
async function fixedBotGame(mode: ProfileId) {
  setClock((now = START));
  const host = await signIn('Ana');
  const random = vi.spyOn(crypto, 'getRandomValues').mockImplementation((array) => {
    new Uint8Array(array!.buffer).fill(7);
    return array;
  });
  const room = await botGame(mode, host);
  random.mockRestore();
  expect((await game(room)).seed).toBe('07'.repeat(32));
  return room;
}

/** The human takes the seat; reads `joined` and the first `state`. */
async function sit({ gameId, host }: BotGame) {
  const client = await connectAs(gameId, host);
  client.join();
  const joined = await nextOf(client, 'joined');
  const state = await nextOf(client, 'state');
  return { ...client, joined, state };
}

type Client = Awaited<ReturnType<typeof sit>>;

const game = async ({ stub }: BotGame) => (await readStorage(stub)).game!;

/** Fires the alarm of the room, once its time has come. */
async function alarm({ stub }: BotGame): Promise<void> {
  const started = performance.now();
  expect(await runDurableObjectAlarm(stub)).toBe(true);
  longestBotMove = Math.max(longestBotMove, performance.now() - started);
}

/** Skips the messages of the changes until the next state, or the result. */
async function nextState(client: Client) {
  for (;;) {
    const message: ServerMessage = await client.next();
    expect(message.type).not.toBe('error');
    if (message.type === 'state') return message;
  }
}

/** One move of the human, chosen as the bot would. */
function humanMove(client: Client, { state }: StoredGame) {
  client.send(JSON.stringify(chooses(viewFor(state, 0))));
}

/** Plays to the end with the human connected: the bot waits its delay. */
async function playConnected(room: BotGame) {
  const client = await sit(room);
  for (;;) {
    const current = await game(room);
    if (current.state.status === 'finished') break;
    expect(current.deadline).toBeNull();
    if (current.state.current === 0) {
      expect(current.botAt).toBeUndefined();
      humanMove(client, current);
    } else {
      // The first move of the bot also waits, though nobody had joined yet.
      expect(current.botAt).toBe(now + BOT_DELAY_MS);
      advance(BOT_DELAY_MS);
      await alarm(room);
    }
    await nextState(client);
  }
  await nextOf(client, 'gameOver');
}

/** Plays to the end while the human only comes back for their own turns. */
async function playAway(room: BotGame) {
  // The first move of the bot waits, also with nobody there.
  advance(BOT_DELAY_MS);
  for (;;) {
    let current = await game(room);
    // With nobody there the bot plays on at once: the clock does not move.
    while (current.state.status === 'playing' && current.state.current === 1) {
      await alarm(room);
      current = await game(room);
    }
    if (current.state.status === 'finished') return;
    const client = await sit(room);
    while (current.state.status === 'playing' && current.state.current === 0) {
      humanMove(client, current);
      await nextState(client);
      current = await game(room);
    }
    client.close();
    await vi.waitFor(async () =>
      expect((await readStorage(room.stub)).room.seats[0]!.connected).toBe(false),
    );
  }
}

const events = async ({ stub }: BotGame): Promise<GameEvent[]> =>
  (await readLog(stub)).flatMap((entry) => ('events' in entry ? entry.events : []));

/** The game is complete and its log replays to it, and it is saved as a bot game. */
async function expectSaved(room: BotGame, mode: ProfileId) {
  const { state, seed } = await game(room);
  expect(state).toMatchObject({ status: 'finished', endReason: 'completed' });
  const replayed = replay(mode, seed, await readLog(room.stub));
  expect(replayed).toMatchObject({ ok: true, value: state });
  await vi.waitFor(async () =>
    expect(
      await env.DB.prepare('SELECT bot FROM games WHERE id = ?').bind(room.gameId).first(),
    ).toEqual({ bot: 1 }),
  );
  const played = await events(room);
  expect(played).toContainEqual({ type: 'wentOut', player: 1 });
}

/** Changes the game in the room, on the turn of the bot in step `play`. */
async function giveBot(room: BotGame, hand: Card[]) {
  await runInDurableObject(room.stub, async (_room, ctx) => {
    const current = (await getGame(ctx.storage))!;
    const players = [...current.state.players] as StoredGame['state']['players'];
    players[1] = { ...players[1]!, hand };
    const state = { ...current.state, players, current: 1 as const, step: 'play' as const };
    await putGame(ctx.storage, { ...current, state, botAt: now });
  });
}

const cardsOf = (mode: ProfileId, kind: string) =>
  createDeck(getProfile(mode).deck).filter((card) => faceOf(card, 'color').kind === kind);

/** Like `giveBot`, but the bot still has to draw, and draws `top`: it lies on
 *  the draw pile, and a Block on the discard pile cannot be taken. */
async function giveBotDraw(room: BotGame, hand: Card[], top: Card) {
  await giveBot(room, hand);
  await runInDurableObject(room.stub, async (_room, ctx) => {
    const current = (await getGame(ctx.storage))!;
    const drawPile = [...current.state.drawPile, top];
    const discardPile = [...current.state.discardPile, cardsOf('express', 'block')[2]!];
    const state = { ...current.state, drawPile, discardPile, step: 'draw' as const };
    await putGame(ctx.storage, { ...current, state });
  });
}

/** Three number cards, and a fourth that does not complete the first milestone
 *  of Express with them: the bot draws it and then ends its turn. */
function plainDraw() {
  const numbers = cardsOf('express', 'number');
  return { hand: numbers.slice(0, 3), top: numbers[3]! };
}

const stats = async ({ cookie }: SignedIn) =>
  (await SELF.fetch(`${ORIGIN}/api/me/stats`, { headers: { cookie } })).json<PlayerStats>();

const games = async ({ cookie }: SignedIn) =>
  (await SELF.fetch(`${ORIGIN}/api/me/games`, { headers: { cookie } })).json<MyGames>();

async function resign(client: Client) {
  client.send(JSON.stringify({ type: 'resign' }));
  await nextOf(client, 'events');
  await nextOf(client, 'state');
  return nextOf(client, 'gameOver');
}

describe('a new game against the bot', () => {
  it('is dealt at once, with Milo marked as a bot and no clock', async () => {
    const room = await botGame();

    const { alarm: due, game: dealt } = await readStorage(room.stub);
    expect(dealt!.deadline).toBeNull();
    expect(due).not.toBeNull();

    const client = await sit(room);

    expect(client.joined).toMatchObject({ seat: 0, opponentName: 'Milo', opponentBot: true });
    expect(client.state.deadline).toBeNull();
    expect(client.state.seats).toEqual([
      { name: 'Ana', connected: true },
      { name: 'Milo', connected: true, bot: true, level: 'normal' },
    ]);
    // The first join is no return.
    expect(await readLog(room.stub)).toMatchObject([{ type: 'deal' }]);
    expect((await games(room.host)).open).toMatchObject([
      { gameId: room.gameId, opponent: 'Milo', bot: true },
    ]);
  });

  it('keeps the second seat for the bot', async () => {
    const room = await botGame();
    const other = await connectAs(room.gameId, await signIn('Bo'));
    other.join();

    expect(await nextOf(other, 'error')).toMatchObject({ code: 'room-full' });
  });

  it('cannot also be for a friend', async () => {
    const response = await post(await signIn(), {
      mode: 'express',
      opponent: 'bot',
      friendshipId: 'x',
    });

    expect(response.status).toBe(400);
  });

  it('has no friend to ask', async () => {
    const room = await botGame();
    const client = await sit(room);
    const ask = () =>
      SELF.fetch(`${ORIGIN}/api/games/${room.gameId}/friend`, {
        method: 'POST',
        headers: { cookie: room.host.cookie, origin: ORIGIN },
      });

    expect((await ask()).status).toBe(404);
    await resign(client);
    await vi.waitFor(async () => expect((await games(room.host)).finished).toHaveLength(1));
    expect((await ask()).status).toBe(404);
  });
});

describe('a full game against the bot', () => {
  const modes = Object.keys(PROFILES) as ProfileId[];

  it.each(modes)(
    'finishes in %s with the player connected',
    async (mode) => {
      const room = await fixedBotGame(mode);
      const seen = vi.spyOn(bot, 'choose');

      await playConnected(room);

      await expectSaved(room, mode);
      // The bot got the view of its own seat, never the hand of the player.
      expect(seen).toHaveBeenCalled();
      for (const [view] of seen.mock.calls) {
        expect(view.you).toBe(1);
        expect(view).not.toHaveProperty('drawPile');
        expect(view.players[0]!).not.toHaveProperty('hand');
      }
      const played = await events(room);
      if (mode === 'flip') {
        expect(played.map((event) => event.type)).toContain('flipped');
      }
    },
    GAME_TIMEOUT_MS,
  );

  it.each(modes)(
    'finishes in %s with the player away and returning',
    async (mode) => {
      const room = await fixedBotGame(mode);

      await playAway(room);

      await expectSaved(room, mode);
    },
    GAME_TIMEOUT_MS,
  );

  it('keeps every move of the bot well within the limits', () => {
    console.log(`longest move of the bot: ${longestBotMove.toFixed(1)} ms`);
    expect(longestBotMove).toBeGreaterThan(0);
    expect(longestBotMove).toBeLessThan(5000);
  });
});

describe('the turn of the bot', () => {
  it('gets exactly the view of its seat', async () => {
    const room = await botGame();
    const client = await sit(room);
    await giveBot(room, cardsOf('express', 'number').slice(0, 3));
    const { state } = await game(room);
    const { seed } = await game(room);
    const seen = vi.spyOn(bot, 'choose');

    await alarm(room);

    expect(seen.mock.calls).toEqual([[viewFor(state, 1), 'normal', { seed, pickedUp: [] }]]);
    client.close();
  });

  it('plays again after its own Block, and waits after the Block of the player', async () => {
    const room = await botGame();
    const [block] = cardsOf('express', 'block');
    await giveBot(room, [block!, ...cardsOf('express', 'number').slice(0, 2)]);

    await alarm(room);

    expect((await events(room)).map((event) => event.type)).toContain('blocked');
    expect(await game(room)).toMatchObject({ state: { current: 1, step: 'draw' } });

    await runInDurableObject(room.stub, async (_room, ctx) => {
      const current = (await getGame(ctx.storage))!;
      const players = [...current.state.players] as StoredGame['state']['players'];
      players[0] = { ...players[0]!, hand: [cardsOf('express', 'block')[1]!, ...players[0]!.hand] };
      const state = { ...current.state, players, current: 0 as const, step: 'play' as const };
      await putGame(ctx.storage, { ...current, state, botAt: undefined });
    });
    const client = await sit(room);
    client.send(JSON.stringify({ type: 'discard', cardId: cardsOf('express', 'block')[1]!.id }));
    const after = await nextState(client);

    expect(after.view.current).toBe(0);
    expect((await game(room)).botAt).toBeUndefined();
  });

  it('keeps the turn after it draws a Block', async () => {
    const room = await botGame();
    const [block] = cardsOf('express', 'block');
    await giveBotDraw(room, plainDraw().hand, block!);

    await alarm(room);
    await alarm(room);

    expect((await readLog(room.stub)).slice(1)).toMatchObject([
      { type: 'move', seat: 1, intent: { type: 'draw', source: 'pile' } },
      { type: 'move', seat: 1, intent: { type: 'discard', cardId: block!.id } },
    ]);
    expect(await game(room)).toMatchObject({ state: { current: 1, step: 'draw' } });
  });

  it('goes out with its last card and starts the next hand', async () => {
    const room = await botGame();
    await giveBot(room, cardsOf('express', 'number').slice(0, 1));

    await alarm(room);

    expect(await events(room)).toContainEqual({ type: 'wentOut', player: 1 });
    expect((await game(room)).state.handNumber).toBe(2);
  });

  it('waits for its time, and plays on at once when the player leaves', async () => {
    const room = await botGame();
    await giveBot(room, cardsOf('express', 'number').slice(0, 3));
    const client = await sit(room);
    await runInDurableObject(room.stub, async (_room, ctx) => {
      const current = (await getGame(ctx.storage))!;
      await putGame(ctx.storage, { ...current, botAt: now + BOT_DELAY_MS });
    });
    const moves = async () => (await readLog(room.stub)).filter((entry) => entry.type === 'move');

    // Too early: the room only sets the alarm again.
    await alarm(room);
    expect(await moves()).toHaveLength(0);

    client.close();
    await vi.waitFor(async () => expect((await game(room)).botAt).toBe(now));
    expect((await readStorage(room.stub)).alarm).toBe(now);
    await alarm(room);
    expect(await moves()).toHaveLength(1);
  });

  it.each([
    ['without a new version', false],
    ['for a deploy', true],
  ])('goes on where it was after a restart %s', async (_, deployed) => {
    const version = env.CF_VERSION.id;
    const room = await botGame();
    const { hand, top } = plainDraw();
    await giveBotDraw(room, hand, top);
    const client = await sit(room);
    await runInDurableObject(room.stub, async (_room, ctx) => {
      const current = (await getGame(ctx.storage))!;
      await putGame(ctx.storage, { ...current, botAt: now });
    });
    await alarm(room);
    const between = await game(room);
    expect(between.state).toMatchObject({ current: 1, step: 'play' });

    if (deployed) env.CF_VERSION.id = 'next-version';
    await evictDurableObject(room.stub, { webSockets: 'close' });
    await client.closed;
    advance(BOT_DELAY_MS);
    await alarm(room);
    env.CF_VERSION.id = version;

    const after = await game(room);
    expect(after.deadline).toBeNull();
    expect(after.state).toMatchObject({ current: 0, step: 'draw' });
    expect((await readLog(room.stub)).filter((entry) => entry.type === 'move')).toHaveLength(2);
  });

  it.each([
    [
      'throws',
      () => {
        throw new Error('broken');
      },
    ],
    ['chooses an illegal move', () => ({ type: 'discard' as const, cardId: -1 })],
  ])('draws and discards plainly when the bot %s', async (_, broken) => {
    const room = await botGame();
    const { hand, top } = plainDraw();
    await giveBotDraw(room, hand, top);
    vi.spyOn(bot, 'choose').mockImplementation(broken);
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {});

    await alarm(room);
    await alarm(room);

    expect((await readLog(room.stub)).slice(1)).toMatchObject([
      { type: 'move', seat: 1, intent: { type: 'draw', source: 'pile' } },
      { type: 'move', seat: 1, intent: { type: 'discard' } },
    ]);
    expect((await game(room)).state.current).toBe(0);
    expect(logged).toHaveBeenCalledTimes(2);
  });
});

describe('without a clock', () => {
  it('refuses a claim and keeps the game for 30 days without a move', async () => {
    const room = await botGame();
    await runInDurableObject(room.stub, async (_room, ctx) => {
      const current = (await getGame(ctx.storage))!;
      const state = { ...current.state, current: 0 as const };
      await putGame(ctx.storage, { ...current, state, botAt: undefined });
    });
    const client = await sit(room);
    await runInDurableObject(room.stub, async (_room, ctx) => {
      const current = (await getGame(ctx.storage))!;
      const state = { ...current.state, current: 1 as const };
      await putGame(ctx.storage, { ...current, state });
    });
    advance(BOT_IDLE_GAME_MS - 1);

    client.send(JSON.stringify({ type: 'claimTimeout' }));

    expect(await nextOf(client, 'error')).toMatchObject({ code: 'claim-too-early' });
    expect((await game(room)).state.status).toBe('playing');
  });

  it('ends after 30 days without a result', async () => {
    const room = await botGame();
    await runInDurableObject(room.stub, async (_room, ctx) => {
      const current = (await getGame(ctx.storage))!;
      const state = { ...current.state, current: 0 as const };
      await putGame(ctx.storage, { ...current, state, botAt: undefined });
    });
    const open = async () => (await listOpenGames(env.DB, room.host.id, now)).length;

    advance(BOT_IDLE_GAME_MS - 1);
    await alarm(room);
    expect((await readStorage(room.stub)).alarm).toBe(START + BOT_IDLE_GAME_MS);
    expect(await open()).toBe(1);

    advance(1);
    await alarm(room);
    expect((await readStorage(room.stub)).room).toBeUndefined();
    expect(await open()).toBe(0);
    expect((await games(room.host)).finished).toEqual([]);
  });

  it('counts toward the 5 open games for all of the 30 days', async () => {
    const { host } = await botGame();
    for (let i = 1; i < MAX_OPEN_GAMES; i++) await botGame('express', host);
    advance(BOT_IDLE_GAME_MS - 1);

    const sixth = await post(host, { mode: 'express', opponent: 'bot' });
    const live = await post(host, { mode: 'express' });

    expect(sixth.status).toBe(409);
    expect(live.status).toBe(409);
  });
});

describe('the end of a game against the bot', () => {
  it('keeps the stats apart, and a resign on the turn of the bot is no strike', async () => {
    const room = await botGame();
    await giveBot(room, cardsOf('express', 'number').slice(0, 3));
    const client = await sit(room);

    const over = await resign(client);

    expect(over).toMatchObject({ winner: 1, endReason: 'resign' });
    await vi.waitFor(async () => expect((await games(room.host)).open).toEqual([]));
    expect((await games(room.host)).finished).toMatchObject([
      { gameId: room.gameId, opponent: 'Milo', bot: true, won: false, friend: 'none' },
    ]);
    expect(await stats(room.host)).toMatchObject({
      total: { games: 0, wins: 0, losses: 0 },
      bot: { games: 1, wins: 0, losses: 1 },
      modes: { express: { games: 0 } },
      streak: null,
      strikes: 0,
    });
  });

  it('opens a rematch at once', async () => {
    const room = await botGame();
    const client = await sit(room);
    await resign(client);

    client.send(JSON.stringify({ type: 'rematch' }));
    const answer = await nextOf(client, 'gameOver');

    expect(answer.rematchVotes).toEqual([true, true]);
    const next = { ...room, gameId: answer.rematchGameId!, stub: stubOf(answer.rematchGameId!) };
    const rematch = await sit(next);
    expect(rematch.joined).toMatchObject({ opponentName: 'Milo', opponentBot: true });
    expect(rematch.state.deadline).toBeNull();
    await vi.waitFor(async () =>
      expect((await games(room.host)).open).toMatchObject([{ gameId: next.gameId, bot: true }]),
    );
    expect((await games(room.host)).rematches).toEqual([]);
  });
});

describe('the level of the bot', () => {
  const levelGame = async (level: 'easy' | 'hard') => {
    setClock((now = START));
    const host = await signIn('Ana');
    const response = await post(host, { mode: 'express', opponent: 'bot', level });
    const { gameId } = await response.json<{ gameId: string }>();
    return { gameId, host, stub: stubOf(gameId) };
  };

  it.each(['easy', 'hard'] as const)(
    'plays at %s, shows it and keeps it for the rematch',
    async (level) => {
      const room = await levelGame(level);
      const client = await sit(room);

      expect(client.state.seats[1]).toMatchObject({ bot: true, level });
      expect((await games(room.host)).open).toMatchObject([{ level }]);
      await giveBot(room, cardsOf('express', 'number').slice(0, 3));
      const seen = vi.spyOn(bot, 'choose');
      await alarm(room);
      expect(seen.mock.calls[0]![1]).toBe(level);
      await nextState(client);

      await resign(client);
      await vi.waitFor(async () =>
        expect((await games(room.host)).finished).toMatchObject([{ level }]),
      );
      expect((await stats(room.host)).botLevels).toMatchObject({
        [level]: { games: 1, wins: 0, losses: 1 },
        normal: { games: 0 },
      });

      client.send(JSON.stringify({ type: 'rematch' }));
      const { rematchGameId } = await nextOf(client, 'gameOver');
      const next = await sit({ ...room, gameId: rematchGameId!, stub: stubOf(rematchGameId!) });
      expect(next.state.seats[1]).toMatchObject({ level });
    },
  );

  it('counts a bot game from before the levels as Normal', async () => {
    const room = await botGame();
    await runInDurableObject(room.stub, async (_room, ctx) => {
      const stored = (await ctx.storage.get<Record<string, unknown>>('room'))!;
      delete stored.level;
      await ctx.storage.put('room', stored);
    });
    await env.DB.prepare('UPDATE open_games SET level = NULL').run();
    const client = await sit(room);

    expect(client.state.seats[1]).toMatchObject({ level: 'normal' });
    expect((await games(room.host)).open).toMatchObject([{ level: 'normal' }]);

    await resign(client);
    await vi.waitFor(async () => expect((await games(room.host)).finished).toHaveLength(1));
    await env.DB.prepare('UPDATE games SET level = NULL').run();
    expect((await games(room.host)).finished).toMatchObject([{ level: 'normal' }]);
    expect((await stats(room.host)).botLevels.normal).toMatchObject({ games: 1 });
  });

  it('remembers what the player took from the discard pile', async () => {
    const room = await botGame();
    const client = await sit(room);
    await runInDurableObject(room.stub, async (_room, ctx) => {
      const current = (await getGame(ctx.storage))!;
      const [number] = cardsOf('express', 'number');
      const state = {
        ...current.state,
        current: 0 as const,
        step: 'draw' as const,
        discardPile: [...current.state.discardPile, number!],
      };
      await putGame(ctx.storage, { ...current, state, botAt: undefined });
    });

    client.send(JSON.stringify({ type: 'draw', source: 'discard' }));
    await nextState(client);

    expect((await game(room)).picked).toEqual([cardsOf('express', 'number')[0]!.id]);
  });

  it.each([
    [{ mode: 'express', level: 'hard' }],
    [{ mode: 'express', opponent: 'bot', level: 'expert' }],
  ])('refuses %o', async (body) => {
    expect((await post(await signIn(), body)).status).toBe(400);
  });
});

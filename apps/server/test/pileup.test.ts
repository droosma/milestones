// Pile-up through the API (DESIGN.md section 5, "Pile-up").
import { SELF, runDurableObjectAlarm, runInDurableObject } from 'cloudflare:test';
import { env } from 'cloudflare:workers';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  type PileAction,
  type PileCard,
  type PileFace,
  type PileState,
  type PlayerIndex,
  choosePileAction,
  createPileDeck,
  newPileGame,
  pileViewFor,
} from '@milestones/engine';
import type { MyGames, PlayerStats, ServerMessage } from '@milestones/protocol';

import { bot, playBot } from '../src/bot.js';
import { BOT_DELAY_MS } from '../src/clock.js';
import { EXPOSED_BOT_DELAY_MS } from '../src/play.js';
import { replay } from '../src/replay.js';
import { type StoredGame, getGame, getRoom, listEvents, putGame } from '../src/storage.js';
import { ORIGIN, START, type SignedIn, connectAs, setClock, signIn } from './helpers.js';
import { saveRows, statsGame } from './statsGames.js';

let now = START;
const advance = (ms: number) => setClock((now += ms));

beforeEach(() => {
  setClock((now = START));
});

afterEach(() => vi.restoreAllMocks());

type Client = Awaited<ReturnType<typeof connectAs>>;
type Message<T extends ServerMessage['type']> = Extract<ServerMessage, { type: T }>;

const post = ({ cookie }: SignedIn, path: string, body: object) =>
  SELF.fetch(`${ORIGIN}${path}`, {
    method: 'POST',
    headers: { cookie, origin: ORIGIN },
    body: JSON.stringify(body),
  });

const stubOf = (gameId: string) => env.GAME_ROOM.get(env.GAME_ROOM.idFromString(gameId));

const stored = (gameId: string) =>
  runInDurableObject(stubOf(gameId), async (_room, { storage }) => {
    const game = await getGame(storage);
    return {
      room: (await getRoom(storage))!,
      game,
      state: game?.state as PileState,
      log: listEvents(storage).map((row) => row.entry),
    };
  });

/** The next message of that type; the ones before it are skipped. */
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

async function create(player: SignedIn, body: object) {
  const response = await post(player, '/api/games', { mode: 'pileup', ...body });
  expect(response.status).toBe(201);
  return (await response.json<{ gameId: string }>()).gameId;
}

type Table = { gameId: string; players: SignedIn[]; clients: Client[] };

/** A dealt game of the people `names` with `bots`, with their first states read. */
async function seated(names: string[], body: object = {}, bots = 0): Promise<Table> {
  const players = await Promise.all(names.map((name) => signIn(name)));
  const seats = names.length + bots;
  const gameId = await create(players[0]!, {
    ...body,
    ...(seats > 2 && { seats, bots: Array.from({ length: bots }, () => 'normal') }),
    ...(seats === 2 && bots === 1 && { opponent: 'bot' }),
  });
  const clients: Client[] = [];
  for (const player of players) {
    const client = await connectAs(gameId, player);
    client.join();
    clients[(await until(client, 'joined')).seat] = client;
  }
  // A bot can take a seat between two people, so the seats can have gaps.
  for (const client of Object.values(clients)) {
    await until(client, 'state');
  }
  return { gameId, players, clients };
}

/** Sends a move and waits until every connected seat saw its result. */
async function move(clients: Client[], seat: number, message: object) {
  send(clients[seat]!, message);
  return Promise.all(Object.values(clients).map((client) => until(client, 'state')));
}

/** Plays until the game ends: people choose as the bot would, bots by alarm.
 *  Checks every message to a seat against the hands of the others. */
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
      await move(clients, seat, choosePileAction(pileViewFor(state, seat))!);
    } else {
      advance(EXPOSED_BOT_DELAY_MS);
      expect(await runDurableObjectAlarm(stubOf(gameId))).toBe(true);
      await Promise.all(Object.values(clients).map((client) => until(client, 'state')));
    }
  }
  throw new Error('the game did not end');
}

/** A state names only cards of the own hand and the top of the pile, and no draw
 *  of another seat names a card. */
function checkFrames(frames: string[], seat: number, state: PileState) {
  for (const frame of frames) {
    const message = JSON.parse(frame) as ServerMessage;
    if (message.type === 'events') {
      for (const event of message.events) {
        if (event.type === 'drewCards' && event.player !== seat) {
          expect(event).not.toHaveProperty('cardIds');
        }
      }
    }
    if (message.type === 'state') {
      for (const event of [...(message.lastHandEnd ?? []), ...(message.lastMoves ?? [])]) {
        if (event.type === 'drewCards' && event.player !== seat) {
          expect(event).not.toHaveProperty('cardIds');
        }
      }
      const others = state.players.flatMap((player, other) =>
        other === seat ? [] : player.hand.map((card) => card.id),
      );
      const named = [...frame.matchAll(/"id":(\d+)/g)].map((match) => Number(match[1]));
      expect(named.filter((id) => others.includes(id))).toEqual([]);
    }
  }
}

async function expectReplay(gameId: string) {
  const { room, game, log } = await stored(gameId);
  expect(replay(room.mode, game!.seed, log)).toEqual({ ok: true, value: game!.state });
}

const num = (color: 'amber' | 'teal', value: number): PileFace => ({
  kind: 'number',
  color,
  value,
});
const plusTwo: PileFace = { kind: 'plusTwo', color: 'amber' };
const wildFour: PileFace = { kind: 'wildFour', color: null };

/** Gives the seats these cards, with an amber 5 on the pile and `current` on
 *  turn. */
async function arrange(gameId: string, hands: PileFace[][], current: PlayerIndex = 0) {
  await runInDurableObject(stubOf(gameId), async (_room, { storage }) => {
    const game = (await getGame(storage))!;
    const rest = createPileDeck();
    const take = (face: PileFace): PileCard => {
      const at = rest.findIndex((card) => JSON.stringify(card.face) === JSON.stringify(face));
      return rest.splice(at, 1)[0]!;
    };
    const state = game.state as PileState;
    const players = state.players.map((player, seat) => ({
      ...player,
      hand: hands[seat]!.map(take),
    }));
    const discardPile = [take(num('amber', 5))];
    await putGame(storage, {
      ...game,
      state: {
        ...state,
        players,
        discardPile,
        drawPile: rest,
        color: 'amber',
        direction: 1,
        current,
        step: 'play',
        drawnCardId: null,
        penalty: null,
        exposed: null,
      },
    });
  });
}

const idOf = async (gameId: string, seat: number, kind: PileFace['kind']) =>
  (await stored(gameId)).state.players[seat]!.hand.find((card) => card.face.kind === kind)!.id;

const filler = [num('teal', 1), num('teal', 2)];

describe('a whole game of Pile-up', () => {
  it('is played to the end by two people, and can be replayed', async () => {
    const table = await seated(['Ana', 'Bo'], { race: true });
    const state = await playOut(table);
    expect(state.endReason).toBe('completed');
    await expectReplay(table.gameId);
  }, 120_000);

  it('is played to the end against the bot', async () => {
    const table = await seated(['Ana'], {}, 1);
    const state = await playOut(table);
    expect(state.players[state.winner!]!.points).toBeGreaterThanOrEqual(500);
    const { handPenalties } = await until(Object.values(table.clients)[0]!, 'gameOver');
    expect(
      state.players.map((_, seat) => handPenalties.reduce((sum, h) => sum + h[seat]!, 0)),
    ).toEqual(state.players.map((player) => player.points));
    await expectReplay(table.gameId);
  }, 120_000);

  it('is played to the end by four, with bots and without passing on', async () => {
    const table = await seated(['Ana', 'Bo'], { passOn: false, race: true }, 2);
    const state = await playOut(table);
    expect(state.passOn).toBe(false);
    expect(state.players).toHaveLength(4);
    const { places } = await until(Object.values(table.clients)[0]!, 'gameOver');
    expect(places![state.winner!]).toBe(1);
    await expectReplay(table.gameId);
  }, 120_000);
});

describe('penalties', () => {
  it('pass on over three players and add up', async () => {
    const { gameId, clients } = await seated(['Ana', 'Bo', 'Cy'], { seats: 3 });
    await arrange(gameId, [
      [plusTwo, ...filler],
      [{ kind: 'plusTwo', color: 'teal' }, ...filler],
      [wildFour, ...filler],
    ]);
    await move(clients, 0, { type: 'play', cardId: await idOf(gameId, 0, 'plusTwo') });
    await move(clients, 1, { type: 'play', cardId: await idOf(gameId, 1, 'plusTwo') });
    const wild = await idOf(gameId, 2, 'wildFour');
    const [ana] = await move(clients, 2, { type: 'play', cardId: wild, color: 'teal' });
    expect(ana!.view).toMatchObject({ profileId: 'pileup', current: 1 });
    const { state } = await stored(gameId);
    expect(state.players[0]!.hand).toHaveLength(10);
    expect(state.current).toBe(1);
  });

  it('cannot be passed on in a game made without it, also in its rematch', async () => {
    const { gameId, players, clients } = await seated(['Ana', 'Bo'], { passOn: false });
    const late = await connectAs(gameId, players[0]!);
    late.join();
    expect((await until(late, 'joined')).passOn).toBe(false);
    clients[0] = late;
    await until(late, 'state');
    await arrange(gameId, [
      [plusTwo, ...filler],
      [{ kind: 'plusTwo', color: 'teal' }, ...filler],
    ]);
    await move(clients, 0, { type: 'play', cardId: await idOf(gameId, 0, 'plusTwo') });
    const taken = await stored(gameId);
    expect(taken.state.players[1]!.hand).toHaveLength(5);
    expect(taken.state.penalty).toBeNull();
    expect(taken.log[0]).toMatchObject({ type: 'deal', passOn: false });

    await move(clients, 0, { type: 'resign' });
    send(clients[0]!, { type: 'rematch' });
    send(clients[1]!, { type: 'rematch' });
    const rematchId = await vi.waitFor(async () => {
      const id = (await stored(gameId)).room.rematchGameId;
      expect(id).not.toBeNull();
      return id!;
    });
    expect((await stored(rematchId)).room).toMatchObject({ mode: 'pileup', passOn: false });
    const again = await connectAs(rematchId, players[0]!);
    again.join();
    expect((await until(again, 'joined')).passOn).toBe(false);
  });

  it('is still there after a reconnect', async () => {
    const { gameId, players, clients } = await seated(['Ana', 'Bo']);
    await arrange(gameId, [
      [plusTwo, ...filler],
      [{ kind: 'plusTwo', color: 'teal' }, ...filler],
    ]);
    await move(clients, 0, { type: 'play', cardId: await idOf(gameId, 0, 'plusTwo') });
    clients[1]!.close();
    await until(clients[0]!, 'state');
    const back = await connectAs(gameId, players[1]!);
    back.join();
    const state = await until(back, 'state');
    expect(state.view).toMatchObject({ penalty: { count: 2, kind: 'plusTwo' }, current: 1 });
    send(back, { type: 'take' });
    expect((await until(back, 'state')).view).toMatchObject({ penalty: null, current: 0 });
  });
});

describe('what a reconnect tells', () => {
  async function rejoin(gameId: string, player: SignedIn) {
    const client = await connectAs(gameId, player);
    client.join();
    return until(client, 'state');
  }

  it('has the draw of another player since the own turn, without the card ids', async () => {
    const { gameId, players, clients } = await seated(['Ana', 'Bo', 'Cy'], {
      seats: 3,
      pace: 'relaxed',
    });
    await arrange(gameId, [
      [num('amber', 1), ...filler],
      [num('amber', 2), num('teal', 3), num('teal', 4)],
      [plusTwo, num('teal', 6), num('teal', 7)],
    ]);
    await move(clients, 0, { type: 'play', cardId: await idOf(gameId, 0, 'number') });
    await move(clients, 1, { type: 'play', cardId: await idOf(gameId, 1, 'number') });
    const cardId = await idOf(gameId, 2, 'plusTwo');
    await move(clients, 2, { type: 'play', cardId });

    const { lastMoves } = await rejoin(gameId, players[1]!);

    expect(lastMoves).toEqual([
      { type: 'played', player: 2, cardId, face: plusTwo, color: 'amber' },
      { type: 'turnEnded', player: 2 },
      { type: 'drewCards', player: 0, count: 2, reason: 'penalty' },
      { type: 'turnEnded', player: 0 },
    ]);
  });

  it('has the moves of the other one of two since the own turn', async () => {
    const { gameId, players, clients } = await seated(['Ana', 'Bo'], { pace: 'relaxed' });
    await arrange(gameId, [
      [num('amber', 1), ...filler],
      [num('amber', 2), num('teal', 3), num('teal', 4)],
    ]);
    await move(clients, 0, { type: 'play', cardId: await idOf(gameId, 0, 'number') });
    const cardId = await idOf(gameId, 1, 'number');
    await move(clients, 1, { type: 'play', cardId });

    const { lastMoves } = await rejoin(gameId, players[0]!);

    expect(lastMoves).toEqual([
      { type: 'played', player: 1, cardId, face: num('amber', 2), color: 'amber' },
      { type: 'turnEnded', player: 1 },
    ]);
  });

  it('has the penalty that ended the last hand, without the card ids', async () => {
    const { gameId, players, clients } = await seated(['Ana', 'Bo']);
    await arrange(gameId, [[plusTwo], filler]);
    await move(clients, 0, { type: 'play', cardId: await idOf(gameId, 0, 'plusTwo') });

    const ana = await rejoin(gameId, players[0]!);
    const bo = await rejoin(gameId, players[1]!);

    expect(ana.lastHandEnd?.map((event) => event.type).slice(0, 5)).toEqual([
      'played',
      'drewCards',
      'wentOut',
      'handEnded',
      'handStarted',
    ]);
    const drew = { type: 'drewCards', player: 1, count: 2, reason: 'last-card' };
    expect(ana.lastHandEnd![1]).toEqual(drew);
    expect(bo.lastHandEnd![1]).toEqual({ ...drew, cardIds: expect.any(Array) });
  });
});

describe('the move of a bot that fails', () => {
  const failures: [string, () => PileAction | null][] = [
    [
      'throws',
      () => {
        throw new Error('broken');
      },
    ],
    ['has no move', () => null],
    ['chooses an illegal move', () => ({ type: 'play', cardId: -1 })],
  ];
  const situations: [string, (state: PileState) => Partial<PileState>, PileAction['type']][] = [
    ['takes a pending penalty', () => ({ penalty: { count: 2, kind: 'plusTwo' } }), 'take'],
    [
      'keeps the drawn card',
      (state) => ({ step: 'drawn', drawnCardId: state.players[1]!.hand[0]!.id }),
      'keep',
    ],
    ['draws', () => ({ step: 'play' }), 'draw'],
  ];

  describe.each(failures)('because it %s', (_, choose) => {
    it.each(situations)('%s', (_name, change, type) => {
      vi.spyOn(bot, 'choosePile').mockImplementation(choose);
      const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
      const dealt = newPileGame('seed', 0);
      const state: PileState = { ...dealt, current: 1, step: 'play', penalty: null };
      const game: StoredGame = {
        state: { ...state, ...change(state) },
        seed: 'seed',
        seedHash: 'a'.repeat(64),
        deadline: null,
        movedAt: START,
      };

      expect(playBot('pileup', game, 'normal').intent).toEqual({ type });
      expect(logged).toHaveBeenCalledOnce();
    });
  });
});

describe('the last card', () => {
  async function exposed() {
    const table = await seated(['Ana', 'Bo', 'Cy'], { seats: 3 });
    await arrange(table.gameId, [[num('amber', 1), num('teal', 1)], filler, filler]);
    const [card] = (await stored(table.gameId)).state.players[0]!.hand;
    await move(table.clients, 0, { type: 'play', cardId: card!.id });
    return table;
  }

  it('can be caught by a player who is not on turn, without a new turn time', async () => {
    const { gameId, clients } = await exposed();
    const before = (await stored(gameId)).game!.deadline;
    advance(5000);
    await move(clients, 2, { type: 'catch' });
    const { state, game, log } = await stored(gameId);
    expect(state.players[0]!.hand).toHaveLength(5);
    expect(state.current).toBe(1);
    expect(game!.deadline).toBe(before);
    expect(log.at(-1)).toMatchObject({ type: 'move', seat: 2, intent: { type: 'catch' } });
  });

  it('can be called out of turn, without a new turn time', async () => {
    const { gameId, clients } = await exposed();
    const before = (await stored(gameId)).game!.deadline;
    advance(90_000);
    await move(clients, 0, { type: 'call' });
    const { state, game } = await stored(gameId);
    expect(state.exposed).toBeNull();
    expect(game!.deadline).toBe(before);
    expect(await refusal(clients[2]!, { type: 'catch' })).toBe('nobody-to-catch');
  });

  it('gives people more time than the bot takes', async () => {
    const { gameId, clients } = await seated(['Ana'], {}, 1);
    await arrange(gameId, [[num('amber', 1), num('teal', 1)], filler]);
    const [card] = (await stored(gameId)).state.players[0]!.hand;
    await move(clients, 0, { type: 'play', cardId: card!.id });
    expect((await stored(gameId)).game!.botAt).toBe(now + EXPOSED_BOT_DELAY_MS);
    expect(EXPOSED_BOT_DELAY_MS).toBeGreaterThan(BOT_DELAY_MS);
  });
});

describe('a running game of Pile-up', () => {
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

  it('goes on when somebody leaves a group', async () => {
    const { gameId, clients } = await seated(['Ana', 'Bo', 'Cy'], { seats: 3 });
    const { state } = await stored(gameId);
    await move(clients, state.current, { type: 'resign' });
    const after = (await stored(gameId)).state;
    expect(after.status).toBe('playing');
    expect(after.active).toHaveLength(2);
    expect(after.current).not.toBe(state.current);
    await expectReplay(gameId);
  });

  it('keeps passing on off in the rematch of a group', async () => {
    const { gameId, clients } = await seated(['Ana', 'Bo', 'Cy'], { seats: 3, passOn: false });
    const { current } = (await stored(gameId)).state;
    const second = (current + 1) % 3;
    const last = (current + 2) % 3;
    await move(clients, current, { type: 'resign' });
    await move(clients, second, { type: 'resign' });

    send(clients[last]!, { type: 'rematch' });

    const rematchId = await vi.waitFor(async () => {
      const id = (await stored(gameId)).room.rematchGameId;
      expect(id).not.toBeNull();
      return id!;
    });
    expect((await stored(rematchId)).room).toMatchObject({ mode: 'pileup', passOn: false });
  });

  it('gives a relaxed game turns of days', async () => {
    const { gameId, clients } = await seated(['Ana', 'Bo'], { pace: 'relaxed' });
    const { state } = await stored(gameId);
    await move(clients, state.current, choosePileAction(pileViewFor(state, state.current))!);
    const { game } = await stored(gameId);
    expect(game!.deadline! - now).toBe(3 * 24 * 60 * 60 * 1000);
  });

  it('refuses the moves of the milestone modes', async () => {
    const { gameId, clients } = await seated(['Ana', 'Bo']);
    const { current } = (await stored(gameId)).state;
    for (const message of [
      { type: 'draw', source: 'pile' },
      { type: 'discard', cardId: 0 },
      { type: 'layDown', groups: [] },
    ]) {
      expect(await refusal(clients[current]!, message)).toBe('wrong-step');
    }
  });
});

describe('making a game', () => {
  it('takes passOn for Pile-up only', async () => {
    const ana = await signIn('Ana');
    const response = await post(ana, '/api/games', { mode: 'express', passOn: false });
    expect(response.status).toBe(400);
  });

  it('refuses the moves of Pile-up in a milestone game', async () => {
    const ana = await signIn('Ana');
    const response = await post(ana, '/api/games', { mode: 'express', opponent: 'bot' });
    const { gameId } = await response.json<{ gameId: string }>();
    const client = await connectAs(gameId, ana);
    client.join();
    await until(client, 'state');
    for (const type of ['keep', 'take', 'call', 'catch', 'draw']) {
      expect(await refusal(client, { type })).toBe('wrong-step');
    }
  });

  it('names the option in the waiting room of a group', async () => {
    const ana = await signIn('Ana');
    const gameId = await create(ana, { seats: 3, passOn: false });
    const client = await connectAs(gameId, ana);
    client.join();
    expect(await until(client, 'room')).toMatchObject({ mode: 'pileup', passOn: false });
  });
});

/** A won Express game of two hands with milestones, penalty points and hits. */
const melded = ({ id }: SignedIn) =>
  statsGame(
    id,
    {
      mode: 'express',
      won: true,
      startedFirst: true,
      endReason: 'completed',
      bot: false,
      relaxed: false,
      summary: {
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
      },
    },
    START - 1000,
  );

describe('a finished game of Pile-up', () => {
  const read = async <T>({ cookie }: SignedIn, path: string) =>
    (await SELF.fetch(`${ORIGIN}${path}`, { headers: { cookie } })).json<T>();

  it('is listed and counted, and leaves the milestone averages as they were', async () => {
    const table = await seated(['Ana', 'Bo']);
    const [ana] = table.players as [SignedIn];
    await saveRows([melded(ana)]);
    const before = await read<PlayerStats>(ana, '/api/me/stats');

    send(table.clients[1]!, { type: 'resign' });
    await vi.waitFor(async () =>
      expect((await stored(table.gameId)).room.ending?.saved).toBe(true),
    );

    const after = await read<PlayerStats>(ana, '/api/me/stats');
    const { finished } = await read<MyGames>(ana, '/api/me/games');
    expect(finished.map((game) => game.mode)).toContain('pileup');
    expect(before).toMatchObject({ milestonesPerHand: 0.5, penaltyPerHand: 15, hitsPerGame: 4 });
    expect(after.total.games).toBe(before.total.games + 1);
    expect(after.modes.pileup).toEqual({ games: 1, wins: 1, losses: 0 });
    expect(after.modes.express).toEqual(before.modes.express);
    for (const field of ['milestonesPerHand', 'penaltyPerHand', 'hitsPerGame'] as const) {
      expect(after[field]).toEqual(before[field]);
    }
  });
});

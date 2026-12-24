import { runDurableObjectAlarm, runInDurableObject } from 'cloudflare:test';
import { env } from 'cloudflare:workers';
import { afterEach, describe, expect, it, vi } from 'vitest';

import type { PlayerIndex } from '@milestones/engine';

import { IDLE_GAME_MS, JOIN_TIMEOUT_MS } from '../src/clock.js';
import { listOpenGames } from '../src/openGames.js';
import { listEvents } from '../src/storage.js';
import { summarize as summarizeSeats } from '../src/summary.js';
import {
  type SignedIn,
  START,
  TURN_MS,
  connectAs,
  createRoom,
  nextOf,
  readLog,
  readStorage,
  rejoin,
  runningRoom as running,
  setClock,
  signIn,
} from './helpers.js';
import type { SeatSummary } from '@milestones/protocol';

const summarize = (log: Parameters<typeof summarizeSeats>[0]) =>
  summarizeSeats(log, 2) as [SeatSummary, SeatSummary];

afterEach(() => {
  vi.restoreAllMocks();
});

/** The first socket that joined as `seat`, as the room sees it. */
const socketOf = (state: DurableObjectState, seat: PlayerIndex) =>
  state
    .getWebSockets()
    .find((ws) => (ws.deserializeAttachment() as { seat: PlayerIndex } | null)?.seat === seat)!;

describe('a dropped connection', () => {
  it('logs the drops and the rejoin, and two drops end nothing', async () => {
    const { gameId, stub, onTurn, waiting } = await running();
    setClock(START + 1_000);
    onTurn.client.close();
    await nextOf(waiting.client, 'state');
    setClock(START + 2_000);
    const again = await rejoin(gameId, onTurn.player);
    await nextOf(waiting.client, 'state');
    setClock(START + 3_000);
    again.close();
    await nextOf(waiting.client, 'state');

    const rows = await runInDurableObject(stub, (_room, state) => listEvents(state.storage));
    const seat = onTurn.seat;
    // Not `seat`: a Block as the first discard gives the other player the turn.
    const starter = (await readStorage(stub)).game!.state.handStarter;
    expect(rows).toEqual([
      { at: START, entry: { type: 'deal', starter } },
      { at: START + 1_000, entry: { type: 'drop', seat } },
      { at: START + 2_000, entry: { type: 'rejoin', seat } },
      { at: START + 3_000, entry: { type: 'drop', seat } },
    ]);
    expect(summarize(rows)[seat as 0 | 1]).toMatchObject({ drops: 2, reconnects: 1 });
    expect((await readStorage(stub)).game!.state.status).toBe('playing');
  });

  it.each(['onTurn', 'waiting'] as const)(
    'shows the drop of the %s player and leaves the time as it is',
    async (who) => {
      const room = await running();
      const { stub } = room;
      const stayed = room[who === 'onTurn' ? 'waiting' : 'onTurn'];

      setClock(START + 8_000);
      room[who].client.close();

      const state = await nextOf(stayed.client, 'state');
      expect(state.deadline).toBe(START + TURN_MS);
      expect(state.seats[room[who].seat]!.connected).toBe(false);
      expect((await readStorage(stub)).alarm).toBe(START + IDLE_GAME_MS);
    },
  );

  it('lets a player come back after 10 minutes and play on', async () => {
    const { gameId, stub, onTurn, waiting } = await running();
    onTurn.client.close();
    await nextOf(waiting.client, 'state');

    setClock(START + 10 * 60_000);
    expect(await runDurableObjectAlarm(stub)).toBe(true);
    const again = await rejoin(gameId, onTurn.player);
    expect((await nextOf(waiting.client, 'state')).seats[onTurn.seat]!.connected).toBe(true);
    again.send(JSON.stringify({ type: 'draw', source: 'pile' }));
    await nextOf(again, 'events');

    expect((await nextOf(again, 'state')).view).toMatchObject({ status: 'playing', step: 'play' });
  });

  it('counts a close that follows an error of the same socket once', async () => {
    const { stub, onTurn } = await running();

    await runInDurableObject(stub, async (room, state) => {
      const socket = socketOf(state, onTurn.seat);
      await room.webSocketError!(socket);
      await room.webSocketClose!(socket);
    });

    expect((await readStorage(stub)).game!.state.status).toBe('playing');
  });

  it('only marks the seat before the deal', async () => {
    const { gameId, host, stub } = await createRoom();
    const creator = await connectAs(gameId, host);
    creator.join();
    await nextOf(creator, 'joined');
    const before = await readStorage(stub);

    creator.close();

    await vi.waitFor(async () => {
      expect((await readStorage(stub)).room.seats[0]).toMatchObject({ connected: false });
    });
    const after = await readStorage(stub);
    expect(after.game).toBeUndefined();
    expect(after.alarm).toBe(before.alarm);
    expect(await readLog(stub)).toEqual([]);
  });
});

describe('before the deal', () => {
  /** A room at `START` whose creator joined and left again. */
  async function creatorLeft() {
    setClock(START);
    const room = await createRoom();
    const creator = await connectAs(room.gameId, room.host);
    creator.join();
    await nextOf(creator, 'joined');
    creator.close();
    await vi.waitFor(async () => {
      expect((await readStorage(room.stub)).room.seats[0]!.connected).toBe(false);
    });
    return room;
  }

  async function join(gameId: string, player: SignedIn) {
    const client = await connectAs(gameId, player);
    client.join();
    return { ...client, joined: await nextOf(client, 'joined') };
  }

  it('deals only once the creator is back', async () => {
    const { gameId, host, stub } = await creatorLeft();

    const guest = await join(gameId, await signIn('Bo'));

    expect(guest.joined).toMatchObject({ seat: 1, opponentName: 'Ana' });
    expect((await readStorage(stub)).game).toBeUndefined();

    setClock(START + 5 * 60_000);
    const creator = await join(gameId, host);

    expect(creator.joined).toMatchObject({ seat: 0, opponentName: 'Bo' });
    const state = await nextOf(creator, 'state');
    await nextOf(guest, 'state');
    expect(state.seats).toMatchObject([{ connected: true }, { connected: true }]);
    expect(state.deadline).toBe(START + 5 * 60_000 + TURN_MS);
    expect(await readLog(stub)).toMatchObject([{ type: 'deal' }]);

    creator.close();
    expect((await nextOf(guest, 'state')).seats[0]).toMatchObject({ connected: false });
  });

  it('lets the friend leave and return while the creator is away', async () => {
    const { gameId, host, stub } = await creatorLeft();
    const bo = await signIn('Bo');
    const guest = await join(gameId, bo);
    guest.close();
    await vi.waitFor(async () => {
      expect((await readStorage(stub)).room.seats[1]!.connected).toBe(false);
    });

    const creator = await join(gameId, host);

    expect((await readStorage(stub)).game).toBeUndefined();
    const again = await join(gameId, bo);
    for (const client of [creator, again]) {
      const state = await nextOf(client, 'state');
      expect(state.seats.map((seat) => seat.connected)).toEqual([true, true]);
    }
  });

  it('gives the creator 10 more minutes when the friend joins late', async () => {
    const { gameId, stub } = await creatorLeft();
    const late = START + 9 * 60_000;
    setClock(late);

    const guest = await join(gameId, await signIn('Bo'));

    await vi.waitFor(async () => {
      expect((await readStorage(stub)).alarm).toBe(late + JOIN_TIMEOUT_MS);
    });
    // An alarm of the first 10 minutes keeps the room.
    setClock(START + JOIN_TIMEOUT_MS);
    expect(await runDurableObjectAlarm(stub)).toBe(true);
    expect((await readStorage(stub)).alarm).toBe(late + JOIN_TIMEOUT_MS);

    setClock(late + JOIN_TIMEOUT_MS);
    expect(await runDurableObjectAlarm(stub)).toBe(true);
    expect(await guest.next()).toMatchObject({ type: 'error', code: 'expired' });
  });

  it('expires with two players and frees the place of both', async () => {
    const { gameId, host, stub } = await creatorLeft();
    const bo = await signIn('Bo');
    await join(gameId, bo);
    const openOf = async ({ id }: SignedIn) =>
      (await listOpenGames(env.DB, id, Date.now())).map((row) => row.gameId);
    expect([await openOf(host), await openOf(bo)]).toEqual([[gameId], [gameId]]);

    setClock(START + JOIN_TIMEOUT_MS);
    expect(await runDurableObjectAlarm(stub)).toBe(true);

    expect([await openOf(host), await openOf(bo)]).toEqual([[], []]);
    await runInDurableObject(stub, async (_room, state) => {
      expect((await state.storage.list()).size).toBe(0);
    });
  });
});

import { runDurableObjectAlarm, runInDurableObject } from 'cloudflare:test';
import { env } from 'cloudflare:workers';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { type PlayerIndex, faceOf } from '@milestones/engine';

import { JOIN_TIMEOUT_MS, KEEP_FINISHED_MS } from '../src/clock.js';
import { listOpenGames } from '../src/openGames.js';
import { listEvents } from '../src/storage.js';
import { summarize } from '../src/summary.js';
import {
  type SignedIn,
  START,
  TURN_MS,
  connectAs,
  createRoom,
  type dealtRoom,
  nextOf,
  readLog,
  readStorage,
  rejoin,
  runningRoom as running,
  setClock,
  signIn,
} from './helpers.js';

type Room = Awaited<ReturnType<typeof dealtRoom>>;
type Client = Room['creator'];

/** The length of the reconnect window. */
const GRACE_MS = 60_000;

afterEach(() => {
  vi.restoreAllMocks();
});

/** The first socket that joined as `seat`, as the room sees it. */
const socketOf = (state: DurableObjectState, seat: PlayerIndex) =>
  state
    .getWebSockets()
    .find((ws) => (ws.deserializeAttachment() as { seat: PlayerIndex } | null)?.seat === seat)!;

/** Reads the end of a game that `winner` won because the opponent left. */
async function expectAbandon(client: Client, winner: PlayerIndex) {
  await nextOf(client, 'events');
  expect(await nextOf(client, 'state')).toMatchObject({
    view: { status: 'finished', winner, endReason: 'abandon' },
    deadline: null,
    paused: false,
  });
  expect(await nextOf(client, 'gameOver')).toMatchObject({ winner, endReason: 'abandon' });
}

describe('a dropped connection', () => {
  it('logs both drops, the rejoin and the abandon with the seat and the time', async () => {
    const { gameId, stub, onTurn, waiting } = await running();
    setClock(START + 1_000);
    onTurn.client.close();
    await nextOf(waiting.client, 'state');
    setClock(START + 2_000);
    const again = await rejoin(gameId, onTurn.player);
    await nextOf(waiting.client, 'state');
    setClock(START + 3_000);
    again.close();
    await expectAbandon(waiting.client, waiting.seat);

    const rows = await runInDurableObject(stub, (_room, state) => listEvents(state.storage));
    const seat = onTurn.seat;
    // Not `seat`: a Block as the first discard gives the other player the turn.
    const starter = (await readStorage(stub)).game!.state.handStarter;
    expect(rows).toEqual([
      { at: START, entry: { type: 'deal', starter } },
      { at: START + 1_000, entry: { type: 'drop', seat } },
      { at: START + 2_000, entry: { type: 'rejoin', seat } },
      { at: START + 3_000, entry: { type: 'drop', seat } },
      {
        at: START + 3_000,
        entry: { type: 'abandon', seat, events: [{ type: 'gameEnded', winner: waiting.seat }] },
      },
    ]);
    expect(summarize(rows)[seat]).toMatchObject({ drops: 2, reconnects: 1 });
  });

  it('pauses the turn of the player on turn and opens the window', async () => {
    const { stub, onTurn, waiting } = await running();

    setClock(START + 8_000);
    onTurn.client.close();

    const state = await nextOf(waiting.client, 'state');
    expect(state).toMatchObject({
      paused: true,
      deadline: null,
      pausedRemaining: TURN_MS - 8_000,
    });
    expect(state.seats[onTurn.seat]).toMatchObject({
      connected: false,
      graceUsed: true,
      graceEndsAt: START + 8_000 + GRACE_MS,
    });
    const stored = await readStorage(stub);
    expect(stored.game).toMatchObject({
      deadline: null,
      pausedRemaining: TURN_MS - 8_000,
      graceDeadline: START + 8_000 + GRACE_MS,
    });
    expect(stored.alarm).toBe(START + 8_000 + GRACE_MS);
  });

  it('tells a player who reloads when the window of the other ends', async () => {
    const { gameId, onTurn, waiting } = await running();
    waiting.client.close();
    await nextOf(onTurn.client, 'state');

    setClock(START + 30_000);
    onTurn.client.close();
    const again = await rejoin(gameId, onTurn.player);

    expect(again.state.seats[waiting.seat]).toMatchObject({ graceEndsAt: START + GRACE_MS });
  });

  it('abandons the game when the window runs out', async () => {
    const { stub, onTurn, waiting } = await running();
    onTurn.client.close();
    await nextOf(waiting.client, 'state');

    setClock(START + GRACE_MS - 1);
    expect(await runDurableObjectAlarm(stub)).toBe(true);
    expect((await readStorage(stub)).game!.state.status).toBe('playing');

    setClock(START + GRACE_MS);
    expect(await runDurableObjectAlarm(stub)).toBe(true);

    await expectAbandon(waiting.client, waiting.seat);
    expect((await readLog(stub)).at(-1)).toMatchObject({ type: 'abandon', seat: onTurn.seat });
    const stored = await readStorage(stub);
    expect(stored.game).toMatchObject({ pausedRemaining: null, graceDeadline: null });
    expect(stored.alarm).toBe(START + GRACE_MS + KEEP_FINISHED_MS);
  });

  it.each([
    ['the player who left', 'onTurn'],
    ['the player who stayed', 'waiting'],
  ] as const)('abandons on a late join by %s before the alarm fires', async (_case, joiner) => {
    const room = await running();
    const { gameId, stub, onTurn, waiting } = room;
    onTurn.client.close();
    await nextOf(waiting.client, 'state');

    setClock(START + GRACE_MS);
    const again = await rejoin(gameId, room[joiner].player);

    expect(again.state.view).toMatchObject({ winner: waiting.seat, endReason: 'abandon' });
    expect(await nextOf(again, 'gameOver')).toMatchObject({ endReason: 'abandon' });
    const stored = await readStorage(stub);
    expect(stored.game).toMatchObject({ deadline: null, graceDeadline: null });
    // The save runs after the answer, and then the deletion is next.
    await vi.waitFor(async () =>
      expect((await readStorage(stub)).alarm).toBe(START + GRACE_MS + KEEP_FINISHED_MS),
    );
  });

  it('ends the game at once when the same seat drops again', async () => {
    const { gameId, onTurn, waiting } = await running();
    onTurn.client.close();
    await nextOf(waiting.client, 'state');
    const again = await rejoin(gameId, onTurn.player);
    await nextOf(waiting.client, 'state');

    again.close();

    await expectAbandon(waiting.client, waiting.seat);
  });

  it('keeps the turn timer running when the player not on turn drops', async () => {
    const { stub, onTurn, waiting } = await running();

    waiting.client.close();

    const state = await nextOf(onTurn.client, 'state');
    expect(state).toMatchObject({ paused: false, deadline: START + TURN_MS });
    expect(state.seats[waiting.seat].connected).toBe(false);
    expect((await readStorage(stub)).alarm).toBe(START + TURN_MS);
  });

  it('pauses the turn that passes to a disconnected player', async () => {
    const { stub, onTurn, waiting } = await running();
    waiting.client.close();
    await nextOf(onTurn.client, 'state');

    onTurn.client.send(JSON.stringify({ type: 'draw', source: 'pile' }));
    await nextOf(onTurn.client, 'events');
    await nextOf(onTurn.client, 'state');
    const { hand } = (await readStorage(stub)).game!.state.players[onTurn.seat];
    const card = hand.find((candidate) => faceOf(candidate, 'color').kind !== 'block')!;
    onTurn.client.send(JSON.stringify({ type: 'discard', cardId: card.id }));
    await nextOf(onTurn.client, 'events');

    expect(await nextOf(onTurn.client, 'state')).toMatchObject({ paused: true, deadline: null });
    const stored = await readStorage(stub);
    expect(stored.game!.pausedRemaining).toBe(TURN_MS);
    expect(stored.alarm).toBe(START + GRACE_MS);
  });

  it('abandons the seat that dropped first when both are gone', async () => {
    const { stub, onTurn, waiting } = await running();
    waiting.client.close();
    await nextOf(onTurn.client, 'state');
    setClock(START + 5_000);
    onTurn.client.close();
    await vi.waitFor(async () => {
      expect((await readStorage(stub)).room.seats[onTurn.seat].connected).toBe(false);
    });
    expect((await readStorage(stub)).alarm).toBe(START + GRACE_MS);

    setClock(START + GRACE_MS);
    expect(await runDurableObjectAlarm(stub)).toBe(true);

    expect((await readStorage(stub)).game!.state).toMatchObject({
      winner: onTurn.seat,
      endReason: 'abandon',
    });
  });

  it('does not abandon a player who is back when the window runs out', async () => {
    const { gameId, stub, onTurn, waiting } = await running();
    onTurn.client.close();
    await nextOf(waiting.client, 'state');
    await rejoin(gameId, onTurn.player);

    const back = await readStorage(stub);
    expect(back.game).toMatchObject({
      deadline: START + TURN_MS,
      pausedRemaining: null,
      graceDeadline: null,
    });
    expect(back.alarm).toBe(START + TURN_MS);

    // The turn timer runs again, so the late alarm plays the timeout move.
    setClock(START + GRACE_MS);
    expect(await runDurableObjectAlarm(stub)).toBe(true);
    expect((await readStorage(stub)).game!.state.status).toBe('playing');
  });

  it('gives the player on turn the time that was left after a rejoin', async () => {
    const { gameId, stub, onTurn, waiting } = await running();
    setClock(START + 8_000);
    onTurn.client.close();
    await nextOf(waiting.client, 'state');

    setClock(START + 30_000);
    const again = await rejoin(gameId, onTurn.player);

    const resumed = { paused: false, deadline: START + 30_000 + 12_000 };
    expect(again.state).toMatchObject(resumed);
    const seen = await nextOf(waiting.client, 'state');
    expect(seen).toMatchObject(resumed);
    expect(seen.seats[onTurn.seat]).toMatchObject({
      connected: true,
      graceUsed: true,
      graceEndsAt: null,
    });
    const stored = await readStorage(stub);
    expect(stored.room.seats[onTurn.seat].graceDeadline).toBeUndefined();
    expect(stored.game).toMatchObject({ pausedRemaining: null, graceDeadline: null });
    expect(stored.alarm).toBe(resumed.deadline);
  });

  it('keeps the deadline when the player not on turn drops and rejoins', async () => {
    const { gameId, stub, onTurn, waiting } = await running();
    waiting.client.close();
    await nextOf(onTurn.client, 'state');

    setClock(START + 5_000);
    const again = await rejoin(gameId, waiting.player);

    expect(again.state).toMatchObject({ paused: false, deadline: START + TURN_MS });
    expect(await nextOf(onTurn.client, 'state')).toMatchObject({ deadline: START + TURN_MS });
    const stored = await readStorage(stub);
    expect(stored.game!.graceDeadline).toBeNull();
    expect(stored.alarm).toBe(START + TURN_MS);
  });

  it('keeps the window of the other seat when one of two returns', async () => {
    const { gameId, stub, onTurn, waiting } = await running();
    waiting.client.close();
    await nextOf(onTurn.client, 'state');
    setClock(START + 5_000);
    onTurn.client.close();
    await vi.waitFor(async () => {
      expect((await readStorage(stub)).room.seats[onTurn.seat].connected).toBe(false);
    });

    await rejoin(gameId, waiting.player);

    const stored = await readStorage(stub);
    expect(stored.game).toMatchObject({
      deadline: null,
      pausedRemaining: TURN_MS - 5_000,
      graceDeadline: START + 5_000 + GRACE_MS,
    });
    expect(stored.alarm).toBe(START + 5_000 + GRACE_MS);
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
      expect((await readStorage(stub)).room.seats[0]).toMatchObject({
        connected: false,
        graceUsed: false,
      });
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
      expect((await readStorage(room.stub)).room.seats[0].connected).toBe(false);
    });
    return room;
  }

  async function join(gameId: string, player: SignedIn) {
    const client = await connectAs(gameId, player);
    client.join();
    return { ...client, joined: await nextOf(client, 'joined') };
  }

  it('deals only once the creator is back, with the reconnect unused', async () => {
    const { gameId, host, stub } = await creatorLeft();

    const guest = await join(gameId, await signIn('Bo'));

    expect(guest.joined).toMatchObject({ seat: 1, opponentName: 'Ana' });
    expect((await readStorage(stub)).game).toBeUndefined();

    setClock(START + 5 * 60_000);
    const creator = await join(gameId, host);

    expect(creator.joined).toMatchObject({ seat: 0, opponentName: 'Bo' });
    const state = await nextOf(creator, 'state');
    await nextOf(guest, 'state');
    expect(state.seats).toMatchObject([
      { connected: true, graceUsed: false, graceEndsAt: null },
      { connected: true, graceUsed: false, graceEndsAt: null },
    ]);
    expect(state.deadline).toBe(START + 5 * 60_000 + TURN_MS);
    expect(await readLog(stub)).toMatchObject([{ type: 'deal' }]);

    creator.close();
    expect((await nextOf(guest, 'state')).seats[0]).toMatchObject({
      graceUsed: true,
      graceEndsAt: START + 5 * 60_000 + GRACE_MS,
    });
  });

  it('lets the friend leave and return while the creator is away', async () => {
    const { gameId, host, stub } = await creatorLeft();
    const bo = await signIn('Bo');
    const guest = await join(gameId, bo);
    guest.close();
    await vi.waitFor(async () => {
      expect((await readStorage(stub)).room.seats[1].connected).toBe(false);
    });

    const creator = await join(gameId, host);

    expect((await readStorage(stub)).game).toBeUndefined();
    const again = await join(gameId, bo);
    for (const client of [creator, again]) {
      const state = await nextOf(client, 'state');
      expect(state.seats.map((seat) => seat.graceUsed)).toEqual([false, false]);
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

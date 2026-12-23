import { evictDurableObject, runDurableObjectAlarm } from 'cloudflare:test';
import { env } from 'cloudflare:workers';
import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  START,
  TURN_MS,
  connectAs,
  createRoom,
  nextOf,
  readLog,
  readStorage,
  rejoin,
  runningRoom,
  setClock,
  signIn,
} from './helpers.js';

/** The length of the reconnect window. */
const GRACE_MS = 60_000;
/** The least time a turn has left after a deploy paused it. */
const MIN_TURN_MS = 5000;

const version = env.CF_VERSION.id;

afterEach(() => {
  env.CF_VERSION.id = version;
  vi.restoreAllMocks();
});

type Room = Awaited<ReturnType<typeof runningRoom>>;

/** Replaces the server: the room restarts and its sockets close. */
async function deploy({ stub }: Room, id = 'next-version') {
  env.CF_VERSION.id = id;
  await evictDurableObject(stub, { webSockets: 'close' });
}

describe('a deploy in a running game', () => {
  it('costs no reconnect and keeps the time that was left', async () => {
    const room = await runningRoom();
    const { gameId, stub, onTurn, waiting } = room;
    setClock(START + 8_000);
    await deploy(room);

    const first = await rejoin(gameId, waiting.player);
    expect(first.state).toMatchObject({ paused: true, pausedRemaining: TURN_MS - 8_000 });
    expect(first.state.seats[onTurn.seat]).toMatchObject({
      connected: false,
      graceUsed: false,
      graceEndsAt: START + 8_000 + GRACE_MS,
    });
    setClock(START + 20_000);
    const second = await rejoin(gameId, onTurn.player);

    expect(second.state).toMatchObject({ paused: false, deadline: START + 20_000 + 12_000 });
    expect(second.state.seats.map((seat) => seat.graceUsed)).toEqual([false, false]);
    const log = await readLog(stub);
    expect(log.map((entry) => entry.type)).toEqual(['deal', 'rejoin', 'rejoin']);
    expect(log.slice(1)).toMatchObject([{ afterDeploy: true }, { afterDeploy: true }]);
  });

  it('leaves the one window for a later real drop, and a second one abandons', async () => {
    const room = await runningRoom();
    const { gameId, stub, onTurn, waiting } = room;
    await deploy(room);
    const stayed = await rejoin(gameId, waiting.player);
    const back = await rejoin(gameId, onTurn.player);
    await nextOf(stayed, 'state');

    back.close();
    const paused = await nextOf(stayed, 'state');
    expect(paused.seats[onTurn.seat]).toMatchObject({
      graceUsed: true,
      graceEndsAt: START + GRACE_MS,
    });
    const again = await rejoin(gameId, onTurn.player);
    await nextOf(stayed, 'state');
    again.close();

    await nextOf(stayed, 'events');
    expect(await nextOf(stayed, 'state')).toMatchObject({
      view: { winner: waiting.seat, endReason: 'abandon' },
    });
    expect((await readLog(stub)).filter((entry) => entry.type === 'drop')).toHaveLength(2);
  });

  it('opens a window again for a seat that already used its own', async () => {
    const room = await runningRoom();
    const { gameId, stub, onTurn, waiting } = room;
    onTurn.client.close();
    await nextOf(waiting.client, 'state');
    await rejoin(gameId, onTurn.player);
    await deploy(room);

    await rejoin(gameId, waiting.player);

    const stored = await readStorage(stub);
    expect(stored.game!.state.status).toBe('playing');
    expect(stored.room.seats[onTurn.seat]).toMatchObject({
      connected: false,
      graceUsed: true,
      graceDeadline: START + GRACE_MS,
    });
  });

  it('abandons the player who does not come back in the window', async () => {
    const room = await runningRoom();
    const { gameId, stub, onTurn, waiting } = room;
    await deploy(room);
    await rejoin(gameId, waiting.player);

    setClock(START + GRACE_MS);
    expect(await runDurableObjectAlarm(stub)).toBe(true);

    expect((await readStorage(stub)).game!.state).toMatchObject({
      winner: waiting.seat,
      endReason: 'abandon',
    });
    expect((await readLog(stub)).at(-1)).toMatchObject({ type: 'abandon', seat: onTurn.seat });
  });

  it('pauses the turn instead of timing it out when the alarm comes first', async () => {
    const room = await runningRoom();
    const { stub } = room;
    await deploy(room);

    setClock(START + TURN_MS);
    expect(await runDurableObjectAlarm(stub)).toBe(true);

    const stored = await readStorage(stub);
    expect(stored.game).toMatchObject({
      deadline: null,
      pausedRemaining: MIN_TURN_MS,
      graceDeadline: START + TURN_MS + GRACE_MS,
    });
    expect(stored.room.seats.map((seat) => seat.graceUsed)).toEqual([false, false]);
    expect(await readLog(stub)).toMatchObject([{ type: 'deal' }]);
    await rejoin(room.gameId, room.waiting.player);
    const back = await rejoin(room.gameId, room.onTurn.player);
    expect(back.state).toMatchObject({ paused: false, deadline: START + TURN_MS + MIN_TURN_MS });
  });

  it('treats an eviction without a new version as before', async () => {
    const room = await runningRoom();
    const { gameId, stub, onTurn, waiting } = room;
    await deploy(room, version);

    const again = await rejoin(gameId, waiting.player);

    expect(again.state).toMatchObject({ paused: false, deadline: START + TURN_MS });
    expect((await readStorage(stub)).room.seats[onTurn.seat].graceDeadline).toBeUndefined();
  });
});

describe('a creator who left before the deal', () => {
  /** A room whose creator closed the socket while `leftOn` was deployed, with
   *  the game then dealt by a later version. */
  async function dealtWithoutCreator(leftOn: string) {
    setClock(START);
    const { gameId, host, stub } = await createRoom();
    const creator = await connectAs(gameId, host);
    creator.join();
    await nextOf(creator, 'joined');
    env.CF_VERSION.id = leftOn;
    creator.close();
    await vi.waitFor(async () => {
      expect((await readStorage(stub)).room.seats[0].connected).toBe(false);
    });
    env.CF_VERSION.id = 'next-version';
    const guest = await connectAs(gameId, await signIn('Bo'));
    guest.join();
    await nextOf(guest, 'joined');
    return { gameId, host, stub, state: await nextOf(guest, 'state') };
  }

  it('uses the one reconnect when the drop came before the deploy', async () => {
    const { gameId, host, stub, state } = await dealtWithoutCreator(version);

    expect(state.seats[0]).toMatchObject({ connected: false, graceUsed: true });
    await rejoin(gameId, host);
    const [, back] = await readLog(stub);
    expect(back).toMatchObject({ type: 'rejoin', seat: 0 });
    expect(back).not.toHaveProperty('afterDeploy');
  });

  it('keeps the one reconnect when the deploy took the socket', async () => {
    const { state } = await dealtWithoutCreator('next-version');

    expect(state.seats[0]).toMatchObject({ connected: false, graceUsed: false });
  });
});

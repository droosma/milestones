import { SELF, evictDurableObject, runDurableObjectAlarm } from 'cloudflare:test';
import { env } from 'cloudflare:workers';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { MyGames } from '@milestones/protocol';

import {
  ORIGIN,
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
  it('gives the player on turn 60 new seconds', async () => {
    const room = await runningRoom();
    const { gameId, stub, onTurn, waiting } = room;
    await deploy(room);

    setClock(START + 90_000);
    const first = await rejoin(gameId, waiting.player);
    expect(first.state.deadline).toBe(START + 90_000 + TURN_MS);
    expect(first.state.seats[onTurn.seat]!.connected).toBe(false);
    first.send(JSON.stringify({ type: 'claimTimeout' }));
    expect(await nextOf(first, 'error')).toMatchObject({ code: 'claim-too-early' });
    setClock(START + 100_000);
    const second = await rejoin(gameId, onTurn.player);

    expect(second.state.deadline).toBe(START + 90_000 + TURN_MS);
    const log = await readLog(stub);
    expect(log.map((entry) => entry.type)).toEqual(['deal', 'rejoin', 'rejoin']);
    expect(log.slice(1)).toMatchObject([{ afterDeploy: true }, { afterDeploy: true }]);
  });

  it('gives the new seconds when a claim is what notices it', async () => {
    const room = await runningRoom();
    const { gameId, waiting } = room;
    await deploy(room);
    setClock(START + 90_000);
    const back = await rejoin(gameId, waiting.player);

    back.send(JSON.stringify({ type: 'claimTimeout' }));

    expect(await nextOf(back, 'error')).toMatchObject({ code: 'claim-too-early' });
  });

  it('gives the new seconds when the alarm comes first', async () => {
    const room = await runningRoom();
    const { stub } = room;
    await deploy(room);

    setClock(START + 90_000);
    expect(await runDurableObjectAlarm(stub)).toBe(true);

    const stored = await readStorage(stub);
    expect(stored.game).toMatchObject({ deadline: START + 90_000 + TURN_MS, movedAt: START });
    expect(stored.game!.state.status).toBe('playing');
    expect(await readLog(stub)).toMatchObject([{ type: 'deal' }]);
  });

  it('lists the new end of the turn', async () => {
    const room = await runningRoom();
    const { gameId, host, stub } = room;
    const endsAt = async () => {
      const response = await SELF.fetch(`${ORIGIN}/api/me/games`, {
        headers: { cookie: host.cookie },
      });
      const { open } = MyGames.parse(await response.json());
      return open.find((game) => game.gameId === gameId)?.endsAt;
    };
    await vi.waitFor(async () => expect(await endsAt()).toBe(START + TURN_MS));
    await deploy(room);

    setClock(START + 30_000);
    await runDurableObjectAlarm(stub);

    await vi.waitFor(async () => expect(await endsAt()).toBe(START + 30_000 + TURN_MS));
    expect((await readStorage(stub)).game!.rowDue).toBeUndefined();
  });

  it('treats an eviction without a new version as before', async () => {
    const room = await runningRoom();
    const { gameId, waiting } = room;
    await deploy(room, version);
    setClock(START + 90_000);

    const again = await rejoin(gameId, waiting.player);

    expect(again.state.deadline).toBe(START + TURN_MS);
  });
});

describe('a socket that a deploy closed before the deal', () => {
  it('does not count as connected', async () => {
    const { gameId, host, stub } = await createRoom();
    const creator = await connectAs(gameId, host);
    creator.join();
    await nextOf(creator, 'joined');
    env.CF_VERSION.id = 'next-version';
    await evictDurableObject(stub, { webSockets: 'close' });

    const guest = await connectAs(gameId, await signIn('Bo'));
    guest.join();
    await nextOf(guest, 'joined');

    const before = await readStorage(stub);
    // The stored flag is stale: nothing told the room of the close.
    expect(before.room.seats[0]!.connected).toBe(true);
    expect(before.game).toBeUndefined();

    const back = await rejoin(gameId, host);
    expect(back.state.seats.map((seat) => seat.connected)).toEqual([true, true]);
  });
});

// Rooms that an earlier version stored, under the rules that replaced its own.
import { runDurableObjectAlarm, runInDurableObject } from 'cloudflare:test';
import { env } from 'cloudflare:workers';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { CLAIM_QUIET_MS, IDLE_GAME_MS } from '../src/clock.js';
import { getRoom } from '../src/storage.js';

import {
  START,
  TURN_MS,
  nextOf,
  readStorage,
  rejoin,
  runningRoom,
  setClock,
  getGame,
} from './helpers.js';

const version = env.CF_VERSION.id;

afterEach(() => {
  env.CF_VERSION.id = version;
  vi.restoreAllMocks();
});

type Room = Awaited<ReturnType<typeof runningRoom>>;

/** Rewrites the running room as the earlier version stored a paused turn of a
 *  disconnected player. */
async function storeAsBefore({ stub, onTurn }: Room) {
  await runInDurableObject(stub, async (_room, state) => {
    const room = (await getRoom(state.storage))!;
    const { seats } = room;
    Object.assign(seats[0]!, { graceUsed: false });
    Object.assign(seats[1]!, { graceUsed: false });
    Object.assign(seats[onTurn.seat]!, { graceUsed: true, graceDeadline: START + 60_000 });
    const game = (await getGame(state.storage))!;
    await state.storage.put('room', room);
    await state.storage.put('game', {
      state: game.state,
      seed: game.seed,
      seedHash: game.seedHash,
      deadline: null,
      pausedRemaining: 5_000,
      graceDeadline: START + 60_000,
    });
  });
}

describe('a room stored by the old code', () => {
  it('goes on with 60 seconds for the turn', async () => {
    const room = await runningRoom();
    room.onTurn.client.close();
    await nextOf(room.waiting.client, 'state');
    await storeAsBefore(room);

    // The end of the old reconnect window: nothing is abandoned.
    setClock(START + 90_000);
    expect(await runDurableObjectAlarm(room.stub)).toBe(true);

    const stored = await readStorage(room.stub);
    expect(stored.game).toEqual({
      state: stored.game!.state,
      seed: stored.game!.seed,
      seedHash: stored.game!.seedHash,
      deadline: START + 90_000 + TURN_MS,
      movedAt: START + 90_000,
    });
    expect(stored.game!.state.status).toBe('playing');
    expect(stored.alarm).toBe(START + 90_000 + IDLE_GAME_MS);

    const back = await rejoin(room.gameId, room.onTurn.player);
    expect(back.state.deadline).toBe(START + 90_000 + TURN_MS);
    expect(back.state.seats).toEqual([
      expect.objectContaining({ connected: true }),
      expect.objectContaining({ connected: true }),
    ]);
    back.send(JSON.stringify({ type: 'draw', source: 'pile' }));
    await nextOf(back, 'events');
    expect((await nextOf(back, 'state')).deadline).toBe(
      Math.max(START + 90_000 + TURN_MS, START + 90_000 + CLAIM_QUIET_MS),
    );
  });
});

describe('a room in its second hand from before hand ends were sent on a join', () => {
  it('reads the last one from its log', async () => {
    const { gameId, stub, onTurn } = await runningRoom();
    const events = [
      { type: 'wentOut', player: onTurn.seat },
      { type: 'handEnded', handNumber: 1, wentOut: onTurn.seat, penalties: [0, 25] },
      { type: 'handStarted', handNumber: 2, starter: 1 },
    ];
    Object.assign(events[1]!, { advanced: [true, false] });
    await runInDurableObject(stub, async (_room, state) => {
      const game = (await getGame(state.storage))!;
      game.state.handNumber = 2;
      await state.storage.put('game', game);
      state.storage.sql.exec(
        'INSERT INTO events (at, json) VALUES (?, ?)',
        START,
        JSON.stringify({ type: 'move', seat: onTurn.seat, intent: { type: 'discard' }, events }),
      );
    });

    const back = await rejoin(gameId, onTurn.player);

    // The server adds why the hand ended, which the old log does not say.
    Object.assign(events[1]!, { reason: 'went-out' });
    expect(back.state.lastHandEnd).toEqual(events);
  });
});

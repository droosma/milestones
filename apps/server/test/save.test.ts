import { evictDurableObject, runDurableObjectAlarm, runInDurableObject } from 'cloudflare:test';
import { env } from 'cloudflare:workers';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { type PlayerIndex, faceOf } from '@milestones/engine';

import { GRACE_MS, JOIN_TIMEOUT_MS, KEEP_FINISHED_MS } from '../src/clock.js';
import type { Env } from '../src/env.js';
import { readLog as readSavedLog } from '../src/games.js';
import { listOpenGames } from '../src/openGames.js';
import { REMATCH_RETRY_MS } from '../src/room.js';
import { getGame, listEvents, putGame, putRoom } from '../src/storage.js';
import {
  START,
  connectAs,
  createRoom,
  nextOf,
  readStorage,
  rejoin,
  runningRoom,
  setClock,
} from './helpers.js';

type Room = Awaited<ReturnType<typeof runningRoom>>;
type Client = Room['creator'];

afterEach(() => {
  vi.restoreAllMocks();
});

const rematch = JSON.stringify({ type: 'rematch' });
const resign = JSON.stringify({ type: 'resign' });

const savedRows = async (gameId: string) =>
  (await env.DB.prepare('SELECT * FROM games WHERE id = ?').bind(gameId).all()).results;

const winners = async (gameId: string) =>
  (
    await env.DB.prepare('SELECT seat, player_id, won FROM game_players WHERE game_id = ?')
      .bind(gameId)
      .all()
  ).results;

/** Reads the three messages of the change that ends a game. */
async function readEnd(client: Client) {
  await nextOf(client, 'events');
  await nextOf(client, 'state');
  return nextOf(client, 'gameOver');
}

/** The room has saved the game: one row with this result, and no open place. */
async function expectSaved(room: Room, winner: PlayerIndex, endReason: string) {
  await vi.waitFor(async () =>
    expect((await readStorage(room.stub)).room.ending).toMatchObject({
      saved: true,
      nextSaveAt: null,
    }),
  );
  expect(await savedRows(room.gameId)).toMatchObject([
    { winner, end_reason: endReason, mode: 'express', started_at: START },
  ]);
  expect(await winners(room.gameId)).toEqual(
    expect.arrayContaining(
      ([0, 1] as const).map((seat) => ({
        seat,
        player_id: room.players[seat].id,
        won: seat === winner ? 1 : 0,
      })),
    ),
  );
  const log = await runInDurableObject(room.stub, (_room, state) => listEvents(state.storage));
  expect(await readSavedLog(env.DB, room.gameId)).toEqual(log);
  for (const { id } of room.players) {
    // A rematch of the same players has its own places.
    const open = await listOpenGames(env.DB, id, Date.now());
    expect(open.map((game) => game.gameId)).not.toContain(room.gameId);
  }
}

/** Replaces the database calls of the room, and keeps its rooms. */
async function useDb(stub: Room['stub'], calls: (real: D1Database) => Partial<D1Database>) {
  await runInDurableObject(stub, (instance) => {
    const { env: real } = instance as unknown as { env: Env };
    const db = {
      prepare: (sql: string) => real.DB.prepare(sql),
      batch: (statements: D1PreparedStatement[]) => real.DB.batch(statements),
      ...calls(real.DB),
    };
    Object.defineProperty(instance, 'env', {
      value: { GAME_ROOM: real.GAME_ROOM, DB: db },
      configurable: true,
    });
  });
}

/** Makes the next `failures` batches of the room on D1 fail, which `saveGame`
 *  uses once per attempt. */
async function failSaves(stub: Room['stub'], failures: number) {
  let left = failures;
  await useDb(stub, (db) => ({
    batch: <T>(statements: D1PreparedStatement[]) =>
      left-- > 0 ? Promise.reject(new Error('D1 is down')) : db.batch<T>(statements),
  }));
}

/** Replaces the rooms that the room can open, and keeps its database. */
async function useRooms(stub: Room['stub'], rooms: unknown) {
  await runInDurableObject(stub, (instance) => {
    const { env: current } = instance as unknown as { env: Env };
    Object.defineProperty(instance, 'env', {
      value: { GAME_ROOM: rooms, DB: current.DB },
      configurable: true,
    });
  });
}

/** Fails to open every rematch room. */
const failRematch = (stub: Room['stub']) =>
  useRooms(stub, {
    newUniqueId: () => env.GAME_ROOM.newUniqueId(),
    get: () => ({ fetch: () => Promise.reject(new Error('unreachable')) }),
  });

/** Moves the clock to `now` and fires the alarm. */
async function alarmAt(stub: Room['stub'], now: number) {
  setClock(now);
  expect(await runDurableObjectAlarm(stub)).toBe(true);
}

const quietly = () => vi.spyOn(console, 'error').mockImplementation(() => {});

describe('the save of a finished game', () => {
  it('saves a resigned game once', async () => {
    const room = await runningRoom();

    room.creator.send(resign);
    await readEnd(room.creator);

    await expectSaved(room, 1, 'resign');
    expect((await readStorage(room.stub)).room.ending).toEqual({
      endedAt: START,
      saved: true,
      saveAttempts: 1,
      nextSaveAt: null,
      rematchRetryAt: null,
    });
    expect((await readStorage(room.stub)).alarm).toBe(START + KEEP_FINISHED_MS);
  });

  it('saves a completed game', async () => {
    const room = await runningRoom();
    const seat = room.onTurn.seat;
    // The player on turn is at the last milestone, has drawn and holds one card.
    await runInDurableObject(room.stub, async (_room, state) => {
      const game = (await getGame(state.storage))!;
      const player = game.state.players[seat];
      const card = player.hand.find((candidate) => faceOf(candidate, 'color').kind !== 'block')!;
      player.hand = [card];
      player.milestone = 9;
      player.laidDown = true;
      game.state.step = 'play';
      await putGame(state.storage, game);
    });
    const { hand } = (await readStorage(room.stub)).game!.state.players[seat];

    room.onTurn.client.send(JSON.stringify({ type: 'discard', cardId: hand[0]!.id }));
    expect(await readEnd(room.onTurn.client)).toMatchObject({ endReason: 'completed' });

    await expectSaved(room, seat, 'completed');
  });

  it('saves a game that ran out of time', async () => {
    const room = await runningRoom();
    // Nobody moves, so every turn times out until the game ends.
    for (let turn = 0; turn < 20; turn++) {
      const { game } = await readStorage(room.stub);
      if (game!.state.status === 'finished') {
        break;
      }
      await alarmAt(room.stub, game!.deadline! + 1);
    }
    const { state } = (await readStorage(room.stub)).game!;

    expect(state.endReason).toBe('timeout-forfeit');
    await expectSaved(room, state.winner!, 'timeout-forfeit');
  });

  it('saves an abandoned game', async () => {
    const room = await runningRoom();
    room.waiting.client.close();
    await nextOf(room.onTurn.client, 'state');

    await alarmAt(room.stub, START + GRACE_MS);
    // The turn ran out first.
    if ((await readStorage(room.stub)).game!.state.status !== 'finished') {
      await alarmAt(room.stub, START + GRACE_MS);
    }

    await expectSaved(room, room.onTurn.seat, 'abandon');
  });

  it('sends the result at once and tries again after longer and longer', async () => {
    const logged = quietly();
    const room = await runningRoom();
    await failSaves(room.stub, 2);

    room.creator.send(resign);
    for (const client of [room.creator, room.guest]) {
      expect(await readEnd(client)).toMatchObject({ winner: 1, endReason: 'resign' });
    }

    const attempt = async (saveAttempts: number, nextSaveAt: number) =>
      vi.waitFor(async () => {
        const { room: stored, alarm } = await readStorage(room.stub);
        expect(stored.ending).toMatchObject({ saved: false, saveAttempts, nextSaveAt });
        expect(alarm).toBe(nextSaveAt);
      });
    await attempt(1, START + 5_000);
    // An early alarm does not try.
    await alarmAt(room.stub, START + 4_000);
    await attempt(1, START + 5_000);
    await alarmAt(room.stub, START + 5_000);
    await attempt(2, START + 15_000);
    expect(await savedRows(room.gameId)).toEqual([]);
    await alarmAt(room.stub, START + 15_000);

    await expectSaved(room, 1, 'resign');
    expect((await readStorage(room.stub)).alarm).toBe(START + KEEP_FINISHED_MS);
    expect(logged.mock.calls).toEqual([
      ['could not save the game', room.gameId],
      ['could not save the game', room.gameId],
    ]);
  });

  it('saves once when the open places cannot be freed at first', async () => {
    quietly();
    const room = await runningRoom();
    let left = 1;
    await useDb(room.stub, (db) => ({
      prepare: (sql: string) => {
        if (sql.startsWith('DELETE FROM open_games') && left-- > 0) {
          throw new Error('D1 is down');
        }
        return db.prepare(sql);
      },
    }));
    room.creator.send(resign);
    await readEnd(room.creator);
    await vi.waitFor(async () =>
      expect((await readStorage(room.stub)).room.ending).toMatchObject({
        saved: false,
        saveAttempts: 1,
      }),
    );
    expect(await savedRows(room.gameId)).toHaveLength(1);

    await alarmAt(room.stub, START + 5_000);

    await expectSaved(room, 1, 'resign');
  });

  it.each(['second drop', 'join after the window'] as const)(
    'answers while a slow save of an abandon by a %s runs',
    async (cause) => {
      const room = await runningRoom();
      await useDb(room.stub, (db) => ({
        batch: async <T>(statements: D1PreparedStatement[]) => {
          await new Promise((resolve) => setTimeout(resolve, 300));
          return db.batch<T>(statements);
        },
      }));
      room.guest.close();
      await nextOf(room.creator, 'state');
      if (cause === 'second drop') {
        const back = await rejoin(room.gameId, room.players[1]);
        await nextOf(room.creator, 'state');
        back.close();
      } else {
        setClock(START + GRACE_MS);
        const back = await connectAs(room.gameId, room.players[1]);
        back.join();
        await nextOf(back, 'joined');
        await nextOf(back, 'state');
        await nextOf(back, 'gameOver');
      }
      await readEnd(room.creator);

      room.creator.send(rematch);
      await nextOf(room.creator, 'gameOver');
      expect(await savedRows(room.gameId)).toEqual([]);

      await expectSaved(room, 0, 'abandon');
    },
  );

  it('saves after a restart between the end and the save', async () => {
    quietly();
    const room = await runningRoom();
    await failSaves(room.stub, 1);
    room.creator.send(resign);
    await readEnd(room.creator);
    await vi.waitFor(async () =>
      expect((await readStorage(room.stub)).room.ending!.saveAttempts).toBe(1),
    );
    // The room as the end left it, before any attempt, with D1 back.
    const stored = (await readStorage(room.stub)).room;
    await runInDurableObject(room.stub, async (_room, state) => {
      await putRoom(state.storage, {
        ...stored,
        ending: { ...stored.ending!, saveAttempts: 0 },
      });
    });
    await evictDurableObject(room.stub);

    await alarmAt(room.stub, START + 5_000);

    await expectSaved(room, 1, 'resign');
  });

  it.each(['save', 'rematch'] as const)('does both retries, the %s first', async (first) => {
    quietly();
    const room = await runningRoom();
    await failSaves(room.stub, 2);
    room.creator.send(resign);
    await readEnd(room.creator);
    await readEnd(room.guest);
    await vi.waitFor(async () =>
      expect((await readStorage(room.stub)).room.ending!.saveAttempts).toBe(1),
    );
    // The save is due at 5 s and then at 15 s; the retry 5 s after the votes.
    if (first === 'rematch') {
      await alarmAt(room.stub, START + 5_000);
    }
    const votedAt = first === 'rematch' ? START + 6_000 : START + 1_000;
    setClock(votedAt);
    const saving = (await readStorage(room.stub)).room.ending!;
    await failRematch(room.stub);
    for (const voter of [room.creator, room.guest]) {
      voter.send(rematch);
      await nextOf(room.creator, 'gameOver');
      await nextOf(room.guest, 'gameOver');
    }
    const retryAt = votedAt + REMATCH_RETRY_MS;
    const both = await readStorage(room.stub);
    expect(both.room.ending).toEqual({ ...saving, rematchRetryAt: retryAt });
    expect(both.alarm).toBe(Math.min(saving.nextSaveAt!, retryAt));

    // Rooms open again; the save fails once more when it has not yet.
    await useRooms(room.stub, env.GAME_ROOM);
    if (first === 'save') {
      await alarmAt(room.stub, START + 5_000);
      expect((await readStorage(room.stub)).alarm).toBe(retryAt);
      await alarmAt(room.stub, retryAt);
      expect((await nextOf(room.creator, 'gameOver')).rematchGameId).not.toBeNull();
      await alarmAt(room.stub, START + 15_000);
    } else {
      await alarmAt(room.stub, retryAt);
      expect((await nextOf(room.creator, 'gameOver')).rematchGameId).not.toBeNull();
      expect((await readStorage(room.stub)).alarm).toBe(START + 15_000);
      await alarmAt(room.stub, START + 15_000);
    }

    await expectSaved(room, 1, 'resign');
    expect((await readStorage(room.stub)).alarm).toBe(START + KEEP_FINISHED_MS);
  });

  it('does not save a game that was never dealt', async () => {
    const { gameId, host, stub } = await createRoom();
    const creator = await connectAs(gameId, host);
    creator.join();
    await nextOf(creator, 'joined');

    await alarmAt(stub, Date.now() + JOIN_TIMEOUT_MS);

    expect(await creator.next()).toMatchObject({ type: 'error', code: 'expired' });
    expect(await savedRows(gameId)).toEqual([]);
  });
});

/** What is left in the room: its keys and its own SQL tables. */
const leftovers = (stub: Room['stub']) =>
  runInDurableObject(stub, async (_room, state) => ({
    keys: [...(await state.storage.list()).keys()],
    tables: state.storage.sql
      .exec("SELECT name FROM sqlite_master WHERE name = 'events'")
      .toArray(),
    alarm: await state.storage.getAlarm(),
  }));

const empty = { keys: [], tables: [], alarm: null };

/** The player gets `expired` on a join and is turned away. */
async function expectExpired(room: Room) {
  const late = await connectAs(room.gameId, room.players[0]);
  late.join();
  expect(await late.next()).toMatchObject({ type: 'error', code: 'expired' });
  expect(await late.closed).toBe(1008);
}

describe('the deletion of a finished room', () => {
  const dayLater = START + KEEP_FINISHED_MS;

  /** A room whose resigned game is saved, with the result read. */
  async function savedRoom() {
    const room = await runningRoom();
    room.creator.send(resign);
    await readEnd(room.creator);
    await readEnd(room.guest);
    await expectSaved(room, 1, 'resign');
    return room;
  }

  it('keeps the result for 23 hours and deletes everything after 24', async () => {
    const room = await savedRoom();

    await alarmAt(room.stub, dayLater - 60 * 60 * 1000);
    const again = await connectAs(room.gameId, room.players[1]);
    again.join();
    await nextOf(again, 'joined');
    await nextOf(again, 'state');
    expect(await nextOf(again, 'gameOver')).toMatchObject({ winner: 1 });
    expect((await readStorage(room.stub)).alarm).toBe(dayLater);
    // A socket that has not joined is closed too.
    const idle = await connectAs(room.gameId, room.players[0]);

    await alarmAt(room.stub, dayLater);

    for (const client of [room.guest, again, idle]) {
      // The newer socket of its seat replaced the first one of the guest.
      if (client !== room.guest) {
        expect(await client.next()).toMatchObject({ type: 'error', code: 'expired' });
        expect(await client.closed).toBe(1008);
      }
    }
    expect(await room.creator.next()).toMatchObject({ type: 'error', code: 'expired' });
    expect(await leftovers(room.stub)).toEqual(empty);
    await evictDurableObject(room.stub);
    await expectExpired(room);
    expect(await leftovers(room.stub)).toEqual(empty);
    // The saved game stays.
    expect(await savedRows(room.gameId)).toHaveLength(1);
  });

  it('waits for the save of a game that is not saved after 24 hours', async () => {
    quietly();
    const room = await runningRoom();
    await failSaves(room.stub, 2);
    room.creator.send(resign);
    await readEnd(room.creator);
    await vi.waitFor(async () =>
      expect((await readStorage(room.stub)).room.ending!.saveAttempts).toBe(1),
    );

    await alarmAt(room.stub, dayLater);

    const waiting = await readStorage(room.stub);
    expect(waiting.room.ending).toMatchObject({ saved: false, saveAttempts: 2 });
    expect(waiting.alarm).toBe(waiting.room.ending!.nextSaveAt);
    expect(waiting.game).toBeDefined();

    // This attempt saves; the deletion is then overdue.
    await alarmAt(room.stub, waiting.alarm!);
    // The overdue alarm can fire on its own before the test runs it.
    await runDurableObjectAlarm(room.stub);

    await vi.waitFor(async () => expect(await leftovers(room.stub)).toEqual(empty));
    expect(await savedRows(room.gameId)).toHaveLength(1);
  });

  it('is not cancelled by a rematch retry', async () => {
    quietly();
    const room = await savedRoom();
    await failRematch(room.stub);
    for (const voter of [room.creator, room.guest]) {
      voter.send(rematch);
      await nextOf(room.creator, 'gameOver');
      await nextOf(room.guest, 'gameOver');
    }

    await alarmAt(room.stub, START + REMATCH_RETRY_MS);
    await nextOf(room.creator, 'gameOver');
    expect((await readStorage(room.stub)).alarm).toBe(START + 2 * REMATCH_RETRY_MS);
    await useRooms(room.stub, env.GAME_ROOM);
    await alarmAt(room.stub, START + 2 * REMATCH_RETRY_MS);
    expect((await readStorage(room.stub)).alarm).toBe(dayLater);
    await alarmAt(room.stub, dayLater);

    expect(await leftovers(room.stub)).toEqual(empty);
    await expectExpired(room);
  });
});

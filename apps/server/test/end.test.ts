import { runDurableObjectAlarm, runInDurableObject } from 'cloudflare:test';
import { env } from 'cloudflare:workers';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { faceOf } from '@milestones/engine';

import { IDLE_GAME_MS } from '../src/clock.js';
import type { Env } from '../src/env.js';
import { MAX_OPEN_GAMES, claimOpenGame, listOpenGames } from '../src/openGames.js';
import { deletePlayer } from '../src/players.js';
import { hashSeed } from '../src/shuffle.js';
import { getRoom, putRoom } from '../src/storage.js';
import {
  START,
  connectAs,
  createRoom,
  dealtRoom,
  nextOf,
  readStorage,
  runningRoom,
  setClock,
} from './helpers.js';

type Room = Awaited<ReturnType<typeof dealtRoom>>;
type Client = Room['creator'];

const rematch = JSON.stringify({ type: 'rematch' });

/** A dealt game that the creator resigned, with every message read. */
async function finishedRoom() {
  const room = await dealtRoom();
  room.creator.send(JSON.stringify({ type: 'resign' }));
  const results = [];
  for (const client of [room.creator, room.guest]) {
    await nextOf(client, 'events');
    await nextOf(client, 'state');
    results.push(await nextOf(client, 'gameOver'));
  }
  // The save follows the result: let it finish before a test touches the room.
  await vi.waitFor(async () =>
    expect((await readStorage(room.stub)).room.ending!.saved).toBe(true),
  );
  return { ...room, results };
}

/** `voter` asks for a rematch; returns what each of `clients` was told. */
async function ask(voter: Client, clients: Client[]) {
  voter.send(rematch);
  const told = [];
  for (const client of clients) {
    told.push(await nextOf(client, 'gameOver'));
  }
  return told;
}

/** Both seats vote; returns the id of the rematch both clients were told. */
async function agreeRematch({ creator, guest }: { creator: Client; guest: Client }) {
  await ask(creator, [creator, guest]);
  guest.send(rematch);
  const [first, second] = [await nextOf(creator, 'gameOver'), await nextOf(guest, 'gameOver')];
  expect(second).toEqual(first);
  return first.rematchGameId!;
}

const stubOf = (gameId: string) => env.GAME_ROOM.get(env.GAME_ROOM.idFromString(gameId));

afterEach(() => {
  vi.restoreAllMocks();
});

describe('the end of a game', () => {
  it('sends both seats the result and the seed of the deal', async () => {
    const { results, creatorState, guestState } = await finishedRoom();

    for (const result of results) {
      expect(result).toMatchObject({ winner: 1, endReason: 'resign', rematchGameId: null });
      expect(await hashSeed(result.seed)).toBe(creatorState.seedHash);
      expect(await hashSeed(result.seed)).toBe(guestState.seedHash);
    }
  });

  it('sends the final state and the result to a seat that joins after the end', async () => {
    const { gameId, players, results } = await finishedRoom();
    const again = await connectAs(gameId, players[1]);

    again.join();

    await nextOf(again, 'joined');
    expect((await nextOf(again, 'state')).view.status).toBe('finished');
    expect(await nextOf(again, 'gameOver')).toEqual(results[1]);
  });
});

describe('the numbers of the game that ended', () => {
  /** A game with one timed turn, so that the two seats have different numbers,
   *  which the player on turn then loses by resigning. */
  async function playedRoom() {
    const room = await runningRoom();
    const { onTurn, waiting } = room;
    setClock(START + 3_000);
    onTurn.client.send(JSON.stringify({ type: 'draw', source: 'pile' }));
    for (const client of [onTurn.client, waiting.client]) {
      await nextOf(client, 'events');
      await nextOf(client, 'state');
    }
    const { hand } = (await readStorage(room.stub)).game!.state.players[onTurn.seat]!;
    const card = hand.find((candidate) => faceOf(candidate, 'color').kind !== 'block')!;
    onTurn.client.send(JSON.stringify({ type: 'discard', cardId: card.id }));
    for (const client of [onTurn.client, waiting.client]) {
      await nextOf(client, 'events');
      await nextOf(client, 'state');
    }
    waiting.client.send(JSON.stringify({ type: 'resign' }));
    const results = [];
    for (const client of [room.creator, room.guest]) {
      await nextOf(client, 'events');
      await nextOf(client, 'state');
      results.push(await nextOf(client, 'gameOver'));
    }
    await vi.waitFor(async () =>
      expect((await readStorage(room.stub)).room.ending!.saved).toBe(true),
    );
    return { ...room, results };
  }

  const savedSummaries = async (gameId: string) =>
    (
      await env.DB.prepare('SELECT summary FROM game_players WHERE game_id = ? ORDER BY seat')
        .bind(gameId)
        .all<{ summary: string }>()
    ).results.map((row) => JSON.parse(row.summary) as unknown);

  it('sends each seat its own saved numbers and not those of the opponent', async () => {
    const { gameId, onTurn, results } = await playedRoom();

    const sent = results.map((result) => result.summary);
    expect(sent).toEqual(await savedSummaries(gameId));
    expect(sent[onTurn.seat]!.turnMs).toEqual([3_000]);
    expect(sent[onTurn.seat === 0 ? 1 : 0]!.turnMs).toEqual([]);
  });

  it('gives both seats the times of the game and no unscored hand', async () => {
    const { results } = await playedRoom();

    for (const result of results) {
      // Resigned within the first hand.
      expect(result).toMatchObject({
        startedAt: START,
        endedAt: START + 3_000,
        handPenalties: [],
      });
    }
  });

  it('holds nothing of the other summary in the message', async () => {
    const { creator, guest, results } = await playedRoom();

    for (const [seat, client] of [creator, guest].entries()) {
      const frame = client.frames.find((raw) => raw.includes('"gameOver"'))!;
      // As sent, before the parse strips unknown fields.
      expect(JSON.parse(frame)).toEqual(results[seat]);
      expect(frame.match(/"turnMs"/g)).toHaveLength(1);
    }
  });

  it.each([0, 1] as const)('sends seat %i the same numbers on a rejoin', async (seat) => {
    const { gameId, players, results, stub } = await playedRoom();
    // The log is not read again: without it the numbers are still there.
    await runInDurableObject(stub, (_room, state) => {
      state.storage.sql.exec('DELETE FROM events');
    });
    const again = await connectAs(gameId, players[seat]);

    again.join();

    await nextOf(again, 'joined');
    await nextOf(again, 'state');
    expect(await nextOf(again, 'gameOver')).toEqual(results[seat]);
  });

  it('reads the log of a room that finished without stored numbers', async () => {
    const { gameId, players, results, stub } = await playedRoom();
    await runInDurableObject(stub, async (_room, state) => {
      const old = (await getRoom(state.storage))!;
      delete old.summaries;
      delete old.record;
      await putRoom(state.storage, old);
    });
    const again = await connectAs(gameId, players[0]);

    again.join();

    await nextOf(again, 'joined');
    await nextOf(again, 'state');
    expect(await nextOf(again, 'gameOver')).toEqual(results[0]);
  });
});

describe('rematch', () => {
  it('opens one new game with the same seats once both players voted', async () => {
    const room = await finishedRoom();
    const rematchGameId = await agreeRematch(room);

    expect(rematchGameId).not.toBe(room.gameId);
    const old = (await readStorage(room.stub)).room;
    expect(old).toMatchObject({ rematchVotes: [true, true], rematchGameId });
    const next = await readStorage(stubOf(rematchGameId));
    expect(next.room).toMatchObject({ mode: 'express', rematchOf: room.gameId });
    expect(next.room.seats).toMatchObject([
      { playerId: room.players[0]!.id, name: 'Ana', connected: false },
      { playerId: room.players[1]!.id, name: 'Bo', connected: false },
    ]);
    expect(next.game).toBeUndefined();

    // A later vote does not open another game.
    room.guest.send(rematch);
    room.guest.send(JSON.stringify({ type: 'resign' }));
    expect(await room.guest.next()).toMatchObject({ type: 'error', code: 'game-over' });
    expect((await readStorage(room.stub)).room.rematchGameId).toBe(rematchGameId);
  });

  it('opens one new game when the second voter asks twice while it is created', async () => {
    const room = await finishedRoom();
    let opened = 0;
    await runInDurableObject(room.stub, (instance) => {
      const { env: real } = instance as unknown as { env: Env };
      const slow = {
        idFromString: (id: string) => real.GAME_ROOM.idFromString(id),
        newUniqueId: () => {
          opened += 1;
          return real.GAME_ROOM.newUniqueId();
        },
        get: (id: DurableObjectId) => ({
          fetch: async (url: string, init?: RequestInit) => {
            // The second message arrives before the new room exists.
            await new Promise((resolve) => setTimeout(resolve, 200));
            return real.GAME_ROOM.get(id).fetch(url, init);
          },
        }),
      };
      Object.defineProperty(instance, 'env', { value: { ...real, GAME_ROOM: slow } });
    });
    await ask(room.creator, [room.creator, room.guest]);

    room.guest.send(rematch);
    room.guest.send(rematch);

    const result = await nextOf(room.creator, 'gameOver');
    expect(await nextOf(room.guest, 'gameOver')).toEqual(result);
    // The next message is the answer to `resign`: no second result was sent.
    room.guest.send(JSON.stringify({ type: 'resign' }));
    expect(await room.guest.next()).toMatchObject({ type: 'error', code: 'game-over' });
    expect(opened).toBe(1);
    expect((await readStorage(room.stub)).room.rematchGameId).toBe(result.rematchGameId);
  });

  it.each([0, 1] as const)('deals once both joined, seat %i first', async (firstSeat) => {
    const room = await finishedRoom();
    const rematchGameId = await agreeRematch(room);
    const order = [firstSeat, firstSeat === 0 ? 1 : 0] as const;

    const first = await connectAs(rematchGameId, room.players[order[0]]!);
    first.join();
    expect(await nextOf(first, 'joined')).toMatchObject({ seat: order[0] });
    expect((await readStorage(stubOf(rematchGameId))).game).toBeUndefined();

    const second = await connectAs(rematchGameId, room.players[order[1]]!);
    second.join();
    expect(await nextOf(second, 'joined')).toMatchObject({ seat: order[1] });
    const states = [await nextOf(first, 'state'), await nextOf(second, 'state')];

    for (const state of states) {
      expect(state.view.status).toBe('playing');
      expect(state.seedHash).not.toBe(room.creatorState.seedHash);
    }
    // The expiry alarm is replaced by the one of the first turn.
    const dealt = await readStorage(stubOf(rematchGameId));
    expect(dealt.alarm).toBe(dealt.game!.movedAt + IDLE_GAME_MS);
  });

  it('tells both seats of a single vote, and a returning player too', async () => {
    const room = await finishedRoom();

    for (const told of await ask(room.creator, [room.creator, room.guest])) {
      expect(told).toMatchObject({ rematchVotes: [true, false], rematchGameId: null });
    }
    // A second vote of the same seat changes nothing and sends nothing.
    room.creator.send(rematch);
    room.creator.send(JSON.stringify({ type: 'resign' }));

    expect(await room.creator.next()).toMatchObject({ type: 'error', code: 'game-over' });
    expect((await readStorage(room.stub)).room).toMatchObject({
      rematchVotes: [true, false],
      rematchGameId: null,
    });
    const again = await connectAs(room.gameId, room.players[1]!);
    again.join();
    await nextOf(again, 'joined');
    await nextOf(again, 'state');
    expect((await nextOf(again, 'gameOver')).rematchVotes).toEqual([true, false]);
  });

  it('expires a rematch game that only one player joined', async () => {
    const room = await finishedRoom();
    const rematchGameId = await agreeRematch(room);
    const client = await connectAs(rematchGameId, room.players[0]!);
    client.join();
    await nextOf(client, 'joined');

    expect(await runDurableObjectAlarm(stubOf(rematchGameId))).toBe(true);

    // The player who waits is told, not left waiting.
    expect(await client.next()).toMatchObject({ type: 'error', code: 'expired' });
    expect(await client.closed).toBe(1008);
    const late = await connectAs(rematchGameId, room.players[1]!);
    late.join();
    expect(await late.next()).toMatchObject({ type: 'error', code: 'expired' });
  });

  it.each([
    ['rejects', () => Promise.reject(new Error('unreachable'))],
    ['answers an error', () => Promise.resolve(new Response(null, { status: 500 }))],
  ])('keeps the sockets and retries when the new room %s in /init', async (_case, fail) => {
    const room = await finishedRoom();
    await runInDurableObject(room.stub, (instance) => {
      const { env: real } = instance as unknown as { env: Env };
      const failing = {
        newUniqueId: () => real.GAME_ROOM.newUniqueId(),
        get: () => ({ fetch: fail }),
      };
      Object.defineProperty(instance, 'env', {
        value: { ...real, GAME_ROOM: failing },
        writable: true,
      });
    });

    await ask(room.creator, [room.creator, room.guest]);
    // Both seats are told of the votes although no room opened.
    for (const told of await ask(room.guest, [room.creator, room.guest])) {
      expect(told).toMatchObject({ rematchVotes: [true, true], rematchGameId: null });
    }
    // The sockets stay open: a later message is still answered.
    room.guest.send(JSON.stringify({ type: 'resign' }));
    expect(await room.guest.next()).toMatchObject({ type: 'error', code: 'game-over' });
    const failed = await readStorage(room.stub);
    expect(failed.room).toMatchObject({ rematchVotes: [true, true], rematchGameId: null });
    expect(failed.alarm).not.toBeNull();
    for (const { id } of room.players) {
      expect(await listOpenGames(env.DB, id, Date.now())).toEqual([]);
    }

    await runInDurableObject(room.stub, (instance) => {
      Object.defineProperty(instance, 'env', { value: env });
    });
    vi.spyOn(Date, 'now').mockReturnValue(failed.alarm!);
    expect(await runDurableObjectAlarm(room.stub)).toBe(true);

    const result = await nextOf(room.creator, 'gameOver');
    expect(await nextOf(room.guest, 'gameOver')).toEqual(result);
    expect((await readStorage(stubOf(result.rematchGameId!))).room.rematchOf).toBe(room.gameId);
  });

  /** Gives the player this many other open games. */
  async function openGames(playerId: string, count: number) {
    for (let i = 0; i < count; i++) {
      const gameId = `${playerId}-${i}`;
      await claimOpenGame(env.DB, { gameId, playerId, mode: 'express', openedAt: Date.now() });
    }
  }

  /** Both seats vote; checks that both are told the refusal and no room opened. */
  async function expectRefused(
    room: Awaited<ReturnType<typeof finishedRoom>>,
    rematchRefused: { reason: string; seat: number },
  ) {
    await ask(room.creator, [room.creator, room.guest]);
    for (const told of await ask(room.guest, [room.creator, room.guest])) {
      expect(told).toMatchObject({
        rematchVotes: [false, false],
        rematchGameId: null,
        rematchRefused,
      });
    }
    const refused = await readStorage(room.stub);
    expect(refused.room).toMatchObject({ rematchVotes: [false, false], rematchGameId: null });
    expect(refused.room.ending!.rematchRetryAt).toBeNull();
  }

  it.each([0, 1] as const)('refuses when seat %i has 5 open games', async (seat) => {
    const room = await finishedRoom();
    await openGames(room.players[seat]!.id, MAX_OPEN_GAMES);

    await expectRefused(room, { reason: 'too-many-games', seat });

    for (const { id } of room.players) {
      const games = await listOpenGames(env.DB, id, Date.now());
      expect(games).toHaveLength(id === room.players[seat]!.id ? MAX_OPEN_GAMES : 0);
    }
  });

  it('opens when both seats have 4 open games besides the finished one', async () => {
    const room = await finishedRoom();
    for (const { id } of room.players) {
      await openGames(id, MAX_OPEN_GAMES - 1);
      // The row of the finished game, as while its save is not done.
      await claimOpenGame(env.DB, {
        gameId: room.gameId,
        playerId: id,
        mode: 'express',
        openedAt: Date.now(),
      });
    }

    expect(await agreeRematch(room)).not.toBeNull();
  });

  it.each([0, 1] as const)('refuses after the player of seat %i is deleted', async (seat) => {
    const room = await finishedRoom();
    await deletePlayer(env.DB, room.players[seat]!.id);

    await expectRefused(room, { reason: 'player-gone', seat });
  });

  it('keeps the votes and retries while D1 cannot be read', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const room = await finishedRoom();
    await env.DB.exec('ALTER TABLE open_games RENAME TO open_games_gone');
    try {
      await ask(room.creator, [room.creator, room.guest]);
      for (const told of await ask(room.guest, [room.creator, room.guest])) {
        expect(told).toMatchObject({ rematchVotes: [true, true], rematchGameId: null });
        expect(told).not.toHaveProperty('rematchRefused');
      }
    } finally {
      await env.DB.exec('ALTER TABLE open_games_gone RENAME TO open_games');
    }
    const failed = await readStorage(room.stub);
    vi.spyOn(Date, 'now').mockReturnValue(failed.room.ending!.rematchRetryAt!);
    expect(await runDurableObjectAlarm(room.stub)).toBe(true);

    expect((await nextOf(room.creator, 'gameOver')).rematchGameId).not.toBeNull();
  });

  it('allows a new rematch after the linked one expired', async () => {
    const room = await finishedRoom();
    const expiredId = await agreeRematch(room);
    expect(await runDurableObjectAlarm(stubOf(expiredId))).toBe(true);

    const nextId = await agreeRematch(room);

    expect(nextId).not.toBe(expiredId);
    expect((await readStorage(stubOf(nextId))).room.rematchOf).toBe(room.gameId);
  });

  it('keeps a vote that overlaps a rejoin after the rematch expired', async () => {
    const room = await finishedRoom();
    const expiredId = await agreeRematch(room);
    expect(await runDurableObjectAlarm(stubOf(expiredId))).toBe(true);
    // The check of the linked room is slow, so the vote arrives during the join.
    let opened = 0;
    await runInDurableObject(room.stub, (instance) => {
      const { env: real } = instance as unknown as { env: Env };
      const slow = {
        idFromString: (id: string) => real.GAME_ROOM.idFromString(id),
        newUniqueId: () => {
          opened += 1;
          return real.GAME_ROOM.newUniqueId();
        },
        get: (id: DurableObjectId) => ({
          fetch: async (url: string, init?: RequestInit) => {
            if (url.endsWith('/status')) {
              await new Promise((resolve) => setTimeout(resolve, 200));
            }
            return real.GAME_ROOM.get(id).fetch(url, init);
          },
        }),
      };
      Object.defineProperty(instance, 'env', { value: { ...real, GAME_ROOM: slow } });
    });
    const again = await connectAs(room.gameId, room.players[1]!);

    again.join();
    // The state is sent before the check, the result after it.
    await nextOf(again, 'joined');
    await nextOf(again, 'state');
    room.creator.send(rematch);
    expect((await nextOf(again, 'gameOver')).rematchGameId).toBeNull();
    // Then the vote reaches both seats.
    for (const client of [room.creator, again]) {
      expect((await nextOf(client, 'gameOver')).rematchVotes).toEqual([true, false]);
    }
    room.creator.send(JSON.stringify({ type: 'resign' }));
    expect(await room.creator.next()).toMatchObject({ type: 'error', code: 'game-over' });
    expect((await readStorage(room.stub)).room).toMatchObject({
      rematchVotes: [true, false],
      rematchGameId: null,
    });

    again.send(rematch);
    const result = await nextOf(again, 'gameOver');

    expect(await nextOf(room.creator, 'gameOver')).toEqual(result);
    expect(result.rematchGameId).not.toBe(expiredId);
    expect(opened).toBe(1);
    expect((await readStorage(stubOf(result.rematchGameId!))).room.rematchOf).toBe(room.gameId);
  });

  it('does not send a returning player to an expired rematch', async () => {
    const room = await finishedRoom();
    const expiredId = await agreeRematch(room);
    expect(await runDurableObjectAlarm(stubOf(expiredId))).toBe(true);
    const again = await connectAs(room.gameId, room.players[0]!);

    again.join();

    await nextOf(again, 'joined');
    await nextOf(again, 'state');
    expect((await nextOf(again, 'gameOver')).rematchGameId).toBeNull();
  });

  it('answers not-started before the end', async () => {
    const { creator, stub } = await dealtRoom();

    creator.send(rematch);

    expect(await creator.next()).toMatchObject({ type: 'error', code: 'not-started' });
    expect((await readStorage(stub)).room.rematchVotes).toEqual([false, false]);
  });

  it('answers not-started before the deal', async () => {
    const { gameId, host } = await createRoom();
    const creator = await connectAs(gameId, host);
    creator.join();
    await nextOf(creator, 'joined');

    creator.send(rematch);

    expect(await creator.next()).toMatchObject({ type: 'error', code: 'not-started' });
  });
});

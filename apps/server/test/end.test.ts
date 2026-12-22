import { runDurableObjectAlarm, runInDurableObject } from 'cloudflare:test';
import { env } from 'cloudflare:workers';
import { describe, expect, it } from 'vitest';

import type { Env } from '../src/env.js';
import { hashSeed } from '../src/shuffle.js';
import { getRoom, putRoom } from '../src/storage.js';
import { connect, createRoom, dealtRoom, nextOf, readStorage } from './helpers.js';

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
    const { gameId, joined, results } = await finishedRoom();
    const again = await connect(gameId);

    again.join(joined.token);

    await nextOf(again, 'joined');
    expect((await nextOf(again, 'state')).view.status).toBe('finished');
    expect(await nextOf(again, 'gameOver')).toEqual(results[1]);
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
      { token: room.token, name: 'Ana', connected: false },
      { token: room.joined.token, name: 'Bo', connected: false },
    ]);
    expect(next.game).toBeUndefined();

    // A later vote does not open another game.
    room.guest.send(rematch);
    room.guest.send(JSON.stringify({ type: 'resign' }));
    expect(await room.guest.next()).toMatchObject({ type: 'error', code: 'game-over' });
    expect((await readStorage(room.stub)).room.rematchGameId).toBe(rematchGameId);
  });

  it('carries the player ids into the rematch', async () => {
    const room = await finishedRoom();
    await runInDurableObject(room.stub, async (_room, state) => {
      const stored = (await getRoom(state.storage))!;
      stored.seats[0].playerId = 'player-ana';
      stored.seats[1].playerId = 'player-bo';
      await putRoom(state.storage, stored);
    });

    const rematchGameId = await agreeRematch(room);

    const next = await readStorage(stubOf(rematchGameId));
    expect(next.room.seats.map((seat) => seat.playerId)).toEqual(['player-ana', 'player-bo']);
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
      Object.defineProperty(instance, 'env', { value: { GAME_ROOM: slow } });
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
    const tokens = [room.token, room.joined.token] as const;
    const order = [firstSeat, firstSeat === 0 ? 1 : 0] as const;

    const first = await connect(rematchGameId);
    first.join(tokens[order[0]]);
    expect(await nextOf(first, 'joined')).toMatchObject({ seat: order[0] });
    expect((await readStorage(stubOf(rematchGameId))).game).toBeUndefined();

    const second = await connect(rematchGameId);
    second.join(tokens[order[1]]);
    expect(await nextOf(second, 'joined')).toMatchObject({ seat: order[1] });
    const states = [await nextOf(first, 'state'), await nextOf(second, 'state')];

    for (const state of states) {
      expect(state.view.status).toBe('playing');
      expect(state.seedHash).not.toBe(room.creatorState.seedHash);
    }
    // The expiry alarm is replaced by the one of the first turn.
    const dealt = await readStorage(stubOf(rematchGameId));
    expect(dealt.alarm).toBe(dealt.game!.deadline);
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
    const again = await connect(room.gameId);
    again.join(room.joined.token);
    await nextOf(again, 'joined');
    await nextOf(again, 'state');
    expect((await nextOf(again, 'gameOver')).rematchVotes).toEqual([true, false]);
  });

  it('expires a rematch game that only one player joined', async () => {
    const room = await finishedRoom();
    const rematchGameId = await agreeRematch(room);
    const client = await connect(rematchGameId);
    client.join(room.token);
    await nextOf(client, 'joined');

    expect(await runDurableObjectAlarm(stubOf(rematchGameId))).toBe(true);

    // The player who waits is told, not left waiting.
    expect(await client.next()).toMatchObject({ type: 'error', code: 'expired' });
    expect(await client.closed).toBe(1008);
    const late = await connect(rematchGameId);
    late.join(room.joined.token);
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
      Object.defineProperty(instance, 'env', { value: { GAME_ROOM: failing }, writable: true });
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

    await runInDurableObject(room.stub, (instance) => {
      Object.defineProperty(instance, 'env', { value: env });
    });
    expect(await runDurableObjectAlarm(room.stub)).toBe(true);

    const result = await nextOf(room.creator, 'gameOver');
    expect(await nextOf(room.guest, 'gameOver')).toEqual(result);
    expect((await readStorage(stubOf(result.rematchGameId!))).room.rematchOf).toBe(room.gameId);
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
      Object.defineProperty(instance, 'env', { value: { GAME_ROOM: slow } });
    });
    const again = await connect(room.gameId);

    again.join(room.joined.token);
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
    const again = await connect(room.gameId);

    again.join(room.token);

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
    const { gameId, token } = await createRoom();
    const creator = await connect(gameId);
    creator.join(token, 'Ana');
    await nextOf(creator, 'joined');

    creator.send(rematch);

    expect(await creator.next()).toMatchObject({ type: 'error', code: 'not-started' });
  });
});

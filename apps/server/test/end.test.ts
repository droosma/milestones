import { runDurableObjectAlarm } from 'cloudflare:test';
import { env } from 'cloudflare:workers';
import { describe, expect, it } from 'vitest';

import { hashSeed } from '../src/shuffle.js';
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

/** Both seats vote; returns the id of the rematch both clients were told. */
async function agreeRematch({ creator, guest }: { creator: Client; guest: Client }) {
  creator.send(rematch);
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
    expect((await readStorage(stubOf(rematchGameId))).alarm).toBeNull();
  });

  it('does nothing more than record a single vote', async () => {
    const room = await finishedRoom();

    room.creator.send(rematch);
    room.creator.send(rematch);
    room.creator.send(JSON.stringify({ type: 'resign' }));

    expect(await room.creator.next()).toMatchObject({ type: 'error', code: 'game-over' });
    expect((await readStorage(room.stub)).room).toMatchObject({
      rematchVotes: [true, false],
      rematchGameId: null,
    });
  });

  it('expires a rematch game that only one player joined', async () => {
    const room = await finishedRoom();
    const rematchGameId = await agreeRematch(room);
    const client = await connect(rematchGameId);
    client.join(room.token);
    await nextOf(client, 'joined');

    expect(await runDurableObjectAlarm(stubOf(rematchGameId))).toBe(true);

    const late = await connect(rematchGameId);
    late.join(room.joined.token);
    expect(await late.next()).toMatchObject({ type: 'error', code: 'expired' });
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

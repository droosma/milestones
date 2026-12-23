import { SELF, runDurableObjectAlarm } from 'cloudflare:test';
import { env } from 'cloudflare:workers';
import { describe, expect, it } from 'vitest';

import { viewFor } from '@milestones/engine';

import { MAX_OPEN_GAMES, claimOpenGame } from '../src/openGames.js';
import { hashSeed } from '../src/shuffle.js';
import {
  type SignedIn,
  connectAs,
  createRoom,
  dealtRoom,
  nextOf,
  readStorage,
  signIn,
  upgrade,
} from './helpers.js';

/** A player who is at the limit of open games. */
async function fullPlayer(): Promise<SignedIn> {
  const player = await signIn('Cy');
  for (let i = 0; i < MAX_OPEN_GAMES; i++) {
    const row = { gameId: `${player.id}-${i}`, playerId: player.id, openedAt: Date.now() };
    await claimOpenGame(env.DB, { ...row, mode: 'express' });
  }
  return player;
}

describe('GET /api/games/:id', () => {
  it('seats both players and deals each their own hand', async () => {
    const { gameId, host, stub } = await createRoom();
    const creator = await connectAs(gameId, host);
    creator.join();
    expect(await creator.next()).toEqual({ type: 'joined', seat: 0, gameId, opponentName: null });
    const waiting = await readStorage(stub);
    expect(waiting.game).toBeUndefined();
    expect(waiting.alarm).not.toBeNull();

    const bo = await signIn('Bo');
    const guest = await connectAs(gameId, bo);
    guest.join();
    expect(await nextOf(guest, 'joined')).toMatchObject({ seat: 1, gameId });

    const states = [await nextOf(creator, 'state'), await nextOf(guest, 'state')] as const;
    const { room, game, alarm } = await readStorage(stub);
    expect(alarm).toBe(game!.deadline);
    const version = env.CF_VERSION.id;
    expect(room.seats).toEqual([
      { playerId: host.id, name: 'Ana', connected: true, graceUsed: false, version },
      { playerId: bo.id, name: 'Bo', connected: true, graceUsed: false, version },
    ]);
    expect(game).toMatchObject({ pausedRemaining: null, graceDeadline: null });
    expect(game!.deadline).not.toBeNull();
    expect(game!.state.profileId).toBe('express');
    for (const seat of [0, 1] as const) {
      expect(states[seat]).toEqual({
        type: 'state',
        view: viewFor(game!.state, seat),
        seats: [
          { name: 'Ana', connected: true, graceUsed: false, graceEndsAt: null },
          { name: 'Bo', connected: true, graceUsed: false, graceEndsAt: null },
        ],
        deadline: game!.deadline,
        paused: false,
        pausedRemaining: null,
        seedHash: await hashSeed(game!.seed),
      });
      expect(states[seat].view.you).toBe(seat);
      expect(states[seat].view.hand.map((card) => card.id)).toEqual(
        game!.state.players[seat].hand.map((card) => card.id),
      );
    }
  });

  it('sends the current state to a seat that rejoins after the deal', async () => {
    const { gameId, stub, players, joined, guestState } = await dealtRoom();
    const { game } = await readStorage(stub);

    const again = await connectAs(gameId, players[1]);
    again.join();

    expect(await again.next()).toEqual(joined);
    expect(await again.next()).toEqual(guestState);
    expect((await readStorage(stub)).game).toEqual(game);
  });

  it('deals for a guest who joins before the creator only once the creator does', async () => {
    const { gameId, host, stub } = await createRoom();
    const guest = await connectAs(gameId, await signIn('Bo'));
    guest.join();
    expect(await nextOf(guest, 'joined')).toMatchObject({ seat: 1, opponentName: 'Ana' });
    expect((await readStorage(stub)).game).toBeUndefined();

    const creator = await connectAs(gameId, host);
    creator.join();
    await nextOf(creator, 'joined');

    expect((await nextOf(creator, 'state')).view.you).toBe(0);
    expect((await nextOf(guest, 'state')).view.you).toBe(1);
  });

  it('answers room-full and closes the socket', async () => {
    const { gameId } = await dealtRoom();
    const client = await connectAs(gameId, await signIn('Cy'));

    client.join();

    expect(await client.next()).toMatchObject({ type: 'error', code: 'room-full' });
    expect(await client.closed).toBe(1008);
  });

  it('ignores a second join from a refused client and keeps the players connected', async () => {
    const { gameId, stub, creator, guest } = await dealtRoom();
    const before = await readStorage(stub);
    const client = await connectAs(gameId, await signIn('Cy'));

    client.join();
    client.join();

    await nextOf(client, 'error');
    expect(await client.closed).toBe(1008);
    // A reset of the room would have dropped the seated sockets.
    for (const player of [creator, guest]) {
      player.join();
      expect(await player.next()).toMatchObject({ type: 'error', code: 'bad-message' });
    }
    expect(await readStorage(stub)).toEqual(before);
  });

  it('leaves seat 1 and the alarm alone for a join that follows a refused one', async () => {
    const { gameId, stub } = await createRoom();
    const client = await connectAs(gameId, await fullPlayer());

    client.join();
    client.join();

    await nextOf(client, 'error');
    expect(await client.closed).toBe(1008);
    const { room, alarm } = await readStorage(stub);
    expect(room.seats[1].playerId).toBeNull();
    expect(alarm).not.toBeNull();
    const guest = await connectAs(gameId, await signIn('Bo'));
    guest.join();
    await nextOf(guest, 'joined');
  });

  it('answers expired for a room that no longer exists', async () => {
    const gameId = env.GAME_ROOM.newUniqueId().toString();
    const client = await connectAs(gameId, await signIn());

    client.join();

    expect(await client.next()).toMatchObject({ type: 'error', code: 'expired' });
    expect(await client.closed).toBe(1008);
  });

  it('tells the waiting creator when the room expires', async () => {
    const { gameId, host, stub } = await createRoom();
    const creator = await connectAs(gameId, host);
    creator.join();
    await nextOf(creator, 'joined');

    expect(await runDurableObjectAlarm(stub)).toBe(true);

    expect(await creator.next()).toMatchObject({ type: 'error', code: 'expired' });
    expect(await creator.closed).toBe(1008);
  });

  it.each([
    ['another message', JSON.stringify({ type: 'draw', source: 'pile' })],
    ['text that is not JSON', 'join'],
    ['a binary frame', new ArrayBuffer(4)],
  ])('answers not-joined for %s before the join', async (_case, data) => {
    const { gameId, host } = await createRoom();
    const client = await connectAs(gameId, host);

    client.send(data);

    expect(await client.next()).toMatchObject({ type: 'error', code: 'not-joined' });
    client.join();
    await nextOf(client, 'joined');
  });

  it('does not give a joined socket a second seat', async () => {
    const { gameId, host, stub } = await createRoom();
    const creator = await connectAs(gameId, host);
    creator.join();
    await nextOf(creator, 'joined');

    creator.join();

    expect(await creator.next()).toMatchObject({ type: 'error', code: 'bad-message' });
    expect((await readStorage(stub)).room.seats[1].playerId).toBeNull();
  });

  it('answers 404 for a malformed id', async () => {
    expect((await upgrade('not-an-id')).status).toBe(404);
  });

  it('answers 404 without an upgrade', async () => {
    const { gameId } = await createRoom();

    const response = await SELF.fetch(`https://example.com/api/games/${gameId}`);

    expect(response.status).toBe(404);
  });
});

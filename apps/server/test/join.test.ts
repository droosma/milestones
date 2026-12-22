import { SELF, runDurableObjectAlarm } from 'cloudflare:test';
import { env } from 'cloudflare:workers';
import { describe, expect, it } from 'vitest';

import { viewFor } from '@milestones/engine';

import { hashSeed } from '../src/shuffle.js';
import { connect, createRoom, dealtRoom, nextOf, readStorage, upgrade } from './helpers.js';

describe('GET /api/games/:id', () => {
  it('seats both players and deals each their own hand', async () => {
    const { gameId, token, stub } = await createRoom();
    const creator = await connect(gameId);
    creator.join(token, 'Ana');
    expect(await creator.next()).toEqual({ type: 'joined', seat: 0, token, gameId });
    const waiting = await readStorage(stub);
    expect(waiting.game).toBeUndefined();
    expect(waiting.alarm).not.toBeNull();

    const guest = await connect(gameId);
    guest.join(null);
    const joined = await nextOf(guest, 'joined');
    expect(joined).toMatchObject({ seat: 1, gameId });
    expect(joined.token).not.toBe(token);

    const states = [await nextOf(creator, 'state'), await nextOf(guest, 'state')] as const;
    const { room, game, alarm } = await readStorage(stub);
    expect(alarm).toBe(game!.deadline);
    expect(room.seats).toEqual([
      { playerId: null, token, name: 'Ana', connected: true, graceUsed: false },
      { playerId: null, token: joined.token, name: 'Bo', connected: true, graceUsed: false },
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
    const { gameId, stub, joined, guestState } = await dealtRoom();
    const { game } = await readStorage(stub);

    const again = await connect(gameId);
    again.join(joined.token);

    expect(await again.next()).toEqual(joined);
    expect(await again.next()).toEqual(guestState);
    expect((await readStorage(stub)).game).toEqual(game);
  });

  it('deals for a guest who joins before the creator connects', async () => {
    const { gameId, token } = await createRoom();
    const guest = await connect(gameId);
    guest.join(null);
    await nextOf(guest, 'joined');
    expect((await nextOf(guest, 'state')).view.you).toBe(1);

    const creator = await connect(gameId);
    creator.join(token, 'Ana');
    await nextOf(creator, 'joined');

    expect((await nextOf(creator, 'state')).view.you).toBe(0);
  });

  it.each([
    ['room-full', null],
    ['unknown-token', 'nope'],
  ] as const)('answers %s and closes the socket', async (code, token) => {
    const { gameId } = await dealtRoom();
    const client = await connect(gameId);

    client.join(token);

    expect(await client.next()).toMatchObject({ type: 'error', code });
    expect(await client.closed).toBe(1008);
  });

  it.each([
    ['a second join', null],
    ['a join after an unknown token', 'nope'],
  ])('ignores %s from a refused client and keeps the players connected', async (_case, token) => {
    const { gameId, stub, creator, guest, joined } = await dealtRoom();
    const before = await readStorage(stub);
    const client = await connect(gameId);

    client.join(token);
    client.join(null);

    await nextOf(client, 'error');
    expect(await client.closed).toBe(1008);
    // A reset of the room would have dropped the seated sockets.
    for (const player of [creator, guest]) {
      player.join(joined.token);
      expect(await player.next()).toMatchObject({ type: 'error', code: 'bad-message' });
    }
    expect(await readStorage(stub)).toEqual(before);
  });

  it('leaves seat 1 and the alarm alone for a join that follows a refused one', async () => {
    const { gameId, stub } = await createRoom();
    const client = await connect(gameId);

    client.join('nope');
    client.join(null);

    await nextOf(client, 'error');
    expect(await client.closed).toBe(1008);
    const { room, alarm } = await readStorage(stub);
    expect(room.seats[1].token).toBeNull();
    expect(alarm).not.toBeNull();
    const guest = await connect(gameId);
    guest.join(null);
    await nextOf(guest, 'joined');
  });

  it('answers expired for a room that no longer exists', async () => {
    const gameId = env.GAME_ROOM.newUniqueId().toString();
    const client = await connect(gameId);

    client.join(null);

    expect(await client.next()).toMatchObject({ type: 'error', code: 'expired' });
    expect(await client.closed).toBe(1008);
  });

  it('tells the waiting creator when the room expires', async () => {
    const { gameId, token, stub } = await createRoom();
    const creator = await connect(gameId);
    creator.join(token, 'Ana');
    await nextOf(creator, 'joined');

    expect(await runDurableObjectAlarm(stub)).toBe(true);

    expect(await creator.next()).toMatchObject({ type: 'error', code: 'expired' });
    expect(await creator.closed).toBe(1008);
  });

  it.each([
    ['another message', JSON.stringify({ type: 'draw', source: 'pile' })],
    ['a join without a name', JSON.stringify({ type: 'join', token: null })],
    ['text that is not JSON', 'join'],
    ['a binary frame', new ArrayBuffer(4)],
  ])('answers not-joined for %s before the join', async (_case, data) => {
    const { gameId } = await createRoom();
    const client = await connect(gameId);

    client.send(data);

    expect(await client.next()).toMatchObject({ type: 'error', code: 'not-joined' });
    client.join(null);
    await nextOf(client, 'joined');
  });

  it('does not give a joined socket a second seat', async () => {
    const { gameId, token, stub } = await createRoom();
    const creator = await connect(gameId);
    creator.join(token, 'Ana');
    await nextOf(creator, 'joined');

    creator.join(null);

    expect(await creator.next()).toMatchObject({ type: 'error', code: 'bad-message' });
    expect((await readStorage(stub)).room.seats[1].token).toBeNull();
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

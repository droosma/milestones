import { runInDurableObject } from 'cloudflare:test';
import { describe, expect, it } from 'vitest';

import { type PlayerIndex, faceOf, other, viewFor } from '@milestones/engine';

import { listEvents } from '../src/storage.js';
import { connect, createRoom, dealtRoom, nextOf, readStorage } from './helpers.js';

type Room = Awaited<ReturnType<typeof dealtRoom>>;
type Client = Room['creator'];

const readLog = (stub: Room['stub']) =>
  runInDurableObject(stub, async (_room, state) =>
    listEvents(state.storage).map((row) => JSON.parse(row.json) as unknown),
  );

/** A dealt room with the clients of the player on turn and of the other one. */
async function turnRoom() {
  const room = await dealtRoom();
  const current: PlayerIndex = room.creatorState.view.current;
  const clients = [room.creator, room.guest] as const;
  return { ...room, current, player: clients[current], opponent: clients[other(current)] };
}

/** Reads the `events` and the `state` that every move sends to a client. */
async function nextMove(client: Client) {
  const { events } = await nextOf(client, 'events');
  const { view } = await nextOf(client, 'state');
  return { events, view };
}

describe('game intents', () => {
  it('advances both clients through a draw and a discard', async () => {
    const { stub, creator, guest, player, current } = await turnRoom();

    player.send(JSON.stringify({ type: 'draw', source: 'pile' }));
    const drawn = [await nextMove(creator), await nextMove(guest)] as const;

    const { hand } = (await readStorage(stub)).game!.state.players[current];
    const card = hand.find((candidate) => faceOf(candidate, 'color').kind !== 'block')!;
    player.send(JSON.stringify({ type: 'discard', cardId: card.id }));
    const discarded = [await nextMove(creator), await nextMove(guest)] as const;

    const { state } = (await readStorage(stub)).game!;
    expect(state.current).toBe(other(current));
    const drew = [expect.objectContaining({ type: 'drew', player: current, source: 'pile' })];
    const discard = [{ type: 'discarded', player: current, cardId: card.id }];
    for (const seat of [0, 1] as const) {
      expect(drawn[seat].events).toEqual(drew);
      expect(drawn[seat].view).toMatchObject({ current, step: 'play' });
      expect(discarded[seat].events).toEqual(discard);
      expect(discarded[seat].view).toEqual(viewFor(state, seat));
    }
    // The log keeps what the player who moved may see: nothing is filtered out.
    expect(await readLog(stub)).toEqual([drawn[current].events, discard]);
  });

  it('refuses a move out of turn to the sender only and changes nothing', async () => {
    const { stub, player, opponent } = await turnRoom();
    const before = await readStorage(stub);

    opponent.send(JSON.stringify({ type: 'draw', source: 'pile' }));

    expect(await opponent.next()).toMatchObject({ type: 'error', code: 'not-your-turn' });
    expect(await readStorage(stub)).toEqual(before);
    expect(await readLog(stub)).toEqual([]);
    // The next message of the player on turn is their own move, not the error.
    player.send(JSON.stringify({ type: 'draw', source: 'pile' }));
    await nextMove(player);
    await nextMove(opponent);
  });

  it.each([0, 1] as const)('ends the game when seat %i resigns', async (seat) => {
    const room = await dealtRoom();
    const clients = [room.creator, room.guest] as const;

    clients[seat].send(JSON.stringify({ type: 'resign' }));

    for (const client of clients) {
      const { events, view } = await nextMove(client);
      expect(events).toEqual([{ type: 'gameEnded', winner: other(seat) }]);
      expect(view).toMatchObject({ status: 'finished', winner: other(seat), endReason: 'resign' });
      await nextOf(client, 'gameOver');
    }
    clients[seat].send(JSON.stringify({ type: 'resign' }));
    expect(await clients[seat].next()).toMatchObject({ type: 'error', code: 'game-over' });
  });

  it.each([
    { type: 'draw', source: 'pile' },
    { type: 'layDown', groups: [] },
    { type: 'hit', cardId: 0, owner: 0, meldIndex: 0 },
    { type: 'discard', cardId: 0 },
    { type: 'resign' },
  ])('answers not-started for $type before the deal', async (intent) => {
    const { gameId, token, stub } = await createRoom();
    const creator = await connect(gameId);
    creator.join(token, 'Ana');
    await nextOf(creator, 'joined');

    creator.send(JSON.stringify(intent));

    expect(await creator.next()).toMatchObject({ type: 'error', code: 'not-started' });
    expect((await readStorage(stub)).game).toBeUndefined();
    expect(await readLog(stub)).toEqual([]);
  });

  it.each([
    ['text that is not JSON', 'draw'],
    ['a message with a missing field', JSON.stringify({ type: 'discard' })],
    ['a rematch', JSON.stringify({ type: 'rematch' })],
    ['a binary frame', new ArrayBuffer(4)],
  ])('answers bad-message for %s from a player', async (_case, data) => {
    const { stub, player } = await turnRoom();
    const before = await readStorage(stub);

    player.send(data);

    expect(await player.next()).toMatchObject({ type: 'error', code: 'bad-message' });
    expect(await readStorage(stub)).toEqual(before);
  });
});

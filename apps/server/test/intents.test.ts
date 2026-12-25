import { runInDurableObject } from 'cloudflare:test';
import { describe, expect, it } from 'vitest';

import {
  type PlayerIndex,
  createDeck,
  faceOf,
  formMeld,
  duelOpponent,
  viewFor,
} from '@milestones/engine';

import { putGame } from '../src/storage.js';
import {
  connectAs,
  createRoom,
  dealtRoom,
  nextOf,
  readLog,
  readStorage,
  getGame,
} from './helpers.js';

type Room = Awaited<ReturnType<typeof dealtRoom>>;
type Client = Room['creator'];

/** A dealt room with the clients of the player on turn and of the other one. */
async function turnRoom() {
  const room = await dealtRoom();
  const current: PlayerIndex = room.creatorState.view.current;
  const clients = [room.creator, room.guest] as const;
  return {
    ...room,
    current,
    player: clients[current as 0 | 1],
    opponent: clients[duelOpponent(current, 2) as 0 | 1],
  };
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

    const { hand } = (await readStorage(stub)).game!.state.players[current]!;
    const card = hand.find((candidate) => faceOf(candidate, 'color').kind !== 'block')!;
    player.send(JSON.stringify({ type: 'discard', cardId: card.id }));
    const discarded = [await nextMove(creator), await nextMove(guest)] as const;

    const { state } = (await readStorage(stub)).game!;
    expect(state.current).toBe(duelOpponent(current, 2));
    const drew = [expect.objectContaining({ type: 'drew', player: current, source: 'pile' })];
    const discard = [{ type: 'discarded', player: current, cardId: card.id }];
    for (const seat of [0, 1] as const) {
      expect(drawn[seat].events).toEqual(drew);
      expect(drawn[seat].view).toMatchObject({ current, step: 'play' });
      expect(discarded[seat].events).toEqual(discard);
      expect(discarded[seat].view).toEqual(viewFor(state, seat));
    }
    // The log keeps what the player who moved may see: nothing is filtered out.
    expect(await readLog(stub)).toEqual([
      // Not `current`: a Block as the first discard gives the other player the turn.
      { type: 'deal', starter: state.handStarter },
      {
        type: 'move',
        seat: current,
        intent: { type: 'draw', source: 'pile' },
        events: drawn[current as 0 | 1].events,
      },
      {
        type: 'move',
        seat: current,
        intent: { type: 'discard', cardId: card.id },
        events: discard,
      },
    ]);
  });

  it('logs the card groups of a lay-down and the end of a hit on a run', async () => {
    const { stub, player, current } = await turnRoom();
    // A hand with the run of 4 that the player needs and a card that extends it.
    // Amber 1 to 4, teal 5 and a card that stays, so that nobody goes out.
    const deck = createDeck('express');
    await runInDurableObject(stub, async (_room, state) => {
      const game = (await getGame(state.storage))!;
      game.state.step = 'play';
      game.state.players[current]!.milestone = 5;
      game.state.players[current]!.hand = [0, 1, 2, 3, 16, 8].map((id) => deck[id]!);
      await putGame(state.storage, game);
    });
    const layDown = { type: 'layDown', groups: [{ cardIds: [0, 1, 2, 3], runStart: 1 }] };
    const hit = { type: 'hit', cardId: 16, owner: current, meldIndex: 0, end: 'high' };

    player.send(JSON.stringify(layDown));
    await nextMove(player);
    player.send(JSON.stringify(hit));
    await nextMove(player);

    expect((await readLog(stub)).slice(1)).toMatchObject([
      { type: 'move', seat: current, intent: layDown, events: [{ type: 'laidDown' }] },
      { type: 'move', seat: current, intent: hit, events: [{ type: 'hit', cardId: 16 }] },
    ]);
  });

  it('adds a pair to a run of pairs, logs it and tells both players', async () => {
    const { stub, player, opponent, current } = await turnRoom();
    // Two 9s, 10s and 11s, and a card that stays.
    const deck = createDeck('express');
    const two = (value: number) => cardsOf(value).slice(0, 2);
    const cardsOf = (value: number) =>
      deck.filter((card) => {
        const face = faceOf(card, 'color');
        return face.kind === 'number' && face.value === value;
      });
    const laid = [...two(9), ...two(10)];
    const [first, second] = two(11);
    await runInDurableObject(stub, async (_room, state) => {
      const game = (await getGame(state.storage))!;
      game.state.step = 'play';
      const run = formMeld({ kind: 'pairRun', size: 4 }, laid, 'color');
      if (!run.ok) throw new Error(run.error);
      Object.assign(game.state.players[current]!, {
        laidDown: true,
        melds: [run.value],
        hand: [first!, second!, deck[0]!],
      });
      await putGame(state.storage, game);
    });
    const hit = {
      type: 'hit',
      cardId: first!.id,
      secondCardId: second!.id,
      owner: current,
      meldIndex: 0,
    };

    player.send(JSON.stringify(hit));

    const event = { type: 'hit', cardId: first!.id, secondCardId: second!.id };
    expect((await nextMove(player)).events).toMatchObject([event]);
    expect((await nextMove(opponent)).events).toMatchObject([event]);
    expect((await readLog(stub)).slice(1)).toMatchObject([
      { type: 'move', seat: current, intent: hit, events: [event] },
    ]);
  });

  it('refuses a move out of turn to the sender only and changes nothing', async () => {
    const { stub, player, opponent } = await turnRoom();
    const before = await readStorage(stub);

    opponent.send(JSON.stringify({ type: 'draw', source: 'pile' }));

    expect(await opponent.next()).toMatchObject({ type: 'error', code: 'not-your-turn' });
    expect(await readStorage(stub)).toEqual(before);
    expect(await readLog(stub)).toMatchObject([{ type: 'deal' }]);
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
      expect(events).toEqual([{ type: 'gameEnded', winner: duelOpponent(seat, 2) }]);
      expect(view).toMatchObject({
        status: 'finished',
        winner: duelOpponent(seat, 2),
        endReason: 'resign',
      });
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
    const { gameId, host, stub } = await createRoom();
    const creator = await connectAs(gameId, host);
    creator.join();
    await nextOf(creator, 'joined');

    creator.send(JSON.stringify(intent));

    expect(await creator.next()).toMatchObject({ type: 'error', code: 'not-started' });
    expect((await readStorage(stub)).game).toBeUndefined();
    expect(await readLog(stub)).toEqual([]);
  });

  it.each([
    ['text that is not JSON', 'draw'],
    ['a message with a missing field', JSON.stringify({ type: 'discard' })],
    ['a binary frame', new ArrayBuffer(4)],
  ])('answers bad-message for %s from a player', async (_case, data) => {
    const { stub, player } = await turnRoom();
    const before = await readStorage(stub);

    player.send(data);

    expect(await player.next()).toMatchObject({ type: 'error', code: 'bad-message' });
    expect(await readStorage(stub)).toEqual(before);
  });
});

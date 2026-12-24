// How the last hand ended, for a player who joins after it did.
import { runInDurableObject } from 'cloudflare:test';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { getGame, putGame } from '../src/storage.js';

import { nextOf, rejoin, runningRoom } from './helpers.js';

afterEach(() => {
  vi.restoreAllMocks();
});

type Room = Awaited<ReturnType<typeof runningRoom>>;
type Seated = Room['onTurn'];

/** Leaves the player on turn with one card and discards it, which ends the
 *  hand. Returns the events that the player got. */
async function goOut({ stub }: Room, { client, seat }: Seated) {
  const cardId = await runInDurableObject(stub, async (_room, state) => {
    const game = (await getGame(state.storage))!;
    const player = game.state.players[seat]!;
    player.hand = player.hand.slice(0, 1);
    game.state.current = seat;
    game.state.step = 'play';
    await putGame(state.storage, game);
    return player.hand[0]!.id;
  });
  client.send(JSON.stringify({ type: 'discard', cardId }));
  const { events } = await nextOf(client, 'events');
  const state = await nextOf(client, 'state');
  return { events, state };
}

describe('a join of a running game', () => {
  it('has no hand end in the first hand', async () => {
    const { gameId, onTurn, creatorState } = await runningRoom();
    expect(creatorState).not.toHaveProperty('lastHandEnd');

    const again = await rejoin(gameId, onTurn.player);

    expect(again.state).not.toHaveProperty('lastHandEnd');
  });

  it('tells a player who was away how the hand ended', async () => {
    const room = await runningRoom();
    const { gameId, onTurn, waiting } = room;
    waiting.client.close();
    await nextOf(onTurn.client, 'state');
    const live = await goOut(room, onTurn);
    expect(live.state).not.toHaveProperty('lastHandEnd');

    const back = await rejoin(gameId, waiting.player);
    const seen = await nextOf(onTurn.client, 'state');
    const again = await rejoin(gameId, onTurn.player);

    // The same events as the live message, so the same numbers for both seats.
    expect(live.events.map((event) => event.type)).toEqual([
      'discarded',
      'wentOut',
      'handEnded',
      'handStarted',
    ]);
    expect(back.state.lastHandEnd).toEqual(live.events);
    expect(again.state.lastHandEnd).toEqual(live.events);
    // Only the socket that joins gets it.
    expect(seen).not.toHaveProperty('lastHandEnd');
  });

  it('has only the last of two hands that ended while away', async () => {
    const room = await runningRoom();
    const { gameId, onTurn, waiting } = room;
    waiting.client.close();
    await nextOf(onTurn.client, 'state');
    await goOut(room, onTurn);
    const last = await goOut(room, onTurn);

    const back = await rejoin(gameId, waiting.player);

    expect(back.state.view.handNumber).toBe(3);
    expect(back.state.lastHandEnd).toEqual(last.events);
  });
});

describe('the parts of the points', () => {
  it('are sent to both players, add up and come back on a join, without cards', async () => {
    const room = await runningRoom();
    const { gameId, onTurn, waiting } = room;
    const live = await goOut(room, onTurn);
    const other = await nextOf(waiting.client, 'events');

    const ended = live.events.find((event) => event.type === 'handEnded')!;
    expect(other.events.find((event) => event.type === 'handEnded')).toEqual(ended);
    for (const seat of [0, 1] as const) {
      const parts = ended.parts![seat]!;
      expect(parts.reduce((sum, p) => sum + p.count * p.value, 0)).toBe(ended.penalties[seat]!);
      for (const part of parts) {
        expect(Object.keys(part).sort()).toEqual(['count', 'kind', 'value']);
      }
    }
    const back = await rejoin(gameId, waiting.player);
    expect(back.state.lastHandEnd).toEqual(live.events);
  });
});

// Taking back and changing the lay down of a turn, over the socket.
import { runInDurableObject } from 'cloudflare:test';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { allCardIds } from '@milestones/engine';

import { CLAIM_QUIET_MS } from '../src/clock.js';
import { getGame, listEvents, putGame } from '../src/storage.js';

import {
  FIFTH_ODD,
  KEPT,
  ODDS,
  START,
  TURN_MS,
  giveOdds,
  nextOf,
  readStorage,
  rejoin,
  runningRoom,
  setClock,
} from './helpers.js';

afterEach(() => {
  vi.restoreAllMocks();
});

type Room = Awaited<ReturnType<typeof runningRoom>>;

const groups = [{ cardIds: ODDS }];
const layDown = { type: 'layDown', groups };
const takeBack = { type: 'takeBack' };
const change = { type: 'changeLayDown', groups: [{ cardIds: [...ODDS, FIFTH_ODD] }] };

async function room(): Promise<Room> {
  const running = await runningRoom();
  await giveOdds(running.stub);
  return running;
}

/** Sends a move of the player on turn and returns what both see of it. */
async function move({ onTurn, waiting }: Room, intent: object) {
  onTurn.client.send(JSON.stringify(intent));
  const read = async (client: Room['creator']) => ({
    events: (await nextOf(client, 'events')).events,
    state: await nextOf(client, 'state'),
  });
  return { mine: await read(onTurn.client), theirs: await read(waiting.client) };
}

const hit = (game: Room) => ({
  type: 'hit',
  cardId: FIFTH_ODD,
  owner: game.onTurn.seat,
  meldIndex: 0,
});

describe('take back and change', () => {
  it('takes the cards back and tells the opponent nothing more', async () => {
    const game = await room();
    const laid = await move(game, layDown);
    expect(laid.mine.state.view.takeBack).toEqual({ groups: [ODDS], added: [] });
    expect(laid.theirs.state.view).not.toHaveProperty('takeBack');
    await move(game, hit(game));

    const { mine, theirs } = await move(game, takeBack);

    expect(theirs.events).toEqual([{ type: 'tookBack', player: game.onTurn.seat }]);
    expect(mine.state.view.hand.map(({ id }) => id)).toEqual([...ODDS, FIFTH_ODD, KEPT]);
    expect(mine.state.view.players[game.onTurn.seat]).toMatchObject({
      laidDown: false,
      melds: [],
    });
    expect(game.waiting.client.frames.join()).not.toContain('beforeLayDown');
    expect(game.onTurn.client.frames.join()).not.toContain('beforeLayDown');
  });

  it('can change after a reconnect, and the log replays to the same game', async () => {
    const game = await room();
    await move(game, layDown);

    const again = await rejoin(game.gameId, game.onTurn.player);
    expect(again.state.view.takeBack).toEqual({ groups: [ODDS], added: [] });
    again.send(JSON.stringify(change));
    expect((await nextOf(again, 'events')).events.map(({ type }) => type)).toEqual([
      'tookBack',
      'laidDown',
    ]);
    const { view } = await nextOf(again, 'state');
    expect(view.takeBack).toEqual({ groups: [[...ODDS, FIFTH_ODD]], added: [] });

    const { game: stored } = await readStorage(game.stub);
    expect(new Set(allCardIds(stored!.state)).size).toBe(54);
  });

  it('gives no new time, however often the lay down changes', async () => {
    const game = await room();
    await move(game, layDown);

    for (const at of [50_000, 59_000, 61_000, 90_000]) {
      setClock(START + at);
      for (const intent of [takeBack, layDown, hit(game), change]) {
        expect((await move(game, intent)).mine.state.deadline).toBe(START + TURN_MS);
      }
    }
    // The quiet time starts no new time either: the other player may end it.
    expect(START + 90_000 + CLAIM_QUIET_MS).toBeGreaterThan(START + TURN_MS);
    game.waiting.client.send(JSON.stringify({ type: 'claimTimeout' }));
    expect((await nextOf(game.waiting.client, 'events')).events).toMatchObject([
      { type: 'gameEnded' },
    ]);
  });

  it('gives the next turn its full time', async () => {
    const game = await room();
    await move(game, layDown);
    setClock(START + 61_000);
    await move(game, takeBack);

    const { mine } = await move(game, { type: 'discard', cardId: KEPT });

    expect(mine.state.deadline).toBe(START + 61_000 + TURN_MS);
    expect((await readStorage(game.stub)).game).not.toHaveProperty('tookBack');
  });

  it('refuses the opponent, the time after the discard and a game stored before', async () => {
    const game = await room();
    await move(game, layDown);
    game.waiting.client.send(JSON.stringify(takeBack));
    expect(await nextOf(game.waiting.client, 'error')).toMatchObject({ code: 'not-your-turn' });

    // As an earlier version stored it.
    await runInDurableObject(game.stub, async (_room, { storage }) => {
      const stored = (await getGame(storage))!;
      delete stored.state.beforeLayDown;
      await putGame(storage, stored);
    });
    game.onTurn.client.send(JSON.stringify(change));
    expect(await nextOf(game.onTurn.client, 'error')).toMatchObject({
      code: 'nothing-to-take-back',
    });

    await move(game, { type: 'discard', cardId: KEPT });
    game.onTurn.client.send(JSON.stringify(takeBack));
    expect(await nextOf(game.onTurn.client, 'error')).toMatchObject({ code: 'not-your-turn' });
  });

  it('logs each intent with its events', async () => {
    const game = await room();
    await move(game, layDown);
    await move(game, change);
    await move(game, takeBack);

    const entries = await runInDurableObject(game.stub, async (_room, { storage }) =>
      listEvents(storage).map(({ entry }) => entry),
    );
    expect(entries.slice(1)).toMatchObject([
      { type: 'move', intent: layDown },
      { type: 'move', intent: change },
      { type: 'move', intent: takeBack },
    ]);
  });
});

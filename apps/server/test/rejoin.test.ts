import { runInDurableObject } from 'cloudflare:test';
import { afterEach, describe, expect, it, vi } from 'vitest';

import type { PlayerIndex } from '@milestones/engine';

import {
  START,
  TURN_MS,
  connectAs,
  nextOf,
  readStorage,
  rejoin,
  runningRoom as running,
  setClock,
} from './helpers.js';

afterEach(() => {
  vi.restoreAllMocks();
});

describe('a rejoin', () => {
  it('gives the hand back while the time of the turn runs on', async () => {
    const { gameId, onTurn, waiting } = await running();
    setClock(START + TURN_MS - 12_000);
    onTurn.client.close();
    await nextOf(waiting.client, 'state');

    const back = START + TURN_MS - 12_000 + 5_000;
    setClock(back);
    const again = await rejoin(gameId, onTurn.player);

    expect(again.joined).toMatchObject({ seat: onTurn.seat });
    expect(again.state.view.hand).toEqual(onTurn.state.view.hand);
    expect(again.state).toMatchObject({ deadline: START + TURN_MS });
    const seen = await nextOf(waiting.client, 'state');
    expect(seen).toMatchObject({ deadline: START + TURN_MS });
    expect(seen.seats[onTurn.seat]!.connected).toBe(true);
  });
});

describe('a second socket for a connected seat', () => {
  it('replaces the first one', async () => {
    const { gameId, stub, onTurn } = await running();

    const again = await rejoin(gameId, onTurn.player);

    expect(await onTurn.client.closed).toBe(4000);
    expect(again.state.view.hand).toEqual(onTurn.state.view.hand);
    expect(again.state).toMatchObject({ deadline: START + TURN_MS });
    const stored = await readStorage(stub);
    expect(stored.room.seats[onTurn.seat]).toMatchObject({ connected: true });
    expect(stored.game).toMatchObject({ deadline: START + TURN_MS });
  });

  it('is no drop when the close of the replaced socket arrives', async () => {
    const { gameId, stub, onTurn } = await running();
    await runInDurableObject(stub, async (room, state) => {
      const [first] = state
        .getWebSockets()
        .filter((ws) => (ws.deserializeAttachment() as { seat: PlayerIndex }).seat === onTurn.seat);
      const client = await connectAs(gameId, onTurn.player);
      client.join();
      await nextOf(client, 'joined');

      await room.webSocketClose!(first!);
    });

    const { room } = await readStorage(stub);
    expect(room.seats[onTurn.seat]).toMatchObject({ connected: true });
  });

  it('counts as a drop when it closes itself', async () => {
    const { gameId, onTurn, waiting } = await running();
    const again = await rejoin(gameId, onTurn.player);
    again.close();

    const state = await nextOf(waiting.client, 'state');

    expect(state).toMatchObject({ view: { status: 'playing' } });
    expect(state.seats[onTurn.seat]).toMatchObject({ connected: false });
  });
});

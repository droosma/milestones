import { runInDurableObject } from 'cloudflare:test';
import { afterEach, describe, expect, it, vi } from 'vitest';

import type { PlayerIndex } from '@milestones/engine';

import {
  START,
  TURN_MS,
  connect,
  nextOf,
  readStorage,
  rejoin,
  runningRoom as running,
  setClock,
} from './helpers.js';

afterEach(() => {
  vi.restoreAllMocks();
});

describe('a rejoin in time', () => {
  it('gives the hand back and resumes the turn with the time left', async () => {
    const { gameId, onTurn, waiting } = await running();
    setClock(START + TURN_MS - 12_000);
    onTurn.client.close();
    await nextOf(waiting.client, 'state');

    const back = START + TURN_MS - 12_000 + 5_000;
    setClock(back);
    const again = await rejoin(gameId, onTurn.token);

    expect(again.joined).toMatchObject({ seat: onTurn.seat, token: onTurn.token });
    expect(again.state.view.hand).toEqual(onTurn.state.view.hand);
    expect(again.state).toMatchObject({ paused: false, deadline: back + 12_000 });
    const seen = await nextOf(waiting.client, 'state');
    expect(seen).toMatchObject({ paused: false, deadline: back + 12_000 });
    expect(seen.seats[onTurn.seat].connected).toBe(true);
  });
});

describe('a second socket for a connected seat', () => {
  it('replaces the first one without using the grace', async () => {
    const { gameId, stub, onTurn } = await running();

    const again = await rejoin(gameId, onTurn.token);

    expect(await onTurn.client.closed).toBe(4000);
    expect(again.state.view.hand).toEqual(onTurn.state.view.hand);
    expect(again.state).toMatchObject({ paused: false, deadline: START + TURN_MS });
    const stored = await readStorage(stub);
    expect(stored.room.seats[onTurn.seat]).toMatchObject({ connected: true, graceUsed: false });
    expect(stored.game).toMatchObject({ deadline: START + TURN_MS, graceDeadline: null });
  });

  it('is no drop when the close of the replaced socket arrives', async () => {
    const { gameId, stub, onTurn } = await running();
    await runInDurableObject(stub, async (room, state) => {
      const [first] = state
        .getWebSockets()
        .filter((ws) => (ws.deserializeAttachment() as { seat: PlayerIndex }).seat === onTurn.seat);
      const client = await connect(gameId);
      client.join(onTurn.token);
      await nextOf(client, 'joined');

      await room.webSocketClose!(first!);
    });

    const { room } = await readStorage(stub);
    expect(room.seats[onTurn.seat]).toMatchObject({ connected: true, graceUsed: false });
  });

  it('gets the reconnect window when it drops itself', async () => {
    const { gameId, onTurn, waiting } = await running();
    const again = await rejoin(gameId, onTurn.token);
    again.close();

    const state = await nextOf(waiting.client, 'state');

    expect(state).toMatchObject({ view: { status: 'playing' }, paused: true });
    expect(state.seats[onTurn.seat]).toMatchObject({ connected: false, graceUsed: true });
  });
});

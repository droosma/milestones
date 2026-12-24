// A room in the middle of a game, as the server stored it before it took any
// number of seats (`stored-before.json`): a deploy must not stop the game.
import { runInDurableObject } from 'cloudflare:test';
import { afterEach, expect, it, vi } from 'vitest';

import { replay } from '../src/replay.js';
import { type LoggedEntry, type Room, type StoredGame, appendEvent } from '../src/storage.js';
import { START, dealtRoom, nextOf, readLog, readStorage, rejoin, setClock } from './helpers.js';
import stored from './stored-before.json';

afterEach(() => vi.restoreAllMocks());

const before = stored as unknown as { room: Room; game: StoredGame; log: LoggedEntry[] };
const entries = before.log as unknown as LoggedEntry['entry'][];

it('reads the old move log', () => {
  expect(replay(before.room.mode, before.game.seed, entries)).toEqual({
    ok: true,
    value: before.game.state,
  });
});

it('goes on with the old stored room', async () => {
  setClock(START);
  const { gameId, stub, players } = await dealtRoom();
  await runInDurableObject(stub, async (_room, { storage }) => {
    const seats = before.room.seats.map((seat, index) => ({
      ...seat,
      playerId: players[index]!.id,
    }));
    await storage.put('room', { ...before.room, gameId, seats });
    await storage.put('game', before.game);
    storage.sql.exec('DELETE FROM events');
    for (const entry of entries) {
      appendEvent(storage, START, entry);
    }
  });

  const seat = before.game.state.current;
  const client = await rejoin(gameId, players[seat as 0 | 1]);
  expect(client.state.view.takeBack).toBeDefined();

  client.send(JSON.stringify({ type: 'takeBack' }));
  await nextOf(client, 'events');
  await nextOf(client, 'state');
  client.send(JSON.stringify({ type: 'resign' }));
  await nextOf(client, 'events');
  await nextOf(client, 'state');
  const over = await nextOf(client, 'gameOver');

  expect(over.summary.hands).toBe(before.game.state.handNumber - 1);
  expect(over.handPenalties).toHaveLength(before.game.state.handNumber - 1);
  expect((await readStorage(stub)).room.summaries).toHaveLength(2);
  expect(await readLog(stub)).toHaveLength(entries.length + 2);
});

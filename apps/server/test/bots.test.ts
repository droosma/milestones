import { runInDurableObject } from 'cloudflare:test';
import { env } from 'cloudflare:workers';
import { describe, expect, it } from 'vitest';

import { PROFILES, type ProfileId } from '@milestones/engine';

import type { InitBody } from '../src/room.js';
import { hashSeed } from '../src/shuffle.js';
import { listEvents } from '../src/storage.js';
import { connectBot } from './botClient.js';
import { signIn } from './helpers.js';

/** A whole game is many round trips, far more than the default timeout allows
 *  on a slow machine. */
const GAME_TIMEOUT_MS = 120_000;

/** Creates the room with a fixed id, which `POST /api/games` cannot do. */
async function createGame(name: string, mode: ProfileId) {
  const id = env.GAME_ROOM.idFromName(name);
  const stub = env.GAME_ROOM.get(id);
  const players = [await signIn('Ana'), await signIn('Bo')] as const;
  const seat = { playerId: players[0].id, name: 'Ana' };
  const init: InitBody = { mode, seats: [seat], rematchOf: null };
  const response = await stub.fetch('https://room/init', {
    method: 'POST',
    body: JSON.stringify(init),
  });
  expect(response.status).toBe(204);
  return { gameId: id.toString(), players, stub };
}

const games = (Object.keys(PROFILES) as ProfileId[]).flatMap((mode) =>
  [1, 2].map((game) => ({ mode, game })),
);

describe('bot against bot', () => {
  it.each(games)(
    'finishes $mode game $game over WebSockets',
    async ({ mode, game }) => {
      const { gameId, players, stub } = await createGame(`bots-${mode}-${game}`, mode);

      const bots = [await connectBot(gameId, players[0]), await connectBot(gameId, players[1])];
      const [first, second] = await Promise.all(bots.map((bot) => bot.done));

      expect(first!.errors).toBe(0);
      expect(second!.errors).toBe(0);
      expect(second!.winner).toBe(first!.winner);
      for (const result of [first!, second!]) {
        expect(await hashSeed(result.seed)).toBe(result.seedHash);
      }
      const rows = await runInDurableObject(stub, (_room, state) => listEvents(state.storage));
      expect(rows[0]!.entry.type).toBe('deal');
      const lastMove = rows.at(-1)!.entry;
      expect(lastMove.type).toBe('move');
      expect('events' in lastMove && lastMove.events.at(-1)?.type).toBe('gameEnded');
      const times = rows.map((row) => row.at);
      expect(times).toEqual([...times].sort((a, b) => a - b));
    },
    GAME_TIMEOUT_MS,
  );
});

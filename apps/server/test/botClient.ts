import { env } from 'cloudflare:workers';
import { expect } from 'vitest';

import { type PlayerIndex, type ProfileId, chooseAction } from '@milestones/engine';

import type { InitBody } from '../src/room.js';
import { type SignedIn, connectAs, signIn } from './helpers.js';

type BotResult = { winner: PlayerIndex; seed: string; seedHash: string; errors: number };

export type BotHandle = { done: Promise<BotResult> };

/** A player over a WebSocket that answers every `state` on its own turn with
 *  `chooseAction`; `done` resolves with the result of the game. */
export async function connectBot(gameId: string, player: SignedIn): Promise<BotHandle> {
  const client = await connectAs(gameId, player);
  client.join();

  async function play(): Promise<BotResult> {
    let seedHash = '';
    let errors = 0;
    for (;;) {
      const message = await client.next();
      if (message.type === 'state') {
        seedHash = message.seedHash!; // a state is only sent after the deal
        const { view } = message;
        if (view.status === 'playing' && view.current === view.you) {
          client.send(JSON.stringify(chooseAction(view)));
        }
      } else if (message.type === 'error') {
        errors += 1;
        // No new state follows a refused move: resign, so the game still ends.
        client.send(JSON.stringify({ type: 'resign' }));
      } else if (message.type === 'gameOver') {
        return { winner: message.winner, seed: message.seed, seedHash, errors };
      }
    }
  }

  return { done: play() };
}

/** A whole game is many round trips, far more than the default timeout allows
 *  on a slow machine. */
export const GAME_TIMEOUT_MS = 120_000;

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

/** Plays a whole game of two bots over WebSockets in the room of that name. */
export async function playBotGame(name: string, mode: ProfileId) {
  const { gameId, players, stub } = await createGame(name, mode);
  const bots = [await connectBot(gameId, players[0]), await connectBot(gameId, players[1])];
  const [first, second] = await Promise.all(bots.map((bot) => bot.done));
  return { stub, results: [first!, second!] as const };
}

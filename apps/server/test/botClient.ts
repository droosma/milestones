import { type PlayerIndex, chooseAction } from '@milestones/engine';

import { connect } from './helpers.js';

type BotResult = { winner: PlayerIndex; seed: string; seedHash: string; errors: number };

export type BotHandle = { done: Promise<BotResult> };

/** A player over a WebSocket that answers every `state` on its own turn with
 *  `chooseAction`; `done` resolves with the result of the game. */
export async function connectBot(
  gameId: string,
  token: string | null,
  name: string,
): Promise<BotHandle> {
  const client = await connect(gameId);
  client.join(token, name);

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

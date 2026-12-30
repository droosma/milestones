import { SELF } from 'cloudflare:test';
import { describe, expect, expectTypeOf, it } from 'vitest';

import type { GameId, ModeId } from '@milestones/engine';
import type { Intent, ServerMessage } from '@milestones/protocol';

import { SERVER_GAMES } from '../src/play.js';
import { ORIGIN, connectAs, signIn } from './helpers.js';

const OWN_INTENTS: Record<GameId, Intent[]> = {
  milestones: [
    { type: 'draw', source: 'pile' },
    { type: 'draw', source: 'discard' },
    { type: 'layDown', groups: [] },
    { type: 'takeBack' },
    { type: 'changeLayDown', groups: [] },
    { type: 'hit', cardId: 0, owner: 0, meldIndex: 0 },
    { type: 'discard', cardId: 0 },
  ],
  pileup: [
    { type: 'draw' },
    { type: 'play', cardId: 0 },
    { type: 'keep' },
    { type: 'take' },
    { type: 'call' },
    { type: 'catch' },
  ],
  dozen: [
    { type: 'draw' },
    { type: 'takeDiscard', slot: 0 },
    { type: 'place', slot: 0 },
    { type: 'flip', slot: 0 },
  ],
  stepup: [
    { type: 'build', from: { kind: 'own' }, onto: 0 },
    { type: 'endTurn', cardId: 0, pile: 0 },
    { type: 'endTurnEmpty' },
  ],
};

const ROOMS: [ModeId, GameId][] = [
  ['express', 'pileup'],
  ['flip', 'pileup'],
  ['standard', 'pileup'],
  ['pileup', 'milestones'],
  ['express', 'dozen'],
  ['dozen', 'milestones'],
  ['express', 'stepup'],
  ['stepup', 'dozen'],
];

async function refusal(client: Awaited<ReturnType<typeof connectAs>>, intent: Intent) {
  client.send(JSON.stringify(intent));
  for (;;) {
    const reply = (await client.next()) as ServerMessage;
    if (reply.type === 'error') return reply.code;
  }
}

describe('the games of the server', () => {
  it.each(ROOMS)('a room of %s refuses each intent of %s', async (mode, other) => {
    const ana = await signIn('Ana');
    const response = await SELF.fetch(`${ORIGIN}/api/games`, {
      method: 'POST',
      headers: { cookie: ana.cookie, origin: ORIGIN },
      body: JSON.stringify({ mode, opponent: 'bot' }),
    });
    const { gameId } = await response.json<{ gameId: string }>();
    const client = await connectAs(gameId, ana);
    client.join();

    for (const intent of OWN_INTENTS[other]) {
      expect(await refusal(client, intent), JSON.stringify(intent)).toBe('wrong-step');
    }
  });

  it('has an entry for every game', () => {
    expectTypeOf<keyof typeof SERVER_GAMES>().toEqualTypeOf<GameId>();
  });
});

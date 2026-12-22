import { runInDurableObject } from 'cloudflare:test';
import { describe, expect, it } from 'vitest';

import { PROFILES, type ProfileId } from '@milestones/engine';

import { hashSeed } from '../src/shuffle.js';
import { listEvents } from '../src/storage.js';
import { GAME_TIMEOUT_MS, playBotGame } from './botClient.js';

const games = (Object.keys(PROFILES) as ProfileId[]).flatMap((mode) =>
  [1, 2].map((game) => ({ mode, game })),
);

describe('bot against bot', () => {
  it.each(games)(
    'finishes $mode game $game over WebSockets',
    async ({ mode, game }) => {
      const { stub, results } = await playBotGame(`bots-${mode}-${game}`, mode);
      const [first, second] = results;

      expect(first.errors).toBe(0);
      expect(second.errors).toBe(0);
      expect(second.winner).toBe(first.winner);
      for (const result of results) {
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

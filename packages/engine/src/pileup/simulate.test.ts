import { describe, expect, it } from 'vitest';
import { simulatePileGame } from './simulate.js';
import { type PileState, pileActiveSeats } from './state.js';
import { pileViewFor } from './view.js';

const GAMES = 500;

function shownIds(value: unknown, found: number[] = []): number[] {
  if (value !== null && typeof value === 'object') {
    const { id, face, playable } = value as Record<string, unknown>;
    if (typeof id === 'number' && face !== undefined) {
      found.push(id);
    }
    if (Array.isArray(playable)) {
      found.push(...(playable as number[]));
    }
    Object.values(value).forEach((child) => shownIds(child, found));
  }
  return found;
}

function hiddenShown(state: PileState): number {
  return pileActiveSeats(state).reduce<number>((count, seat) => {
    const open = new Set(state.players[seat]!.hand.map((card) => card.id));
    open.add(state.discardPile[state.discardPile.length - 1]!.id);
    return count + shownIds(pileViewFor(state, seat)).filter((id) => !open.has(id)).length;
  }, 0);
}

describe('simulated games of Pile-up', () => {
  it.each([2, 3, 4, 5, 6])(
    'end with all cards and show no hidden card, %i players',
    (players) => {
      let hidden = 0;
      for (let game = 0; game < GAMES; game++) {
        const result = simulatePileGame(`property-${players}-${game}`, {
          players,
          passOn: game % 5 !== 0,
          onState: (state) => {
            hidden += hiddenShown(state);
          },
        });
        expect(result.final.status).toBe('finished');
        expect(result.final.players[result.winner]!.points).toBeGreaterThanOrEqual(500);
      }
      expect(hidden).toBe(0);
    },
    600_000,
  );

  it('plays a race as one hand, unless nobody could go on', () => {
    const result = simulatePileGame('race', { players: 4, race: true });
    expect(result.hands).toBe(1);
  });

  it('gives the same game for the same seed', () => {
    expect(simulatePileGame('again', { players: 3 })).toEqual(
      simulatePileGame('again', { players: 3 }),
    );
  });

  it('stops a game that does not end in time', () => {
    expect(() => simulatePileGame('short', { maxActions: 1 })).toThrow('did not finish');
  });
});

import { describe, expect, it } from 'vitest';
import { simulateDozenGame } from './simulate.js';
import { type DozenState, dozenActiveSeats } from './state.js';
import { dozenViewFor } from './view.js';

const GAMES = 300;

function shownIds(value: unknown, found: number[] = []): number[] {
  if (value !== null && typeof value === 'object') {
    const { id } = value as Record<string, unknown>;
    if (typeof id === 'number') {
      found.push(id);
    }
    Object.values(value).forEach((child) => shownIds(child, found));
  }
  return found;
}

function hiddenShown(state: DozenState): number {
  const open = new Set(
    state.players.flatMap((player) =>
      player.grid.flatMap((slot) => (slot?.up ? [slot.card.id] : [])),
    ),
  );
  open.add(state.discardPile[state.discardPile.length - 1]!.id);
  return dozenActiveSeats(state).reduce<number>((count, seat) => {
    const own = seat === state.current ? state.drawn?.id : undefined;
    const ids = shownIds(dozenViewFor(state, seat));
    return count + ids.filter((id) => !open.has(id) && id !== own).length;
  }, 0);
}

describe('simulated games of Blind Dozen', () => {
  it.each([2, 3, 4, 5, 6])(
    'end with all cards and show no hidden card, %i players',
    (players) => {
      let hidden = 0;
      for (let game = 0; game < GAMES; game++) {
        const result = simulateDozenGame(`property-${players}-${game}`, {
          players,
          onState: (state) => {
            hidden += hiddenShown(state);
          },
        });
        expect(result.final.status).toBe('finished');
        const points = result.final.players.map((player) => player.points);
        expect(Math.max(...points)).toBeGreaterThanOrEqual(100);
        expect(points[result.winner]).toBe(Math.min(...points));
      }
      expect(hidden).toBe(0);
    },
    600_000,
  );

  it('plays a race as one hand, unless the fewest points are tied', () => {
    const result = simulateDozenGame('race', { players: 4, race: true });
    expect(result.final.status).toBe('finished');
    expect(result.hands).toBe(1);
  });

  it('gives the same game for the same seed', () => {
    expect(simulateDozenGame('again', { players: 3 })).toEqual(
      simulateDozenGame('again', { players: 3 }),
    );
  });

  it('stops a game that does not end in time', () => {
    expect(() => simulateDozenGame('short', { maxActions: 1 })).toThrow('did not finish');
  });
});

import { describe, expect, it } from 'vitest';
import { simulateStepupGame } from './simulate.js';
import { type StepupState, stepupActiveSeats } from './state.js';
import { stepupViewFor } from './view.js';

const GAMES = 300;

function shownIds(value: unknown, found: number[] = []): number[] {
  if (value !== null && typeof value === 'object') {
    const { id, cardId } = value as Record<string, unknown>;
    for (const shown of [id, cardId]) {
      if (typeof shown === 'number') {
        found.push(shown);
      }
    }
    Object.values(value).forEach((child) => shownIds(child, found));
  }
  return found;
}

function hiddenShown(state: StepupState): number {
  const open = new Set(
    [
      ...state.players.flatMap((player) => [...player.discards.flat(), ...player.pile.slice(-1)]),
      ...state.building.flatMap((cards) => cards.slice(-1)),
    ].map((card) => card.id),
  );
  return stepupActiveSeats(state).reduce<number>((count, seat) => {
    const own = new Set(state.players[seat]!.hand.map((card) => card.id));
    const ids = shownIds(stepupViewFor(state, seat));
    return count + ids.filter((id) => !open.has(id) && !own.has(id)).length;
  }, 0);
}

describe('simulated games of Step-up', () => {
  it.each([2, 3, 4, 5, 6])(
    'end with all cards and show no hidden card, %i players',
    (players) => {
      let hidden = 0;
      for (let game = 0; game < GAMES; game++) {
        const result = simulateStepupGame(`property-${players}-${game}`, {
          players,
          onState: (state) => {
            hidden += hiddenShown(state);
          },
        });
        expect(result.final.status).toBe('finished');
        expect(result.hands).toBe(1);
      }
      expect(hidden).toBe(0);
    },
    600_000,
  );

  it('plays a race to the end', () => {
    const result = simulateStepupGame('race', { players: 4, race: true });
    expect(result.final).toMatchObject({ status: 'finished', race: true });
  });

  it('gives the same game for the same seed', () => {
    expect(simulateStepupGame('again', { players: 3 })).toEqual(
      simulateStepupGame('again', { players: 3 }),
    );
  });

  it('stops a game that does not end in time', () => {
    expect(() => simulateStepupGame('short', { maxActions: 1 })).toThrow('did not finish');
  });
});

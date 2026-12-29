import { describe, expect, it } from 'vitest';
import { BOT_LEVELS, type BotLevel } from '../../bot/level.js';
import { seedRng, shuffle } from '../../rng.js';
import { type DozenState, dozenActiveSeats } from '../state.js';
import { dozenViewFor } from '../view.js';
import { chooseDozenAction } from './index.js';
import { playBots, winShare } from './test-helpers.js';

const GAMES = 200;
const MATCHES = 300;

function hidden(state: DozenState): DozenState {
  const top = state.discardPile.at(-1)!;
  const unseen = [
    ...state.players.flatMap((player) =>
      player.grid.flatMap((slot) => (slot && !slot.up ? [slot.card] : [])),
    ),
    ...state.drawPile,
    ...state.discardPile.slice(0, -1),
  ];
  const [pool] = shuffle(unseen, seedRng('other'));
  return {
    ...state,
    rng: seedRng('other'),
    players: state.players.map((player) => ({
      ...player,
      grid: player.grid.map((slot) => slot && (slot.up ? slot : { card: pool.pop()!, up: false })),
    })),
    drawPile: pool.splice(0, state.drawPile.length),
    discardPile: [...pool, top],
  };
}

describe('whole games of the bot of Blind Dozen', () => {
  it.each(BOT_LEVELS)(
    'end without an illegal move at 2 to 6 players on %s',
    (level) => {
      for (let game = 0; game < GAMES; game++) {
        const levels = Array<BotLevel>(2 + (game % 5)).fill(level);
        const { final } = playBots(`legal-${game}`, levels, { race: game % 4 === 0 });
        expect(final.status).toBe('finished');
      }
    },
    60_000,
  );

  it('tells how long a game of two normal bots is', () => {
    let turns = 0;
    let hands = 0;
    for (let game = 0; game < GAMES; game++) {
      const result = playBots(`length-${game}`, ['normal', 'normal']);
      turns += result.turns;
      hands += result.final.handNumber;
    }
    console.log(`two normal bots: ${turns / GAMES} turns in ${hands / GAMES} hands a game`);
    expect(turns / GAMES).toBeLessThan(300);
  });
});

describe('the choice of the bot of Blind Dozen', () => {
  it('stays the same when everything its seat cannot see changes', () => {
    let compared = 0;
    for (const level of BOT_LEVELS) {
      playBots(`blind-${level}`, [level, level, level, level], {
        onState: (state) => {
          for (const seat of dozenActiveSeats(state)) {
            const view = dozenViewFor(state, seat);
            const other = dozenViewFor(hidden(state), seat);
            expect(chooseDozenAction(other, level)).toEqual(chooseDozenAction(view, level));
            compared += 1;
          }
        },
      });
    }
    expect(compared).toBeGreaterThan(100);
  });
});

describe('the levels of Blind Dozen', () => {
  it.each([
    ['normal', 'easy', 2, 0.9],
    ['normal', 'easy', 4, 0.9],
    ['hard', 'normal', 2, 0.7],
    ['hard', 'normal', 4, 0.65],
  ] as const)(
    'let %s win more games than %s with %i players',
    (strong, weak, players, floor) => {
      const share = winShare(strong, weak, players, MATCHES);
      console.log(`${strong} against ${weak}, ${players} players: ${(share * 100).toFixed(1)}%`);
      expect(share).toBeGreaterThan(floor);
    },
    60_000,
  );
});

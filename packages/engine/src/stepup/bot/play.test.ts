import { describe, expect, it } from 'vitest';
import { BOT_LEVELS, type BotLevel } from '../../bot/level.js';
import { seedRng, shuffle } from '../../rng.js';
import { type StepupState, stepupActiveSeats } from '../state.js';
import { stepupViewFor } from '../view.js';
import { chooseStepupAction } from './index.js';
import { playBots } from './test-helpers.js';

const GAMES = 200;

function hidden(state: StepupState, seat: number): StepupState {
  const unseen = [
    ...state.players.flatMap((player, other) => [
      ...(other === seat ? [] : player.hand),
      ...player.pile.slice(0, -1),
    ]),
    ...state.drawPile,
    ...state.aside,
  ];
  const [pool] = shuffle(unseen, seedRng('other'));
  const deal = (count: number) => pool.splice(0, count);
  return {
    ...state,
    rng: seedRng('other'),
    players: state.players.map((player, other) => ({
      ...player,
      hand: other === seat ? player.hand : deal(player.hand.length),
      pile: [...deal(Math.max(player.pile.length - 1, 0)), ...player.pile.slice(-1)],
    })),
    drawPile: deal(state.drawPile.length),
    aside: deal(state.aside.length),
  };
}

describe('whole games of the bot of Step-up', () => {
  it.each(BOT_LEVELS)(
    'end without an illegal move at 2 to 6 players on %s',
    (level) => {
      for (let game = 0; game < GAMES; game++) {
        const levels = Array<BotLevel>(2 + (game % 5)).fill(level);
        const { final } = playBots(`legal-${game}`, levels, { race: game % 4 === 0 });
        expect(final.status).toBe('finished');
      }
    },
    600_000,
  );

  it('tells how long a game of two normal bots is', () => {
    let turns = 0;
    for (let game = 0; game < GAMES; game++) {
      turns += playBots(`length-${game}`, ['normal', 'normal']).turns;
    }
    console.log(`two normal bots: ${turns / GAMES} turns a game`);
    expect(turns / GAMES).toBeLessThan(300);
  }, 60_000);
});

describe('the choice of the bot of Step-up', () => {
  it('stays the same when everything its seat cannot see changes', () => {
    let compared = 0;
    for (const level of BOT_LEVELS) {
      playBots(`blind-${level}`, [level, level, level, level], {
        onState: (state) => {
          for (const seat of stepupActiveSeats(state)) {
            const view = stepupViewFor(state, seat);
            const other = stepupViewFor(hidden(state, seat), seat);
            expect(chooseStepupAction(other, level)).toEqual(chooseStepupAction(view, level));
            compared += 1;
          }
        },
      });
    }
    expect(compared).toBeGreaterThan(100);
  }, 60_000);
});

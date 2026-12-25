import { describe, expect, it } from 'vitest';
import { BOT_LEVELS, type BotLevel } from '../../bot/level.js';
import { seedRng } from '../../rng.js';
import { createPileDeck } from '../cards.js';
import { type PileState, pileActiveSeats } from '../state.js';
import { pileViewFor } from '../view.js';
import { choosePileAction } from './index.js';
import { playBots, winShare } from './test-helpers.js';

const GAMES = 300;
const HANDS = 8000;
const POINTS_GAMES = 2000;

describe('whole games of the bot', () => {
  it.each(BOT_LEVELS)(
    'have no illegal move at 2 to 6 players on %s',
    (level) => {
      for (let game = 0; game < GAMES; game++) {
        const levels = Array<BotLevel>(2 + (game % 5)).fill(level);
        const final = playBots(`legal-${game}`, levels, {
          passOn: game % 7 !== 0,
          race: game % 3 === 0,
        });
        expect(final.status).toBe('finished');
      }
    },
    60_000,
  );
});

function hidden(state: PileState, seat: number): PileState {
  const pool = createPileDeck().filter(
    (card) =>
      card.id !== state.discardPile.at(-1)!.id &&
      !state.players[seat]!.hand.some((own) => own.id === card.id),
  );
  pool.reverse();
  return {
    ...state,
    rng: seedRng('other'),
    players: state.players.map((player, other) =>
      other === seat ? player : { ...player, hand: pool.splice(0, player.hand.length) },
    ),
    drawPile: pool.splice(0, state.drawPile.length),
    discardPile: [...pool, state.discardPile.at(-1)!],
  };
}

describe('the choice of the bot', () => {
  it('stays the same when everything its seat cannot see changes', () => {
    let compared = 0;
    for (const level of BOT_LEVELS) {
      playBots(`blind-${level}`, [level, level, level, level], {
        onState: (state) => {
          for (const seat of pileActiveSeats(state)) {
            const view = pileViewFor(state, seat);
            const other = pileViewFor(hidden(state, seat), seat);
            expect(choosePileAction(other, level)).toEqual(choosePileAction(view, level));
            compared += 1;
          }
        },
      });
    }
    expect(compared).toBeGreaterThan(100);
  });
});

describe('the levels of Pile-up', () => {
  it.each([
    ['normal', 'easy', 2],
    ['normal', 'easy', 4],
    ['hard', 'normal', 2],
    ['hard', 'normal', 4],
  ] as const)(
    'let %s win more hands than %s with %i players',
    (strong, weak, players) => {
      const share = winShare(strong, weak, players, HANDS);
      console.log(`${strong} against ${weak}, ${players} players: ${(share * 100).toFixed(1)}%`);
      expect(share).toBeGreaterThan(0.515);
    },
    60_000,
  );

  it('let hard win more points games than normal with 2 players', () => {
    const share = winShare('hard', 'normal', 2, POINTS_GAMES, { race: false });
    console.log(`hard against normal, points games: ${(share * 100).toFixed(1)}%`);
    expect(share).toBeGreaterThan(0.67);
  }, 60_000);
});

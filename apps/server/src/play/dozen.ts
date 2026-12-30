import {
  type DozenState,
  type PlayerIndex,
  applyDozenAction,
  applyDozenForfeit,
  dozenActiveSeats,
  dozenViewFor,
  newDozenGame,
  rankPlaces,
} from '@milestones/engine';

import { BOT_DELAY_MS } from '../clock.js';
import { type ServerGame, bot, defineEngine } from './engine.js';

const engine = defineEngine({
  // The engine chooses the starter itself, by the cards that lie face up.
  deal: (seed, _starter, options) => newDozenGame(seed, options),
  intents: ['draw', 'takeDiscard', 'place', 'flip', 'resign'],
  drawsFrom: false,
  apply(state, seat, intent) {
    return applyDozenAction(
      state as DozenState,
      seat,
      intent.type === 'draw' ? { type: 'draw' } : intent,
    );
  },
  view: (state, seat) => dozenViewFor(state as DozenState, seat),
  forfeit: (state) => applyDozenForfeit(state as DozenState),
  botMove(game, level, seat) {
    const action = bot.chooseDozen(dozenViewFor(game.state as DozenState, seat), level);
    if (action === null || action.type === 'leave') {
      throw new Error('the bot has no move');
    }
    return action;
  },
  plainMoves(state, seat) {
    const { step, players } = state as DozenState;
    if (step === 'choose') {
      return [{ type: 'draw' }];
    }
    return [{ type: 'place', slot: players[seat]!.grid.findIndex((slot) => slot !== null) }];
  },
  endsTurn: (events) =>
    events.some((event) => event.type === 'turnEnded' || event.type === 'handStarted'),
  botDelay: () => BOT_DELAY_MS,
  notePickups: (picked) => picked,
});

/** By points, the fewest first; who left comes last. */
function places(state: DozenState): number[] {
  const stayed = dozenActiveSeats(state);
  return rankPlaces(
    state.players.map(({ points }, seat) => ({
      winner: seat === state.winner,
      milestone: Number(stayed.includes(seat as PlayerIndex)),
      penalty: points,
    })),
  );
}

export const dozenGame: ServerGame = {
  engine: () => engine,
  places: (state) => places(state as DozenState),
  starter: (state) => (state as DozenState).current,
  options: [],
  countsMilestones: false,
};

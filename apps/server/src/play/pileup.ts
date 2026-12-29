import {
  type PileState,
  type PlayerIndex,
  applyPileAction,
  applyPileForfeit,
  newPileGame,
  pileActiveSeats,
  pilePoints,
  pileViewFor,
  rankPlaces,
} from '@milestones/engine';

import { BOT_DELAY_MS } from '../clock.js';
import { type ServerGame, bot, defineEngine } from './engine.js';

/** How long the bot waits while a player of Pile-up can be caught, so
 *  that people can call or catch first. */
export const EXPOSED_BOT_DELAY_MS = 2500;

const engine = defineEngine({
  deal: (seed, starter, options) => newPileGame(seed, starter, options),
  intents: ['draw', 'play', 'keep', 'take', 'call', 'catch', 'resign'],
  drawsFrom: false,
  apply(state, seat, intent) {
    switch (intent.type) {
      case 'draw':
        return applyPileAction(state as PileState, seat, { type: 'draw' });
      case 'play': {
        const { type, cardId, color, call } = intent;
        return applyPileAction(state as PileState, seat, {
          type,
          cardId,
          ...(color && { color }),
          ...(call !== undefined && { call }),
        });
      }
      default:
        return applyPileAction(state as PileState, seat, intent);
    }
  },
  view: (state, seat) => pileViewFor(state as PileState, seat),
  forfeit: (state) => applyPileForfeit(state as PileState),
  botMove(game, level, seat) {
    const action = bot.choosePile(pileViewFor(game.state as PileState, seat), level);
    if (action === null || action.type === 'leave') {
      throw new Error('the bot has no move');
    }
    return action;
  },
  plainMoves(state) {
    const { penalty, step } = state as PileState;
    if (penalty !== null) {
      return [{ type: 'take' }];
    }
    return [{ type: step === 'drawn' ? 'keep' : 'draw' }];
  },
  endsTurn: (events) =>
    events.some((event) => event.type === 'turnEnded' || event.type === 'handStarted'),
  botDelay: (state) =>
    (state as PileState).exposed === null ? BOT_DELAY_MS : EXPOSED_BOT_DELAY_MS,
  notePickups: (picked) => picked,
});

/** By points, the most first; in a race by the points left in the hand, the
 *  fewest first, and who left comes last. */
function places(state: PileState): number[] {
  const stayed = pileActiveSeats(state);
  return rankPlaces(
    state.players.map(({ hand, points }, seat) => ({
      winner: seat === state.winner,
      milestone: state.race ? Number(stayed.includes(seat as PlayerIndex)) : points,
      penalty: state.race ? hand.reduce((sum, card) => sum + pilePoints(card.face), 0) : 0,
    })),
  );
}

export const pileUpGame: ServerGame = {
  engine: () => engine,
  owns: (state) => !('profileId' in state),
  places: (state) => places(state as PileState),
  options: ['passOn'],
  countsMilestones: false,
};

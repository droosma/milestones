import {
  type PlayerIndex,
  type StepupState,
  applyStepupAction,
  applyStepupForfeit,
  newStepupGame,
  rankPlaces,
  stepupActiveSeats,
  stepupViewFor,
} from '@milestones/engine';

import { BOT_DELAY_MS } from '../clock.js';
import { type ServerGame, bot, defineEngine } from './engine.js';

const engine = defineEngine({
  // The engine draws the starter by lot itself.
  deal: (seed, _starter, options) => newStepupGame(seed, options),
  intents: ['build', 'endTurn', 'endTurnEmpty', 'resign'],
  drawsFrom: false,
  apply: (state, seat, intent) => applyStepupAction(state as StepupState, seat, intent),
  view: (state, seat) => stepupViewFor(state as StepupState, seat),
  forfeit: (state) => applyStepupForfeit(state as StepupState),
  botMove(game, level, seat) {
    const action = bot.chooseStepup(stepupViewFor(game.state as StepupState, seat), level);
    if (action === null || action.type === 'leave') {
      throw new Error('the bot has no move');
    }
    return action;
  },
  plainMoves(state, seat) {
    const [card] = (state as StepupState).players[seat]!.hand;
    return [card ? { type: 'endTurn', cardId: card.id, pile: 0 } : { type: 'endTurnEmpty' }];
  },
  endsTurn: (events) => events.some((event) => event.type === 'turnEnded'),
  botDelay: () => BOT_DELAY_MS,
  notePickups: (picked) => picked,
});

function places(state: StepupState): number[] {
  const stayed = stepupActiveSeats(state);
  return rankPlaces(
    state.players.map(({ pile }, seat) => ({
      winner: seat === state.winner,
      milestone: Number(stayed.includes(seat as PlayerIndex)),
      penalty: pile.length,
    })),
  );
}

export const stepupGame: ServerGame = {
  engine: () => engine,
  places: (state) => places(state as StepupState),
  starter: (state) => (state as StepupState).handStarter,
  options: [],
  countsMilestones: false,
};

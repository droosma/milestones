import {
  type GameEvent,
  type GameState,
  type PlayerIndex,
  type ProfileId,
  applyAction,
  applyTimeoutForfeit,
  getProfile,
  newGame,
  notePickups,
  rankPlaces,
  recall,
  viewFor,
} from '@milestones/engine';

import { BOT_DELAY_MS } from '../clock.js';
import { activeSeats } from './seats.js';
import { type Engine, type ServerGame, bot, defineEngine } from './engine.js';

const engineFor = (mode: ProfileId): Engine =>
  defineEngine({
    deal: (seed, starter, { race, players }) =>
      newGame(mode, seed, starter, { race, ...(players && { players }) }),
    intents: ['draw', 'layDown', 'takeBack', 'changeLayDown', 'hit', 'discard', 'resign'],
    drawsFrom: true,
    apply: (state, seat, intent) =>
      applyAction(
        state as GameState,
        seat,
        intent.type === 'draw' ? { type: 'draw', source: intent.source! } : intent,
      ),
    view: (state, seat) => viewFor(state as GameState, seat),
    forfeit: (state) => applyTimeoutForfeit(state as GameState),
    botMove(game, level, seat) {
      const view = viewFor(game.state as GameState, seat);
      return bot.choose(view, level, recall(view, game.seed, game.picked ?? []));
    },
    /** Draw from the pile, or discard a card, which for a Block in a group also
     *  needs who loses a turn. */
    plainMoves(state, seat) {
      const { step, players } = state as GameState;
      if (step === 'draw') {
        return [{ type: 'draw', source: 'pile' }];
      }
      const cardId = players[seat]!.hand[0]!.id;
      const discard = { type: 'discard' as const, cardId };
      const targets = players.flatMap((_, other) => (other === seat ? [] : [other as PlayerIndex]));
      return [discard, ...targets.map((target) => ({ ...discard, target }))];
    },
    // A discard ends a turn (also a Block, which gives the same player the next
    // one), and so does the deal of a new hand.
    endsTurn: (events) =>
      events.some((event) => event.type === 'discarded' || event.type === 'handStarted'),
    botDelay: () => BOT_DELAY_MS,
    notePickups: (picked, events, seat) => notePickups(picked, events as GameEvent[], seat),
  });

/** By milestones and then points. */
function places(state: GameState): number[] {
  const last = getProfile(state.profileId).milestones.length;
  return rankPlaces(
    state.players.map(({ milestone, penalty }, seat) => ({
      winner: seat === state.winner,
      // Who played the deciding hand had completed the last milestone.
      milestone:
        state.suddenDeath && (state.deciding ?? activeSeats(state)).includes(seat as PlayerIndex)
          ? last
          : milestone,
      penalty,
    })),
  );
}

export const milestonesGame: ServerGame = {
  engine: (mode) => engineFor(mode as ProfileId),
  owns: (state) => 'profileId' in state,
  places: (state) => places(state as GameState),
  options: [],
  countsMilestones: true,
};

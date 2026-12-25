// Bot-versus-bot game simulation (test helper). Plays a full game with
// `chooseAction` driving both players, so every rule works together over many
// turns: the tests and, later, the server tests use it to catch stuck games
// and lost cards. Pure: no I/O, and deterministic for a given seed.

import { type BotLevel, chooseAction, notePickups, recall } from './bot/index.js';
import { type Action, applyAction } from './actions.js';
import { createDeck } from './cards.js';
import { type ProfileId, getProfile } from './profiles.js';
import { nextInt, seedRng } from './rng.js';
import {
  type GameOptions,
  type GameState,
  type PlayerIndex,
  activeSeats,
  allCardIds,
  newGame,
  nextActive,
} from './state.js';
import { viewFor } from './view.js';

export type SimulationResult = {
  winner: PlayerIndex;
  hands: number;
  actions: number;
  turns: number;
  flips: number;
  final: GameState;
};

/** The coin toss of the simulation (DESIGN.md section 6): the starter comes
 *  from the seed, so the same seed always gives the same game. */
function starterFor(seed: string, players: number): PlayerIndex {
  const [starter] = nextInt(seedRng(seed), players);
  return starter as PlayerIndex;
}

/** Plays a full game with `chooseAction` for every player, each at the level
 *  of its seat. Throws if an action is illegal, a card is lost, or the game
 *  passes `maxActions` without finishing. */
export function simulateGame(
  profileId: ProfileId,
  seed: string,
  levels: readonly BotLevel[] = ['normal', 'normal'],
  maxActions = 20000,
  options: GameOptions = {},
): SimulationResult {
  // The deck ids the game must always hold exactly one of each of.
  const expected = new Map<number, number>();
  for (const card of createDeck(getProfile(profileId).deck)) {
    expected.set(card.id, (expected.get(card.id) ?? 0) + 1);
  }
  const players = levels.length;
  let state = newGame(profileId, seed, starterFor(seed, players), { ...options, players });
  let actions = 0;
  let flips = 0;
  let turns = 0;
  // By seat: the cards that player took from the discard pile and still holds.
  const picked: number[][] = levels.map(() => []);

  while (state.status === 'playing') {
    if (state.step === 'hand-over') {
      throw new Error(`hand ${state.handNumber} ended but the game is still playing`);
    }
    if (actions >= maxActions) {
      throw new Error(`the game did not finish within ${maxActions} actions`);
    }

    const player = state.current;
    const view = viewFor(state, player);
    const memory = recall(view, seed, picked[nextActive(player, activeSeats(state))]!);
    const action: Action = chooseAction(view, levels[player]!, memory);
    const result = applyAction(state, player, action);
    if (!result.ok) {
      throw new Error(
        `illegal ${action.type} action by player ${player} in hand ${state.handNumber}: ${result.error}`,
      );
    }

    state = result.value.state;
    actions += 1;
    for (const [seat, ids] of picked.entries()) {
      picked[seat] = notePickups(ids, result.value.events, seat as PlayerIndex);
    }
    for (const event of result.value.events) {
      if (event.type === 'drew') {
        turns += 1;
      }
      if (event.type === 'flipped') {
        flips += 1;
      }
    }

    checkConservation(state, expected);
  }

  const winner = state.winner;
  if (winner === null) {
    throw new Error('the game finished without a winner');
  }

  return { winner, hands: state.handNumber, actions, turns, flips, final: state };
}

/** Checks that every card of the deck is in the game exactly once: no card
 *  is lost or duplicated. `expected` counts the cards of the deck by id.
 *  Throws with the missing and extra ids. */
function checkConservation(state: GameState, expected: ReadonlyMap<number, number>): void {
  const found = new Map(expected);
  for (const id of allCardIds(state)) {
    const count = found.get(id);
    if (count === undefined) {
      throw new Error(`card conservation broken: card ${id} is not in the deck`);
    }
    if (count === 1) {
      found.delete(id);
    } else {
      found.set(id, count - 1);
    }
  }
  if (found.size > 0) {
    throw new Error(`card conservation broken: ${found.size} deck card(s) lost`);
  }
}

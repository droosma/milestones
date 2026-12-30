import { type RngState, nextInt, seedRng } from '../rng.js';
import { type PlayerIndex } from '../state.js';
import { type StepupAction, applyStepupAction } from './actions.js';
import { createStepupDeck } from './cards.js';
import { stepupBuilds } from './rules.js';
import {
  STEPUP_DISCARD_PILES,
  type StepupGameOptions,
  type StepupState,
  allStepupCardIds,
} from './state.js';
import { newStepupGame } from './table.js';

export type StepupSimulationResult = {
  winner: PlayerIndex;
  hands: number;
  actions: number;
  turns: number;
  final: StepupState;
};

export type StepupSimulationOptions = StepupGameOptions & {
  maxActions?: number;
  onState?: (state: StepupState) => void;
};

export function simulateStepupGame(
  seed: string,
  { maxActions = 50000, onState, ...options }: StepupSimulationOptions = {},
): StepupSimulationResult {
  let rng: RngState = seedRng(`${seed}:moves`);
  const pick = <T>(items: readonly T[]): T => {
    const [index, next] = nextInt(rng, items.length);
    rng = next;
    return items[index]!;
  };
  const deckSize = createStepupDeck().length;
  let state = newStepupGame(seed, options);
  let actions = 0;
  let turns = 0;
  onState?.(state);

  while (state.status === 'playing') {
    if (actions >= maxActions) {
      throw new Error(`the game did not finish within ${maxActions} actions`);
    }
    const player = state.current;
    const action = randomMove(state, pick);
    const result = applyStepupAction(state, player, action);
    if (!result.ok) {
      throw new Error(`illegal ${action.type} by player ${player}: ${result.error}`);
    }
    state = result.value.state;
    actions += 1;
    turns += result.value.events.filter((event) => event.type === 'turnEnded').length;
    const ids = allStepupCardIds(state);
    if (ids.length !== deckSize || new Set(ids).size !== deckSize) {
      throw new Error(`card conservation broken after ${actions} actions`);
    }
    onState?.(state);
  }

  return { winner: state.winner!, hands: state.handNumber, actions, turns, final: state };
}

function randomMove(state: StepupState, pick: <T>(items: readonly T[]) => T): StepupAction {
  const { hand } = state.players[state.current]!;
  const builds = stepupBuilds(state, state.current);
  const stays = builds.length === 0 || pick([...Array(10).keys()]) === 0;
  if (!stays) {
    return { type: 'build', ...pick(builds) };
  }
  if (hand.length === 0) {
    return { type: 'endTurnEmpty' };
  }
  return {
    type: 'endTurn',
    cardId: pick(hand).id,
    pile: pick([...Array(STEPUP_DISCARD_PILES).keys()]),
  };
}

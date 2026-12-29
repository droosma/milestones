import { type RngState, nextInt, seedRng } from '../rng.js';
import { type PlayerIndex } from '../state.js';
import { type DozenAction, applyDozenAction } from './actions.js';
import { createDozenDeck } from './cards.js';
import { type DozenGameOptions, type DozenState, allDozenCardIds } from './state.js';
import { newDozenGame } from './table.js';

export type DozenSimulationResult = {
  winner: PlayerIndex;
  hands: number;
  actions: number;
  turns: number;
  final: DozenState;
};

export type DozenSimulationOptions = DozenGameOptions & {
  maxActions?: number;
  onState?: (state: DozenState) => void;
};

export function simulateDozenGame(
  seed: string,
  { maxActions = 50000, onState, ...options }: DozenSimulationOptions = {},
): DozenSimulationResult {
  let rng: RngState = seedRng(`${seed}:moves`);
  const pick = <T>(items: readonly T[]): T => {
    const [index, next] = nextInt(rng, items.length);
    rng = next;
    return items[index]!;
  };
  const deckSize = createDozenDeck().length;
  let state = newDozenGame(seed, options);
  let actions = 0;
  let turns = 0;
  onState?.(state);

  while (state.status === 'playing') {
    if (actions >= maxActions) {
      throw new Error(`the game did not finish within ${maxActions} actions`);
    }
    const player = state.current;
    const action = pick(legalMoves(state));
    const result = applyDozenAction(state, player, action);
    if (!result.ok) {
      throw new Error(`illegal ${action.type} by player ${player}: ${result.error}`);
    }
    state = result.value.state;
    actions += 1;
    turns += result.value.events.filter((event) => event.type === 'turnEnded').length;
    const ids = allDozenCardIds(state);
    if (ids.length !== deckSize || new Set(ids).size !== deckSize) {
      throw new Error(`card conservation broken after ${actions} actions`);
    }
    onState?.(state);
  }

  return { winner: state.winner!, hands: state.handNumber, actions, turns, final: state };
}

function legalMoves(state: DozenState): DozenAction[] {
  const slots = [...state.players[state.current]!.grid.entries()].flatMap(([slot, held]) =>
    held ? [{ slot, up: held.up }] : [],
  );
  if (state.step === 'choose') {
    return [
      { type: 'draw' },
      ...slots.map(({ slot }): DozenAction => ({ type: 'takeDiscard', slot })),
    ];
  }
  return [
    ...slots.map(({ slot }): DozenAction => ({ type: 'place', slot })),
    ...slots.filter(({ up }) => !up).map(({ slot }): DozenAction => ({ type: 'flip', slot })),
  ];
}

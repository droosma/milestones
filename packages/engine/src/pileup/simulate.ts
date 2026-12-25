import { COLORS } from '../cards.js';
import { type RngState, nextInt, seedRng } from '../rng.js';
import { type PlayerIndex } from '../state.js';
import { type PileAction, applyPileAction } from './actions.js';
import { createPileDeck } from './cards.js';
import { type PileGameOptions, type PileState, allPileCardIds, pileActiveSeats } from './state.js';
import { newPileGame } from './table.js';
import { pileViewFor } from './view.js';

export type PileSimulationResult = {
  winner: PlayerIndex;
  hands: number;
  actions: number;
  turns: number;
  final: PileState;
};

export type PileSimulationOptions = PileGameOptions & {
  maxActions?: number;
  onState?: (state: PileState) => void;
};

export function simulatePileGame(
  seed: string,
  { maxActions = 50000, onState, ...options }: PileSimulationOptions = {},
): PileSimulationResult {
  let rng: RngState = seedRng(`${seed}:moves`);
  const pick = <T>(items: readonly T[]): T => {
    const [index, next] = nextInt(rng, items.length);
    rng = next;
    return items[index]!;
  };
  const deckSize = createPileDeck().length;
  const players = options.players ?? 2;
  let state = newPileGame(seed, pick([...Array(players).keys()]) as PlayerIndex, options);
  let actions = 0;
  let turns = 0;
  onState?.(state);

  while (state.status === 'playing') {
    if (actions >= maxActions) {
      throw new Error(`the game did not finish within ${maxActions} actions`);
    }
    const { player, action } = randomMove(state, pick);
    const result = applyPileAction(state, player, action);
    if (!result.ok) {
      throw new Error(`illegal ${action.type} by player ${player}: ${result.error}`);
    }
    state = result.value.state;
    actions += 1;
    turns += result.value.events.filter((event) => event.type === 'turnEnded').length;
    const ids = allPileCardIds(state);
    if (ids.length !== deckSize || new Set(ids).size !== deckSize) {
      throw new Error(`card conservation broken after ${actions} actions`);
    }
    onState?.(state);
  }

  return { winner: state.winner!, hands: state.handNumber, actions, turns, final: state };
}

function randomMove(
  state: PileState,
  pick: <T>(items: readonly T[]) => T,
): { player: PlayerIndex; action: PileAction } {
  if (state.exposed !== null && pick([true, false])) {
    const player = pick(pileActiveSeats(state));
    return { player, action: { type: player === state.exposed ? 'call' : 'catch' } };
  }
  const player = state.current;
  const view = pileViewFor(state, player);
  const plays = view.hand
    .filter((card) => view.playable.includes(card.id))
    .map((card): PileAction => ({
      type: 'play',
      cardId: card.id,
      ...(card.face.color === null && { color: pick(COLORS) }),
      call: pick([true, false]),
    }));
  const otherwise: PileAction['type'] =
    state.penalty !== null ? 'take' : state.step === 'drawn' ? 'keep' : 'draw';
  const rest = { type: otherwise } as PileAction;
  const stays = plays.length === 0 || pick([...Array(10).keys()]) === 0;
  return { player, action: stays ? rest : pick(plays) };
}

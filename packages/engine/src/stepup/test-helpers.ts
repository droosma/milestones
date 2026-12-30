import { type PlayerIndex } from '../state.js';
import { type StepupAction, applyStepupAction } from './actions.js';
import { type StepupCard, createStepupDeck } from './cards.js';
import { type StepupEvent, type StepupState, allStepupCardIds } from './state.js';
import { newStepupGame } from './table.js';

export type Name = number | 'W';

export type Seat = {
  hand?: Name[];
  pile?: Name[];
  discards?: Name[][];
  turns?: number;
};

type Setup = Partial<Omit<StepupState, 'players' | 'building' | 'drawPile' | 'aside'>> & {
  seats: Seat[];
  building?: number[];
  draw?: Name[];
  aside?: Name[];
};

const nameOf = (card: StepupCard): Name => (card.kind === 'wild' ? 'W' : card.value);

export const names = (cards: readonly StepupCard[]): Name[] => cards.map(nameOf);

export function table({ seats, building = [], draw, aside = [], ...rest }: Setup): StepupState {
  const left = createStepupDeck();
  const take = (name: Name): StepupCard => {
    const index = left.findIndex((card) => nameOf(card) === name);
    if (index === -1) {
      throw new Error(`no ${name} left in the deck`);
    }
    return left.splice(index, 1)[0]!;
  };
  const players = seats.map(({ hand = [], pile = [9, 9], discards = [], turns = 0 }) => ({
    hand: hand.map(take),
    pile: pile.map(take).reverse(),
    discards: [0, 1, 2, 3].map((index) => (discards[index] ?? []).map(take)),
    turns,
  }));
  const built = [0, 1, 2, 3].map((index) =>
    Array.from({ length: building[index] ?? 0 }, (_, step) => take(step + 1)),
  );
  const asideCards = aside.map(take);
  const drawPile = draw?.map(take).reverse();
  return {
    ...newStepupGame('table', { players: seats.length }),
    players,
    building: built,
    drawPile: drawPile ?? left.splice(0),
    aside: [...asideCards, ...(drawPile ? left.splice(0) : [])],
    current: 0,
    handStarter: 0,
    stuck: false,
    stalled: 0,
    ...rest,
  };
}

const height = (card: StepupCard): number => (card.kind === 'wild' ? 0 : card.value);

export function bare(setup: Setup): StepupState {
  const state = table({ draw: [], ...setup });
  const spare = state.aside.slice(setup.aside?.length ?? 0);
  const keeper = state.players.length - 1;
  state.aside = state.aside.slice(0, setup.aside?.length ?? 0);
  spare.sort((a, b) => height(a) - height(b));
  state.players[keeper]!.discards[3] = [...spare, ...state.players[keeper]!.discards[3]!];
  return state;
}

export function apply(
  state: StepupState,
  action: StepupAction,
  player: PlayerIndex = state.current,
): { state: StepupState; events: StepupEvent[] } {
  const result = applyStepupAction(state, player, action);
  if (!result.ok) {
    throw new Error(result.error);
  }
  const ids = allStepupCardIds(result.value.state);
  const size = createStepupDeck().length;
  if (ids.length !== size || new Set(ids).size !== size) {
    throw new Error('cards lost');
  }
  return result.value;
}

export function inHand(state: StepupState, name: Name): number {
  const card = state.players[state.current]!.hand.find((held) => nameOf(held) === name);
  if (card === undefined) {
    throw new Error(`no ${name} in the hand`);
  }
  return card.id;
}

export function fromHand(state: StepupState, name: Name, onto = 0) {
  return apply(state, { type: 'build', from: { kind: 'hand', cardId: inHand(state, name) }, onto });
}

export function discard(state: StepupState, name: Name, pile = 0) {
  return apply(state, { type: 'endTurn', cardId: inHand(state, name), pile });
}

import { type Color } from '../cards.js';
import { type PlayerIndex } from '../state.js';
import { type PileAction, applyPileAction } from './actions.js';
import { type PileCard, type PileFace, createPileDeck } from './cards.js';
import { type PileEvent, type PileState, allPileCardIds } from './state.js';
import { newPileGame } from './table.js';

export type Name = string;

const nameOf = (face: PileFace): Name => {
  if (face.color === null) {
    return face.kind;
  }
  return `${face.color}-${face.kind === 'number' ? face.value : face.kind}`;
};

export const names = (cards: readonly PileCard[]): Name[] => cards.map((card) => nameOf(card.face));

type Setup = Partial<Omit<PileState, 'players' | 'discardPile' | 'drawPile'>> & {
  hands: Name[][];
  top: Name;
  draw?: Name[];
};

export function table({ hands, top, draw, ...rest }: Setup): PileState {
  const left = createPileDeck();
  const take = (name: Name): PileCard => {
    const index = left.findIndex((card) => nameOf(card.face) === name);
    if (index === -1) {
      throw new Error(`no ${name} left in the deck`);
    }
    return left.splice(index, 1)[0]!;
  };
  const players = hands.map((hand) => ({ hand: hand.map(take), points: 0 }));
  const topCard = take(top);
  const drawPile = draw === undefined ? left.splice(0) : draw.map(take).reverse();
  return {
    ...newPileGame('table', 0, { players: hands.length }),
    players,
    drawPile,
    discardPile: [...left, topCard],
    color: topCard.face.color as Color | null,
    current: 0,
    handStarter: 0,
    direction: 1,
    penalty: null,
    ...rest,
  };
}

export function idOf(state: PileState, seat: number, name: Name): number {
  const card = state.players[seat]!.hand.find((held) => nameOf(held.face) === name);
  if (card === undefined) {
    throw new Error(`seat ${seat} has no ${name}`);
  }
  return card.id;
}

export function apply(
  state: PileState,
  player: PlayerIndex,
  action: PileAction,
): { state: PileState; events: PileEvent[] } {
  const result = applyPileAction(state, player, action);
  if (!result.ok) {
    throw new Error(result.error);
  }
  expectWhole(result.value.state);
  return result.value;
}

function expectWhole(state: PileState): void {
  if (new Set(allPileCardIds(state)).size !== createPileDeck().length) {
    throw new Error('cards lost');
  }
}

export function play(
  state: PileState,
  name: Name,
  extra: { color?: Color; call?: boolean } = {},
): { state: PileState; events: PileEvent[] } {
  const player = state.current;
  return apply(state, player, { type: 'play', cardId: idOf(state, player, name), ...extra });
}

export const hands = (state: PileState): number[] => state.players.map((seat) => seat.hand.length);

export const spares = (count: number, size = 2): Name[][] =>
  Array.from({ length: count }, (_, seat) => {
    const color = ['violet', 'teal', 'coral'][Math.floor(seat / 2)]!;
    return Array.from({ length: size }, (_, index) => `${color}-${index + 1}`);
  });

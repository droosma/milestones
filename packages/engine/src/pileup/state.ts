import { type CardId, type Color } from '../cards.js';
import { type RngState } from '../rng.js';
import { type PlayerIndex } from '../state.js';
import { type PileCard, type PileFace } from './cards.js';

export const PILE_HAND_SIZE = 7;
export const PILE_MAX_PLAYERS = 6;
export const PILE_TURN_SECONDS = 60;
export const PILE_TARGET_POINTS = 500;
export const PILE_CAUGHT_CARDS = 4;

export type PilePlayer = { hand: PileCard[]; points: number; lacks?: Color[] };

export type PilePenalty = { count: number; kind: 'plusTwo' | 'wildFour' };

export type PileState = {
  rng: RngState;
  players: PilePlayer[];
  drawPile: PileCard[];
  discardPile: PileCard[];
  color: Color | null;
  direction: 1 | -1;
  current: PlayerIndex;
  step: 'play' | 'drawn';
  drawnCardId: CardId | null;
  penalty: PilePenalty | null;
  exposed: PlayerIndex | null;
  emptyDraws: number;
  passOn: boolean;
  handNumber: number;
  handStarter: PlayerIndex;
  active?: PlayerIndex[];
  race?: true;
  status: 'playing' | 'finished';
  winner: PlayerIndex | null;
  endReason: 'completed' | 'resign' | 'timeout-forfeit' | null;
};

export type PileGameOptions = {
  race?: boolean | undefined;
  players?: number;
  passOn?: boolean | undefined;
};

/** What the cards left in a hand are worth: the sum of the numbers and how many
 *  cards of 20 and of 50. */
export type PileHeld = { numbers: number; twenties: number; fifties: number };

export type PileDrawReason = 'turn' | 'penalty' | 'last-card' | 'caught';

export type PileEvent =
  | { type: 'played'; player: PlayerIndex; cardId: CardId; face: PileFace; color: Color }
  | {
      type: 'drewCards';
      player: PlayerIndex;
      count: number;
      reason: PileDrawReason;
      cardIds: CardId[];
    }
  | { type: 'kept'; player: PlayerIndex }
  | { type: 'turnEnded'; player: PlayerIndex }
  | { type: 'turnSkipped'; player: PlayerIndex }
  | { type: 'directionTurned'; direction: 1 | -1 }
  | { type: 'called'; player: PlayerIndex }
  | { type: 'caught'; player: PlayerIndex; by: PlayerIndex }
  | { type: 'reshuffled'; drawCount: number }
  | { type: 'wentOut'; player: PlayerIndex }
  | {
      type: 'handEnded';
      handNumber: number;
      wentOut: PlayerIndex | null;
      scored: number;
      held?: PileHeld[];
    }
  | { type: 'handStarted'; handNumber: number; starter: PlayerIndex }
  | { type: 'left'; player: PlayerIndex }
  | { type: 'gameEnded'; winner: PlayerIndex };

export function pileActiveSeats(state: PileState): readonly PlayerIndex[] {
  return state.active ?? state.players.map((_, seat) => seat as PlayerIndex);
}

export function allPileCardIds(state: PileState): CardId[] {
  return [
    ...state.players.flatMap((player) => player.hand),
    ...state.drawPile,
    ...state.discardPile,
  ].map((card) => card.id);
}

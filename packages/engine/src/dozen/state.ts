import { type CardId } from '../cards.js';
import { type RngState } from '../rng.js';
import { type PlayerIndex } from '../state.js';
import { type DozenCard } from './cards.js';

export const DOZEN_ROWS = 3;
export const DOZEN_COLUMNS = 4;
export const DOZEN_SLOTS = DOZEN_ROWS * DOZEN_COLUMNS;
export const DOZEN_MAX_PLAYERS = 6;
export const DOZEN_TURN_SECONDS = 60;
export const DOZEN_TARGET_POINTS = 100;

export type DozenSlot = { card: DozenCard; up: boolean } | null;

export type DozenPlayer = { grid: DozenSlot[]; points: number };

export type DozenState = {
  rng: RngState;
  players: DozenPlayer[];
  drawPile: DozenCard[];
  discardPile: DozenCard[];
  current: PlayerIndex;
  step: 'choose' | 'drawn';
  drawn: DozenCard | null;
  closer: PlayerIndex | null;
  lastTurns: PlayerIndex[];
  handNumber: number;
  handStarter: PlayerIndex;
  active?: PlayerIndex[];
  race?: true;
  status: 'playing' | 'finished';
  winner: PlayerIndex | null;
  endReason: 'completed' | 'resign' | 'timeout-forfeit' | null;
};

export type DozenGameOptions = {
  race?: boolean | undefined;
  players?: number;
};

export type DozenEvent =
  | { type: 'drew'; player: PlayerIndex; source: 'pile'; cardId: CardId }
  | {
      type: 'swapped';
      player: PlayerIndex;
      slot: number;
      source: 'discard' | 'drawn';
      card: DozenCard;
      discarded: DozenCard;
    }
  | { type: 'turnedUp'; player: PlayerIndex; slot: number; card: DozenCard; discarded: DozenCard }
  | { type: 'columnCleared'; player: PlayerIndex; column: number; cards: DozenCard[] }
  | { type: 'closed'; player: PlayerIndex }
  | { type: 'turnEnded'; player: PlayerIndex }
  | { type: 'reshuffled'; drawCount: number }
  | {
      type: 'handEnded';
      handNumber: number;
      wentOut: PlayerIndex;
      grids: (DozenCard | null)[][];
      points: number[];
      doubled: boolean;
    }
  | { type: 'handStarted'; handNumber: number; starter: PlayerIndex }
  | { type: 'left'; player: PlayerIndex }
  | { type: 'gameEnded'; winner: PlayerIndex };

export function dozenActiveSeats(state: DozenState): readonly PlayerIndex[] {
  return state.active ?? state.players.map((_, seat) => seat as PlayerIndex);
}

export function allDozenCardIds(state: DozenState): CardId[] {
  return [
    ...state.players.flatMap((player) => player.grid.flatMap((slot) => (slot ? [slot.card] : []))),
    ...state.drawPile,
    ...state.discardPile,
    ...(state.drawn ? [state.drawn] : []),
  ].map((card) => card.id);
}

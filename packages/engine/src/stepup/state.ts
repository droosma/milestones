import { type CardId } from '../cards.js';
import { type RngState } from '../rng.js';
import { type PlayerIndex } from '../state.js';
import { type StepupCard } from './cards.js';

export const STEPUP_HAND_SIZE = 5;
export const STEPUP_MAX_PLAYERS = 6;
export const STEPUP_TURN_SECONDS = 60;
export const STEPUP_BUILD_PILES = 4;
export const STEPUP_DISCARD_PILES = 4;
export const STEPUP_PILE_SIZE = 20;
export const STEPUP_BIG_TABLE_PILE_SIZE = 15;
export const STEPUP_RACE_PILE_SIZE = 10;

export type StepupPlayer = {
  hand: StepupCard[];
  pile: StepupCard[];
  discards: StepupCard[][];
  turns: number;
};

export type StepupState = {
  rng: RngState;
  players: StepupPlayer[];
  drawPile: StepupCard[];
  building: StepupCard[][];
  aside: StepupCard[];
  current: PlayerIndex;
  step: 'play';
  stuck: boolean;
  stalled: number;
  handNumber: number;
  handStarter: PlayerIndex;
  active?: PlayerIndex[];
  race?: true;
  status: 'playing' | 'finished';
  winner: PlayerIndex | null;
  endReason: 'completed' | 'resign' | 'timeout-forfeit' | null;
};

export type StepupGameOptions = {
  race?: boolean | undefined;
  players?: number;
};

export type StepupSource =
  { kind: 'hand'; cardId: CardId } | { kind: 'own' } | { kind: 'discard'; pile: number };

export type StepupEvent =
  | {
      type: 'built';
      player: PlayerIndex;
      from: StepupSource['kind'];
      pile?: number;
      onto: number;
      card: StepupCard;
      number: number;
    }
  | { type: 'pileTurned'; player: PlayerIndex; card: StepupCard }
  | { type: 'setAside'; onto: number }
  | { type: 'drewCards'; player: PlayerIndex; count: number; reason: 'turn'; cardIds: CardId[] }
  | { type: 'reshuffled'; drawCount: number }
  | { type: 'discarded'; player: PlayerIndex; cardId: CardId; pile: number; card: StepupCard }
  | { type: 'turnEnded'; player: PlayerIndex }
  | { type: 'left'; player: PlayerIndex }
  | { type: 'handEnded'; handNumber: number; wentOut: PlayerIndex | null }
  | { type: 'gameEnded'; winner: PlayerIndex };

export function stepupActiveSeats(state: StepupState): readonly PlayerIndex[] {
  return state.active ?? state.players.map((_, seat) => seat as PlayerIndex);
}

export function allStepupCardIds(state: StepupState): CardId[] {
  return [
    ...state.players.flatMap((player) => [
      ...player.hand,
      ...player.pile,
      ...player.discards.flat(),
    ]),
    ...state.drawPile,
    ...state.building.flat(),
    ...state.aside,
  ].map((card) => card.id);
}

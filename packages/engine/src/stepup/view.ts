import { type PlayerIndex } from '../state.js';
import { type StepupCard } from './cards.js';
import { type StepupBuild, stepupBuilds } from './rules.js';
import { type StepupState, stepupActiveSeats } from './state.js';

export type PublicStepupPlayer = {
  handCount: number;
  pileTop: StepupCard | null;
  pileCount: number;
  discards: StepupCard[][];
  out?: true;
};

export type StepupBuildingPile = { number: number; top: StepupCard | null };

export type StepupView = {
  profileId: 'stepup';
  you: PlayerIndex;
  hand: StepupCard[];
  fits: StepupBuild[];
  players: PublicStepupPlayer[];
  building: StepupBuildingPile[];
  drawCount: number;
  asideCount: number;
  current: PlayerIndex;
  step: StepupState['step'];
  handNumber: number;
  handStarter: PlayerIndex;
  status: StepupState['status'];
  winner: PlayerIndex | null;
  endReason: StepupState['endReason'];
  race?: true;
};

export function stepupViewFor(state: StepupState, player: PlayerIndex): StepupView {
  const active = stepupActiveSeats(state);
  const onTurn = state.status === 'playing' && state.current === player;
  return {
    profileId: 'stepup',
    you: player,
    hand: [...state.players[player]!.hand],
    fits: onTurn ? stepupBuilds(state, player) : [],
    players: state.players.map((other, seat) => ({
      handCount: other.hand.length,
      pileTop: other.pile.at(-1) ?? null,
      pileCount: other.pile.length,
      discards: other.discards.map((cards) => [...cards]),
      ...(!active.includes(seat as PlayerIndex) && { out: true as const }),
    })),
    building: state.building.map((cards) => ({ number: cards.length, top: cards.at(-1) ?? null })),
    drawCount: state.drawPile.length,
    asideCount: state.aside.length,
    current: state.current,
    step: state.step,
    handNumber: state.handNumber,
    handStarter: state.handStarter,
    status: state.status,
    winner: state.winner,
    endReason: state.endReason,
    ...(state.race && { race: true as const }),
  };
}

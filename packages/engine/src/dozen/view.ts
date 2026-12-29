import { type PlayerIndex } from '../state.js';
import { type DozenCard } from './cards.js';
import { type DozenState, dozenActiveSeats } from './state.js';

export type DozenViewSlot = DozenCard | 'down' | null;

export type PublicDozenPlayer = {
  grid: DozenViewSlot[];
  points: number;
  out?: true;
};

export type DozenView = {
  profileId: 'dozen';
  you: PlayerIndex;
  players: PublicDozenPlayer[];
  discardTop: DozenCard;
  drawCount: number;
  discardCount: number;
  drawn: DozenCard | null;
  current: PlayerIndex;
  step: DozenState['step'];
  closer: PlayerIndex | null;
  lastTurns: PlayerIndex[];
  handNumber: number;
  handStarter: PlayerIndex;
  status: DozenState['status'];
  winner: PlayerIndex | null;
  endReason: DozenState['endReason'];
  race?: true;
};

export function dozenViewFor(state: DozenState, player: PlayerIndex): DozenView {
  const active = dozenActiveSeats(state);
  return {
    profileId: 'dozen',
    you: player,
    players: state.players.map((other, seat) => ({
      grid: other.grid.map((slot) => slot && (slot.up ? slot.card : 'down')),
      points: other.points,
      ...(!active.includes(seat as PlayerIndex) && { out: true as const }),
    })),
    discardTop: state.discardPile[state.discardPile.length - 1]!,
    drawCount: state.drawPile.length,
    discardCount: state.discardPile.length,
    drawn: state.current === player ? state.drawn : null,
    current: state.current,
    step: state.step,
    closer: state.closer,
    lastTurns: [...state.lastTurns],
    handNumber: state.handNumber,
    handStarter: state.handStarter,
    status: state.status,
    winner: state.winner,
    endReason: state.endReason,
    ...(state.race && { race: true as const }),
  };
}

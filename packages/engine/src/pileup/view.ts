import { type CardId, type Color } from '../cards.js';
import { type PlayerIndex } from '../state.js';
import { type PileCard } from './cards.js';
import { mayPlay } from './rules.js';
import { type PilePenalty, type PileState, pileActiveSeats } from './state.js';

export type PublicPilePlayer = {
  handCount: number;
  points: number;
  lacks?: Color[];
  out?: true;
};

export type PileView = {
  profileId: 'pileup';
  you: PlayerIndex;
  hand: PileCard[];
  playable: CardId[];
  players: PublicPilePlayer[];
  discardTop: PileCard;
  color: Color | null;
  direction: 1 | -1;
  penalty: PilePenalty | null;
  exposed: PlayerIndex | null;
  drawCount: number;
  discardCount: number;
  current: PlayerIndex;
  step: PileState['step'];
  passOn: boolean;
  handNumber: number;
  handStarter: PlayerIndex;
  status: PileState['status'];
  winner: PlayerIndex | null;
  endReason: PileState['endReason'];
  race?: true;
};

export function pileViewFor(state: PileState, player: PlayerIndex): PileView {
  const { hand } = state.players[player]!;
  const onTurn = state.status === 'playing' && state.current === player;
  const active = pileActiveSeats(state);
  return {
    profileId: 'pileup',
    you: player,
    hand: [...hand],
    playable: onTurn
      ? hand.filter((card) => mayPlay(state, hand, card) === 'ok').map((card) => card.id)
      : [],
    players: state.players.map((other, seat) => ({
      handCount: other.hand.length,
      points: other.points,
      ...(other.lacks && { lacks: [...other.lacks] }),
      ...(!active.includes(seat as PlayerIndex) && { out: true as const }),
    })),
    discardTop: state.discardPile[state.discardPile.length - 1]!,
    color: state.color,
    direction: state.direction,
    penalty: state.penalty,
    exposed: state.exposed,
    drawCount: state.drawPile.length,
    discardCount: state.discardPile.length,
    current: state.current,
    step: state.step,
    passOn: state.passOn,
    handNumber: state.handNumber,
    handStarter: state.handStarter,
    status: state.status,
    winner: state.winner,
    endReason: state.endReason,
    ...(state.race && { race: true as const }),
  };
}

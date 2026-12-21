// The per-player view (DESIGN.md section 4, "The server is authoritative"):
// the server sends only this view to a client, never the GameState. A player
// must never be able to read hidden information from network traffic, so
// `viewFor` returns everything the player may see and nothing else: the rng,
// the draw pile, the rest of the discard pile, `drawnCardId`, the opponent's
// card ids, the opponent's side in play and the player's own other side are
// never copied into the view. In Flip (DESIGN.md section 5) each player
// legitimately sees the other side of the opponent's hand and of the top card
// of the draw pile.

import { type CardId, type Face, type Side, faceLabel, faceOf } from './cards.js';
import { type LaidMeld } from './melds.js';
import { type ProfileId, getProfile } from './profiles.js';
import { type GameState, type PlayerIndex, type PlayerState, other } from './state.js';

/** A card the player may see: its id and its face on the side in play. */
export type VisibleCard = { id: CardId; face: Face };

/** What a player may know about a player. The hand itself stays hidden: only
 *  its size. Melds are public: they lie on the table, face up. */
export type PublicPlayer = {
  handCount: number;
  milestone: number;
  laidDown: boolean;
  melds: LaidMeld[];
  penalty: number;
};

/** Everything `player` may see of `state`, and nothing else. */
export type PlayerView = {
  profileId: ProfileId;
  you: PlayerIndex;
  side: Side;
  hand: VisibleCard[]; // your cards, side in play only
  opponentOtherSide: Face[] | null; // Flip: the other side of the opponent's hand; else null
  drawTopOtherSide: Face | null; // Flip: the other side of the draw pile's top card; else null
  players: [PublicPlayer, PublicPlayer];
  discardTop: VisibleCard | null; // side in play
  discardCount: number;
  drawCount: number;
  current: PlayerIndex;
  step: GameState['step'];
  handNumber: number;
  handStarter: PlayerIndex;
  suddenDeath: boolean;
  status: GameState['status'];
  winner: PlayerIndex | null;
  endReason: GameState['endReason'];
};

/** The side that is not in play: what each player sees of the other side of
 *  the opponent's hand and of the draw pile's top card, in Flip. */
function otherSide(side: Side): Side {
  return side === 'color' ? 'wild' : 'color';
}

/** Orders faces by `faceLabel`, so the opponent's other-side faces are listed
 *  in a fixed order that does not reveal the hand order. */
function byFaceLabel(a: Face, b: Face): number {
  const left = faceLabel(a);
  const right = faceLabel(b);
  if (left < right) return -1;
  return left > right ? 1 : 0;
}

function publicPlayer(player: PlayerState): PublicPlayer {
  return {
    handCount: player.hand.length,
    milestone: player.milestone,
    laidDown: player.laidDown,
    melds: player.melds,
    penalty: player.penalty,
  };
}

/** Builds the view of `state` for `player`: every fact this player may see,
 *  and nothing that stays hidden. Pure: the state is not changed. */
export function viewFor(state: GameState, player: PlayerIndex): PlayerView {
  const flip = getProfile(state.profileId).deck === 'flip';
  const seen = otherSide(state.side);

  // Flip: the other side of the opponent's hand, faces only (no ids), in a
  // fixed order that does not reveal the hand order.
  const opponentOtherSide: Face[] | null = flip
    ? state.players[other(player)]!.hand.map((card) => faceOf(card, seen)).sort(byFaceLabel)
    : null;

  // Flip: the other side of the draw pile's top card. The pile's order and
  // ids stay hidden; only this one face is shown, and only in Flip.
  const drawTop = state.drawPile[state.drawPile.length - 1];
  const drawTopOtherSide: Face | null =
    flip && drawTop !== undefined ? faceOf(drawTop, seen) : null;

  // The discard top is public: players may draw it. The rest of the pile
  // stays hidden, down to its size.
  const discardTopCard = state.discardPile[state.discardPile.length - 1];
  const discardTop: VisibleCard | null =
    discardTopCard === undefined
      ? null
      : { id: discardTopCard.id, face: faceOf(discardTopCard, state.side) };

  return {
    profileId: state.profileId,
    you: player,
    side: state.side,
    hand: state.players[player]!.hand.map((card) => ({
      id: card.id,
      face: faceOf(card, state.side),
    })),
    opponentOtherSide,
    drawTopOtherSide,
    players: [publicPlayer(state.players[0]!), publicPlayer(state.players[1]!)],
    discardTop,
    discardCount: state.discardPile.length,
    drawCount: state.drawPile.length,
    current: state.current,
    step: state.step,
    handNumber: state.handNumber,
    handStarter: state.handStarter,
    suddenDeath: state.suddenDeath,
    status: state.status,
    winner: state.winner,
    endReason: state.endReason,
  };
}

// The per-player view (DESIGN.md section 4, "The server is authoritative"):
// the server sends only this view to a client, never the GameState. A player
// must never be able to read hidden information from network traffic, so
// `viewFor` returns everything the player may see and nothing else: the rng,
// the draw pile, the rest of the discard pile, `drawnCardId`, the opponent's
// card ids, the opponent's side in play and the player's own other side are
// never copied into the view. In Flip (DESIGN.md section 5) each player
// legitimately sees the other side of the opponent's hand and of the top card
// of the draw pile. The other side of a card in a meld stays face down on the
// table: a meld card in the view carries only its id and the face that lies up.

import { type CardId, type Color, type Face, type Side, faceLabel, faceOf } from './cards.js';
import { type LaidMeld } from './melds.js';
import { type ProfileId, getProfile } from './profiles.js';
import {
  type GameState,
  type PlayerIndex,
  type PlayerState,
  activeSeats,
  duelOpponent,
} from './state.js';

/** A card the player may see: its id and its face. The face is the side in
 *  play for your hand and the discard top, and the face that lies up on the
 *  table for a meld card. */
export type VisibleCard = { id: CardId; face: Face };

/** A meld on the table, as a player may see it: the meld's public fields with
 *  every card reduced to its id and the face that lies up on the table. The
 *  other side of a laid card stays face down and is never copied into the
 *  view. The fields are listed one by one, so a new field on `LaidMeld` does
 *  not reach the client on its own. */
export type ViewMeld = {
  kind: LaidMeld['kind'];
  cards: VisibleCard[]; // id and the face that lies up, same order
  faces: Face[]; // the face of each card as laid, same order; equals cards[i].face
  value: number | null;
  color: Color | null;
  start: number | null;
  end: number | null;
};

/** What a player may know about a player. The hand itself stays hidden: only
 *  its size. Melds are public: they lie on the table, face up; a meld card in
 *  the view carries only its id and the face that lies up. */
export type PublicPlayer = {
  handCount: number;
  milestone: number;
  laidDown: boolean;
  melds: ViewMeld[];
  penalty: number;
  blocked?: true; // loses their next turn
  out?: true; // left, or not in the deciding hand
  // Flip, at a table of more than two: the other side of an opponent's hand.
  otherSide?: Face[];
};

/** The lay down of this turn that the player can still change: the card ids of
 *  its groups, and those of the cards added to groups since. All of them are
 *  the player's own and lie on the table. */
export type ViewTakeBack = { groups: CardId[][]; added: CardId[] };

/** Everything `player` may see of `state`, and nothing else. */
export type PlayerView = {
  profileId: ProfileId;
  you: PlayerIndex;
  side: Side;
  hand: VisibleCard[]; // your cards, side in play only
  // Flip, at a table of two: the other side of the opponent's hand; else null.
  // A bigger table has it per player, in `players`.
  opponentOtherSide: Face[] | null;
  drawTopOtherSide: Face | null; // Flip: the other side of the draw pile's top card; else null
  players: PublicPlayer[]; // by seat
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
  race?: true; // no penalty points, the first through all milestones wins
  takeBack?: ViewTakeBack; // only for the player on turn, while it is possible
};

/** The side that is not in play: what each player sees of the other side of
 *  the opponent's hand and of the draw pile's top card, in Flip. */
function otherSide(side: Side): Side {
  return side === 'color' ? 'wild' : 'color';
}

/** Orders faces in a fixed total order that does not reveal the hand order:
 *  by `faceLabel`, then by their JSON as the tiebreak, so faces with equal
 *  labels but different fields also get a fixed place. */
function byFaceLabel(a: Face, b: Face): number {
  const left = faceLabel(a);
  const right = faceLabel(b);
  if (left !== right) {
    return left < right ? -1 : 1;
  }
  const leftJson = JSON.stringify(a);
  const rightJson = JSON.stringify(b);
  if (leftJson !== rightJson) {
    return leftJson < rightJson ? -1 : 1;
  }
  return 0;
}

/** A meld as a player may see it: every field of the laid meld, but each card
 *  reduced to its id and the face that lies up on the table. That face is the
 *  face the card was laid with (`LaidMeld.faces`), which is not always the
 *  face of the side in play: after a Flip, melds keep the side they were laid
 *  with (DESIGN.md 5), so `faceOf(card, state.side)` would be the face-down
 *  side of a meld laid before the flip. The other side of every laid card
 *  stays out of the view. */
function publicMeld(meld: LaidMeld): ViewMeld {
  return {
    kind: meld.kind,
    cards: meld.cards.map((card, index) => ({ id: card.id, face: meld.faces[index]! })),
    faces: meld.faces,
    value: meld.value,
    color: meld.color,
    start: meld.start,
    end: meld.end,
  };
}

function publicPlayer(player: PlayerState): PublicPlayer {
  return {
    handCount: player.hand.length,
    milestone: player.milestone,
    laidDown: player.laidDown,
    melds: player.melds.map(publicMeld),
    penalty: player.penalty,
  };
}

function takeBackFor(state: GameState, player: PlayerIndex): ViewTakeBack | undefined {
  const before = state.beforeLayDown;
  if (before === undefined || state.status !== 'playing' || state.current !== player) {
    return undefined;
  }
  // What left the hand since, but not by the lay down, was added to a group.
  const stays = new Set([
    ...state.players[player]!.hand.map((card) => card.id),
    ...before.groups.flat(),
  ]);
  return {
    groups: before.groups,
    added: before.hand.flatMap((card) => (stays.has(card.id) ? [] : [card.id])),
  };
}

/** Builds the view of `state` for `player`: every fact this player may see,
 *  and nothing that stays hidden. Pure: the state is not changed. */
export function viewFor(state: GameState, player: PlayerIndex): PlayerView {
  const flip = getProfile(state.profileId).deck === 'flip';
  const seen = otherSide(state.side);

  // Flip: the other side of a hand, faces only (no ids), in a fixed order that
  // does not reveal the hand order.
  const otherSideOf = (seat: number): Face[] =>
    state.players[seat]!.hand.map((card) => faceOf(card, seen)).sort(byFaceLabel);
  const duel = state.players.length === 2;
  const opponentOtherSide: Face[] | null =
    flip && duel ? otherSideOf(duelOpponent(player, 2)) : null;
  const active = activeSeats(state);
  const players = state.players.map((other, seat): PublicPlayer => ({
    ...publicPlayer(other),
    ...(state.blocked?.includes(seat as PlayerIndex) && { blocked: true as const }),
    ...(!active.includes(seat as PlayerIndex) && { out: true as const }),
    ...(flip && !duel && seat !== player && { otherSide: otherSideOf(seat) }),
  }));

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

  const takeBack = takeBackFor(state, player);

  return {
    ...(takeBack && { takeBack }),
    ...(state.race && { race: true as const }),
    profileId: state.profileId,
    you: player,
    side: state.side,
    hand: state.players[player]!.hand.map((card) => ({
      id: card.id,
      face: faceOf(card, state.side),
    })),
    opponentOtherSide,
    drawTopOtherSide,
    players,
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

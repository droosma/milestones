// The game state and the deal. Every game starts in `newGame`: the server
// seeds the rng with a secret seed and passes the coin-toss result as the
// starter. All functions are pure: they return a new state and never mutate
// their input.

import { type Card, type CardId, type Side, createDeck, faceOf } from './cards.js';
import { type LaidMeld } from './melds.js';
import { type ProfileId, getProfile } from './profiles.js';
import { type RngState, seedRng, shuffle } from './rng.js';

/** A seat number. A table has `MIN_PLAYERS` to `MAX_PLAYERS` seats, numbered
 *  from 0 in the order of play. */
export type PlayerIndex = 0 | 1 | 2 | 3 | 4 | 5;

export const MIN_PLAYERS = 2;
export const MAX_PLAYERS = 6;

export type PlayerState = {
  hand: Card[];
  milestone: number; // index of the next milestone to complete
  laidDown: boolean; // laid down this hand
  melds: LaidMeld[]; // laid down this hand
  penalty: number; // total penalty points so far
  timeoutsInARow: number;
};

/** What the table looked like just before the player on turn laid down, so
 *  that they can take it back until they discard (DESIGN.md section 4). */
export type BeforeLayDown = {
  hand: Card[]; // of the player on turn, in its order
  melds: LaidMeld[][]; // of every player, by seat
  groups: CardId[][]; // the cards of each group of the lay down
};

export type GameState = {
  profileId: ProfileId;
  rng: RngState;
  players: PlayerState[]; // by seat
  drawPile: Card[]; // top = last element
  discardPile: Card[]; // top = last element
  side: Side; // always 'color' except in Flip
  current: PlayerIndex;
  step: 'draw' | 'play' | 'hand-over';
  drawnCardId: CardId | null; // card drawn this turn
  // Set by a lay down, gone with the discard and the end of the hand. Absent
  // also in games stored before this field.
  beforeLayDown?: BeforeLayDown;
  handNumber: number; // 1-based
  handStarter: PlayerIndex;
  wentOut: PlayerIndex | null; // who went out this hand
  reshufflesThisHand: number;
  suddenDeath: boolean;
  // The seats that still play, in the order of play. Absent while every seat
  // plays, so always in a game of two.
  active?: PlayerIndex[];
  // The seats that were dealt the first sudden-death hand: they completed the
  // final milestone, also one that left after. Absent without one, and in games
  // stored before this field.
  deciding?: PlayerIndex[];
  // The seats that lose their next turn. Absent when there is none.
  blocked?: PlayerIndex[];
  // First through all milestones wins, without penalty points (DESIGN.md 4).
  // Absent in a normal game, so also in games stored before this field.
  race?: true;
  status: 'playing' | 'finished';
  winner: PlayerIndex | null;
  endReason: 'completed' | 'resign' | 'timeout-forfeit' | 'abandon' | null;
};

/** How a game is played besides the rules of its mode. */
export type GameOptions = { race?: boolean | undefined; players?: number };

/** The seat that plays after `seat` at a table of `players` seats. */
export function nextSeat(seat: PlayerIndex, players: number): PlayerIndex {
  return ((seat + 1) % players) as PlayerIndex;
}

/** The seats that still play, in the order of play. */
export function activeSeats(state: GameState): readonly PlayerIndex[] {
  return state.active ?? state.players.map((_, seat) => seat as PlayerIndex);
}

/** The seat of `active` that plays after `seat`, which may have left. */
export function nextActive(seat: PlayerIndex, active: readonly PlayerIndex[]): PlayerIndex {
  return active.find((other) => other > seat) ?? active[0]!;
}

/** Every seat but `seat`, in the order of play from it. */
export function otherSeats(seat: PlayerIndex, players: number): PlayerIndex[] {
  return Array.from(
    { length: players - 1 },
    (_, index) => ((seat + 1 + index) % players) as PlayerIndex,
  );
}

/** The only opponent of `seat`, for what means a duel. Throws at a table of
 *  more than two, where there is no only one. */
export function duelOpponent(seat: PlayerIndex, players: number): PlayerIndex {
  if (players !== 2) {
    throw new Error(`a duel has 2 players, not ${players}`);
  }
  return nextSeat(seat, players);
}

/** All card ids in the game, for conservation checks in tests. */
export function allCardIds(state: GameState): CardId[] {
  const ids: CardId[] = [];
  for (const player of state.players) {
    for (const card of player.hand) {
      ids.push(card.id);
    }
    for (const meld of player.melds) {
      for (const card of meld.cards) {
        ids.push(card.id);
      }
    }
  }
  for (const card of state.drawPile) {
    ids.push(card.id);
  }
  for (const card of state.discardPile) {
    ids.push(card.id);
  }
  return ids;
}

/** Deals a hand into `state`: used by newGame now and by the next hand later.
 *
 *  Shuffles the profile's deck with the state's rng, deals `handSize` cards
 *  to each active player one at a time, in the order of play, the starter
 *  first, from the end of the shuffled array (the top), and flips the next card
 *  to the discard pile. The rest is the draw pile. Per-hand fields reset; the
 *  milestone, penalty and timeout counters carry over, so the next hand keeps
 *  the players' progress. A seat that no longer plays gets no cards.
 */
export function dealHand(state: GameState, starter: PlayerIndex): GameState {
  const profile = getProfile(state.profileId);
  const [shuffled, rng] = shuffle(createDeck(profile.deck), state.rng);
  const rest = shuffled;

  const active = activeSeats(state);
  const first = active.indexOf(starter);
  const hands: Card[][] = state.players.map(() => []);
  for (let dealt = 0; dealt < profile.handSize * active.length; dealt++) {
    hands[active[(first + dealt) % active.length]!]!.push(rest.pop()!);
  }
  const discardPile: Card[] = [rest.pop()!];

  const players = state.players.map((player, seat) => dealPlayer(player, hands[seat]!));

  // A Block as the first discard makes the starter lose the first turn.
  const current: PlayerIndex =
    faceOf(discardPile[0]!, 'color').kind === 'block' ? nextActive(starter, active) : starter;

  const next: GameState = {
    ...state,
    rng,
    players,
    drawPile: rest,
    discardPile,
    side: 'color',
    current,
    step: 'draw',
    handStarter: starter,
    drawnCardId: null,
    wentOut: null,
    reshufflesThisHand: 0,
  };
  delete next.blocked;
  return next;
}

function dealPlayer(player: PlayerState, hand: Card[]): PlayerState {
  return { ...player, hand, laidDown: false, melds: [] };
}

/** A player at the start of a game: an empty hand, the first milestone and
 *  no progress yet. */
function freshPlayer(): PlayerState {
  return { hand: [], milestone: 0, laidDown: false, melds: [], penalty: 0, timeoutsInARow: 0 };
}

/** Builds a new game: seeds the rng with `seed` and deals the first hand.
 *  The server calls this with a secret seed and the coin-toss result. */
export function newGame(
  profileId: ProfileId,
  seed: string,
  starter: PlayerIndex,
  { race = false, players = MIN_PLAYERS }: GameOptions = {},
): GameState {
  const { maxPlayers } = getProfile(profileId);
  if (!Number.isInteger(players) || players < MIN_PLAYERS || players > maxPlayers) {
    throw new Error(
      `a ${profileId} game has ${MIN_PLAYERS} to ${maxPlayers} players, not ${players}`,
    );
  }
  const base: GameState = {
    profileId,
    rng: seedRng(seed),
    players: Array.from({ length: players }, freshPlayer),
    drawPile: [],
    discardPile: [],
    side: 'color',
    current: starter,
    step: 'draw',
    drawnCardId: null,
    handNumber: 1,
    handStarter: starter,
    wentOut: null,
    reshufflesThisHand: 0,
    suddenDeath: false,
    status: 'playing',
    winner: null,
    endReason: null,
    ...(race && { race }),
  };
  return dealHand(base, starter);
}

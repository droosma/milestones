// The game state and the deal. Every game starts in `newGame`: the server
// seeds the rng with a secret seed and passes the coin-toss result as the
// starter. All functions are pure: they return a new state and never mutate
// their input.

import { type Card, type CardId, type Side, createDeck, faceOf } from './cards.js';
import { type LaidMeld } from './melds.js';
import { type ProfileId, getProfile } from './profiles.js';
import { type RngState, seedRng, shuffle } from './rng.js';

export type PlayerIndex = 0 | 1;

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
  melds: [LaidMeld[], LaidMeld[]]; // of both players
  groups: CardId[][]; // the cards of each group of the lay down
};

export type GameState = {
  profileId: ProfileId;
  rng: RngState;
  players: [PlayerState, PlayerState];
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
  // First through all milestones wins, without penalty points (DESIGN.md 4).
  // Absent in a normal game, so also in games stored before this field.
  race?: true;
  status: 'playing' | 'finished';
  winner: PlayerIndex | null;
  endReason: 'completed' | 'resign' | 'timeout-forfeit' | 'abandon' | null;
};

/** How a game is played besides the rules of its mode. */
export type GameOptions = { race?: boolean | undefined };

/** The other player. */
export function other(player: PlayerIndex): PlayerIndex {
  return player === 0 ? 1 : 0;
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
 *  to each player one at a time, alternating, the starter first, from the end
 *  of the shuffled array (the top), and flips the next card to the discard
 *  pile. The rest is the draw pile. Per-hand fields reset; the milestone,
 *  penalty and timeout counters carry over, so the next hand keeps the
 *  players' progress.
 */
export function dealHand(state: GameState, starter: PlayerIndex): GameState {
  const profile = getProfile(state.profileId);
  const [shuffled, rng] = shuffle(createDeck(profile.deck), state.rng);
  const rest = shuffled;

  const hands: [Card[], Card[]] = [[], []];
  for (let dealt = 0; dealt < profile.handSize * 2; dealt++) {
    const player = ((starter + dealt) % 2) as PlayerIndex;
    hands[player]!.push(rest.pop()!);
  }
  const discardPile: Card[] = [rest.pop()!];

  const players: [PlayerState, PlayerState] = [
    dealPlayer(state.players[0]!, hands[0]!),
    dealPlayer(state.players[1]!, hands[1]!),
  ];

  // A Block as the first discard makes the starter lose the first turn.
  const current: PlayerIndex =
    faceOf(discardPile[0]!, 'color').kind === 'block' ? other(starter) : starter;

  return {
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
  { race = false }: GameOptions = {},
): GameState {
  const base: GameState = {
    profileId,
    rng: seedRng(seed),
    players: [freshPlayer(), freshPlayer()],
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

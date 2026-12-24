// Applying player actions to the game state. `applyAction` is the only way
// to change a playing hand: the server validates each intent and applies it.
// All functions are pure: they return a new state and never mutate their
// input.

import { type Card, type CardId, type Side, faceOf, type Face, type PointPart } from './cards.js';
import { type HitError, type RunEnd, hit, hitPair } from './hits.js';
import { type LaidMeld, type MeldError, formMeld } from './melds.js';
import { type Milestone, getProfile } from './profiles.js';
import { type Result, err, ok } from './result.js';
import { shuffle } from './rng.js';
import { endHand } from './scoring.js';
import {
  type BeforeLayDown,
  type GameState,
  type PlayerIndex,
  type PlayerState,
  other,
} from './state.js';

/** One group of cards laid down at once: a set, or a run with an optional start. */
export type MeldGroup = { cardIds: CardId[]; runStart?: number };

export type Action =
  | { type: 'draw'; source: 'pile' | 'discard' }
  | { type: 'layDown'; groups: MeldGroup[] }
  | { type: 'takeBack' }
  | { type: 'changeLayDown'; groups: MeldGroup[] }
  | {
      type: 'hit';
      cardId: CardId;
      secondCardId?: CardId; // the other card of a pair on a run of pairs
      owner: PlayerIndex;
      meldIndex: number;
      end?: RunEnd;
    }
  | { type: 'discard'; cardId: CardId }
  | { type: 'resign' };

/** Why a hand ended. `both-laid-down` and `last-milestone` happen in a race
 *  only: the second lay down, and the lay down that wins the game. */
export type HandEndReason = 'went-out' | 'both-laid-down' | 'last-milestone' | 'no-cards';

export type GameEvent =
  | { type: 'drew'; player: PlayerIndex; source: 'pile' | 'discard'; cardId: CardId }
  | { type: 'reshuffled'; drawCount: number }
  | { type: 'laidDown'; player: PlayerIndex; milestone: number }
  | { type: 'tookBack'; player: PlayerIndex }
  | {
      type: 'hit';
      player: PlayerIndex;
      owner: PlayerIndex;
      meldIndex: number;
      cardId: CardId;
      secondCardId?: CardId;
    }
  | { type: 'discarded'; player: PlayerIndex; cardId: CardId }
  | { type: 'flipped'; player: PlayerIndex; side: Side } // Flip: the side in play switched
  | { type: 'blocked'; player: PlayerIndex } // player who loses the next turn
  | { type: 'turnSkipped'; player: PlayerIndex }
  | { type: 'wentOut'; player: PlayerIndex }
  | {
      type: 'handEnded';
      handNumber: number;
      wentOut: PlayerIndex | null;
      reason: HandEndReason;
      penalties: [number, number]; // points each player scores this hand
      advanced: [boolean, boolean]; // who laid down and advances
      // how the penalties are made up, per player; absent in a race, and in a
      // hand logged before the server kept it
      parts?: [PointPart[], PointPart[]];
    }
  | { type: 'handStarted'; handNumber: number; starter: PlayerIndex }
  | { type: 'timedOut'; player: PlayerIndex; count: number } // timeouts this player has in a row
  | { type: 'gameEnded'; winner: PlayerIndex };

export type ActionError =
  | 'game-over'
  | 'hand-over'
  | 'not-your-turn'
  | 'wrong-step'
  | 'card-not-in-hand'
  | 'discard-pile-empty'
  | 'cannot-take-block'
  | 'already-laid-down'
  | 'wrong-group-count'
  | 'duplicate-card'
  | 'must-lay-down-first'
  | 'nothing-to-take-back'
  | 'no-such-meld'
  | MeldError
  | HitError;

/** Applies `action` for `player` to `state`. Returns the new state and the
 *  events that describe what happened, or the first rule the action breaks.
 *
 *  `resign` is allowed at any time by either player, also when it is not
 *  their turn and also between hands: the game ends and the other player
 *  wins (DESIGN.md section 6).
 *  Any valid move clears that player's streak of timeouts in a row: the
 *  lay-down, the hit or the discard clears it, also when it goes out and
 *  ends the hand. The draw is no streak-breaking move — every turn opens
 *  with one, so a turn that ends in a timeout still counts — and only
 *  `applyTimeout` grows the streak. */
export function applyAction(
  state: GameState,
  player: PlayerIndex,
  action: Action,
): Result<{ state: GameState; events: GameEvent[] }, ActionError> {
  if (state.status === 'finished') {
    return err('game-over');
  }
  // Resign is allowed at any time, also between hands while the game is
  // still 'playing': only a finished game refuses it (DESIGN.md section 6).
  if (action.type === 'resign') {
    return ok(endByResign(state, player));
  }
  if (state.step === 'hand-over') {
    return err('hand-over');
  }
  if (player !== state.current) {
    return err('not-your-turn');
  }

  const applied = applyToState(state, player, action);
  if (!applied.ok) {
    return applied;
  }
  // Any valid move clears the player's timeout streak (DESIGN.md 6): the
  // lay-down, the hit or the discard, also when it goes out and ends the
  // hand. Only applyTimeout grows the streak; a timeout's own forced
  // discard passes through here too, and applyTimeout then overwrites the
  // clear with the counted streak. The draw is no streak-breaking move:
  // every turn opens with one, so a turn that ends in a timeout still
  // counts (issue #165).
  if (action.type === 'draw') {
    return applied;
  }
  const { state: next, events } = applied.value;
  return ok({
    state: { ...next, players: withPlayer(next, player, { timeoutsInARow: 0 }) },
    events,
  });
}

/** Applies the turn actions; `resign` is handled by `applyAction` itself. */
function applyToState(
  state: GameState,
  player: PlayerIndex,
  action: Exclude<Action, { type: 'resign' }>,
): Result<{ state: GameState; events: GameEvent[] }, ActionError> {
  switch (action.type) {
    case 'draw':
      return applyDraw(state, player, action.source);
    case 'discard':
      return applyDiscard(state, player, action.cardId);
    case 'layDown':
      return applyLayDown(state, player, action.groups);
    case 'hit':
      return applyHit(state, player, action);
    case 'takeBack':
      return applyTakeBack(state, player);
    case 'changeLayDown':
      return applyChangeLayDown(state, player, action.groups);
  }
}

/** Ends the game: `resigning` resigns and the other player wins. */
function endByResign(
  state: GameState,
  resigning: PlayerIndex,
): { state: GameState; events: GameEvent[] } {
  const winner = other(resigning);
  return {
    state: {
      ...state,
      status: 'finished',
      winner,
      endReason: 'resign',
      step: 'hand-over',
    },
    events: [{ type: 'gameEnded', winner }],
  };
}

/** The milestone the player must lay down this hand:
 *  profile.milestones[players[player].milestone]. */
export function currentMilestone(state: GameState, player: PlayerIndex): Milestone {
  const { milestones } = getProfile(state.profileId);
  return milestones[state.players[player]!.milestone]!;
}

/** True when the face on top of the discard pile may be drawn (DESIGN.md 4). */
export function canTakeDiscard(top: Face): boolean {
  return top.kind !== 'block';
}

function applyDraw(
  state: GameState,
  player: PlayerIndex,
  source: 'pile' | 'discard',
): Result<{ state: GameState; events: GameEvent[] }, ActionError> {
  if (state.step !== 'draw') {
    return err('wrong-step');
  }

  let drawn: Card;
  let drawPile: Card[] = state.drawPile;
  let discardPile: Card[] = state.discardPile;
  let rng = state.rng;
  let reshufflesThisHand = state.reshufflesThisHand;
  const events: GameEvent[] = [];

  if (source === 'pile') {
    if (drawPile.length === 0) {
      // One reshuffle per hand at most (DESIGN.md 4, "Empty draw pile"): when
      // the draw pile runs out a second time in the same hand, or the discard
      // pile holds at most its top card, nothing can be drawn: the hand ends
      // with nobody going out and is scored as usual.
      if (reshufflesThisHand >= 1 || discardPile.length <= 1) {
        return ok(finishHand(state, events));
      }
      // Keep the top discard; shuffle the rest into a new draw pile.
      const top = discardPile[discardPile.length - 1]!;
      const [shuffled, nextRng] = shuffle(discardPile.slice(0, -1), rng);
      drawPile = shuffled;
      discardPile = [top];
      rng = nextRng;
      reshufflesThisHand += 1;
      events.push({ type: 'reshuffled', drawCount: shuffled.length });
    }
    drawn = drawPile[drawPile.length - 1]!;
    drawPile = drawPile.slice(0, -1);
  } else {
    const top = state.discardPile[state.discardPile.length - 1];
    if (top === undefined) {
      return err('discard-pile-empty');
    }
    if (!canTakeDiscard(faceOf(top, state.side))) {
      return err('cannot-take-block');
    }
    drawn = top;
    discardPile = state.discardPile.slice(0, -1);
  }

  const hand = state.players[player]!.hand;
  return ok({
    state: {
      ...state,
      players: withHand(state, player, [...hand, drawn]),
      drawPile,
      discardPile,
      rng,
      reshufflesThisHand,
      step: 'play',
      drawnCardId: drawn.id,
    },
    events: [...events, { type: 'drew', player, source, cardId: drawn.id }],
  });
}

function applyDiscard(
  state: GameState,
  player: PlayerIndex,
  cardId: CardId,
): Result<{ state: GameState; events: GameEvent[] }, ActionError> {
  if (state.step !== 'play') {
    return err('wrong-step');
  }

  const hand = state.players[player]!.hand;
  const index = hand.findIndex((card) => card.id === cardId);
  if (index === -1) {
    return err('card-not-in-hand');
  }

  const card = hand[index]!;
  const rest = hand.filter((_, i) => i !== index);
  const wentOut = rest.length === 0;

  if (wentOut) {
    // The discard that goes out ends the hand like any other valid move and
    // clears the streak in `applyAction` (DESIGN.md 6).
    return ok(
      finishHand(
        {
          ...state,
          players: withHand(state, player, rest),
          discardPile: [...state.discardPile, card],
          step: 'hand-over',
          wentOut: player,
        },
        [
          { type: 'discarded', player, cardId: card.id },
          { type: 'wentOut', player },
        ],
      ),
    );
  }

  const face = faceOf(card, state.side);

  // A Block that is not the last card makes the opponent lose their next
  // turn: with two players the same player takes another turn straight away.
  const blocked = face.kind === 'block';

  // Flip (DESIGN.md 5): a discarded card that shows a flip mark switches the
  // side in play and turns both piles over. The card just played ends up at
  // the bottom of the discard pile. Hands and melds are unchanged: hands are
  // seen through the new side from now on, melds keep the faces they were
  // laid with.
  const flips = face.kind !== 'block' && face.flip;
  const side: Side = flips ? (state.side === 'color' ? 'wild' : 'color') : state.side;
  const discardPile = [...state.discardPile, card];
  if (flips) {
    discardPile.reverse();
  }

  const events: GameEvent[] = [{ type: 'discarded', player, cardId: card.id }];
  if (blocked) {
    events.push({ type: 'blocked', player: other(player) });
    events.push({ type: 'turnSkipped', player: other(player) });
  }
  if (flips) {
    events.push({ type: 'flipped', player, side });
  }

  // The discard ends the turn and clears the streak in `applyAction`
  // (DESIGN.md 6).
  return ok({
    state: {
      ...withoutBeforeLayDown(state),
      players: withHand(state, player, rest),
      discardPile,
      drawPile: flips ? [...state.drawPile].reverse() : state.drawPile,
      side,
      step: 'draw',
      current: blocked ? state.current : other(player),
      drawnCardId: null,
    },
    events,
  });
}

function applyLayDown(
  state: GameState,
  player: PlayerIndex,
  groups: MeldGroup[],
): Result<{ state: GameState; events: GameEvent[] }, ActionError> {
  if (state.step !== 'play') {
    return err('wrong-step');
  }

  const playerState = state.players[player]!;
  if (playerState.laidDown) {
    return err('already-laid-down');
  }

  const requirements = currentMilestone(state, player).requirements;
  if (groups.length !== requirements.length) {
    return err('wrong-group-count');
  }

  // Resolve every card of every group from the hand; each card is used once.
  const hand = playerState.hand;
  const cardsInHand = new Map<CardId, Card>();
  for (const card of hand) {
    cardsInHand.set(card.id, card);
  }
  const used = new Set<CardId>();
  const cardsPerGroup: Card[][] = [];
  for (const group of groups) {
    const cards: Card[] = [];
    for (const cardId of group.cardIds) {
      const card = cardsInHand.get(cardId);
      if (card === undefined) {
        return err('card-not-in-hand');
      }
      if (used.has(cardId)) {
        return err('duplicate-card');
      }
      used.add(cardId);
      cards.push(card);
    }
    cardsPerGroup.push(cards);
  }

  // One meld per group, checked against the group's requirement.
  const newMelds: LaidMeld[] = [];
  for (let i = 0; i < groups.length; i++) {
    const formed = formMeld(requirements[i]!, cardsPerGroup[i]!, state.side, {
      runStart: groups[i]!.runStart,
    });
    if (!formed.ok) {
      return err(formed.error);
    }
    newMelds.push(formed.value);
  }

  const rest = hand.filter((card) => !used.has(card.id));
  const wentOut = rest.length === 0;
  const laid = withPlayer(state, player, {
    hand: rest,
    melds: [...playerState.melds, ...newMelds],
    laidDown: true,
  });

  const laidDown: GameEvent = { type: 'laidDown', player, milestone: playerState.milestone };
  if (wentOut) {
    return ok(
      finishHand({ ...state, players: laid, step: 'hand-over', wentOut: player }, [
        laidDown,
        { type: 'wentOut', player },
      ]),
    );
  }
  if (endsRace(state, player)) {
    return ok(finishHand({ ...state, players: laid, step: 'hand-over' }, [laidDown]));
  }

  const beforeLayDown: BeforeLayDown = {
    hand,
    melds: [state.players[0]!.melds, state.players[1]!.melds],
    groups: groups.map((group) => [...group.cardIds]),
  };
  return ok({
    state: { ...state, players: laid, beforeLayDown },
    events: [laidDown],
  });
}

/** True when the lay down of `player` ends the hand of a race: it is the
 *  second one, or it completes the last milestone. */
function endsRace(state: GameState, player: PlayerIndex): boolean {
  const last = getProfile(state.profileId).milestones.length - 1;
  return (
    state.race === true &&
    (state.players[other(player)]!.laidDown || state.players[player]!.milestone === last)
  );
}

/** Puts the table back to just before the lay down of this turn: the hand of
 *  the player and the melds of both, so cards added since come back too. */
function applyTakeBack(
  state: GameState,
  player: PlayerIndex,
): Result<{ state: GameState; events: GameEvent[] }, ActionError> {
  const before = state.beforeLayDown;
  if (before === undefined) {
    return err('nothing-to-take-back');
  }
  const table = withoutBeforeLayDown(state);
  const mine = { ...table.players[player]!, hand: before.hand, laidDown: false };
  const theirs = table.players[other(player)]!;
  const players: GameState['players'] =
    player === 0
      ? [
          { ...mine, melds: before.melds[0] },
          { ...theirs, melds: before.melds[1] },
        ]
      : [
          { ...theirs, melds: before.melds[0] },
          { ...mine, melds: before.melds[1] },
        ];
  return ok({ state: { ...table, players }, events: [{ type: 'tookBack', player }] });
}

/** Takes the lay down back and lays `groups` down, or changes nothing. */
function applyChangeLayDown(
  state: GameState,
  player: PlayerIndex,
  groups: MeldGroup[],
): Result<{ state: GameState; events: GameEvent[] }, ActionError> {
  const taken = applyTakeBack(state, player);
  if (!taken.ok) {
    return taken;
  }
  const laid = applyLayDown(taken.value.state, player, groups);
  if (!laid.ok) {
    return laid;
  }
  return ok({ state: laid.value.state, events: [...taken.value.events, ...laid.value.events] });
}

function applyHit(
  state: GameState,
  player: PlayerIndex,
  action: Extract<Action, { type: 'hit' }>,
): Result<{ state: GameState; events: GameEvent[] }, ActionError> {
  const { cardId, secondCardId, owner, meldIndex, end } = action;
  if (state.step !== 'play') {
    return err('wrong-step');
  }

  const playerState = state.players[player]!;
  if (!playerState.laidDown) {
    return err('must-lay-down-first');
  }

  const hand = playerState.hand;
  const card = hand.find((candidate) => candidate.id === cardId);
  if (card === undefined) {
    return err('card-not-in-hand');
  }
  const second = hand.find((candidate) => candidate.id === secondCardId);
  if (secondCardId !== undefined && second === undefined) {
    return err('card-not-in-hand');
  }
  if (secondCardId === cardId) {
    return err('duplicate-card');
  }

  const ownerMelds = state.players[owner]!.melds;
  const meld = ownerMelds[meldIndex];
  if (meld === undefined) {
    return err('no-such-meld');
  }

  const hitMeld =
    second === undefined
      ? hit(meld, card, state.side, end)
      : hitPair(meld, [card, second], state.side);
  if (!hitMeld.ok) {
    return err(hitMeld.error);
  }

  // Replace the meld on its owner, then take the card out of the hand; the
  // two patches merge when the player hits their own meld.
  const newMelds = ownerMelds.map((m, i) => (i === meldIndex ? hitMeld.value : m));
  const rest = hand.filter((c) => c.id !== cardId && c.id !== secondCardId);
  const wentOut = rest.length === 0;
  const event: GameEvent = {
    type: 'hit',
    player,
    owner,
    meldIndex,
    cardId,
    ...(secondCardId === undefined ? {} : { secondCardId }),
  };
  const withMelds: GameState = {
    ...state,
    players: withPlayer(state, owner, { melds: newMelds }),
  };
  const players = withPlayer(withMelds, player, { hand: rest });

  if (wentOut) {
    return ok(
      finishHand({ ...state, players, step: 'hand-over', wentOut: player }, [
        event,
        { type: 'wentOut', player },
      ]),
    );
  }

  return ok({
    state: { ...state, players },
    events: [event],
  });
}

/** Ends the hand with `endHand` and puts `events`, the action's own events,
 *  before the hand-end events. */
function finishHand(
  state: GameState,
  events: GameEvent[],
): { state: GameState; events: GameEvent[] } {
  const ended = endHand(withoutBeforeLayDown(state));
  return { state: ended.state, events: [...events, ...ended.events] };
}

/** `state` without what a lay down kept: nothing can be taken back. */
function withoutBeforeLayDown(state: GameState): GameState {
  const next = { ...state };
  delete next.beforeLayDown;
  return next;
}

/** Returns the players array with `player`'s hand replaced by a copy of `hand`. */
function withHand(state: GameState, player: PlayerIndex, hand: Card[]): [PlayerState, PlayerState] {
  return withPlayer(state, player, { hand });
}

/** Returns the players array with `player`'s state replaced by `patch`,
 *  merged over their current state. */
function withPlayer(
  state: GameState,
  player: PlayerIndex,
  patch: Partial<PlayerState>,
): [PlayerState, PlayerState] {
  const updated = { ...state.players[player]!, ...patch };
  return player === 0 ? [updated, state.players[1]!] : [state.players[0]!, updated];
}

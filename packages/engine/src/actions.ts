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
  activeSeats,
  duelOpponent,
  nextActive,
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
  // `target`: who loses a turn to a Block. Needed while more than two play.
  | { type: 'discard'; cardId: CardId; target?: PlayerIndex }
  | { type: 'resign' }
  | { type: 'leave' }; // the others go on without this player

/** The actions a player can ask for. `leave` is for whoever runs the table. */
export type PlayerAction = Exclude<Action, { type: 'leave' }>;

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
      penalties: number[]; // by seat: the points scored this hand
      advanced: boolean[]; // by seat: who laid down and advances
      // how the penalties are made up, per player; absent in a race, and in a
      // hand logged before the server kept it
      parts?: PointPart[][];
    }
  | { type: 'handStarted'; handNumber: number; starter: PlayerIndex }
  | { type: 'left'; player: PlayerIndex } // out of the game, at a table of more than two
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
  | 'block-target-missing'
  | 'block-target-not-allowed'
  | 'player-out'
  | MeldError
  | HitError;

/** Applies `action` for `player` to `state`. Returns the new state and the
 *  events that describe what happened, or the first rule the action breaks.
 *
 *  `resign` and `leave` are allowed at any time for any player who still
 *  plays, also when it is not their turn and also between hands: the player is
 *  out, and when one player is left, that one wins (DESIGN.md sections 4
 *  and 6).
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
  // Resign and leave are allowed at any time, also between hands while the
  // game is still 'playing': only a finished game refuses them (DESIGN.md
  // section 6).
  if (action.type === 'resign' || action.type === 'leave') {
    return removePlayer(state, player, 'resign');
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

/** Applies the turn actions; `applyAction` handles `resign` and `leave`. */
function applyToState(
  state: GameState,
  player: PlayerIndex,
  action: Exclude<Action, { type: 'resign' | 'leave' }>,
): Result<{ state: GameState; events: GameEvent[] }, ActionError> {
  switch (action.type) {
    case 'draw':
      return applyDraw(state, player, action.source);
    case 'discard':
      return applyDiscard(state, player, action.cardId, action.target);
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

/** Takes `leaver` out of the game. At a table of two the other player wins at
 *  once and no card moves. At a bigger table the cards of the leaver's hand go
 *  to the bottom of the draw pile, their melds stay until the hand ends and the
 *  game goes on; the last player left wins. `endReason` is that of such a
 *  win. */
export function removePlayer(
  state: GameState,
  leaver: PlayerIndex,
  endReason: 'resign' | 'timeout-forfeit',
): Result<{ state: GameState; events: GameEvent[] }, 'player-out'> {
  const won = (table: GameState, winner: PlayerIndex, events: GameEvent[]) =>
    ok({
      state: {
        ...table,
        status: 'finished' as const,
        winner,
        endReason,
        step: 'hand-over' as const,
      },
      events: [...events, { type: 'gameEnded' as const, winner }],
    });

  if (state.players.length === 2) {
    return won(state, duelOpponent(leaver, 2), []);
  }
  const active = activeSeats(state);
  if (!active.includes(leaver)) {
    return err('player-out');
  }

  const rest = active.filter((seat) => seat !== leaver);
  const blocked = (state.blocked ?? []).filter((seat) => seat !== leaver);
  const table = withBlocked(
    {
      ...state,
      active: rest,
      players: withHand(state, leaver, []),
      drawPile: [...state.players[leaver]!.hand, ...state.drawPile], // the bottom
    },
    blocked,
  );
  const events: GameEvent[] = [{ type: 'left', player: leaver }];
  if (rest.length === 1) {
    return won(table, rest[0]!, events);
  }
  if (table.step === 'hand-over') {
    return ok({ state: table, events });
  }

  let next = table;
  if (state.current === leaver) {
    const turn = passTurn(rest, leaver, blocked);
    events.push(...turn.skipped);
    next = withBlocked(
      { ...withoutBeforeLayDown(table), current: turn.current, step: 'draw', drawnCardId: null },
      turn.blocked,
    );
  }
  // A race ends the hand when everybody has laid down: the leaver may have
  // been the only one who had not.
  if (next.race && rest.every((seat) => next.players[seat]!.laidDown)) {
    return ok(finishHand({ ...next, step: 'hand-over' }, events));
  }
  return ok({ state: next, events });
}

/** Who plays after `player`: the next active seat that is not blocked. Each
 *  blocked seat passed on the way has lost its turn. */
function passTurn(
  active: readonly PlayerIndex[],
  player: PlayerIndex,
  blocked: readonly PlayerIndex[],
): { current: PlayerIndex; blocked: PlayerIndex[]; skipped: GameEvent[] } {
  let current = nextActive(player, active);
  let waiting = [...blocked];
  const skipped: GameEvent[] = [];
  while (waiting.includes(current)) {
    skipped.push({ type: 'turnSkipped', player: current });
    waiting = waiting.filter((seat) => seat !== current);
    current = nextActive(current, active);
  }
  return { current, blocked: waiting, skipped };
}

/** `state` with these seats blocked; without the field when there are none. */
function withBlocked(state: GameState, blocked: PlayerIndex[]): GameState {
  const next = { ...state, blocked };
  if (blocked.length === 0) {
    delete (next as GameState).blocked;
  }
  return next;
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
      // One reshuffle per hand for each player but one (DESIGN.md 4, "Empty
      // draw pile"): when the draw pile runs out once more in the same hand, or
      // the discard pile holds at most its top card, nothing can be drawn: the hand ends
      // with nobody going out and is scored as usual.
      if (reshufflesThisHand >= activeSeats(state).length - 1 || discardPile.length <= 1) {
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
  target: PlayerIndex | undefined,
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
  const face = faceOf(card, state.side);
  if (face.kind !== 'block' && target !== undefined) {
    return err('block-target-not-allowed');
  }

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

  // A Block that is not the last card makes the chosen player lose their next
  // turn. Between two the choice makes itself, and the same player takes
  // another turn straight away. When nobody can be chosen, it is a plain
  // discard.
  const active = activeSeats(state);
  let chosen: PlayerIndex | undefined;
  if (face.kind === 'block') {
    const open = active.filter((seat) => seat !== player && !state.blocked?.includes(seat));
    if (target !== undefined && !open.includes(target)) {
      return err('block-target-not-allowed');
    }
    if (target === undefined && open.length > 0 && active.length > 2) {
      return err('block-target-missing');
    }
    chosen = target ?? open[0];
  }
  const turn = passTurn(
    active,
    player,
    chosen === undefined ? (state.blocked ?? []) : [...(state.blocked ?? []), chosen],
  );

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
  if (chosen !== undefined) {
    events.push({ type: 'blocked', player: chosen });
  }
  events.push(...turn.skipped);
  if (flips) {
    events.push({ type: 'flipped', player, side });
  }

  // The discard ends the turn and clears the streak in `applyAction`
  // (DESIGN.md 6).
  return ok({
    state: withBlocked(
      {
        ...withoutBeforeLayDown(state),
        players: withHand(state, player, rest),
        discardPile,
        drawPile: flips ? [...state.drawPile].reverse() : state.drawPile,
        side,
        step: 'draw',
        current: turn.current,
        drawnCardId: null,
      },
      turn.blocked,
    ),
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
    melds: state.players.map((seat) => seat.melds),
    groups: groups.map((group) => [...group.cardIds]),
  };
  return ok({
    state: { ...state, players: laid, beforeLayDown },
    events: [laidDown],
  });
}

/** True when the lay down of `player` ends the hand of a race: everybody else
 *  has laid down, or it completes the last milestone. */
function endsRace(state: GameState, player: PlayerIndex): boolean {
  const last = getProfile(state.profileId).milestones.length - 1;
  return (
    state.race === true &&
    (activeSeats(state).every((seat) => seat === player || state.players[seat]!.laidDown) ||
      state.players[player]!.milestone === last)
  );
}

/** Puts the table back to just before the lay down of this turn: the hand of
 *  the player and the melds of all, so cards added since come back too. */
function applyTakeBack(
  state: GameState,
  player: PlayerIndex,
): Result<{ state: GameState; events: GameEvent[] }, ActionError> {
  const before = state.beforeLayDown;
  if (before === undefined) {
    return err('nothing-to-take-back');
  }
  const table = withoutBeforeLayDown(state);
  const players = table.players.map((seat, index) => ({
    ...(index === player ? { ...seat, hand: before.hand, laidDown: false } : seat),
    melds: before.melds[index]!,
  }));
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

  // A client names the owner, so the seat may not be at this table.
  const ownerMelds = state.players[owner]?.melds ?? [];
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
function withHand(state: GameState, player: PlayerIndex, hand: Card[]): PlayerState[] {
  return withPlayer(state, player, { hand });
}

/** Returns the players array with `player`'s state replaced by `patch`,
 *  merged over their current state. */
function withPlayer(
  state: GameState,
  player: PlayerIndex,
  patch: Partial<PlayerState>,
): PlayerState[] {
  return state.players.with(player, { ...state.players[player]!, ...patch });
}

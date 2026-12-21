// The bot's hand analysis (DESIGN.md roadmap goal 2, "the bot"). Given a hand
// and the milestone a player must lay down, `planMilestone` finds the plan
// that completes the milestone with the fewest missing cards, and reports the
// cards the best plan uses so the bot keeps them. Pure: no I/O, no state, and
// deterministic for a given hand. The other bot modules build on this.

import { type MeldGroup } from '../actions.js';
import {
  type Card,
  type CardId,
  type Color,
  COLORS,
  isNumber,
  penaltyPoints,
  type ScoringTable,
} from '../cards.js';
import { type MeldKind, type MeldRequirement, formMeld } from '../melds.js';
import { type Milestone, getProfile } from '../profiles.js';
import { type PlayerView, type VisibleCard } from '../view.js';

/** The best plan for one milestone. `groups` is the complete lay-down when the
 *  hand can finish the milestone (`missing` is 0 then), and null while cards
 *  are still missing. `useful` lists the cards the best plan uses; the bot
 *  keeps these and discards or hits with the rest. */
export type MilestonePlan = {
  groups: MeldGroup[] | null;
  missing: number;
  useful: CardId[];
};

/** One way to build one requirement's meld out of the number cards in the
 *  hand. `numberCards` are the cards taken; `emptySlots` are the slots left
 *  for wild faces. `color` is the color a `colorRun` or `color` candidate is
 *  pinned to; it is null for every other kind. `runStart` is the pinned start
 *  of a sequence kind, null for the group kinds. */
type Candidate = {
  requirement: MeldRequirement;
  runStart: number | null;
  color: Color | null;
  numberCards: VisibleCard[];
  emptySlots: number;
};

/** One slot left to fill with a wild face. `color` is the color the wild must
 *  match, or null when any wild fits the slot. */
type Slot = { color: Color | null };

/** The outcome of one candidate combination: the cards it uses, how many
 *  slots stay empty and the penalty of the cards it uses (only to break ties
 *  between combinations with the same `missing`). */
type Evaluated = {
  combination: Candidate[];
  wilds: readonly VisibleCard[];
  slotWild: number[];
  missing: number;
  penalty: number;
  usedIds: CardId[];
};

/** Penalty used only to break ties between plans that miss the same number of
 *  cards. The plan does not know the profile's scoring table, so a neutral
 *  table keeps the tie-break stable and independent of the mode. */
const TIE_BREAK_SCORING: ScoringTable = { low: 5, high: 10, wild: 25, block: 15 };

/** Plans the best milestone for `hand`: the combination of one candidate per
 *  requirement that leaves the fewest slots empty after wild faces fill what
 *  they can, breaking ties by the lower penalty of the cards used. When
 *  nothing is missing and every group passes `formMeld`, the result carries
 *  the complete lay-down as `groups`; otherwise `groups` is null and
 *  `missing` counts the cards still needed. */
export function planMilestone(hand: readonly VisibleCard[], milestone: Milestone): MilestonePlan {
  const requirements = milestone.requirements;
  const candidateLists = requirements.map((requirement) => candidatesFor(requirement, hand));

  // A wild face is never a number card, so no combination consumes one as a
  // number card: every wild in the hand is available to fill slots in every
  // combination. Compute the pool and each card's tie-break penalty once.
  const wilds = hand.filter((card) => card.face.kind === 'wild');
  const penaltyById = new Map<CardId, number>();
  for (const card of hand) {
    penaltyById.set(card.id, penaltyPoints(card.face, TIE_BREAK_SCORING));
  }

  let best: Evaluated | null = null;
  for (const combination of cartesian(candidateLists)) {
    const evaluated = evaluateCombination(combination, wilds, penaltyById);
    if (evaluated === null) {
      continue; // a card is used by two requirements
    }
    if (
      best === null ||
      evaluated.missing < best.missing ||
      (evaluated.missing === best.missing && evaluated.penalty < best.penalty)
    ) {
      best = evaluated;
    }
  }

  if (best !== null) {
    best.usedIds.sort((a, b) => a - b);
  }

  if (best === null) {
    // Unreachable for a real milestone: every requirement has at least one
    // candidate, and a candidate that takes no card is disjoint from all.
    const total = requirements.reduce((sum, requirement) => sum + requirement.size, 0);
    return { groups: null, missing: total, useful: [] };
  }

  if (best.missing === 0) {
    const groups = buildGroups(best);
    // A meld needs at least one printed number (DESIGN.md 3), so a group the
    // rules refuse is not a lay-down: report the plan as incomplete instead.
    if (groupsAreLayDown(groups, best.combination, hand)) {
      return { groups, missing: 0, useful: best.usedIds };
    }
  }

  return { groups: null, missing: best.missing, useful: best.usedIds };
}

/** The milestone the view's player must lay down:
 *  profile.milestones[players[you].milestone]. */
export function currentMilestoneForView(view: PlayerView): Milestone {
  const { milestones } = getProfile(view.profileId);
  return milestones[view.players[view.you]!.milestone]!;
}

/** Evaluates one candidate combination, or returns null when two requirements
 *  would use the same card. Wild faces from the hand fill the empty slots
 *  (respecting a wild's fixed color in color runs and color groups); the
 *  slots that stay empty are the plan's `missing`. */
function evaluateCombination(
  combination: Candidate[],
  wilds: readonly VisibleCard[],
  penaltyById: ReadonlyMap<CardId, number>,
): Evaluated | null {
  const usedIds = new Set<CardId>();
  for (const candidate of combination) {
    for (const card of candidate.numberCards) {
      if (usedIds.has(card.id)) {
        return null;
      }
      usedIds.add(card.id);
    }
  }

  const slots: Slot[] = [];
  for (const candidate of combination) {
    for (let i = 0; i < candidate.emptySlots; i++) {
      slots.push({ color: candidate.color });
    }
  }

  // With no empty slots or no wild faces in the hand there is nothing to
  // match: every slot stays empty (or there are none) and no wild is used.
  const { wildForSlot, matched } =
    slots.length === 0 || wilds.length === 0
      ? { wildForSlot: [] as number[], matched: 0 }
      : matchWilds(slots, wilds);
  const missing = slots.length - matched;

  const used = new Set(usedIds);
  for (const wildIndex of wildForSlot) {
    if (wildIndex >= 0) {
      used.add(wilds[wildIndex]!.id);
    }
  }

  let penalty = 0;
  for (const id of used) {
    penalty += penaltyById.get(id)!;
  }

  return {
    combination,
    wilds,
    slotWild: wildForSlot,
    missing,
    penalty,
    usedIds: [...used],
  };
}

/** Builds the lay-down groups of a complete plan: the number cards of each
 *  candidate plus the wild faces that filled its slots, with `runStart` for
 *  the sequence kinds. */
function buildGroups(best: Evaluated): MeldGroup[] {
  const groups: MeldGroup[] = [];
  let slotOffset = 0;
  for (const candidate of best.combination) {
    const cardIds: CardId[] = candidate.numberCards.map((card) => card.id);
    for (let i = 0; i < candidate.emptySlots; i++) {
      const wildIndex = best.slotWild[slotOffset + i]!;
      if (wildIndex >= 0) {
        cardIds.push(best.wilds[wildIndex]!.id);
      }
    }
    slotOffset += candidate.emptySlots;

    const group: MeldGroup = { cardIds };
    if (candidate.runStart !== null) {
      group.runStart = candidate.runStart;
    }
    groups.push(group);
  }
  return groups;
}

/** Checks every group against its requirement with `formMeld`, so the plan
 *  never claims a lay-down the rules would refuse (a meld needs at least one
 *  printed number, colors must agree, values must be consecutive, ...). Each
 *  card is seen from the side in play: a `VisibleCard` already carries that
 *  face, so it is laid down as the front of a one-sided card. */
function groupsAreLayDown(
  groups: MeldGroup[],
  combination: Candidate[],
  hand: readonly VisibleCard[],
): boolean {
  const byId = new Map<CardId, VisibleCard>();
  for (const card of hand) {
    byId.set(card.id, card);
  }

  for (let index = 0; index < groups.length; index++) {
    const group = groups[index]!;
    const candidate = combination[index]!;
    const cards: Card[] = [];
    for (const cardId of group.cardIds) {
      const visible = byId.get(cardId);
      if (visible === undefined) {
        return false;
      }
      cards.push({ id: visible.id, front: visible.face, back: null });
    }
    const options = candidate.runStart !== null ? { runStart: candidate.runStart } : undefined;
    if (!formMeld(candidate.requirement, cards, 'color', options).ok) {
      return false;
    }
  }
  return true;
}

/** Generates every candidate for one requirement: the concrete meld shapes
 *  (a set per value, a run per start, a color run per start and color, ...)
 *  each filled with the number cards from `hand` that fit it. */
function candidatesFor(requirement: MeldRequirement, hand: readonly VisibleCard[]): Candidate[] {
  const { kind, size } = requirement;
  const candidates: Candidate[] = [];
  switch (kind) {
    case 'set':
      for (let value = 1; value <= 12; value++) {
        candidates.push(setCandidate(value, size, hand));
      }
      break;
    case 'run':
      for (let start = 1; start + size - 1 <= 12; start++) {
        candidates.push(sequenceCandidate('run', start, size, 1, null, hand));
      }
      break;
    case 'colorRun':
      for (let start = 1; start + size - 1 <= 12; start++) {
        for (const color of COLORS) {
          candidates.push(sequenceCandidate('colorRun', start, size, 1, color, hand));
        }
      }
      break;
    case 'oddRun':
      // An odd run starts at an odd value and steps by 2, so stepping the
      // start by 2 keeps every start odd and visits each valid one.
      for (let start = 1; start + 2 * (size - 1) <= 12; start += 2) {
        candidates.push(sequenceCandidate('oddRun', start, size, 2, null, hand));
      }
      break;
    case 'evenRun':
      // An even run starts at an even value and steps by 2, so stepping the
      // start by 2 keeps every start even and visits each valid one.
      for (let start = 2; start + 2 * (size - 1) <= 12; start += 2) {
        candidates.push(sequenceCandidate('evenRun', start, size, 2, null, hand));
      }
      break;
    case 'pairRun':
      for (let start = 1; start + size / 2 - 1 <= 12; start++) {
        candidates.push(pairRunCandidate(start, size, hand));
      }
      break;
    case 'color':
      for (const color of COLORS) {
        candidates.push(colorCandidate(color, size, hand));
      }
      break;
    case 'odd':
      candidates.push(parityCandidate(1, size, hand));
      break;
    case 'even':
      candidates.push(parityCandidate(0, size, hand));
      break;
  }
  return dedupeCandidates(candidates);
}

/** Drops candidates that cannot change the outcome. Two candidates that use
 *  the same number cards and carry the same color leave the same empty slots
 *  with the same colors, so they miss the same number of cards and use the
 *  same cards; only `runStart` can differ, and any valid start lays the same
 *  meld. Keeping the first of each kind collapses the many shapes a hand
 *  cannot seed (which use no number card) into one per color, which is what
 *  keeps the combination search small on the multi-requirement milestones. */
function dedupeCandidates(candidates: Candidate[]): Candidate[] {
  const seen = new Set<string>();
  const kept: Candidate[] = [];
  for (const candidate of candidates) {
    const ids = candidate.numberCards.map((card) => card.id).sort((a, b) => a - b);
    const key = `${ids.join(',')}\u0000${candidate.color ?? ''}`;
    if (seen.has(key)) {
      continue;
    }
    seen.add(key);
    kept.push(candidate);
  }
  return kept;
}

/** A set of `size` cards of one value: takes the hand's cards of that value,
 *  up to `size`. */
function setCandidate(value: number, size: number, hand: readonly VisibleCard[]): Candidate {
  const numberCards: VisibleCard[] = [];
  for (const card of hand) {
    if (numberCards.length >= size) {
      break;
    }
    if (isNumber(card.face) && card.face.value === value) {
      numberCards.push(card);
    }
  }
  return makeCandidate({ kind: 'set', size }, null, null, numberCards, size);
}

/** A sequence kind (run, color run, odd run, even run): takes one number card
 *  per position. `step` is 1 for run and color run, 2 for odd and even run.
 *  `color` pins a color run; a number card fits when it has no fixed color or
 *  that exact color. */
function sequenceCandidate(
  kind: MeldKind,
  start: number,
  size: number,
  step: number,
  color: Color | null,
  hand: readonly VisibleCard[],
): Candidate {
  const numberCards: VisibleCard[] = [];
  const used = new Set<CardId>();
  for (let position = 0; position < size; position++) {
    const value = start + step * position;
    for (const card of hand) {
      if (used.has(card.id)) {
        continue;
      }
      if (!isNumber(card.face) || card.face.value !== value) {
        continue;
      }
      if (color !== null && card.face.color !== null && card.face.color !== color) {
        continue;
      }
      used.add(card.id);
      numberCards.push(card);
      break;
    }
  }
  return makeCandidate({ kind, size }, start, color, numberCards, size);
}

/** A run of pairs: takes up to two number cards per value of the pairs. */
function pairRunCandidate(start: number, size: number, hand: readonly VisibleCard[]): Candidate {
  const pairs = size / 2;
  const numberCards: VisibleCard[] = [];
  const used = new Set<CardId>();
  for (let pair = 0; pair < pairs; pair++) {
    const value = start + pair;
    let taken = 0;
    for (const card of hand) {
      if (taken >= 2) {
        break;
      }
      if (used.has(card.id)) {
        continue;
      }
      if (!isNumber(card.face) || card.face.value !== value) {
        continue;
      }
      used.add(card.id);
      numberCards.push(card);
      taken++;
    }
  }
  return makeCandidate({ kind: 'pairRun', size }, start, null, numberCards, size);
}

/** A color group: takes the hand's cards of one color (or no fixed color),
 *  up to `size`. */
function colorCandidate(color: Color, size: number, hand: readonly VisibleCard[]): Candidate {
  const numberCards: VisibleCard[] = [];
  for (const card of hand) {
    if (numberCards.length >= size) {
      break;
    }
    if (isNumber(card.face) && (card.face.color === color || card.face.color === null)) {
      numberCards.push(card);
    }
  }
  return makeCandidate({ kind: 'color', size }, null, color, numberCards, size);
}

/** An odd or even group: takes the hand's cards of one parity, up to `size`. */
function parityCandidate(parity: 0 | 1, size: number, hand: readonly VisibleCard[]): Candidate {
  const kind: MeldKind = parity === 1 ? 'odd' : 'even';
  const numberCards: VisibleCard[] = [];
  for (const card of hand) {
    if (numberCards.length >= size) {
      break;
    }
    if (isNumber(card.face) && card.face.value % 2 === parity) {
      numberCards.push(card);
    }
  }
  return makeCandidate({ kind, size }, null, null, numberCards, size);
}

function makeCandidate(
  requirement: MeldRequirement,
  runStart: number | null,
  color: Color | null,
  numberCards: VisibleCard[],
  size: number,
): Candidate {
  return { requirement, runStart, color, numberCards, emptySlots: size - numberCards.length };
}

/** The Cartesian product of the candidate lists: one candidate per
 *  requirement. The lists are small (a few thousand combinations at most for
 *  the three profiles), so the full product is cheap. */
function cartesian(lists: Candidate[][]): Candidate[][] {
  let result: Candidate[][] = [[]];
  for (const list of lists) {
    const next: Candidate[][] = [];
    for (const prefix of result) {
      for (const item of list) {
        next.push([...prefix, item]);
      }
    }
    result = next;
  }
  return result;
}

/** Matches wild faces to empty slots with Kuhn's augmenting-path algorithm
 *  and returns, per slot, the index of the wild that fills it (-1 when the
 *  slot stays empty) plus the number of filled slots. A wild fills a slot
 *  when it has no fixed color or the slot's color; a slot without a color
 *  constraint takes any wild. */
function matchWilds(
  slots: Slot[],
  wilds: readonly VisibleCard[],
): { wildForSlot: number[]; matched: number } {
  const wildForSlot = new Array<number>(slots.length).fill(-1);
  const slotForWild = new Array<number>(wilds.length).fill(-1);
  const visited = new Array<boolean>(wilds.length).fill(false);

  const augment = (slotIndex: number): boolean => {
    const slot = slots[slotIndex]!;
    for (let wildIndex = 0; wildIndex < wilds.length; wildIndex++) {
      if (visited[wildIndex]) {
        continue;
      }
      if (!wildFitsSlot(wilds[wildIndex]!, slot)) {
        continue;
      }
      visited[wildIndex] = true;
      const currentSlot = slotForWild[wildIndex]!;
      if (currentSlot === -1 || augment(currentSlot)) {
        slotForWild[wildIndex] = slotIndex;
        wildForSlot[slotIndex] = wildIndex;
        return true;
      }
    }
    return false;
  };

  let matched = 0;
  for (let slotIndex = 0; slotIndex < slots.length; slotIndex++) {
    visited.fill(false);
    if (augment(slotIndex)) {
      matched++;
    }
  }

  return { wildForSlot, matched };
}

function wildFitsSlot(wild: VisibleCard, slot: Slot): boolean {
  if (slot.color === null) {
    return true;
  }
  const face = wild.face;
  if (face.kind !== 'wild') {
    return false;
  }
  return face.color === null || face.color === slot.color;
}

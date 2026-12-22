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
  type NumberFace,
  COLORS,
  isNumber,
  penaltyPoints,
  type ScoringTable,
} from '../cards.js';
import { type MeldRequirement, formMeld } from '../melds.js';
import { type Milestone, getProfile } from '../profiles.js';
import { type PlayerView, type VisibleCard } from '../view.js';
import { toCard } from './laid.js';

/** The best plan for one milestone. `groups` is the complete lay-down when the
 *  hand can finish the milestone (`missing` is 0 then), and null while cards
 *  are still missing. `useful` lists the cards the best plan uses; the bot
 *  keeps these and discards or hits with the rest. A plan that falls back on a
 *  requirement also lists the wild faces that fit the fallback's color: the
 *  plan reserves one slot for a printed number, and the bot keeps wilds it
 *  could still play. */
export type MilestonePlan = {
  groups: MeldGroup[] | null;
  missing: number;
  useful: CardId[];
  /** How many cards of the hand the best plan places in each requirement, in
   *  requirement order and never more than the requirement's size: the number
   *  cards of the requirement's candidate plus the wild faces that filled its
   *  slots. The counts add up to the size of the milestone minus `missing`, so
   *  a caller can show one have/need figure per requirement without working out
   *  the fitting rules itself. */
  placed: number[];
};

/** One way to build one requirement's meld out of the number cards in the
 *  hand. `numberCards` are the cards taken; `emptySlots` are the slots left
 *  for wild faces. `color` is the color a `colorRun` or `color` candidate is
 *  pinned to; it is null for every other kind. `runStart` is the pinned start
 *  of a sequence kind, null for the group kinds. A candidate with no
 *  `numberCards` is the fallback for a requirement no number card can seed:
 *  one slot stays reserved for the printed number every meld needs and always
 *  counts as missing, and the other slots stay empty or take wild faces. A
 *  fallback for a `color` or `colorRun` requirement is pinned to a color like
 *  every other candidate of those kinds. */
type Candidate = {
  requirement: MeldRequirement;
  runStart: number | null;
  color: Color | null;
  numberCards: VisibleCard[];
  emptySlots: number;
};

/** The outcome of one candidate combination: the cards it uses, how many
 *  slots stay empty and the penalty of the cards it uses (only to break ties
 *  between combinations with the same `missing`). */
type Evaluated = {
  combination: Candidate[];
  wilds: readonly VisibleCard[];
  slotWild: number[];
  /** The cards placed per requirement, in requirement order. */
  placed: number[];
  missing: number;
  penalty: number;
  usedIds: CardId[];
};

/** One concrete meld shape a requirement can take, before cards are assigned.
 *  A `group` takes any number of matching cards up to `size` (a set, a color
 *  group, an odd or even group). A `sequence` takes one card per position of a
 *  run (a run, color run, odd run or even run). A `pairRun` takes up to two
 *  cards per value of a run of pairs. The search assigns actual cards to each
 *  shape, so the same shape can draw from many disjoint subsets of the hand. */
type Shape =
  | {
      kind: 'group';
      size: number;
      color: Color | null;
      runStart: null;
      matches: (face: NumberFace) => boolean;
    }
  | {
      kind: 'sequence';
      size: number;
      color: Color | null;
      runStart: number;
      start: number;
      step: number;
    }
  | { kind: 'pairRun'; size: number; runStart: number; start: number; pairs: number };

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

  // A wild face is never a number card, so no combination consumes one as a
  // number card: every wild in the hand is available to fill slots in every
  // combination. Compute the pool and each card's tie-break penalty once.
  const wilds = hand.filter((card) => card.face.kind === 'wild');
  const penaltyById = new Map<CardId, number>();
  for (const card of hand) {
    penaltyById.set(card.id, penaltyPoints(card.face, TIE_BREAK_SCORING));
  }

  // The fewest empty slots each requirement can leave on its own, and the
  // suffix sums of them: a lower bound on the empty slots the requirements not
  // placed yet still have to leave, which tightens the missing-card prune.
  const remainingMinEmpty = new Array<number>(requirements.length + 1).fill(0);
  for (let i = requirements.length - 1; i >= 0; i--) {
    remainingMinEmpty[i] = remainingMinEmpty[i + 1]! + minEmptyFor(requirements[i]!, hand);
  }

  // Every remaining requirement must still place at least one number card, so
  // the cheapest number card in the hand bounds the penalty each one adds: a
  // lower bound on the penalty the requirements not placed yet add, which
  // tightens the penalty prune once a complete plan is in hand.
  let cheapestNumber = 0;
  for (const card of hand) {
    if (isNumber(card.face)) {
      const penalty = penaltyById.get(card.id)!;
      if (cheapestNumber === 0 || penalty < cheapestNumber) {
        cheapestNumber = penalty;
      }
    }
  }
  const remainingMinPenalty = new Array<number>(requirements.length + 1).fill(0);
  for (let i = requirements.length - 1; i >= 0; i--) {
    remainingMinPenalty[i] = remainingMinPenalty[i + 1]! + cheapestNumber;
  }

  // Tables for the numeric candidate key: one bit per hand card, and the color
  // index a pinned color maps to. The key stays an exact integer while the hand
  // holds up to 41 cards, far beyond any hand size.
  const bitById = new Map<CardId, number>();
  const pow2: number[] = [];
  for (let i = 0; i < hand.length; i++) {
    bitById.set(hand[i]!.id, i);
    pow2.push(2 ** i);
  }
  const colorIndexOf = new Map<Color, number>();
  COLORS.forEach((color, index) => colorIndexOf.set(color, index));
  const wildColorIdx = wilds.map((wild) => {
    const face = wild.face;
    return face.kind === 'wild' && face.color !== null ? (colorIndexOf.get(face.color) ?? -1) : -1;
  });
  const wildPenalty = wilds.map((wild) => penaltyPoints(wild.face, TIE_BREAK_SCORING));

  // Scratch buffers the leaf evaluation fills and reuses: the color of each
  // slot a wild face can fill (-1 when any wild fits) and the wild matched to
  // each slot.
  const slots: number[] = [];
  const slotWild: number[] = [];

  // The best plan lives in a box so the recursive search can update it; reading
  // a property (instead of a `let`) keeps TypeScript from narrowing it to null
  // across the recursive calls.
  const bestBox: { current: Evaluated | null } = { current: null };
  const chosen: Candidate[] = [];
  const usedIds = new Set<CardId>();
  let usedMask = 0;

  // Assigns one candidate per requirement with backtracking. Cards are handed
  // out across requirements through `usedIds` and `usedMask`, so two
  // requirements never share a card and every disjoint assignment of every
  // shape's subsets is tried.
  const search = (reqIndex: number, emptySoFar: number, numberPenaltySoFar: number): void => {
    if (reqIndex === requirements.length) {
      // Score the leaf: the color of every empty slot, the wild faces matched
      // to them, and the penalty of the cards used. The chosen candidates are
      // disjoint by construction: each one only draws cards `usedIds` still
      // holds, so no overlap check is needed here.
      slots.length = 0;
      const fallbackColorIndexes: number[] = [];
      for (const candidate of chosen) {
        const colorIndex = candidate.color === null ? -1 : colorIndexOf.get(candidate.color)!;
        const isFallback = candidate.numberCards.length === 0;
        if (isFallback) {
          fallbackColorIndexes.push(colorIndex);
        }
        // A fallback meld needs at least one printed number and the hand holds
        // none, so reserve one of its slots for that number: the reserved slot
        // never takes a wild face and always counts as missing. Reserving the
        // slot keeps the score independent of the matching: a fallback can
        // hold at most one wild face fewer than its size, whichever slots the
        // matching happens to fill first, so the best assignment always wins.
        const wildSlots = isFallback ? candidate.emptySlots - 1 : candidate.emptySlots;
        for (let i = 0; i < wildSlots; i++) {
          slots.push(colorIndex);
        }
      }
      const matched = matchWilds(slots, wildColorIdx, slotWild);
      // Every reserved slot is a printed number still missing, so each
      // fallback adds one on top of the wild slots that stay empty.
      const missing = slots.length - matched + fallbackColorIndexes.length;
      let penalty = numberPenaltySoFar;
      for (let i = 0; i < slotWild.length; i++) {
        const wildIndex = slotWild[i]!;
        if (wildIndex >= 0) {
          penalty += wildPenalty[wildIndex]!;
        }
      }

      // A combination with nothing missing is always a lay-down here: the
      // normal candidates carry at least one number card, a fallback candidate
      // always keeps `missing` at one, and a meld is refused only when it has
      // no printed number. The winning plan is checked with `formMeld` once,
      // on the way out.
      const best = bestBox.current;
      if (
        best === null ||
        missing < best.missing ||
        (missing === best.missing && penalty < best.penalty)
      ) {
        // Materialise the winning plan: copies of the scratch buffers and of
        // the chosen candidates, which the backtracking below mutates.
        const used: CardId[] = [];
        for (const candidate of chosen) {
          for (const card of candidate.numberCards) {
            used.push(card.id);
          }
        }
        for (let i = 0; i < slotWild.length; i++) {
          const wildIndex = slotWild[i]!;
          if (wildIndex >= 0) {
            used.push(wilds[wildIndex]!.id);
          }
        }
        // The reserved slots keep wild faces out of the plan: a fallback
        // cannot use every wild in the hand. A wild that fits a fallback's
        // color is still a card the bot keeps even though this plan cannot
        // place it; a wild that fits no fallback is not.
        if (fallbackColorIndexes.length > 0) {
          const placed = new Set<number>();
          for (let i = 0; i < slotWild.length; i++) {
            const wildIndex = slotWild[i]!;
            if (wildIndex >= 0) {
              placed.add(wildIndex);
            }
          }
          for (let wildIndex = 0; wildIndex < wilds.length; wildIndex++) {
            if (placed.has(wildIndex)) {
              continue;
            }
            const wildColor = wildColorIdx[wildIndex]!;
            const keeps = fallbackColorIndexes.some(
              (slotColor) => slotColor === -1 || wildColor === -1 || slotColor === wildColor,
            );
            if (keeps) {
              used.push(wilds[wildIndex]!.id);
            }
          }
        }
        bestBox.current = {
          combination: [...chosen],
          wilds,
          slotWild: [...slotWild],
          placed: placedOf(chosen, slotWild),
          missing,
          penalty,
          usedIds: used,
        };
      }
      return;
    }

    const best = bestBox.current;
    if (best !== null) {
      // Prune: the final missing is at least the empty slots already placed
      // plus the fewest the requirements not placed yet can leave, minus the
      // wild faces that could fill them.
      if (emptySoFar + remainingMinEmpty[reqIndex]! - wilds.length > best.missing) {
        return;
      }
      // Prune: with a complete plan already in hand, the final penalty is at
      // least the number-card penalty placed so far plus the cheapest number
      // card every remaining requirement still has to place, so a branch that
      // already costs at least as much cannot win the tie-break.
      if (
        best.missing === 0 &&
        numberPenaltySoFar + remainingMinPenalty[reqIndex]! >= best.penalty
      ) {
        return;
      }
    }

    // Equivalent candidates for this requirement are tried once: two color or
    // color-run shapes often draw the very same colorless cards, and the same
    // cards with the same empty slots miss the same and fill wilds the same
    // way.
    const seen = new Set<number>();
    let emitted = false;
    for (const shape of shapesFor(requirements[reqIndex]!)) {
      assignShape(shape, requirements[reqIndex]!, hand, usedIds, (candidate) => {
        emitted = true;
        let candidateMask = 0;
        for (const card of candidate.numberCards) {
          candidateMask += pow2[bitById.get(card.id)!]!;
        }
        const key = candidateKey(usedMask + candidateMask, candidate, colorIndexOf);
        if (seen.has(key)) {
          return;
        }
        seen.add(key);
        for (const card of candidate.numberCards) {
          usedIds.add(card.id);
        }
        chosen.push(candidate);
        usedMask += candidateMask;
        search(
          reqIndex + 1,
          emptySoFar + candidate.emptySlots,
          numberPenaltySoFar + penaltyOf(candidate.numberCards, penaltyById),
        );
        usedMask -= candidateMask;
        chosen.pop();
        for (const card of candidate.numberCards) {
          usedIds.delete(card.id);
        }
      });
    }
    if (!emitted) {
      // No number card in the hand can seed this requirement, so no candidate
      // emits. Fall back to candidates with no number cards: one slot stays
      // reserved for the printed number a meld needs, and the other slots stay
      // empty or take wild faces. A `color` or `colorRun` fallback is pinned to
      // a color like every other candidate of those kinds, so the search tries
      // one per color and picks the best; wild faces of other colors never fill
      // its slots. The search still reaches a leaf, so the plan reports the
      // cards still needed and keeps the cards the other requirements use
      // instead of dropping every card.
      const requirement = requirements[reqIndex]!;
      const fallbackColors: (Color | null)[] =
        requirement.kind === 'color' || requirement.kind === 'colorRun' ? [...COLORS] : [null];
      for (const color of fallbackColors) {
        const fallback: Candidate = {
          requirement,
          runStart: null,
          color,
          numberCards: [],
          emptySlots: requirement.size,
        };
        chosen.push(fallback);
        search(reqIndex + 1, emptySoFar + fallback.emptySlots, numberPenaltySoFar);
        chosen.pop();
      }
    }
  };

  search(0, 0, 0);

  const best = bestBox.current;
  if (best !== null) {
    best.usedIds.sort((a, b) => a - b);
  }

  if (best === null) {
    // Unreachable: every requirement emits at least one candidate, a fallback
    // when no number card can seed it, so the search always reaches a leaf.
    // Keep the guard so the contract stays total even if the search changes.
    const total = requirements.reduce((sum, requirement) => sum + requirement.size, 0);
    return { groups: null, missing: total, useful: [], placed: requirements.map(() => 0) };
  }

  if (best.missing > 0) {
    return { groups: null, missing: best.missing, useful: best.usedIds, placed: best.placed };
  }

  // Nothing is missing, so this is a complete lay-down. Every candidate carries
  // a printed number, so `formMeld` accepts every group; the check is a guard
  // that upholds the contract that missing 0 implies a lay-down.
  const groups = buildGroups(best);
  if (!groupsAreLayDown(groups, best.combination, hand)) {
    // Unreachable while candidates carry a number card. Report the plan as
    // incomplete rather than claim missing 0 without a lay-down; `placed`
    // still reports the cards the search placed.
    return { groups: null, missing: 1, useful: best.usedIds, placed: best.placed };
  }
  return { groups, missing: 0, useful: best.usedIds, placed: best.placed };
}

/** The cards the plan places in each requirement, in requirement order: the
 *  number cards of every candidate plus the wild faces matched to its slots.
 *  `slots` holds one entry per empty slot in candidate order, and a fallback
 *  reserves one slot for the printed number a meld needs, so its slots start
 *  one later. */
function placedOf(chosen: readonly Candidate[], slotWild: readonly number[]): number[] {
  const placed: number[] = [];
  let slotOffset = 0;
  for (const candidate of chosen) {
    const isFallback = candidate.numberCards.length === 0;
    const wildSlots = Math.max(0, isFallback ? candidate.emptySlots - 1 : candidate.emptySlots);
    let matched = 0;
    for (let i = 0; i < wildSlots; i++) {
      if (slotWild[slotOffset + i]! >= 0) {
        matched += 1;
      }
    }
    placed.push(candidate.numberCards.length + matched);
    slotOffset += wildSlots;
  }
  return placed;
}

/** The milestone the view's player must lay down:
 *  profile.milestones[players[you].milestone]. */
export function currentMilestoneForView(view: PlayerView): Milestone {
  const { milestones } = getProfile(view.profileId);
  return milestones[view.players[view.you]!.milestone]!;
}

/** Sums the tie-break penalty of a list of cards. */
function penaltyOf(
  cards: readonly VisibleCard[],
  penaltyById: ReadonlyMap<CardId, number>,
): number {
  let total = 0;
  for (const card of cards) {
    total += penaltyById.get(card.id)!;
  }
  return total;
}

/** Identifies a candidate by what the search can tell apart: the mask of the
 *  hand cards the placed candidates and this one together use, its empty
 *  slots and - only when it leaves slots for wild faces - its pinned color.
 *  Two candidates with the same key use the same cards, miss the same number
 *  of cards and fill wilds the same way, so the search needs to try only one
 *  of them; the run start is left out because any start a shape generates fits
 *  the cards it places, so the start cannot change the outcome. The color is
 *  left out when there are no empty slots, because no wild is matched against
 *  it. */
function candidateKey(
  mask: number,
  candidate: Candidate,
  colorIndexOf: ReadonlyMap<Color, number>,
): number {
  // Color index 0..4 and empty slots < 16 keep the fields from bleeding into
  // each other; the mask stays an exact integer up to 41 cards.
  const colorIndex =
    candidate.emptySlots > 0 && candidate.color !== null
      ? colorIndexOf.get(candidate.color)! + 1
      : 0;
  return (mask * 8 + colorIndex) * 16 + candidate.emptySlots;
}

/** The fewest empty slots one requirement can leave, giving it the best number
 *  cards in `hand` and setting card disjointness and wild faces aside. Every
 *  plan must leave at least this many empty slots for the requirement, so the
 *  value is a lower bound the search prunes with. */
function minEmptyFor(requirement: MeldRequirement, hand: readonly VisibleCard[]): number {
  let mostCards = 0;
  for (const shape of shapesFor(requirement)) {
    let cards: number;
    if (shape.kind === 'group') {
      let matching = 0;
      for (const card of hand) {
        if (isNumber(card.face) && shape.matches(card.face)) {
          matching++;
        }
      }
      cards = Math.min(shape.size, matching);
    } else if (shape.kind === 'sequence') {
      let filled = 0;
      for (let position = 0; position < shape.size; position++) {
        const value = shape.start + shape.step * position;
        const hasCard = hand.some(
          (card) =>
            isNumber(card.face) &&
            card.face.value === value &&
            (shape.color === null || card.face.color === null || card.face.color === shape.color),
        );
        if (hasCard) {
          filled++;
        }
      }
      cards = Math.min(shape.size, filled);
    } else {
      let filled = 0;
      for (let pair = 0; pair < shape.pairs; pair++) {
        const value = shape.start + pair;
        let matching = 0;
        for (const card of hand) {
          if (isNumber(card.face) && card.face.value === value) {
            matching++;
          }
        }
        filled += Math.min(2, matching);
      }
      cards = Math.min(shape.size, filled);
    }
    if (cards > mostCards) {
      mostCards = cards;
    }
  }
  return requirement.size - mostCards;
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
      cards.push(toCard(visible));
    }
    const options = candidate.runStart !== null ? { runStart: candidate.runStart } : undefined;
    if (!formMeld(candidate.requirement, cards, 'color', options).ok) {
      return false;
    }
  }
  return true;
}

/** Lists every meld shape one requirement can take, in a fixed order so the
 *  search is deterministic. */
function shapesFor(requirement: MeldRequirement): Shape[] {
  const { kind, size } = requirement;
  const shapes: Shape[] = [];
  switch (kind) {
    case 'set':
      for (let value = 1; value <= 12; value++) {
        shapes.push({
          kind: 'group',
          size,
          color: null,
          runStart: null,
          matches: (face) => face.value === value,
        });
      }
      break;
    case 'run':
      for (let start = 1; start + size - 1 <= 12; start++) {
        shapes.push({ kind: 'sequence', size, color: null, runStart: start, start, step: 1 });
      }
      break;
    case 'colorRun':
      for (let start = 1; start + size - 1 <= 12; start++) {
        for (const color of COLORS) {
          shapes.push({ kind: 'sequence', size, color, runStart: start, start, step: 1 });
        }
      }
      break;
    case 'oddRun':
      // An odd run starts at an odd value and steps by 2, so stepping the
      // start by 2 keeps every start odd and visits each valid one.
      for (let start = 1; start + 2 * (size - 1) <= 12; start += 2) {
        shapes.push({ kind: 'sequence', size, color: null, runStart: start, start, step: 2 });
      }
      break;
    case 'evenRun':
      // An even run starts at an even value and steps by 2, so stepping the
      // start by 2 keeps every start even and visits each valid one.
      for (let start = 2; start + 2 * (size - 1) <= 12; start += 2) {
        shapes.push({ kind: 'sequence', size, color: null, runStart: start, start, step: 2 });
      }
      break;
    case 'pairRun':
      for (let start = 1; start + size / 2 - 1 <= 12; start++) {
        shapes.push({ kind: 'pairRun', size, runStart: start, start, pairs: size / 2 });
      }
      break;
    case 'color':
      for (const color of COLORS) {
        shapes.push({
          kind: 'group',
          size,
          color,
          runStart: null,
          matches: (face) => face.color === color || face.color === null,
        });
      }
      break;
    case 'odd':
      shapes.push({
        kind: 'group',
        size,
        color: null,
        runStart: null,
        matches: (face) => face.value % 2 === 1,
      });
      break;
    case 'even':
      shapes.push({
        kind: 'group',
        size,
        color: null,
        runStart: null,
        matches: (face) => face.value % 2 === 0,
      });
      break;
  }
  return shapes;
}

/** Assigns number cards of `hand` to one shape and emits a candidate for each
 *  disjoint way to do it. A shape that matches no card emits nothing: a meld
 *  needs at least one printed number, so a candidate built only from wild
 *  faces could never form a lay-down and is never worth considering. */
function assignShape(
  shape: Shape,
  requirement: MeldRequirement,
  hand: readonly VisibleCard[],
  usedIds: ReadonlySet<CardId>,
  emit: (candidate: Candidate) => void,
): void {
  switch (shape.kind) {
    case 'group':
      assignGroup(shape, requirement, hand, usedIds, emit);
      break;
    case 'sequence':
      assignSequence(shape, requirement, hand, usedIds, emit);
      break;
    case 'pairRun':
      assignPairRun(shape, requirement, hand, usedIds, emit);
      break;
  }
}

/** A group shape (set, color, odd, even): every non-empty subset of the
 *  matching hand cards, up to `size` cards. */
function assignGroup(
  shape: Extract<Shape, { kind: 'group' }>,
  requirement: MeldRequirement,
  hand: readonly VisibleCard[],
  usedIds: ReadonlySet<CardId>,
  emit: (candidate: Candidate) => void,
): void {
  const cards: VisibleCard[] = [];
  for (const card of hand) {
    if (usedIds.has(card.id)) {
      continue;
    }
    if (isNumber(card.face) && shape.matches(card.face)) {
      cards.push(card);
    }
  }
  const maxTake = Math.min(shape.size, cards.length);
  const taken: VisibleCard[] = [];
  const walk = (start: number): void => {
    if (taken.length >= 1) {
      emit(makeCandidate(requirement, null, shape.color, taken, shape.size));
    }
    if (taken.length === maxTake) {
      return;
    }
    for (let i = start; i < cards.length; i++) {
      taken.push(cards[i]!);
      walk(i + 1);
      taken.pop();
    }
  };
  walk(0);
}

/** A sequence shape (run, color run, odd run, even run): one card per
 *  position, or an empty slot, so a run can draw from many disjoint subsets.
 *  `taken` holds the cards this requirement already placed so the same card is
 *  not used at two positions. */
function assignSequence(
  shape: Extract<Shape, { kind: 'sequence' }>,
  requirement: MeldRequirement,
  hand: readonly VisibleCard[],
  usedIds: ReadonlySet<CardId>,
  emit: (candidate: Candidate) => void,
): void {
  const taken = new Set<CardId>();
  const placed: VisibleCard[] = [];
  const walk = (position: number): void => {
    if (position === shape.size) {
      if (placed.length >= 1) {
        emit(makeCandidate(requirement, shape.runStart, shape.color, placed, shape.size));
      }
      return;
    }
    const value = shape.start + shape.step * position;
    for (const card of hand) {
      if (taken.has(card.id) || usedIds.has(card.id)) {
        continue;
      }
      if (!isNumber(card.face) || card.face.value !== value) {
        continue;
      }
      if (shape.color !== null && card.face.color !== null && card.face.color !== shape.color) {
        continue;
      }
      taken.add(card.id);
      placed.push(card);
      walk(position + 1);
      placed.pop();
      taken.delete(card.id);
    }
    // Leave this position for a wild face (or empty).
    walk(position + 1);
  };
  walk(0);
}

/** A run of pairs: for each value of the pairs, take no card, one card or two
 *  cards of that value, so the shape can draw from many disjoint subsets. */
function assignPairRun(
  shape: Extract<Shape, { kind: 'pairRun' }>,
  requirement: MeldRequirement,
  hand: readonly VisibleCard[],
  usedIds: ReadonlySet<CardId>,
  emit: (candidate: Candidate) => void,
): void {
  const taken = new Set<CardId>();
  const placed: VisibleCard[] = [];
  const walk = (pair: number): void => {
    if (pair === shape.pairs) {
      if (placed.length >= 1) {
        emit(makeCandidate(requirement, shape.runStart, null, placed, shape.size));
      }
      return;
    }
    const value = shape.start + pair;
    const options: VisibleCard[] = [];
    for (const card of hand) {
      if (taken.has(card.id) || usedIds.has(card.id)) {
        continue;
      }
      if (isNumber(card.face) && card.face.value === value) {
        options.push(card);
      }
    }
    // Take no card of this value.
    walk(pair + 1);
    // Take one card of this value.
    for (let i = 0; i < options.length; i++) {
      taken.add(options[i]!.id);
      placed.push(options[i]!);
      walk(pair + 1);
      placed.pop();
      taken.delete(options[i]!.id);
    }
    // Take two cards of this value.
    for (let i = 0; i < options.length; i++) {
      for (let j = i + 1; j < options.length; j++) {
        taken.add(options[i]!.id);
        taken.add(options[j]!.id);
        placed.push(options[i]!, options[j]!);
        walk(pair + 1);
        placed.pop();
        placed.pop();
        taken.delete(options[i]!.id);
        taken.delete(options[j]!.id);
      }
    }
  };
  walk(0);
}

function makeCandidate(
  requirement: MeldRequirement,
  runStart: number | null,
  color: Color | null,
  numberCards: readonly VisibleCard[],
  size: number,
): Candidate {
  return {
    requirement,
    runStart,
    color,
    numberCards: [...numberCards],
    emptySlots: size - numberCards.length,
  };
}

/** Matches wild faces to empty slots with Kuhn's augmenting-path algorithm and
 *  returns the number of filled slots, writing into `slotWild`, per slot, the
 *  index of the wild that fills it (-1 when the slot stays empty). `slots` and
 *  `wildColorIdx` hold color indexes, -1 standing for "any color": a wild
 *  fills a slot when it has no fixed color or the slot's color. */
function matchWilds(
  slots: readonly number[],
  wildColorIdx: readonly number[],
  slotWild: number[],
): number {
  const slotCount = slots.length;
  const wildCount = wildColorIdx.length;
  slotWild.length = slotCount;
  for (let i = 0; i < slotCount; i++) {
    slotWild[i] = -1;
  }
  if (slotCount === 0 || wildCount === 0) {
    return 0;
  }

  const slotForWild = new Array<number>(wildCount).fill(-1);
  const visited = new Array<boolean>(wildCount).fill(false);

  const augment = (slotIndex: number): boolean => {
    const slotColor = slots[slotIndex]!;
    for (let wildIndex = 0; wildIndex < wildCount; wildIndex++) {
      if (visited[wildIndex]) {
        continue;
      }
      const wildColor = wildColorIdx[wildIndex]!;
      if (slotColor !== -1 && wildColor !== -1 && wildColor !== slotColor) {
        continue;
      }
      visited[wildIndex] = true;
      const currentSlot = slotForWild[wildIndex]!;
      if (currentSlot === -1 || augment(currentSlot)) {
        slotForWild[wildIndex] = slotIndex;
        slotWild[slotIndex] = wildIndex;
        return true;
      }
    }
    return false;
  };

  let matched = 0;
  for (let slotIndex = 0; slotIndex < slotCount; slotIndex++) {
    visited.fill(false);
    if (augment(slotIndex)) {
      matched++;
    }
  }

  return matched;
}

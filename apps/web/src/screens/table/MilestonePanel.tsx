import { type JSX } from 'react';

import {
  type Card,
  type Color,
  type MeldRequirement,
  type Milestone,
  type Side,
  COLORS,
  faceOf,
} from '@milestones/engine';

import { MilestoneTrail } from './MilestoneTrail';
import styles from './Hand.module.css';

/** How close the hand is to one requirement of the milestone. */
export type MilestoneGroupProgress = {
  /** The requirement in words, e.g. "Set of 4". */
  label: string;
  /** Cards of the hand that can go into the meld. */
  have: number;
  /** Cards the requirement asks for. */
  need: number;
};

/** The progress of one milestone for one hand: the panel of
 *  docs/design/Main.dc.html between the piles and the meld area. */
export type MilestoneProgress = {
  /** The 1-based milestone number in progress. */
  milestone: number;
  /** The milestones the profile holds. */
  total: number;
  /** The milestone label, e.g. "1 set of 4 + 1 run of 4". */
  label: string;
  /** One entry per requirement, in order. */
  groups: MilestoneGroupProgress[];
  /** The cards still missing across the groups. */
  away: number;
};

/** The words of one requirement, as the group chip and the milestone label
 *  of the profiles phrase them. The lay-down sheet reuses them for its group
 *  rows. */
export function requirementLabel(requirement: MeldRequirement): string {
  switch (requirement.kind) {
    case 'set':
      return `Set of ${requirement.size}`;
    case 'run':
      return `Run of ${requirement.size}`;
    case 'colorRun':
      return `Color run of ${requirement.size}`;
    case 'color':
      return `${requirement.size} of one color`;
    case 'odd':
      return `${requirement.size} odd`;
    case 'even':
      return `${requirement.size} even`;
    case 'oddRun':
      return `Odd run of ${requirement.size}`;
    case 'evenRun':
      return `Even run of ${requirement.size}`;
    case 'pairRun':
      return `Run of ${requirement.size / 2} pairs`;
  }
}

/** The countable shape of one hand, seen from one side: number cards per
 *  value and color, wild and star faces, and the odd and even totals. */
type HandCounts = {
  value: number[]; // index 1..12
  colorValue: Record<Color, number[]>; // index 1..12
  color: Record<Color, number>;
  wild: number; // any number, any color
  star: Record<Color, number>; // any number, fixed color
  odd: number;
  even: number;
};

function countHand(cards: readonly Card[], side: Side): HandCounts {
  const counts: HandCounts = {
    value: Array(13).fill(0),
    colorValue: {
      amber: Array(13).fill(0),
      teal: Array(13).fill(0),
      violet: Array(13).fill(0),
      coral: Array(13).fill(0),
    },
    color: { amber: 0, teal: 0, violet: 0, coral: 0 },
    wild: 0,
    star: { amber: 0, teal: 0, violet: 0, coral: 0 },
    odd: 0,
    even: 0,
  };
  for (const card of cards) {
    const face = faceOf(card, side);
    if (face.kind === 'number') {
      counts.value[face.value] = (counts.value[face.value] ?? 0) + 1;
      if (face.value % 2 === 1) {
        counts.odd += 1;
      } else {
        counts.even += 1;
      }
      if (face.color !== null) {
        counts.colorValue[face.color][face.value] =
          (counts.colorValue[face.color][face.value] ?? 0) + 1;
        counts.color[face.color] += 1;
      }
    } else if (face.kind === 'wild') {
      if (face.color === null) {
        counts.wild += 1;
      } else {
        counts.star[face.color] += 1;
      }
    }
  }
  return counts;
}

/** The fillers that fit any number slot: every wild and every star face. */
function anyFillers(counts: HandCounts): number {
  return counts.wild + COLORS.reduce((sum, color) => sum + counts.star[color], 0);
}

/** A deep copy of the hand counts, so one assignment attempt can consume
 *  cards without touching the counts of another attempt. */
function cloneCounts(counts: HandCounts): HandCounts {
  return {
    value: [...counts.value],
    colorValue: {
      amber: [...counts.colorValue.amber],
      teal: [...counts.colorValue.teal],
      violet: [...counts.colorValue.violet],
      coral: [...counts.colorValue.coral],
    },
    color: { ...counts.color },
    wild: counts.wild,
    star: { ...counts.star },
    odd: counts.odd,
    even: counts.even,
  };
}

/** Remove n number cards of `value`. With `color`, only that color is taken;
 *  without, the colored cards come first (COLORS order) and colorless cards
 *  (Flip wild side) last. The value, color, odd and even totals stay in step. */
function takeNumbers(counts: HandCounts, value: number, n: number, color?: Color): void {
  if (color !== undefined) {
    const avail = counts.colorValue[color][value] ?? 0;
    const take = Math.min(avail, n);
    counts.colorValue[color][value] = avail - take;
    counts.color[color] -= take;
    counts.value[value] = (counts.value[value] ?? 0) - take;
    if (value % 2 === 1) {
      counts.odd -= take;
    } else {
      counts.even -= take;
    }
    return;
  }
  let remaining = n;
  for (const c of COLORS) {
    if (remaining === 0) {
      break;
    }
    const avail = counts.colorValue[c][value] ?? 0;
    const take = Math.min(avail, remaining);
    if (take > 0) {
      counts.colorValue[c][value] = avail - take;
      counts.color[c] -= take;
      remaining -= take;
    }
  }
  counts.value[value] = (counts.value[value] ?? 0) - n;
  if (value % 2 === 1) {
    counts.odd -= n;
  } else {
    counts.even -= n;
  }
}

/** Remove n number cards of one color, of any value. */
function takeColorCards(counts: HandCounts, color: Color, n: number): void {
  let remaining = n;
  for (let value = 1; value <= 12; value++) {
    if (remaining === 0) {
      break;
    }
    const avail = counts.colorValue[color][value] ?? 0;
    const take = Math.min(avail, remaining);
    if (take > 0) {
      counts.colorValue[color][value] = avail - take;
      counts.color[color] -= take;
      counts.value[value] = (counts.value[value] ?? 0) - take;
      if (value % 2 === 1) {
        counts.odd -= take;
      } else {
        counts.even -= take;
      }
      remaining -= take;
    }
  }
}

/** Remove n number cards of one parity (1 odd, 0 even), any color and value. */
function takeParityCards(counts: HandCounts, parity: number, n: number): void {
  let remaining = n;
  for (let value = 1; value <= 12; value++) {
    if (remaining === 0) {
      break;
    }
    if (value % 2 !== parity) {
      continue;
    }
    const avail = counts.value[value] ?? 0;
    const take = Math.min(avail, remaining);
    if (take > 0) {
      let left = take;
      for (const c of COLORS) {
        if (left === 0) {
          break;
        }
        const cavail = counts.colorValue[c][value] ?? 0;
        const ctake = Math.min(cavail, left);
        if (ctake > 0) {
          counts.colorValue[c][value] = cavail - ctake;
          counts.color[c] -= ctake;
          left -= ctake;
        }
      }
      counts.value[value] = avail - take;
      remaining -= take;
    }
  }
  if (parity === 1) {
    counts.odd -= n;
  } else {
    counts.even -= n;
  }
}

/** Remove n filler cards. With `color`, the fillers are the wilds and the
 *  stars of that color; without, any wild and any star. Wilds go first. */
function takeFillers(counts: HandCounts, n: number, color?: Color): void {
  let remaining = n;
  const wildTake = Math.min(counts.wild, remaining);
  counts.wild -= wildTake;
  remaining -= wildTake;
  if (color !== undefined) {
    const starTake = Math.min(counts.star[color], remaining);
    counts.star[color] -= starTake;
    return;
  }
  for (const c of COLORS) {
    if (remaining === 0) {
      break;
    }
    const starTake = Math.min(counts.star[c], remaining);
    counts.star[c] -= starTake;
    remaining -= starTake;
  }
}

/** Assign the best set of the hand: consume its cards and return how many
 *  cards the set holds. A set is one value; wild and star faces fill the
 *  rest. A set needs at least one number card. */
function assignSet(counts: HandCounts, size: number): number {
  const fillers = anyFillers(counts);
  let bestValue = -1;
  let bestHave = 0;
  for (let value = 1; value <= 12; value++) {
    const n = counts.value[value] ?? 0;
    if (n === 0) {
      continue;
    }
    const have = Math.min(size, n + fillers);
    if (have > bestHave) {
      bestHave = have;
      bestValue = value;
    }
  }
  if (bestValue === -1) {
    return 0;
  }
  const numTake = Math.min(counts.value[bestValue] ?? 0, size);
  takeNumbers(counts, bestValue, numTake);
  const fillerTake = Math.min(fillers, size - numTake);
  takeFillers(counts, fillerTake);
  return numTake + fillerTake;
}

/** Assign the best run: `size` consecutive values with step 1 or 2, `parity`
 *  pinning the values of odd and even runs, `color` restricting to one color.
 *  Distinct number values fill the slots, wild and star faces the rest. A run
 *  needs at least one number card. Consume the cards and return the have. */
function assignRun(
  counts: HandCounts,
  size: number,
  options: { step: number; parity?: number; color?: Color },
): number {
  const span = options.step * (size - 1);
  let bestStart = -1;
  let bestHave = 0;
  for (let start = 1; start + span <= 12; start++) {
    if (options.parity !== undefined && start % 2 !== options.parity) {
      continue;
    }
    let distinct = 0;
    for (let value = start; value <= start + span; value += options.step) {
      const count =
        options.color === undefined
          ? (counts.value[value] ?? 0)
          : (counts.colorValue[options.color][value] ?? 0);
      if (count > 0) {
        distinct += 1;
      }
    }
    if (distinct === 0) {
      continue;
    }
    const fillers =
      options.color === undefined ? anyFillers(counts) : counts.wild + counts.star[options.color];
    const have = Math.min(size, distinct + fillers);
    if (have > bestHave) {
      bestHave = have;
      bestStart = start;
    }
  }
  if (bestStart === -1) {
    return 0;
  }
  const fillers =
    options.color === undefined ? anyFillers(counts) : counts.wild + counts.star[options.color];
  let numTake = 0;
  for (let value = bestStart; value <= bestStart + span; value += options.step) {
    if (numTake >= size) {
      break;
    }
    const count =
      options.color === undefined
        ? (counts.value[value] ?? 0)
        : (counts.colorValue[options.color][value] ?? 0);
    if (count > 0) {
      takeNumbers(counts, value, 1, options.color);
      numTake += 1;
    }
  }
  const fillerTake = Math.min(fillers, size - numTake);
  takeFillers(counts, fillerTake, options.color);
  return numTake + fillerTake;
}

/** Assign the best color group: number cards of one color, wild and star
 *  faces of that color fill the rest. It needs at least one number card of
 *  the color. Consume the cards and return the have. */
function assignColor(counts: HandCounts, color: Color, size: number): number {
  if (counts.color[color] === 0) {
    return 0;
  }
  const fillers = counts.wild + counts.star[color];
  const numTake = Math.min(counts.color[color], size);
  takeColorCards(counts, color, numTake);
  const fillerTake = Math.min(fillers, size - numTake);
  takeFillers(counts, fillerTake, color);
  return numTake + fillerTake;
}

/** Assign the best odd or even group: `size` cards of one parity, wild and
 *  star faces fill the rest. It needs at least one number card of the
 *  parity. Consume the cards and return the have. */
function assignParity(counts: HandCounts, size: number, parity: number): number {
  const total = parity === 1 ? counts.odd : counts.even;
  if (total === 0) {
    return 0;
  }
  const fillers = anyFillers(counts);
  const numTake = Math.min(total, size);
  takeParityCards(counts, parity, numTake);
  const fillerTake = Math.min(fillers, size - numTake);
  takeFillers(counts, fillerTake);
  return numTake + fillerTake;
}

/** Assign the best run of pairs: at most two cards per value, the values
 *  consecutive and the span fitting the pairs. It needs at least one number
 *  card. Consume the cards and return the have. */
function assignPairRun(counts: HandCounts, size: number): number {
  const pairs = Math.floor(size / 2);
  if (pairs === 0) {
    return 0;
  }
  let bestStart = -1;
  let bestHave = 0;
  for (let start = 1; start + pairs - 1 <= 12; start++) {
    let usable = 0;
    let hasNumber = false;
    for (let value = start; value < start + pairs; value++) {
      const count = counts.value[value] ?? 0;
      usable += Math.min(2, count);
      if (count > 0) {
        hasNumber = true;
      }
    }
    if (!hasNumber) {
      continue;
    }
    const have = Math.min(size, usable + anyFillers(counts));
    if (have > bestHave) {
      bestHave = have;
      bestStart = start;
    }
  }
  if (bestStart === -1) {
    return 0;
  }
  let numTake = 0;
  for (let value = bestStart; value < bestStart + pairs; value++) {
    const take = Math.min(2, counts.value[value] ?? 0, size - numTake);
    if (take > 0) {
      takeNumbers(counts, value, take);
      numTake += take;
    }
  }
  const fillerTake = Math.min(anyFillers(counts), size - numTake);
  takeFillers(counts, fillerTake);
  return numTake + fillerTake;
}

/** Try `choose` for every color on a copy of the counts, keep the color that
 *  fits the most cards, and assign for real with that color. */
function assignBestColor(
  counts: HandCounts,
  choose: (work: HandCounts, color: Color) => number,
): number {
  let bestColor: Color | undefined;
  let bestHave = 0;
  for (const color of COLORS) {
    const have = choose(cloneCounts(counts), color);
    if (have > bestHave) {
      bestHave = have;
      bestColor = color;
    }
  }
  if (bestColor === undefined) {
    return 0;
  }
  return choose(counts, bestColor);
}

/** Assign one requirement to the counts: consume the best meld it fits and
 *  return how many cards of the hand go into it, at most the requirement's
 *  size. The counts follow the rules of `formMeld`: a block is never part of
 *  a meld, a set holds one value, runs need distinct values, a color group
 *  one color. */
function assignRequirement(counts: HandCounts, requirement: MeldRequirement): number {
  const size = requirement.size;
  switch (requirement.kind) {
    case 'set':
      return assignSet(counts, size);
    case 'run':
      return assignRun(counts, size, { step: 1 });
    case 'colorRun':
      return assignBestColor(counts, (work, color) => assignRun(work, size, { step: 1, color }));
    case 'color':
      return assignBestColor(counts, (work, color) => assignColor(work, color, size));
    case 'odd':
      return assignParity(counts, size, 1);
    case 'even':
      return assignParity(counts, size, 0);
    case 'oddRun':
      return assignRun(counts, size, { step: 2, parity: 1 });
    case 'evenRun':
      return assignRun(counts, size, { step: 2, parity: 0 });
    case 'pairRun':
      return assignPairRun(counts, size);
  }
}

/** The cards still missing: per group, the size minus the have, floored at
 *  zero, summed over the groups. */
function cardsAway(sizes: number[], haves: number[]): number {
  return sizes.reduce((sum, size, index) => sum + Math.max(0, size - (haves[index] ?? 0)), 0);
}

/** The group orders to try, the requirement order first so it wins ties. A
 *  milestone holds at most three requirements, so this stays tiny; a longer
 *  list would be too many permutations and falls back to the requirement
 *  order alone. */
function groupOrders(count: number): number[][] {
  const identity = Array.from({ length: count }, (_, index) => index);
  if (count <= 1 || count > 6) {
    return [identity];
  }
  const orders: number[][] = [identity];
  const order = [...identity];
  for (;;) {
    if (!nextPermutation(order)) {
      break;
    }
    orders.push([...order]);
  }
  return orders;
}

/** The next permutation in lexicographic order, or false at the last one. */
function nextPermutation(order: number[]): boolean {
  let i = order.length - 2;
  while (i >= 0 && (order[i] ?? 0) >= (order[i + 1] ?? 0)) {
    i--;
  }
  if (i < 0) {
    return false;
  }
  let j = order.length - 1;
  while ((order[j] ?? 0) <= (order[i] ?? 0)) {
    j--;
  }
  [order[i], order[j]] = [order[j]!, order[i]!];
  for (let left = i + 1, right = order.length - 1; left < right; left++, right--) {
    [order[left], order[right]] = [order[right]!, order[left]!];
  }
  return true;
}

/** The progress of one milestone for one hand. `milestone` is undefined when
 *  the profile has no milestone of that number; the panel then shows no
 *  groups. The hand's cards are assigned across the requirement groups so
 *  that no card counts toward more than one group: each group takes the best
 *  meld it fits from the cards the earlier groups left, and the group order is
 *  searched so the fewest cards end up away. */
export function milestoneProgress(
  cards: readonly Card[],
  side: Side,
  milestone: Milestone | undefined,
  milestoneNumber: number,
  total: number,
): MilestoneProgress {
  const counts = countHand(cards, side);
  const requirements = milestone?.requirements ?? [];
  const sizes = requirements.map((requirement) => requirement.size);

  let bestHaves = requirements.map(() => 0);
  let bestAway = cardsAway(sizes, bestHaves);
  for (const order of groupOrders(requirements.length)) {
    const work = cloneCounts(counts);
    const haves = new Array<number>(requirements.length).fill(0);
    for (const index of order) {
      haves[index] = assignRequirement(work, requirements[index]!);
    }
    const away = cardsAway(sizes, haves);
    if (away < bestAway) {
      bestAway = away;
      bestHaves = haves;
    }
  }

  const groups = requirements.map((requirement, index) => ({
    label: requirementLabel(requirement),
    have: bestHaves[index]!,
    need: requirement.size,
  }));
  return {
    milestone: milestoneNumber,
    total,
    label: milestone?.label ?? '',
    groups,
    away: bestAway,
  };
}

/** The words of the away slot of the panel: how many cards the hand still
 *  misses, or that the milestone is laid down or ready. */
function awayLabel(progress: MilestoneProgress, laidDown: boolean): string {
  if (laidDown) {
    return 'Laid down';
  }
  if (progress.away === 0) {
    return 'Milestone ready';
  }
  if (progress.away === 1) {
    return '1 card away';
  }
  return `${progress.away} cards away`;
}

/** The milestone panel at the bottom of docs/design/Main.dc.html: the
 *  milestone and how many cards are away, the requirement in words, one
 *  have/need chip per group and the milestone trail. `note` adds the
 *  reminder line docs/design/Flip.dc.html draws under the requirement. */
export function MilestonePanel(props: {
  progress: MilestoneProgress;
  laidDown: boolean;
  /** A note under the requirement, or undefined for no note. */
  note?: string;
}): JSX.Element {
  const { progress, laidDown } = props;
  return (
    <section className={styles.milestonePanel} aria-label="Your milestone">
      <div className={styles.milestoneHead}>
        <span className={styles.milestoneCaption}>
          Your milestone {progress.milestone} of {progress.total}
        </span>
        <span className={styles.milestoneAway}>{awayLabel(progress, laidDown)}</span>
      </div>
      <div className={styles.milestoneRequirement}>{progress.label}</div>
      {props.note === undefined ? null : <div className={styles.milestoneNote}>{props.note}</div>}
      <div className={styles.milestoneGroups}>
        {progress.groups.map((group, index) => (
          <div key={`${group.label}-${index}`} className={styles.milestoneGroup}>
            <span>{group.label}</span>
            <span className={group.have >= group.need ? styles.groupDone : styles.groupOpen}>
              {group.have}/{group.need}
            </span>
          </div>
        ))}
      </div>
      <MilestoneTrail
        label={`Your milestones: ${progress.milestone - 1} of ${progress.total} done`}
        current={progress.milestone}
        total={progress.total}
      />
    </section>
  );
}

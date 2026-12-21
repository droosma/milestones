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
 *  of the profiles phrase them. */
function requirementLabel(requirement: MeldRequirement): string {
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

/** A set: every number card of one value, wild and star faces fill the rest.
 *  A set needs at least one number card. */
function setHave(counts: HandCounts, size: number): number {
  let best = 0;
  for (let value = 1; value <= 12; value++) {
    if ((counts.value[value] ?? 0) === 0) {
      continue;
    }
    best = Math.max(best, (counts.value[value] ?? 0) + anyFillers(counts));
  }
  return Math.min(size, best);
}

/** A run of `size` consecutive values with step 1 or 2; `parity` pins the
 *  values of odd and even runs. Distinct number values fill the slots, wild
 *  and star faces the rest. A run needs at least one number card. */
function runHave(
  counts: HandCounts,
  size: number,
  options: { step: number; parity?: number; color?: Color },
): number {
  const span = options.step * (size - 1);
  let best = 0;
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
    best = Math.max(best, Math.min(size, distinct + fillers));
  }
  return best;
}

/** A color group: number cards of one color, wild and star faces of that
 *  color fill the rest. It needs at least one number card of the color. */
function colorHave(counts: HandCounts, color: Color, size: number): number {
  if (counts.color[color] === 0) {
    return 0;
  }
  return Math.min(size, counts.color[color] + counts.wild + counts.star[color]);
}

/** A run of pairs: at most two cards per value, the values consecutive and
 *  the span fitting the pairs. It needs at least one number card. */
function pairRunHave(counts: HandCounts, size: number): number {
  const pairs = Math.floor(size / 2);
  if (pairs === 0) {
    return 0;
  }
  let best = 0;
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
    best = Math.max(best, Math.min(size, usable + anyFillers(counts)));
  }
  return best;
}

/** How many cards of the hand can go into one requirement, at most the
 *  requirement's size. The counts follow the rules of `formMeld`: a block is
 *  never part of a meld, a set holds one value, runs need distinct values, a
 *  color group one color. */
function haveFor(counts: HandCounts, requirement: MeldRequirement): number {
  const size = requirement.size;
  switch (requirement.kind) {
    case 'set':
      return setHave(counts, size);
    case 'run':
      return runHave(counts, size, { step: 1 });
    case 'colorRun':
      return Math.max(...COLORS.map((color) => runHave(counts, size, { step: 1, color })));
    case 'color':
      return Math.max(...COLORS.map((color) => colorHave(counts, color, size)));
    case 'odd':
      return counts.odd === 0 ? 0 : Math.min(size, counts.odd + anyFillers(counts));
    case 'even':
      return counts.even === 0 ? 0 : Math.min(size, counts.even + anyFillers(counts));
    case 'oddRun':
      return runHave(counts, size, { step: 2, parity: 1 });
    case 'evenRun':
      return runHave(counts, size, { step: 2, parity: 0 });
    case 'pairRun':
      return pairRunHave(counts, size);
  }
}

/** The progress of one milestone for one hand. `milestone` is undefined when
 *  the profile has no milestone of that number; the panel then shows no
 *  groups. */
export function milestoneProgress(
  cards: readonly Card[],
  side: Side,
  milestone: Milestone | undefined,
  milestoneNumber: number,
  total: number,
): MilestoneProgress {
  const counts = countHand(cards, side);
  const groups = (milestone?.requirements ?? []).map((requirement) => ({
    label: requirementLabel(requirement),
    have: haveFor(counts, requirement),
    need: requirement.size,
  }));
  const away = groups.reduce((sum, group) => sum + Math.max(0, group.need - group.have), 0);
  return { milestone: milestoneNumber, total, label: milestone?.label ?? '', groups, away };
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
 *  have/need chip per group and the milestone trail. */
export function MilestonePanel(props: {
  progress: MilestoneProgress;
  laidDown: boolean;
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
      <div className={styles.milestoneGroups}>
        {progress.groups.map((group) => (
          <div key={group.label} className={styles.milestoneGroup}>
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

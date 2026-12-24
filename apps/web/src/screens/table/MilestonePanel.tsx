import { type JSX } from 'react';

import { type MeldRequirement } from '@milestones/engine';

import { type MilestoneProgress } from '../../data/game';
import { MilestoneTrail } from './MilestoneTrail';
import styles from './Hand.module.css';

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

/** The words of `count` requirements of one shape, as the milestone labels of
 *  the profiles phrase them: "2 sets of 3", "1 run of 4". */
function countLabel(requirement: MeldRequirement, count: number): string {
  const { kind, size } = requirement;
  const many = count === 1 ? '' : 's';
  const groupsOf = count === 1 ? '' : `${count} groups of `;
  switch (kind) {
    case 'set':
      return `${count} set${many} of ${size}`;
    case 'run':
      return `${count} run${many} of ${size}`;
    case 'colorRun':
      return `${count} color run${many} of ${size}`;
    case 'oddRun':
      return `${count} odd run${many} of ${size}`;
    case 'evenRun':
      return `${count} even run${many} of ${size}`;
    case 'pairRun':
      return `${count} run${many} of ${size / 2} pairs`;
    case 'color':
      return `${groupsOf}${size} cards of one color`;
    case 'odd':
    case 'even':
      return `${groupsOf}${size} ${kind} numbers`;
  }
}

/** The requirements the planner could not fill from the hand, in words. */
export function missingLabel(progress: MilestoneProgress): string {
  const open = new Map<string, { requirement: MeldRequirement; count: number }>();
  for (const { requirement, have } of progress.groups) {
    if (have < requirement.size) {
      const key = `${requirement.kind}-${requirement.size}`;
      open.set(key, { requirement, count: (open.get(key)?.count ?? 0) + 1 });
    }
  }
  return [...open.values()]
    .map(({ requirement, count }) => countLabel(requirement, count))
    .join(' and ');
}

/** The words of the away slot of the panel: how many cards the hand still
 *  misses, or that the milestone is laid down or ready. The ready words are
 *  "Ready to lay down", as docs/design/Flip.dc.html draws them. */
function awayLabel(progress: MilestoneProgress, laidDown: boolean): string {
  if (laidDown) {
    return 'Laid down';
  }
  if (progress.away === 0) {
    return 'Ready to lay down';
  }
  if (progress.away === 1) {
    return '1 card away';
  }
  return `${progress.away} cards away`;
}

/** The milestone panel at the bottom of docs/design/Main.dc.html: the
 *  milestone and how many cards are away, the requirement in words, one
 *  have/need chip per group and the milestone trail. It draws the progress the
 *  client reports on the view (`you.progress`), which the engine's hand
 *  planner worked out from the hand: the panel holds no rule of its own.
 *  `note` adds the reminder line docs/design/Flip.dc.html draws under the
 *  requirement. */
export function MilestonePanel(props: {
  progress: MilestoneProgress;
  laidDown: boolean;
  /** A note under the requirement, or undefined for no note. */
  note?: string;
  /** Whether the panel draws the have/need group chips and the milestone
   *  trail. docs/design/Flip.dc.html draws the Flip panel without them;
   *  every other mode follows docs/design/Main.dc.html. Default true.
   *  Once laid down the chips are left out: they count the remaining hand. */
  showProgress?: boolean;
}): JSX.Element {
  const { progress, laidDown } = props;
  const showProgress = props.showProgress ?? true;
  // The ready state reads green as docs/design/Flip.dc.html draws it; the
  // other away states keep the gold of docs/design/Main.dc.html.
  const ready = !laidDown && progress.away === 0;
  return (
    <section
      className={styles.milestonePanel}
      aria-label="Your milestone"
      data-laid={laidDown || undefined}
    >
      <div className={styles.milestoneHead}>
        <span className={styles.milestoneCaption}>
          Your milestone {progress.milestone} of {progress.total}
        </span>
        <span className={ready ? styles.milestoneReady : styles.milestoneAway}>
          {awayLabel(progress, laidDown)}
        </span>
      </div>
      <div className={styles.milestoneRequirement}>{progress.label}</div>
      {props.note === undefined ? null : <div className={styles.milestoneNote}>{props.note}</div>}
      {showProgress ? (
        <>
          {laidDown ? null : (
            <div className={styles.milestoneGroups}>
              {progress.groups.map((group, index) => (
                <div key={`${group.requirement.kind}-${index}`} className={styles.milestoneGroup}>
                  <span>{requirementLabel(group.requirement)}</span>
                  <span
                    className={
                      group.have >= group.requirement.size ? styles.groupDone : styles.groupOpen
                    }
                  >
                    {group.have}/{group.requirement.size}
                  </span>
                </div>
              ))}
            </div>
          )}
          <MilestoneTrail
            label={`Your milestones: ${progress.milestone - 1} of ${progress.total} done`}
            current={progress.milestone}
            total={progress.total}
            laidDown={laidDown}
          />
        </>
      ) : null}
    </section>
  );
}

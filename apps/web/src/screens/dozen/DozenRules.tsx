import type { JSX } from 'react';

import {
  createDozenDeck,
  DOZEN_COLUMNS,
  DOZEN_ROWS,
  DOZEN_SLOTS,
  DOZEN_TARGET_POINTS,
} from '@milestones/engine';
import { TITLES } from '@milestones/protocol';

import { RulesHelp, type RulesLevel, RulesScreen, ruleHeadings } from '../rules/Rules';
import styles from '../rules/Rules.module.css';
import { DozenCardFace } from './DozenCard';

const COUNTS = new Map<number, number>();
for (const { value } of createDozenDeck()) {
  COUNTS.set(value, (COUNTS.get(value) ?? 0) + 1);
}

export function DozenRules({ level = 3 }: { level?: RulesLevel }): JSX.Element {
  const { Heading, Subheading } = ruleHeadings(level);
  return (
    <div className={styles.rules}>
      <Heading className={styles.heading}>How to play</Heading>
      <p>
        Everybody has {DOZEN_SLOTS} cards face down, in {DOZEN_ROWS} rows of {DOZEN_COLUMNS}. Two of
        them start face up. The lowest total wins.
      </p>
      <Subheading className={styles.subheading}>The piles</Subheading>
      <p>On your turn, take the top card of the discard pile, or draw one from the draw pile.</p>
      <Subheading className={styles.subheading}>Swapping</Subheading>
      <p>
        Swap that card with any of yours. The card you swap out goes onto the discard pile. A card
        from the discard pile must be swapped.
      </p>
      <Subheading className={styles.subheading}>Turning up</Subheading>
      <p>
        You may also discard a drawn card. Then turn up one of your face-down cards instead. A drawn
        card cannot go back.
      </p>
      <Subheading className={styles.subheading}>Columns</Subheading>
      <p>Three equal numbers face up in one column leave the game and count nothing.</p>
      <Subheading className={styles.subheading}>Closing</Subheading>
      <p>
        When all your cards are face up or gone, you close the hand. Everybody else gets one more
        turn. Then all cards are turned up, and everybody scores what is left.
      </p>
      <Subheading className={styles.subheading}>Doubling</Subheading>
      <p>
        If you closed but do not have fewer points than everybody else, your points of this hand are
        doubled, unless they are 0 or less.
      </p>
      <p>
        After a hand in which somebody reaches {DOZEN_TARGET_POINTS} points, the fewest points win.
        In a race one hand decides. A tie for the win means another hand.
      </p>
      <Heading className={styles.heading}>The cards</Heading>
      <ul className={styles.values}>
        {[...COUNTS].map(([value, count]) => (
          <li key={value} className={styles.value}>
            <span className={styles.valueCard}>
              <DozenCardFace slot={{ id: value, value }} />
            </span>
            <span className={styles.spoken}>{value}: </span>
            {count} cards
          </li>
        ))}
      </ul>
    </div>
  );
}

export function DozenRulesScreen(): JSX.Element {
  return (
    <RulesScreen title={TITLES.games.dozen}>
      <DozenRules level={2} />
    </RulesScreen>
  );
}

export function DozenHelp(props: { itemClass: string }): JSX.Element {
  return (
    <RulesHelp label={`How to play ${TITLES.games.dozen}`} itemClass={props.itemClass}>
      <DozenRules />
    </RulesHelp>
  );
}

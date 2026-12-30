import type { JSX } from 'react';

import {
  COLORS,
  createStepupDeck,
  STEPUP_BIG_TABLE_PILE_SIZE,
  STEPUP_BUILD_PILES,
  STEPUP_DISCARD_PILES,
  STEPUP_HAND_SIZE,
  STEPUP_PILE_SIZE,
  STEPUP_TOP_NUMBER,
  type StepupCard,
} from '@milestones/engine';
import { TITLES } from '@milestones/protocol';

import { RulesHelp, type RulesLevel, RulesScreen, ruleHeadings } from '../rules/Rules';
import styles from '../rules/Rules.module.css';
import { StepupCardFace } from './StepupCard';

const DECK = createStepupDeck();
const NUMBERS = Array.from({ length: STEPUP_TOP_NUMBER }, (_, index) => index + 1);
const KINDS: { name: string; card: StepupCard; count: number }[] = [
  ...NUMBERS.map((value) => ({
    name: String(value),
    card: {
      id: value,
      kind: 'number' as const,
      color: COLORS[(value - 1) % COLORS.length]!,
      value,
    },
    count: DECK.filter((card) => card.kind === 'number' && card.value === value).length,
  })),
  {
    name: 'Wild',
    card: { id: 0, kind: 'wild' },
    count: DECK.filter((card) => card.kind === 'wild').length,
  },
];

export function StepupRules({ level = 3 }: { level?: RulesLevel }): JSX.Element {
  const { Heading, Subheading } = ruleHeadings(level);
  return (
    <div className={styles.rules}>
      <Heading className={styles.heading}>How to play</Heading>
      <Subheading className={styles.subheading}>Your own pile</Subheading>
      <p>
        Everybody has an own pile of {STEPUP_PILE_SIZE} cards ({STEPUP_BIG_TABLE_PILE_SIZE} with 5
        or 6 players). Only its top card is face up. Be the first to get rid of it.
      </p>
      <Subheading className={styles.subheading}>Building</Subheading>
      <p>
        The {STEPUP_BUILD_PILES} shared building piles start at 1 and go up one at a time to{' '}
        {STEPUP_TOP_NUMBER}. On your turn, play as many cards as you like from your hand, your own
        pile or the top of your discard piles. A full pile is cleared away. Colors never matter.
      </p>
      <Subheading className={styles.subheading}>Wild</Subheading>
      <p>A Wild counts as whatever number is needed.</p>
      <Subheading className={styles.subheading}>Filling your hand</Subheading>
      <p>
        Your turn starts by filling your hand up to {STEPUP_HAND_SIZE} cards. Play them all and you
        fill it again and go on.
      </p>
      <Subheading className={styles.subheading}>Discarding</Subheading>
      <p>
        End your turn by putting one card from your hand on one of your {STEPUP_DISCARD_PILES}{' '}
        discard piles, even if a card still fits. Everybody can see them.
      </p>
      <Subheading className={styles.subheading}>Winning</Subheading>
      <p>
        Play the last card of your own pile and you win at once. In a race that pile is shorter. If
        nobody can draw or play for a whole round, the fewest cards left in an own pile win, then
        the fewest turns, then luck.
      </p>
      <Heading className={styles.heading}>The cards</Heading>
      <ul className={styles.values}>
        {KINDS.map(({ name, card, count }) => (
          <li key={name} className={styles.value}>
            <span className={styles.valueCard}>
              <StepupCardFace card={card} width={38} />
            </span>
            <span className={styles.spoken}>{name}: </span>
            {count} cards
          </li>
        ))}
      </ul>
    </div>
  );
}

export function StepupRulesScreen(): JSX.Element {
  return (
    <RulesScreen title={TITLES.games.stepup}>
      <StepupRules level={2} />
    </RulesScreen>
  );
}

export function StepupHelp(props: { itemClass: string }): JSX.Element {
  return (
    <RulesHelp label={`How to play ${TITLES.games.stepup}`} itemClass={props.itemClass}>
      <StepupRules />
    </RulesHelp>
  );
}

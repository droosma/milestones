import { type JSX, useId, useState } from 'react';

import { type Color, type Face, type ProfileId, createDeck, getProfile } from '@milestones/engine';
import { TITLES } from '@milestones/protocol';

import { Card } from '../../cards/Card';
import pickerStyles from '../GamePicker.module.css';
import { RulesHelp, type RulesLevel, RulesScreen, ruleHeadings } from './Rules';
import styles from './Rules.module.css';

const VERSIONS: readonly ProfileId[] = ['express', 'flip', 'standard'];

const number = (color: Color, value: number): Face => ({
  kind: 'number',
  color,
  value,
  flip: false,
});

const GROUPS: { name: string; text: string; cards: Face[] }[] = [
  {
    name: 'Set',
    text: 'the same number.',
    cards: [number('amber', 7), number('teal', 7), number('violet', 7)],
  },
  {
    name: 'Run',
    text: 'numbers in a row.',
    cards: [number('coral', 4), number('teal', 5), number('amber', 6)],
  },
  {
    name: 'Color run',
    text: 'numbers in a row, one color.',
    cards: [number('teal', 8), number('teal', 9), number('teal', 10)],
  },
  {
    name: 'Color group',
    text: 'one color, any numbers.',
    cards: [number('violet', 2), number('violet', 5), number('violet', 11)],
  },
];

const DIFFERENCES: Record<ProfileId, string> = {
  express:
    'The quick one. New groups: odd or even cards, odd or even runs (1, 3, 5), and a run of pairs (6, 6, 7, 7).',
  flip: 'Cards have two sides, and each hand starts on the color side. Discard a card with the gold flip badge and all cards turn over, to the wild side or back.',
  standard: 'The classic climb, with big sets and long runs.',
};

export function MilestoneRules({
  mode,
  level = 3,
}: {
  mode: ProfileId;
  level?: RulesLevel;
}): JSX.Element {
  const [version, setVersion] = useState(mode);
  const id = useId();
  const { Heading, Subheading } = ruleHeadings(level);
  const { deck, handSize, maxPlayers, milestones, scoring } = getProfile(version);
  const cards = createDeck(deck);
  const wild = deck === 'flip' ? 'Star' : 'Wild';
  const wilds = cards.filter(({ front }) => front.kind === 'wild').length;
  const blocks = cards.filter(({ front }) => front.kind === 'block').length;
  return (
    <div className={styles.rules}>
      <Heading className={styles.heading}>How to play</Heading>
      <div
        className={`${pickerStyles.versions} ${styles.chooser}`}
        role="radiogroup"
        aria-label="Version"
      >
        {VERSIONS.map((option) => (
          <label key={option} className={pickerStyles.version}>
            <input
              type="radio"
              className={pickerStyles.radio}
              name={id}
              checked={option === version}
              onChange={() => {
                setVersion(option);
              }}
            />
            <span className={pickerStyles.versionName}>{TITLES.versions[option]}</span>
          </label>
        ))}
      </div>
      <Subheading className={styles.subheading}>What you are after</Subheading>
      <p>
        Be first through {milestones.length} milestones: each names the groups you must lay down.
      </p>
      <Subheading className={styles.subheading}>Your turn</Subheading>
      <p>
        Draw from the draw pile or the discard pile. Lay down your milestone if you hold all of it.
        Once it lies there, you may add cards to any group. Then discard one card.
      </p>
      <Subheading className={styles.subheading}>Groups</Subheading>
      <ul className={styles.examples}>
        {GROUPS.map(({ name, text, cards: faces }) => (
          <li key={name}>
            <strong>{name}</strong>: {text}
            <span className={styles.example}>
              {faces.map((face, index) => (
                <Card key={index} face={face} width={36} />
              ))}
            </span>
          </li>
        ))}
      </ul>
      <Subheading className={styles.subheading}>
        {blocks > 0 ? `${wild} and Block` : wild}
      </Subheading>
      <p>
        A {wild} stands in for a card you miss. Each group needs at least one number card.
        {blocks > 0 &&
          ' Discard a Block and another player loses a turn: with two, you go again. A Block joins no group.'}
      </p>
      <Subheading className={styles.subheading}>End of a hand</Subheading>
      <p>
        It ends when somebody has no cards left, or the draw pile runs out for good. Cards left in
        hand cost points: 1 to 9 cost {scoring.low}, 10 to 12 cost {scoring.high},
        {blocks > 0 && ` a Block ${scoring.block},`} a {wild} {scoring.wild}. Laid down? Next
        milestone. If not, try again.
      </p>
      <Subheading className={styles.subheading}>Winning</Subheading>
      <p>
        Complete milestone {milestones.length} first. In the same hand, fewest points wins; a tie
        plays on.
      </p>
      <p>Race: no points; the first to lay down the last milestone wins.</p>
      <Subheading className={styles.subheading}>{TITLES.versions[version]}</Subheading>
      <p>
        {cards.length} cards ({wilds} {wild}s{blocks > 0 && `, ${blocks} Blocks`}), hands of{' '}
        {handSize}, 2 to {maxPlayers} players. {DIFFERENCES[version]}
      </p>
      <ol className={styles.milestones} aria-label={`Milestones of ${TITLES.versions[version]}`}>
        {milestones.map(({ id: step, label }) => (
          <li key={step}>{label}</li>
        ))}
      </ol>
    </div>
  );
}

export function MilestoneRulesScreen({ mode }: { mode: ProfileId }): JSX.Element {
  return (
    <RulesScreen title={TITLES.games.milestones}>
      <MilestoneRules mode={mode} level={2} />
    </RulesScreen>
  );
}

export function MilestoneHelp(props: { mode: ProfileId; itemClass: string }): JSX.Element {
  return (
    <RulesHelp label={`How to play ${TITLES.games.milestones}`} itemClass={props.itemClass}>
      <MilestoneRules mode={props.mode} />
    </RulesHelp>
  );
}

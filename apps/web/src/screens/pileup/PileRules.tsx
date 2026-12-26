import { type JSX, useRef, useState } from 'react';

import {
  COLORS,
  PILE_CAUGHT_CARDS,
  PILE_HAND_SIZE,
  PILE_TARGET_POINTS,
  type PileFace,
  createPileDeck,
} from '@milestones/engine';

import { formatRoute } from '../../router';
import dialog from '../../ui/Dialog.module.css';
import { useSheetFocus } from '../../ui/useSheetFocus';
import { NO_PASS_ON } from '../modes';
import { PileCardFace } from './PileCard';
import styles from './PileRules.module.css';

const COUNTS = new Map<PileFace['kind'], number>();
for (const { face } of createPileDeck()) {
  COUNTS.set(face.kind, (COUNTS.get(face.kind) ?? 0) + 1);
}

const [FIRST_COLOR] = COLORS;

const KINDS: { face: PileFace; name: string; text: string }[] = [
  {
    face: { kind: 'number', color: FIRST_COLOR, value: 7 },
    name: 'Numbers 0 to 9',
    text: 'Play one on the same color or the same number.',
  },
  {
    face: { kind: 'block', color: FIRST_COLOR },
    name: 'Block',
    text: 'The next player loses their turn.',
  },
  {
    face: { kind: 'turn', color: FIRST_COLOR },
    name: 'Turn',
    text: 'The direction of play turns around. Between two players it works as a Block.',
  },
  {
    face: { kind: 'plusTwo', color: FIRST_COLOR },
    name: '+2',
    text: 'The next player draws 2 cards and loses their turn.',
  },
  {
    face: { kind: 'wild', color: null },
    name: 'Wild',
    text: 'Fits on every card. You choose the color.',
  },
  {
    face: { kind: 'wildFour', color: null },
    name: 'Wild +4',
    text: 'You choose the color, and the next player draws 4 cards and loses their turn.',
  },
];

export function PileRules({ passOn, level = 3 }: { passOn?: boolean; level?: 2 | 3 }): JSX.Element {
  const Heading = level === 2 ? 'h2' : 'h3';
  const Subheading = level === 2 ? 'h3' : 'h4';
  return (
    <div className={styles.rules}>
      <Heading className={styles.heading}>How to play</Heading>
      <p>
        Everybody starts with {PILE_HAND_SIZE} cards. On your turn, play one card that has the color
        in play or the same number or sign as the top card, or play a Wild. Or draw one card: if it
        fits, you may play it at once.
      </p>
      <p>
        The first without cards wins the hand and scores what the others still hold: numbers count
        their value, Block, Turn and +2 count 20, the Wilds 50. The first to {PILE_TARGET_POINTS}{' '}
        points wins. In a race one hand decides.
      </p>
      <Subheading className={styles.subheading}>The last card</Subheading>
      <p>
        When you play down to one card, switch on “Last card!” before you play. If you forget and
        another player catches you before the next move, you draw {PILE_CAUGHT_CARDS} cards.
      </p>
      <Subheading className={styles.subheading}>Wild +4</Subheading>
      <p>You may only play it when you hold no card of the color in play.</p>
      <Subheading className={styles.subheading}>Passing on</Subheading>
      <p>
        Instead of drawing, you may add your own draw card: a +2 of any color or a Wild +4 on a +2,
        and only a Wild +4 on a Wild +4. The numbers add up and go to the next player. A Wild +4
        that you add may be played whatever else you hold. Passing on can be switched off before a
        game with friends or bots.
      </p>
      {passOn === false && <p className={styles.off}>{NO_PASS_ON} in this game.</p>}
      <Heading className={styles.heading}>The cards</Heading>
      <ul className={styles.cards}>
        {KINDS.map(({ face, name, text }) => (
          <li key={face.kind} className={styles.card}>
            <PileCardFace face={face} width={48} />
            <span>
              <strong className={styles.name}>{name}</strong> · {COUNTS.get(face.kind)} cards
              <span className={styles.text}>{text}</span>
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

export function PileRulesScreen(): JSX.Element {
  return (
    <div className={styles.screen}>
      <a className={styles.back} href={formatRoute({ screen: 'home' })}>
        Back to Home
      </a>
      <h1 className={styles.title}>Pile-up</h1>
      <PileRules level={2} />
    </div>
  );
}

function RulesSheet(props: { passOn: boolean; onClose: () => void }): JSX.Element {
  const { ref, onKeyDown } = useSheetFocus(props.onClose);
  return (
    <div className={`${styles.overlay} ${dialog.overlay}`}>
      <section
        ref={ref}
        role="dialog"
        aria-modal="true"
        aria-label="How to play Pile-up"
        tabIndex={-1}
        className={`${styles.sheet} ${dialog.sheet}`}
        onKeyDown={(event) => {
          if (event.key === 'Escape') {
            event.stopPropagation();
            props.onClose();
          } else {
            onKeyDown(event);
          }
        }}
      >
        <PileRules passOn={props.passOn} />
        <button type="button" className={styles.close} onClick={props.onClose}>
          Close
        </button>
      </section>
    </div>
  );
}

export function PileHelp(props: {
  passOn: boolean;
  noteClass: string;
  itemClass: string;
}): JSX.Element {
  const [open, setOpen] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  return (
    <>
      {!props.passOn && <p className={props.noteClass}>{NO_PASS_ON}</p>}
      <button
        ref={button}
        type="button"
        className={props.itemClass}
        onClick={() => {
          setOpen(true);
        }}
      >
        How to play
      </button>
      {open && (
        <RulesSheet
          passOn={props.passOn}
          onClose={() => {
            setOpen(false);
            button.current?.focus();
          }}
        />
      )}
    </>
  );
}

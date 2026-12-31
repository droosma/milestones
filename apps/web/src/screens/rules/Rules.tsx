import { type JSX, type ReactNode, useRef, useState } from 'react';

import type { GameId } from '@milestones/engine';
import { LIKE_TITLES, likeTitle, TITLES } from '@milestones/protocol';

import { listNames } from '../../data/groupNames';

import { formatRoute } from '../../router';
import dialog from '../../ui/Dialog.module.css';
import { useSheetFocus } from '../../ui/useSheetFocus';
import styles from './Rules.module.css';

export type RulesLevel = 2 | 3;

export function ruleHeadings(level: RulesLevel) {
  return level === 2
    ? ({ Heading: 'h2', Subheading: 'h3' } as const)
    : ({ Heading: 'h3', Subheading: 'h4' } as const);
}

export function RulesScreen(props: { game: GameId; children: ReactNode }): JSX.Element {
  return (
    <div className={styles.screen}>
      <a className={styles.back} href={formatRoute({ screen: 'home' })}>
        Back to Home
      </a>
      <div>
        <h1 className={styles.title}>{TITLES.games[props.game]}</h1>
        <p className={styles.like}>{likeTitle(props.game)}</p>
      </div>
      {props.children}
    </div>
  );
}

/** The text of How to play of a game, on its page (level 2) and in the sheet
 *  (level 3). The page has the name of the game in its title; the sheet says it
 *  here. */
export function RulesText(props: {
  game: GameId;
  level: RulesLevel;
  children: ReactNode;
}): JSX.Element {
  const { Heading } = ruleHeadings(props.level);
  return (
    <div className={styles.rules}>
      <Heading className={styles.heading}>How to play</Heading>
      {props.level === 3 && (
        <p className={styles.named}>
          {TITLES.games[props.game]} <span className={styles.like}>{likeTitle(props.game)}</span>
        </p>
      )}
      {props.children}
      <footer className={styles.note}>
        <small>
          {listNames(Object.values(LIKE_TITLES))} are names of their owners. Milestones is an
          independent app and is not connected to them.
        </small>
      </footer>
    </div>
  );
}

function RulesSheet(props: {
  label: string;
  onClose: () => void;
  children: ReactNode;
}): JSX.Element {
  const { ref, onKeyDown } = useSheetFocus(props.onClose);
  return (
    <div className={`${styles.overlay} ${dialog.overlay}`}>
      <section
        ref={ref}
        role="dialog"
        aria-modal="true"
        aria-label={props.label}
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
        {props.children}
        <button type="button" className={styles.close} onClick={props.onClose}>
          Close
        </button>
      </section>
    </div>
  );
}

export function RulesHelp(props: {
  label: string;
  itemClass: string;
  children: ReactNode;
}): JSX.Element {
  const [open, setOpen] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  return (
    <>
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
          label={props.label}
          onClose={() => {
            setOpen(false);
            button.current?.focus();
          }}
        >
          {props.children}
        </RulesSheet>
      )}
    </>
  );
}

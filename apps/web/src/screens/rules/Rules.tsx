import { type JSX, type ReactNode, useRef, useState } from 'react';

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

export function RulesScreen(props: { title: string; children: ReactNode }): JSX.Element {
  return (
    <div className={styles.screen}>
      <a className={styles.back} href={formatRoute({ screen: 'home' })}>
        Back to Home
      </a>
      <h1 className={styles.title}>{props.title}</h1>
      {props.children}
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

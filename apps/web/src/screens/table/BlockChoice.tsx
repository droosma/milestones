// The question after a Block is discarded while more than two play.

import type { JSX } from 'react';

import type { PlayerIndex } from '@milestones/engine';

import { blockTargets, useGameView } from '../../data/game';
import { useSheetFocus } from '../../ui/useSheetFocus';
import dialog from '../../ui/Dialog.module.css';
import styles from './HandEndSheet.module.css';

const TITLE_ID = 'block-choice-title';

export function BlockChoice(props: {
  onChoose: (seat: PlayerIndex) => void;
  onCancel: () => void;
}): JSX.Element {
  const view = useGameView();
  const sheet = useSheetFocus(props.onCancel);
  return (
    <div className={`${styles.overlay} ${dialog.overlay}`}>
      <section
        ref={sheet.ref}
        role="dialog"
        aria-modal="true"
        aria-labelledby={TITLE_ID}
        tabIndex={-1}
        className={`${styles.sheet} ${dialog.sheet}`}
        onKeyDown={sheet.onKeyDown}
      >
        <h2 id={TITLE_ID} className={styles.title}>
          Who loses a turn?
        </h2>
        {blockTargets(view).map((seat) => (
          <button
            key={seat}
            type="button"
            className={styles.choice}
            onClick={() => {
              props.onChoose(seat);
            }}
          >
            {view.opponents[seat - 1]!.name}
          </button>
        ))}
        <div className={dialog.footer}>
          <button type="button" className={styles.nextButton} onClick={props.onCancel}>
            Cancel
          </button>
        </div>
      </section>
    </div>
  );
}

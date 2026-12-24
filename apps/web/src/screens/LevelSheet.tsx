import type { JSX } from 'react';

import { BOT_LEVELS, type BotLevel } from '@milestones/engine';

import dialog from '../ui/Dialog.module.css';
import { useSheetFocus } from '../ui/useSheetFocus';
import { LEVELS } from './modes';
import styles from './LevelSheet.module.css';

const TITLE_ID = 'level-sheet-title';

/** The bottom sheet that asks how strong the bot plays. `selected` is the level
 *  chosen before, or null the first time. */
export function LevelSheet(props: {
  selected: BotLevel | null;
  onPick: (level: BotLevel) => void;
  onClose: () => void;
}): JSX.Element {
  const { ref, onKeyDown } = useSheetFocus(props.onClose);
  return (
    <div className={`${styles.overlay} ${dialog.overlay}`}>
      <section
        ref={ref}
        role="dialog"
        aria-modal="true"
        aria-labelledby={TITLE_ID}
        tabIndex={-1}
        className={`${styles.sheet} ${dialog.sheet}`}
        onKeyDown={onKeyDown}
      >
        <h2 id={TITLE_ID} className={styles.title}>
          How strong is Milo?
        </h2>
        {BOT_LEVELS.map((level) => (
          <button
            key={level}
            type="button"
            aria-pressed={level === props.selected}
            className={level === props.selected ? styles.selected : styles.level}
            onClick={() => {
              props.onPick(level);
            }}
          >
            <span className={styles.name}>{LEVELS[level].name}</span>
            <span className={styles.description}>{LEVELS[level].description}</span>
          </button>
        ))}
        <div className={dialog.footer}>
          <button type="button" className={styles.cancel} onClick={props.onClose}>
            Cancel
          </button>
        </div>
      </section>
    </div>
  );
}

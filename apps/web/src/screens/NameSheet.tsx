import { useState } from 'react';
import type { JSX } from 'react';

import { validName } from '../data/friendGame';
import styles from './NameSheet.module.css';

const TITLE_ID = 'name-sheet-title';

/** The bottom sheet that asks for the display name a friend sees. Without
 *  `onClose` the sheet cannot be dismissed. */
export function NameSheet(props: {
  onSubmit: (name: string) => void;
  onClose?: () => void;
}): JSX.Element {
  const [value, setValue] = useState('');
  const name = validName(value);

  return (
    <div
      className={styles.overlay}
      onKeyDown={(event) => {
        if (event.key === 'Escape') {
          props.onClose?.();
        }
      }}
    >
      <form
        role="dialog"
        aria-modal="true"
        aria-labelledby={TITLE_ID}
        className={styles.sheet}
        onSubmit={(event) => {
          event.preventDefault();
          if (name !== null) {
            props.onSubmit(name);
          }
        }}
      >
        <h2 id={TITLE_ID} className={styles.title}>
          What is your name?
        </h2>
        <label className={styles.label}>
          Display name
          <input
            className={styles.input}
            value={value}
            maxLength={20}
            autoFocus
            autoComplete="nickname"
            onChange={(event) => {
              setValue(event.target.value);
            }}
          />
        </label>
        <button type="submit" className={styles.submit} disabled={name === null}>
          Continue
        </button>
        {props.onClose !== undefined && (
          <button type="button" className={styles.cancel} onClick={props.onClose}>
            Cancel
          </button>
        )}
      </form>
    </div>
  );
}

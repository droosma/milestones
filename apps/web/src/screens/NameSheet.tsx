import { useState } from 'react';
import type { JSX } from 'react';

import { validName } from '../data/friendGame';
import dialog from '../ui/Dialog.module.css';
import styles from './NameSheet.module.css';

const TITLE_ID = 'name-sheet-title';

/** The bottom sheet that asks for the display name other players see. It opens
 *  with `initial` in the field. When `onSubmit` rejects, the sheet keeps the
 *  text and shows an error. Without `onClose` the sheet cannot be dismissed. */
export function NameSheet(props: {
  initial?: string;
  hint?: string;
  onSubmit: (name: string) => void | Promise<void>;
  onClose?: () => void;
}): JSX.Element {
  const [value, setValue] = useState(props.initial ?? '');
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState(false);
  const name = validName(value);

  const save = async (entered: string): Promise<void> => {
    setSaving(true);
    setFailed(false);
    try {
      await props.onSubmit(entered);
    } catch {
      setFailed(true);
    }
    setSaving(false);
  };

  return (
    <div
      className={`${styles.overlay} ${dialog.overlay}`}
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
        className={`${styles.sheet} ${dialog.sheet}`}
        onSubmit={(event) => {
          event.preventDefault();
          if (name !== null && !saving) {
            void save(name);
          }
        }}
      >
        <h2 id={TITLE_ID} className={styles.title}>
          What is your name?
        </h2>
        {props.hint !== undefined && <p className={styles.hint}>{props.hint}</p>}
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
        {failed && (
          <p className={styles.error} role="alert">
            Your name was not saved. Try again.
          </p>
        )}
        <div className={dialog.footer}>
          <button type="submit" className={styles.submit} disabled={name === null || saving}>
            Continue
          </button>
          {props.onClose !== undefined && (
            <button type="button" className={styles.cancel} onClick={props.onClose}>
              Cancel
            </button>
          )}
        </div>
      </form>
    </div>
  );
}

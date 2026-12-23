import { useEffect, useState } from 'react';
import type { JSX } from 'react';

import { formatRoute } from '../router';
import dialog from '../ui/Dialog.module.css';
import styles from './DeleteAccountSheet.module.css';

const TITLE_ID = 'delete-account-sheet-title';

/** The bottom sheet that says what deleting the account does, and asks for it.
 *  While the call runs, the sheet cannot be closed and calls no second time. */
export function DeleteAccountSheet(props: {
  onDelete: () => Promise<'deleted' | 'open-games' | 'signed-out'>;
  onClose: () => void;
}): JSX.Element {
  const { onDelete, onClose } = props;
  const [deleting, setDeleting] = useState(false);
  const [problem, setProblem] = useState<'open-games' | 'failed' | null>(null);

  // On the document: the focus leaves the sheet when the buttons are disabled.
  useEffect(() => {
    function onKeyDown(event: KeyboardEvent): void {
      if (event.key === 'Escape' && !deleting) {
        onClose();
      }
    }
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [deleting, onClose]);

  const confirm = async (): Promise<void> => {
    setDeleting(true);
    setProblem(null);
    try {
      // Once signed out, the sign-in screen replaces this one.
      if ((await onDelete()) === 'open-games') {
        setProblem('open-games');
        setDeleting(false);
      }
    } catch {
      setProblem('failed');
      setDeleting(false);
    }
  };

  return (
    <div className={`${styles.overlay} ${dialog.overlay}`}>
      <section
        role="dialog"
        aria-modal="true"
        aria-labelledby={TITLE_ID}
        className={`${styles.sheet} ${dialog.sheet}`}
      >
        <h2 id={TITLE_ID} className={styles.title}>
          Delete account
        </h2>
        <p className={styles.text}>
          Your name, sign-in and stats are deleted. Your opponents keep their games, with you as
          Deleted player. This cannot be undone.
        </p>
        {problem === 'open-games' && (
          <p className={styles.text} role="alert">
            Finish or resign your open games first. A game that has not started ends by itself after
            10 minutes.{' '}
            <a className={styles.link} href={formatRoute({ screen: 'games' })}>
              Go to Games
            </a>
          </p>
        )}
        {problem === 'failed' && (
          <p className={styles.text} role="alert">
            Your account was not deleted. Try again.
          </p>
        )}
        <div className={dialog.footer}>
          <button
            type="button"
            className={styles.confirm}
            disabled={deleting}
            onClick={() => {
              void confirm();
            }}
          >
            Delete my account
          </button>
          {/* Focused first, so that Enter keeps the account. */}
          <button
            type="button"
            className={styles.keep}
            autoFocus
            disabled={deleting}
            onClick={onClose}
          >
            Keep my account
          </button>
        </div>
      </section>
    </div>
  );
}

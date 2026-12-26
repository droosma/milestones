import { useState } from 'react';
import type { JSX } from 'react';

import { useOffline } from '../data/offline';
import { usePlayer } from '../data/player';
import { rememberBlocked, wasBlocked } from '../data/search';
import { useStatsClient } from '../data/stats';
import dialog from '../ui/Dialog.module.css';
import { useSheetFocus } from '../ui/useSheetFocus';
import styles from './Block.module.css';

const TITLE_ID = 'block-sheet-title';

/** The one question before the other player of a game is blocked. */
export function BlockSheet(props: {
  gameId: string;
  name: string;
  /** Which player of a group. */
  seat?: number | undefined;
  onBlocked: () => void;
  onClose: () => void;
}): JSX.Element {
  const client = useStatsClient();
  const { expire } = usePlayer();
  const offline = useOffline();
  const [busy, setBusy] = useState(false);
  // A block that is on its way cannot be called off: the sheet stays until the
  // answer.
  const { ref, onKeyDown } = useSheetFocus(() => {
    if (!busy) props.onClose();
  });
  const [message, setMessage] = useState<string | null>(null);
  const { name } = props;

  async function block(): Promise<void> {
    setBusy(true);
    setMessage(null);
    const result = await (props.seat === undefined
      ? client.block(props.gameId)
      : client.block(props.gameId, props.seat));
    if (result === 'signed-out') return expire();
    if (result === 'blocked') return props.onBlocked();
    setBusy(false);
    setMessage(
      result === 'player-gone'
        ? `${name} deleted the account`
        : result === 'too-many-blocks'
          ? 'You have blocked 200 players already. Unblock one first.'
          : `Could not block ${name}. Try again.`,
    );
  }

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
          You will not meet {name} again, and {name} is not told.
        </h2>
        {message !== null && (
          <p className={styles.text} role="alert">
            {message}
          </p>
        )}
        <div className={dialog.footer}>
          <button
            type="button"
            className={styles.block}
            disabled={busy || offline}
            onClick={() => {
              void block();
            }}
          >
            Block {name}
          </button>
          <button type="button" className={styles.cancel} disabled={busy} onClick={props.onClose}>
            Cancel
          </button>
        </div>
      </section>
    </div>
  );
}

/** Whether the opponent of the game is blocked, and how to say that they are. */
export function useBlocked(game: string | null, seat?: number): [boolean, () => void] {
  const [marked, setMarked] = useState<string | null>(null);
  if (game === null) return [false, () => undefined];
  const gameId = seat === undefined ? game : `${game}:${seat}`;
  return [
    marked === gameId || wasBlocked(gameId),
    () => {
      rememberBlocked(gameId);
      setMarked(gameId);
    },
  ];
}

/** "Block Mia" on the result of a game against a person. */
export function BlockButton(props: {
  gameId: string;
  name: string;
  seat?: number | undefined;
}): JSX.Element {
  const [asking, setAsking] = useState(false);
  const [blocked, markBlocked] = useBlocked(props.gameId, props.seat);
  const offline = useOffline();
  return (
    <div className={styles.result} aria-live="polite">
      {blocked ? (
        <p className={styles.text}>{props.name} is blocked</p>
      ) : (
        <button
          type="button"
          className={styles.open}
          disabled={offline}
          onClick={() => {
            setAsking(true);
          }}
        >
          Block {props.name}
        </button>
      )}
      {asking && (
        <BlockSheet
          gameId={props.gameId}
          name={props.name}
          seat={props.seat}
          onBlocked={() => {
            markBlocked();
            setAsking(false);
          }}
          onClose={() => {
            setAsking(false);
          }}
        />
      )}
    </div>
  );
}

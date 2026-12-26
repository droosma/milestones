import { useRef, useState } from 'react';
import type { JSX } from 'react';

import { useOffline } from '../data/offline';
import { usePlayer } from '../data/player';
import { useStatsClient } from '../data/stats';
import dialog from '../ui/Dialog.module.css';
import { useSheetFocus } from '../ui/useSheetFocus';
import styles from './EndGameButton.module.css';

const TITLE_ID = 'stop-game-title';

/** The question before a game by link ends. */
function StopSheet(props: { onStop: () => void; onKeep: () => void }): JSX.Element {
  const { ref, onKeyDown } = useSheetFocus(props.onKeep);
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
          Stop this game? The link no longer works.
        </h2>
        <div className={dialog.footer}>
          <button type="button" className={styles.stop} onClick={props.onStop}>
            Stop game
          </button>
          <button type="button" className={styles.keep} onClick={props.onKeep}>
            Keep it
          </button>
        </div>
      </section>
    </div>
  );
}

/** Ends a game that waits for the second player: the invite or the link of it.
 *  With `confirm`, for a link, it asks first. `onGone` hears that there was
 *  nothing to end: the other one joined or the wait is over. */
export function EndGameButton(props: {
  gameId: string;
  label: string;
  failedText: string;
  className: string;
  confirm?: boolean;
  onEnded: () => void;
  onGone?: () => void;
}): JSX.Element {
  const client = useStatsClient();
  const { expire } = usePlayer();
  const offline = useOffline();
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const button = useRef<HTMLButtonElement>(null);

  async function end(): Promise<void> {
    setBusy(true);
    setFailed(false);
    const result = await client.endInvite(props.gameId);
    if (result === 'signed-out') {
      expire();
    } else if (result === 'ended') {
      props.onEnded();
    } else {
      setBusy(false);
      setFailed(result === 'failed');
      if (result === 'gone') props.onGone?.();
    }
  }

  return (
    <>
      {failed && (
        <p className={styles.failed} role="alert">
          {props.failedText}
        </p>
      )}
      <button
        ref={button}
        type="button"
        className={props.className}
        disabled={busy || offline}
        onClick={() => {
          if (props.confirm) setAsking(true);
          else void end();
        }}
      >
        {props.label}
      </button>
      {asking && !offline && (
        <StopSheet
          onStop={() => {
            setAsking(false);
            void end();
          }}
          onKeep={() => {
            setAsking(false);
            button.current?.focus();
          }}
        />
      )}
    </>
  );
}

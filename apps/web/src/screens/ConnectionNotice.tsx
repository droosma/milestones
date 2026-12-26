import { type JSX, useContext } from 'react';

import { NoticeContext } from '../data/offline';
import { navigate } from '../router';
import styles from './ConnectionNotice.module.css';

export function ConnectionNotice({ className }: { className?: string }): JSX.Element | null {
  const { phase, resigning, retry, undo } = useContext(NoticeContext);
  if (phase === null) return null;
  const stopped = phase === 'stopped';
  const offline = phase === 'offline';
  const text = stopped
    ? 'This game stopped on this page'
    : !offline
      ? 'You are back'
      : resigning
        ? 'You resign as soon as the connection is back'
        : 'No connection. Trying again…';
  return (
    <div className={className === undefined ? styles.notice : `${styles.notice} ${className}`}>
      <p className={styles.text} role="status">
        {text}
      </p>
      {(offline || stopped) && (
        <>
          {(offline || resigning) && (
            <button type="button" className={styles.button} onClick={resigning ? undo : retry}>
              {resigning ? 'Undo' : 'Try now'}
            </button>
          )}
          <button
            type="button"
            className={styles.button}
            onClick={() => {
              navigate({ screen: 'home' });
            }}
          >
            Home
          </button>
        </>
      )}
    </div>
  );
}

import { useCallback, useEffect, useState } from 'react';
import type { JSX } from 'react';

import type { BlockItem } from '@milestones/protocol';

import { usePlayer } from '../data/player';
import { forgetBlocked } from '../data/search';
import { useRetry, useStatsClient } from '../data/stats';
import styles from './FriendsScreen.module.css';

/** The blocked players on Friends, only when there is one. */
export function Blocked(): JSX.Element | null {
  const client = useStatsClient();
  const { expire } = usePlayer();
  const [blocks, setBlocks] = useState<BlockItem[] | 'failed'>([]);
  const [busy, setBusy] = useState<string | null>(null);
  const [failed, setFailed] = useState<string | null>(null);

  const [attempt, setAttempt] = useState(0);
  const again = useCallback(() => {
    setAttempt((count) => count + 1);
  }, []);
  useRetry(blocks === 'failed', again);

  useEffect(() => {
    let mounted = true;
    void client.blocks().then(
      (loaded) => {
        if (!mounted) return;
        if (loaded === null) expire();
        else setBlocks(loaded.blocks);
      },
      () => {
        if (mounted) setBlocks('failed');
      },
    );
    return () => {
      mounted = false;
    };
    // `expire` is new after each change of the player, which must not load again.
  }, [client, attempt]);

  async function unblock({ id, name }: BlockItem): Promise<void> {
    setBusy(id);
    setFailed(null);
    const result = await client.unblock(id);
    setBusy(null);
    if (result === 'signed-out') expire();
    else if (result === 'failed') setFailed(name);
    else {
      forgetBlocked();
      setBlocks((list) => (list === 'failed' ? list : list.filter((item) => item.id !== id)));
    }
  }

  if (blocks === 'failed') {
    return (
      <p className={styles.note} role="alert">
        Your blocked players did not load.
      </p>
    );
  }
  if (blocks.length === 0) return null;
  return (
    <section className={styles.invite} aria-label="Blocked">
      <h2 className={styles.subheading}>Blocked</h2>
      <ul className={styles.list}>
        {blocks.map((item) => (
          <li className={styles.friend} key={item.id}>
            <div className={styles.linkRow}>
              <span className={`${styles.linkInfo} ${styles.linkTitle}`}>{item.name}</span>
              <button
                type="button"
                className={styles.button}
                aria-label={`Unblock ${item.name}`}
                disabled={busy !== null}
                onClick={() => {
                  void unblock(item);
                }}
              >
                Unblock
              </button>
            </div>
          </li>
        ))}
      </ul>
      {failed !== null && (
        <p className={styles.question} role="alert">
          Could not unblock {failed}. Try again.
        </p>
      )}
    </section>
  );
}

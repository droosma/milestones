import { useEffect, useState } from 'react';
import type { JSX } from 'react';

import {
  type ShareOutcome,
  friendLinkUrl,
  saveLinkCode,
  savedLinkCode,
  shareLink,
} from '../data/friendLink';
import { usePlayer } from '../data/player';
import { useStatsClient } from '../data/stats';
import styles from './FriendsScreen.module.css';

const SHARED: Record<ShareOutcome, string> = {
  shared: 'Link shared. Who opens it can become your friend.',
  copied: 'Link copied. Send it to your friend.',
  closed: 'The link was not shared.',
  failed: 'Could not copy. Select the link and copy it.',
};

/** "Invite a friend" on Friends: shares a friend link of the player, and
 *  stops all of them while one works. */
export function InviteFriend(): JSX.Element {
  const client = useStatsClient();
  const { state, expire } = usePlayer();
  const playerId = state.status === 'signed-in' ? state.player.id : '';
  const [active, setActive] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  // Shown only when it could not be shared or copied.
  const [link, setLink] = useState<string | null>(null);

  useEffect(() => {
    let mounted = true;
    void client.friendLink().then(
      (status) => {
        // Never hides the button of a link made meanwhile.
        if (mounted && status !== null && status.endsAt !== null) setActive(true);
      },
      () => {
        // Without an answer there is no "Stop my links" until the next tap.
      },
    );
    return () => {
      mounted = false;
    };
  }, [client]);

  async function share(): Promise<void> {
    setBusy(true);
    setMessage(null);
    setLink(null);
    const result = await client.makeFriendLink(savedLinkCode(playerId));
    if (!result.ok) {
      setBusy(false);
      if (result.reason === 'signed-out') expire();
      else setMessage('Could not make the link. Try again.');
      return;
    }
    saveLinkCode(playerId, result.link.code);
    setActive(true);
    const url = friendLinkUrl(result.link.code);
    const outcome = await shareLink(url);
    setBusy(false);
    setMessage(SHARED[outcome]);
    if (outcome === 'failed') setLink(url);
  }

  async function stop(): Promise<void> {
    setBusy(true);
    setMessage(null);
    const result = await client.stopFriendLink();
    setBusy(false);
    if (result === 'signed-out') return expire();
    if (result === 'failed') return setMessage('Could not stop your links. Try again.');
    setActive(false);
    setLink(null);
    setMessage('All your links are stopped.');
  }

  return (
    <div className={styles.invite}>
      <button
        type="button"
        className={styles.primary}
        disabled={busy}
        onClick={() => {
          void share();
        }}
      >
        Invite a friend
      </button>
      {active && (
        <>
          <p className={styles.note}>A link works for 7 days from when it was made.</p>
          <button
            type="button"
            className={styles.retry}
            disabled={busy}
            onClick={() => {
              void stop();
            }}
          >
            Stop my links
          </button>
        </>
      )}
      <p className={styles.note} role="status">
        {message}
      </p>
      {link !== null && <p className={styles.link}>{link}</p>}
    </div>
  );
}

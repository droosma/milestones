import { useRef } from 'react';
import type { JSX } from 'react';

import type { ProfileId } from '@milestones/engine';
import type { ListedFriend, Pace } from '@milestones/protocol';

import { usePace } from '../data/pace';
import { useFriends } from '../data/stats';
import { useInvite } from '../data/useInvite';
import { navigate } from '../router';
import dialog from '../ui/Dialog.module.css';
import { PresenceMark } from '../ui/PresenceMark';
import { useSheetFocus } from '../ui/useSheetFocus';
import styles from './FriendChoice.module.css';
import { modeName } from './modes';
import { PaceChoice } from './PaceChoice';

const TITLE_ID = 'friend-choice-title';

/** The sheet behind Play a friend: the choice between now and over several
 *  days, the friends, who is online first and then by name, each with Invite to
 *  a game of `mode`, and the link for everybody else. */
export function FriendChoice(props: {
  mode: ProfileId;
  race: boolean;
  friends: ListedFriend[] | 'failed';
  /** True while the game for the link is created. */
  busy: boolean;
  /** Why no game for the link was created. */
  error: string | null;
  onShareLink: (pace: Pace) => void;
  onClose: () => void;
}): JSX.Element {
  const { invite, busy: inviting, message, clearMessage } = useInvite();
  const busy = props.busy || inviting;
  const [pace, setPace] = usePace();
  // A request on its way cannot be taken back, so the sheet stays until it is
  // answered. A ref: Escape calls the function of the first render.
  const pending = useRef(busy);
  pending.current = busy;
  const { ref, onKeyDown } = useSheetFocus(() => {
    if (!pending.current) props.onClose();
  });
  const error = message ?? props.error;
  // Who is online changes while the sheet is open.
  const loaded = useFriends(
    props.friends === 'failed' ? undefined : { friends: props.friends, requests: [] },
  );
  const friends = loaded.status === 'ready' ? loaded.data.friends : props.friends;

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
          Play {modeName(props.mode, props.race)} with a friend
        </h2>
        <PaceChoice pace={pace} disabled={busy} onChange={setPace} />
        {friends === 'failed' ? (
          <p className={styles.note}>Your friends did not load.</p>
        ) : friends.length === 0 ? (
          <>
            <p className={styles.note}>
              No friends yet. Share a link, or invite a friend on the Friends page
            </p>
            <button
              type="button"
              className={styles.link}
              disabled={busy}
              onClick={() => {
                navigate({ screen: 'friends' });
              }}
            >
              Friends page
            </button>
          </>
        ) : (
          <ul className={styles.list}>
            {friends.map((friend) => (
              <li key={friend.id} className={styles.friend}>
                <span className={styles.name}>{friend.name}</span>
                {friend.presence && <PresenceMark presence={friend.presence} />}
                <button
                  type="button"
                  className={styles.invite}
                  aria-label={`Invite ${friend.name}`}
                  disabled={busy}
                  onClick={() => {
                    void invite(friend, props.mode, pace, props.race);
                  }}
                >
                  Invite
                </button>
              </li>
            ))}
          </ul>
        )}
        {error !== null && (
          <p className={styles.note} role="alert">
            {error}
          </p>
        )}
        <div className={`${styles.footer} ${dialog.footer}`}>
          <button
            type="button"
            className={styles.link}
            disabled={busy}
            onClick={() => {
              clearMessage();
              props.onShareLink(pace);
            }}
          >
            Share a link
          </button>
          <button type="button" className={styles.link} disabled={busy} onClick={props.onClose}>
            Cancel
          </button>
        </div>
      </section>
    </div>
  );
}

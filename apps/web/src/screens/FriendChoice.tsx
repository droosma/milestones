import { useEffect, useRef, useState } from 'react';
import type { JSX } from 'react';

import { MIN_PLAYERS, getProfile, type ProfileId } from '@milestones/engine';
import type { ListedFriend, Pace } from '@milestones/protocol';

import { NO_CONNECTION } from '../data/api';
import { createGroup, GROUP_FAILED } from '../data/friendGame';
import { MAY_HAVE_MADE, guardedStart } from '../data/lostStart';
import { usePace } from '../data/pace';
import { usePlayer } from '../data/player';
import { useFriends, useStatsClient } from '../data/stats';
import { useInvite } from '../data/useInvite';
import { navigate } from '../router';
import dialog from '../ui/Dialog.module.css';
import { PresenceMark } from '../ui/PresenceMark';
import { useSheetFocus } from '../ui/useSheetFocus';
import styles from './FriendChoice.module.css';
import { modeName } from './modes';
import { PaceChoice } from './PaceChoice';

const TITLE_ID = 'friend-choice-title';

/** The sheet behind Play with friends: the choice between now and over several
 *  days, the friends to check, who is online first and then by name, and the link
 *  for everybody else. While nobody is checked, each friend has Invite to a game
 *  of `mode`; after that one button invites the checked ones. */
export function FriendChoice(props: {
  mode: ProfileId;
  race: boolean;
  friends: ListedFriend[] | 'failed';
  /** Why they did not load: no answer of the server. */
  offline?: boolean;
  /** True while the game for the link is created. */
  busy: boolean;
  /** Why no game for the link was created. */
  error: string | null;
  onShareLink: (pace: Pace, players: number) => void;
  onClose: () => void;
}): JSX.Element {
  const { invite, busy: inviting, message, clearMessage } = useInvite();
  const { expire } = usePlayer();
  const client = useStatsClient();
  const [grouping, setGrouping] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  const [checked, setChecked] = useState<string[]>([]);
  const [players, setPlayers] = useState<number>(MIN_PLAYERS);
  const busy = props.busy || inviting || grouping;
  const max = getProfile(props.mode).maxPlayers;
  // Only the smallest of the limits needs saying before it is reached.
  const limit = max === 3 ? `${modeName(props.mode)} is for 2 or 3 players` : null;
  const [pace, setPace] = usePace();
  // A player who left Home while the group was made stays where they are.
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  // A request on its way cannot be taken back, so the sheet stays until it is
  // answered. A ref: Escape calls the function of the first render.
  const pending = useRef(busy);
  pending.current = busy;
  const { ref, onKeyDown } = useSheetFocus(() => {
    if (!pending.current) props.onClose();
  });
  const error = failure ?? message ?? props.error;
  // Who is online changes while the sheet is open.
  const loaded = useFriends(
    props.friends === 'failed' ? undefined : { friends: props.friends, requests: [] },
  );
  const friends = loaded.status === 'ready' ? loaded.data.friends : props.friends;
  const chosen = friends === 'failed' ? [] : friends.filter(({ id }) => checked.includes(id));

  /** One friend gets an invite, more get a waiting room with a seat for each
   *  that the mode takes. */
  const send = async (): Promise<void> => {
    setFailure(null);
    const [first] = chosen;
    if (chosen.length === 1) {
      await invite(first!, props.mode, pace, props.race);
      return;
    }
    clearMessage();
    setGrouping(true);
    const made = await guardedStart(client, () =>
      createGroup({
        mode: props.mode,
        seats: max,
        friendshipIds: chosen.map(({ id }) => id),
        pace,
        race: props.race,
      }),
    );
    if (!mounted.current) return;
    if (made.ok) return navigate({ screen: 'game', gameId: made.gameId });
    if (made.reason === 'signed-out') return expire();
    setGrouping(false);
    setFailure(made.reason === 'may-have-made' ? MAY_HAVE_MADE : GROUP_FAILED[made.reason]);
  };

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
          Play {modeName(props.mode, props.race)} with friends
        </h2>
        <PaceChoice
          pace={pace}
          disabled={busy}
          group={chosen.length > 1 || players > MIN_PLAYERS}
          onChange={setPace}
        />
        {friends === 'failed' ? (
          <p className={styles.note} role="alert">
            {props.offline && `${NO_CONNECTION}. `}Your friends did not load.
          </p>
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
          <>
            <ul className={styles.list}>
              {friends.map((friend) => {
                const on = checked.includes(friend.id);
                return (
                  <li key={friend.id} className={styles.row}>
                    <label className={styles.friend}>
                      <input
                        type="checkbox"
                        className={styles.check}
                        checked={on}
                        disabled={busy || (!on && chosen.length >= max - 1)}
                        onChange={() => {
                          setChecked((ids) =>
                            on ? ids.filter((id) => id !== friend.id) : [...ids, friend.id],
                          );
                        }}
                      />
                      <span className={styles.name}>{friend.name}</span>
                      {friend.presence && <PresenceMark presence={friend.presence} />}
                    </label>
                    {chosen.length === 0 && (
                      <button
                        type="button"
                        className={styles.invite}
                        aria-label={`Invite ${friend.name}`}
                        disabled={busy}
                        onClick={() => {
                          setFailure(null);
                          void invite(friend, props.mode, pace, props.race);
                        }}
                      >
                        Invite
                      </button>
                    )}
                  </li>
                );
              })}
            </ul>
            {chosen.length > 0 && (
              <button
                type="button"
                className={styles.invite}
                disabled={busy}
                onClick={() => {
                  void send();
                }}
              >
                {chosen.length === 1
                  ? `Invite ${chosen[0]!.name}`
                  : `Invite ${chosen.length} friends`}
              </button>
            )}
          </>
        )}
        {error !== null && (
          <p className={styles.note} role="alert">
            {error}
          </p>
        )}
        <label className={styles.players}>
          Players by link
          <select
            className={styles.select}
            value={players}
            disabled={busy}
            onChange={(event) => {
              setPlayers(Number(event.target.value));
            }}
          >
            {Array.from({ length: max - 1 }, (_, index) => index + MIN_PLAYERS).map((count) => (
              <option key={count} value={count}>
                {count}
              </option>
            ))}
          </select>
        </label>
        {limit !== null && <p className={styles.note}>{limit}</p>}
        <div className={`${styles.footer} ${dialog.footer}`}>
          <button
            type="button"
            className={styles.link}
            disabled={busy}
            onClick={() => {
              clearMessage();
              setFailure(null);
              props.onShareLink(pace, players);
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

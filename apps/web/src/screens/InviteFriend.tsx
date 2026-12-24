import { useEffect, useState } from 'react';
import type { JSX } from 'react';

import { MAX_LINK_NAME, type FriendLinkItem } from '@milestones/protocol';

import { formatJoins, formatTimeLeft, linkTitle } from '../data/format';
import {
  type LinkChangeResult,
  type ShareOutcome,
  friendLinkUrl,
  saveLinkCode,
  savedLinkCodes,
  shareLink,
} from '../data/friendLink';
import { usePlayer } from '../data/player';
import { useStatsClient } from '../data/stats';
import { useFriendLinks } from '../data/useFriendLinks';
import styles from './FriendsScreen.module.css';

const SHARED: Record<ShareOutcome, string> = {
  shared: 'Link shared. Who opens it can become your friend.',
  copied: 'Link copied. Send it to your friend.',
  closed: 'The link was not shared.',
  failed: 'Could not copy. Select the link and copy it.',
};

/** "Invite a friend" on Friends, which shares a new friend link, and "Your
 *  links": one row per link that works. */
export function InviteFriend(): JSX.Element {
  const client = useStatsClient();
  const { state, expire } = usePlayer();
  const playerId = state.status === 'signed-in' ? state.player.id : '';
  const { links, reload } = useFriendLinks(playerId);
  const codes = savedLinkCodes(playerId);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  // Shown only when it could not be shared or copied.
  const [link, setLink] = useState<string | null>(null);

  function start(): void {
    setBusy(true);
    setMessage(null);
    setLink(null);
  }

  async function share(code: string): Promise<void> {
    const url = friendLinkUrl(code);
    const outcome = await shareLink(url);
    setBusy(false);
    setMessage(SHARED[outcome]);
    if (outcome === 'failed') setLink(url);
  }

  async function invite(): Promise<void> {
    start();
    const result = await client.makeFriendLink();
    if (!result.ok) {
      setBusy(false);
      if (result.reason === 'signed-out') return expire();
      if (result.reason === 'failed') return setMessage('Could not make the link. Try again.');
      reload();
      return setMessage('You have 5 links that work. Stop one first.');
    }
    saveLinkCode(playerId, result.link.id, result.link.code);
    reload();
    await share(result.link.code);
  }

  /** Runs a change to the links; true when it is done. */
  async function change(send: () => Promise<LinkChangeResult>, failed: string): Promise<boolean> {
    start();
    const result = await send();
    setBusy(false);
    if (result === 'signed-out') {
      expire();
      return false;
    }
    if (result === 'failed') setMessage(failed);
    else {
      if (result === 'gone') setMessage('That link is over.');
      reload();
    }
    return result === 'done';
  }

  return (
    <div className={styles.invite}>
      <button
        type="button"
        className={styles.primary}
        disabled={busy}
        onClick={() => {
          void invite();
        }}
      >
        Invite a friend
      </button>
      <p className={styles.note} role="status">
        {message}
      </p>
      {link !== null && <p className={styles.link}>{link}</p>}
      {links.length > 0 && (
        <section className={styles.invite} aria-labelledby="your-links">
          <h2 id="your-links" className={styles.subheading}>
            Your links
          </h2>
          <ul className={styles.list}>
            {links.map((item) => {
              const code = codes[item.id];
              return (
                <LinkRow
                  key={item.id}
                  item={item}
                  busy={busy}
                  onShare={
                    code === undefined
                      ? null
                      : () => {
                          start();
                          void share(code);
                        }
                  }
                  onRename={(name) =>
                    change(
                      () => client.renameFriendLink(item.id, name),
                      'Could not rename the link. Try again.',
                    )
                  }
                  onExtend={() => {
                    void change(
                      () => client.extendFriendLink(item.id),
                      'Could not extend the link. Try again.',
                    );
                  }}
                  onStop={() =>
                    change(
                      () => client.stopFriendLink(item.id),
                      'Could not stop the link. Try again.',
                    )
                  }
                />
              );
            })}
          </ul>
          {links.length > 1 && (
            <button
              type="button"
              className={styles.retry}
              disabled={busy}
              onClick={() => {
                void change(
                  () => client.stopFriendLinks(),
                  'Could not stop your links. Try again.',
                ).then((done) => {
                  if (done) setMessage('All your links are stopped.');
                });
              }}
            >
              Stop all links
            </button>
          )}
        </section>
      )}
    </div>
  );
}

/** One link with its name, time left and joins, and a small menu of what can be
 *  done with it. */
function LinkRow(props: {
  item: FriendLinkItem & { left: number };
  busy: boolean;
  /** Null on a device that does not know the code. */
  onShare: (() => void) | null;
  onRename: (name: string) => Promise<boolean>;
  onExtend: () => void;
  onStop: () => Promise<boolean>;
}): JSX.Element {
  const { item, busy, onShare } = props;
  const title = linkTitle(item.name, item.madeAt);
  const [open, setOpen] = useState<'menu' | 'rename' | 'stop' | null>(null);
  const [name, setName] = useState('');

  useEffect(() => {
    if (open !== 'menu') return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(null);
    };
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [open]);

  const action = (label: string, act: () => void) => (
    <button type="button" className={styles.button} disabled={busy} onClick={act}>
      {label}
    </button>
  );

  return (
    <li className={styles.friend}>
      <div className={styles.linkRow}>
        <div className={styles.linkInfo}>
          <span className={styles.linkTitle}>{title}</span>
          <span className={styles.linkFacts}>
            {formatTimeLeft(item.left)} · {formatJoins(item.joins)}
          </span>
          {onShare === null && <span className={styles.linkFacts}>Made on another device</span>}
        </div>
        <button
          type="button"
          className={styles.more}
          aria-label={`Actions for ${title}`}
          aria-expanded={open === 'menu'}
          onClick={() => {
            setOpen(open === 'menu' ? null : 'menu');
          }}
        >
          ⋯
        </button>
      </div>
      {open === 'menu' && (
        <div className={styles.menu} role="group" aria-label={title}>
          {onShare !== null &&
            action(typeof navigator.share === 'function' ? 'Share' : 'Copy', () => {
              setOpen(null);
              onShare();
            })}
          {action('Rename', () => {
            setName(item.name ?? '');
            setOpen('rename');
          })}
          {action('7 more days', () => {
            setOpen(null);
            props.onExtend();
          })}
          {action('Stop', () => {
            setOpen('stop');
          })}
        </div>
      )}
      {open === 'rename' && (
        <form
          className={styles.confirm}
          onSubmit={(event) => {
            event.preventDefault();
            void props.onRename(name.trim()).then((done) => {
              if (done) setOpen(null);
            });
          }}
        >
          <label className={styles.question}>
            Name, only for you
            <input
              className={styles.input}
              value={name}
              maxLength={MAX_LINK_NAME}
              autoFocus
              onChange={(event) => {
                setName(event.target.value);
              }}
            />
          </label>
          <div className={styles.actions}>
            <button type="submit" className={styles.button} disabled={busy}>
              Save
            </button>
            {action('Cancel', () => {
              setOpen(null);
            })}
          </div>
        </form>
      )}
      {open === 'stop' && (
        <div className={styles.confirm} role="group" aria-label={`Stop ${title}`}>
          <p className={styles.question}>Stop this link? Your friends stay your friends.</p>
          <div className={styles.actions}>
            {action('Stop link', () => {
              void props.onStop();
            })}
            <button
              type="button"
              className={styles.button}
              // The safe answer has the focus.
              autoFocus
              disabled={busy}
              onClick={() => {
                setOpen(null);
              }}
            >
              Keep
            </button>
          </div>
        </div>
      )}
    </li>
  );
}

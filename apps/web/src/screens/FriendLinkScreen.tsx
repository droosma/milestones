import { useEffect, useState } from 'react';
import type { JSX } from 'react';

import type { FriendLinkView } from '@milestones/protocol';

import type { AcceptLinkResult } from '../data/friendLink';
import { limitText } from '../data/friends';
import { usePlayer } from '../data/player';
import { useStatsClient } from '../data/stats';
import { navigate, redirect } from '../router';
import styles from './FriendsScreen.module.css';

const OVER = 'This friend link is over. Ask your friend for a new one.';
const OWN = 'This is your own link. Send it to a friend.';
const LIMITED = 'Too many links that did not work. Try again in an hour.';
const FAILED = 'That did not work. Try again.';

/** What the page says: the question, or a line that ends it. */
type Page =
  | { kind: 'loading' }
  | { kind: 'failed' }
  | { kind: 'ask'; name: string }
  | { kind: 'line'; text: string };

const line = (text: string): Page => ({ kind: 'line', text });
const alreadyFriends = (name: string) => line(`You and ${name} are already friends.`);

function pageOf(view: FriendLinkView): Page {
  switch (view.state) {
    case 'ask':
      return { kind: 'ask', name: view.name };
    case 'own':
      return line(OWN);
    case 'friends':
      return alreadyFriends(view.name);
    case 'full':
      return line(limitText({ error: 'too-many-friends', player: view.player }, view.name));
  }
}

function pageAfter(result: AcceptLinkResult & { ok: false }, name: string): Page {
  switch (result.reason) {
    case 'over':
      return line(OVER);
    case 'limited':
      return line(LIMITED);
    case 'own-link':
      return line(OWN);
    case 'already-friends':
      return alreadyFriends(name);
    case 'limit':
      return line(limitText(result, name));
    default:
      return { kind: 'ask', name };
  }
}

/** The page behind a friend link, `#/friend/<code>`: Accept or No thanks. */
export function FriendLinkScreen({ code }: { code: string }): JSX.Element {
  const client = useStatsClient();
  const { expire } = usePlayer();
  const [page, setPage] = useState<Page>({ kind: 'loading' });
  // A new attempt opens the link again.
  const [attempt, setAttempt] = useState(0);
  const [busy, setBusy] = useState(false);
  const [notAccepted, setNotAccepted] = useState(false);

  useEffect(() => {
    let mounted = true;
    void client.openFriendLink(code).then((result) => {
      if (!mounted) return;
      if (result.ok) setPage(pageOf(result.view));
      else if (result.reason === 'signed-out') expire();
      else if (result.reason === 'over') setPage(line(OVER));
      else if (result.reason === 'limited') setPage(line(LIMITED));
      else setPage({ kind: 'failed' });
    });
    return () => {
      mounted = false;
    };
    // `expire` is new after each change of the player, which must not open again.
  }, [client, code, attempt]);

  async function accept(name: string): Promise<void> {
    setBusy(true);
    setNotAccepted(false);
    const result = await client.acceptFriendLink(code);
    setBusy(false);
    // In place of this page, so that Back does not return to it.
    if (result.ok) return redirect({ screen: 'friends' });
    if (result.reason === 'signed-out') return expire();
    setNotAccepted(result.reason === 'failed');
    setPage(pageAfter(result, name));
  }

  return (
    <div className={styles.screen}>
      {page.kind === 'loading' && <p className={styles.note}>Opening the link…</p>}
      {page.kind === 'failed' && (
        <>
          <p className={styles.note} role="alert">
            The link did not load.
          </p>
          <button
            type="button"
            className={styles.retry}
            onClick={() => {
              setPage({ kind: 'loading' });
              setAttempt((count) => count + 1);
            }}
          >
            Try again
          </button>
        </>
      )}
      {page.kind === 'ask' && (
        <div className={styles.invite}>
          <h1 className={styles.asks}>{page.name} wants to be friends</h1>
          <button
            type="button"
            className={styles.primary}
            disabled={busy}
            onClick={() => {
              void accept(page.name);
            }}
          >
            Accept
          </button>
          <button
            type="button"
            className={styles.retry}
            disabled={busy}
            onClick={() => {
              navigate({ screen: 'home' });
            }}
          >
            No thanks
          </button>
          {notAccepted && (
            <p className={styles.note} role="alert">
              {FAILED}
            </p>
          )}
        </div>
      )}
      {page.kind === 'line' && (
        <div className={styles.invite}>
          <p className={styles.asks} role="status">
            {page.text}
          </p>
          <button
            type="button"
            className={styles.retry}
            onClick={() => {
              navigate({ screen: 'friends' });
            }}
          >
            Go to Friends
          </button>
        </div>
      )}
    </div>
  );
}

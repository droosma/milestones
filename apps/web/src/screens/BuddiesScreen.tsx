import { useState } from 'react';
import type { JSX } from 'react';

import { type Buddy, type BuddyRequest, type Presence, useAccount } from '../data/account';
import { navigate } from '../router';
import { Avatar } from '../ui/Avatar';
import { ListRow } from '../ui/ListRow';
import styles from './BuddiesScreen.module.css';
import { ChallengeSheet } from './ChallengeSheet';

/** The accessible label of the presence dot, one per presence value. */
const PRESENCE_LABELS: Record<Presence, string> = {
  online: 'online',
  'in-game': 'in a game',
  offline: 'offline',
};

/** The link behind the invite: the buddies route with the friend code, so the
 *  receiver lands on this screen with the code to enter. */
function inviteLink(code: string): string {
  return `${window.location.origin}/#/buddies?join=${encodeURIComponent(code)}`;
}

/** Shares the invite link through the share sheet when the browser has one and
 *  falls back to the clipboard. Returns which path it took. */
export async function shareInvite(
  code: string,
  nav: Pick<Navigator, 'share' | 'clipboard'>,
): Promise<'shared' | 'copied'> {
  const link = inviteLink(code);
  if (typeof nav.share === 'function') {
    await nav.share({ title: 'Join me on Milestones', url: link });
    return 'shared';
  }
  await nav.clipboard.writeText(link);
  return 'copied';
}

/** The buddies screen of docs/design/Buddies.dc.html: the title with Add, the
 *  invite panel, the pending buddy request and the buddy list. When a challenge
 *  is set, the list stays visible and the Challenge sheet of
 *  docs/design/Challenge.dc.html shows over it, dimmed. */
export function BuddiesScreen(props: { challenge: string | null }): JSX.Element {
  const account = useAccount();
  const code = account.inviteCode();
  // Accepted and declined requests live here until the account client serves
  // them; the fake client keeps asking for the same request.
  const [accepted, setAccepted] = useState<Buddy[]>([]);
  const [declined, setDeclined] = useState<string[]>([]);
  const [shareNote, setShareNote] = useState<string | null>(null);

  const buddies = [...account.buddies(), ...accepted];
  const requests = account
    .buddyRequests()
    .filter(
      (request) =>
        !declined.includes(request.from.id) &&
        !accepted.some((buddy) => buddy.id === request.from.id),
    );

  async function share(): Promise<void> {
    try {
      const outcome = await shareInvite(code, navigator);
      setShareNote(outcome === 'shared' ? 'Invite link shared' : 'Invite link copied');
    } catch {
      // Dismissing the share sheet rejects the share promise.
      setShareNote('Invite link was not shared');
    }
  }

  function accept(request: BuddyRequest): void {
    setAccepted((current) => [
      ...current,
      {
        ...request.from,
        presence: 'online',
        status: 'Online',
        recordAgainstYou: '0 W · 0 L',
      },
    ]);
  }

  function decline(request: BuddyRequest): void {
    setDeclined((current) => [...current, request.from.id]);
  }

  return (
    <div className={styles.screen}>
      <header className={styles.header}>
        <h1 className={styles.title}>Buddies</h1>
        <button
          type="button"
          className={styles.addButton}
          aria-label="Add a buddy"
          onClick={() => {
            void share();
          }}
        >
          <svg
            width="16"
            height="16"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.6"
            strokeLinecap="round"
            aria-hidden="true"
          >
            <path d="M12 5 V19 M5 12 H19" />
          </svg>
          Add
        </button>
      </header>

      <section className={styles.invite}>
        <div className={styles.inviteLabel}>Invite a buddy</div>
        <div className={styles.inviteRow}>
          <button
            type="button"
            className={styles.shareButton}
            onClick={() => {
              void share();
            }}
          >
            <svg
              width="18"
              height="18"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <path d="M12 3 V15 M7 8 L12 3 L17 8" />
              <path d="M5 13 V19 a2 2 0 0 0 2 2 H17 a2 2 0 0 0 2-2 V13" />
            </svg>
            Share link
          </button>
          <div className={styles.codeBox}>
            <span className={styles.codeLabel}>Your code</span>
            <span className={styles.code}>{code}</span>
          </div>
        </div>
        {shareNote !== null && (
          <p className={styles.shareNote} role="status">
            {shareNote}
          </p>
        )}
      </section>

      {requests.map((request) => (
        <section className={styles.request} aria-label="Buddy request" key={request.from.id}>
          <div className={styles.requestText}>
            <span className={styles.requestName}>{request.from.name}</span>{' '}
            <span className={styles.requestWants}>wants to be buddies</span>
          </div>
          <div className={styles.requestActions}>
            <button
              type="button"
              className={styles.acceptButton}
              onClick={() => {
                accept(request);
              }}
            >
              Accept
            </button>
            <button
              type="button"
              className={styles.declineButton}
              aria-label="Decline"
              onClick={() => {
                decline(request);
              }}
            >
              <svg
                width="14"
                height="14"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.6"
                strokeLinecap="round"
                aria-hidden="true"
              >
                <path d="M6 6 L18 18 M18 6 L6 18" />
              </svg>
            </button>
          </div>
        </section>
      ))}

      <section aria-label="Your buddies">
        <ul className={styles.list}>
          {buddies.map((buddy) => (
            <li className={styles.buddyRow} key={buddy.id}>
              <ListRow
                avatar={
                  <div className={styles.avatarWrap}>
                    <Avatar initials={buddy.initials} color={buddy.avatarColor} size={40} />
                    <span
                      className={`${styles.presenceDot} ${
                        buddy.presence === 'online'
                          ? styles.presenceOnline
                          : buddy.presence === 'in-game'
                            ? styles.presenceInGame
                            : styles.presenceOffline
                      }`}
                      role="img"
                      aria-label={PRESENCE_LABELS[buddy.presence]}
                    />
                  </div>
                }
                title={buddy.name}
                /* The status text carries the record against you, e.g.
                   "Online · 4 W · 3 L against you". */
                subtitle={buddy.status}
                trailing={
                  <button
                    type="button"
                    className={
                      buddy.presence === 'online' ? styles.challengeActive : styles.challengeButton
                    }
                    onClick={() => {
                      navigate({ screen: 'buddies', challenge: buddy.id });
                    }}
                  >
                    Challenge
                  </button>
                }
              />
            </li>
          ))}
        </ul>
      </section>

      {props.challenge !== null && <ChallengeSheet buddyId={props.challenge} />}
    </div>
  );
}

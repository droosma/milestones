import { useEffect, useState } from 'react';
import type { JSX } from 'react';

import { type ProfileId } from '@milestones/engine';

import { type Presence, useAccount } from '../data/account';
import { navigate } from '../router';
import { MODES, MODE_ORDER } from './modes';
import styles from './ChallengeSheet.module.css';

/** The two paces a challenge can name (DESIGN.md section 7). */
export type Pace = 'live' | 'async';

/** The async time per turn in hours (DESIGN.md section 6). */
export type TurnHours = 8 | 24 | 72;

/** The time-per-turn choices of the async picker, DESIGN.md section 6. */
const TURN_HOURS: readonly TurnHours[] = [8, 24, 72];

/** The two paces of the picker: the name and the one-line description the
 *  design shows under it. */
const PACES: { id: Pace; name: string; description: string }[] = [
  { id: 'live', name: 'Live', description: 'Play now, turn timer on' },
  { id: 'async', name: 'Async', description: 'Take turns whenever you like' },
];

/** The presence line under the name, one per presence value. */
const PRESENCE_TEXT: Record<Presence, string> = {
  online: 'Online now',
  'in-game': 'In a game',
  offline: 'Offline',
};

/** How long "Challenge sent" stays on the sheet before it closes back to the
 *  buddies list, so the player sees that the challenge went out. */
const SENT_CLOSE_MS = 700;

/** Builds the summary the send button names: the pace and the mode, plus the
 *  async deadline. Live games have no deadline (DESIGN.md sections 6 and 7). */
export function challengeSummary(mode: ProfileId, pace: Pace, hours: TurnHours): string {
  const modeName = MODES[mode].name;
  return pace === 'live' ? `Live ${modeName}` : `Async ${modeName} · ${hours} h`;
}

/** The challenge sheet of docs/design/Challenge.dc.html, shown over the dimmed
 *  Buddies list: the buddy with its presence, the mode picker, the pace picker,
 *  the async time-per-turn picker with the quiet-hours note, the unrated line
 *  and the send button. An unknown buddy id navigates back to #/buddies. */
export function ChallengeSheet(props: { buddyId: string }): JSX.Element {
  const account = useAccount();
  const buddy = account.buddies().find((candidate) => candidate.id === props.buddyId);
  // The design opens on Flip, Async and 24 h, its default state.
  const [mode, setMode] = useState<ProfileId>('flip');
  const [pace, setPace] = useState<Pace>('async');
  const [hours, setHours] = useState<TurnHours>(24);
  const [sent, setSent] = useState(false);

  // An unknown id has no sheet to show: back to the plain buddies list.
  useEffect(() => {
    if (buddy === undefined) {
      navigate({ screen: 'buddies', challenge: null });
    }
  }, [buddy]);

  // The sheet closes a beat after "Challenge sent" shows, back to the
  // buddies list without the challenge.
  useEffect(() => {
    if (!sent) {
      return;
    }
    const timer = window.setTimeout(() => {
      navigate({ screen: 'buddies', challenge: null });
    }, SENT_CLOSE_MS);
    return () => {
      window.clearTimeout(timer);
    };
  }, [sent]);

  if (buddy === undefined) {
    return <></>;
  }

  const summary = challengeSummary(mode, pace, hours);

  return (
    <div className={styles.overlay}>
      <section className={styles.sheet} aria-label={`Challenge ${buddy.name}`}>
        <div className={styles.grabber} />

        <header className={styles.header}>
          <div className={styles.avatar} style={{ backgroundColor: buddy.avatarColor }}>
            {buddy.initials}
          </div>
          <div className={styles.headerText}>
            <h1 className={styles.title}>Challenge {buddy.name}</h1>
            <div className={styles.presence}>{PRESENCE_TEXT[buddy.presence]}</div>
          </div>
          <button
            type="button"
            className={styles.closeButton}
            aria-label="Close"
            onClick={() => {
              navigate({ screen: 'buddies', challenge: null });
            }}
          >
            <svg
              width="18"
              height="18"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.2"
              strokeLinecap="round"
              aria-hidden="true"
            >
              <path d="M6 6 L18 18 M18 6 L6 18" />
            </svg>
          </button>
        </header>

        <div className={styles.group}>
          <div className={styles.groupLabel}>Mode</div>
          <div className={styles.modeGrid}>
            {MODE_ORDER.map((id) => (
              <button
                type="button"
                key={id}
                className={mode === id ? styles.optionSelected : styles.option}
                aria-pressed={mode === id}
                onClick={() => {
                  setMode(id);
                }}
              >
                {MODES[id].name}
              </button>
            ))}
          </div>
        </div>

        <div className={styles.group}>
          <div className={styles.groupLabel}>Pace</div>
          <div className={styles.paceGrid}>
            {PACES.map((option) => (
              <button
                type="button"
                key={option.id}
                className={pace === option.id ? styles.paceSelected : styles.pace}
                aria-pressed={pace === option.id}
                onClick={() => {
                  setPace(option.id);
                }}
              >
                <span className={styles.paceName}>{option.name}</span>
                <span className={styles.paceDescription}>{option.description}</span>
              </button>
            ))}
          </div>
        </div>

        {pace === 'async' && (
          <div className={styles.group}>
            <div className={styles.groupLabel}>Time per turn</div>
            <div className={styles.hoursGrid}>
              {TURN_HOURS.map((value) => (
                <button
                  type="button"
                  key={value}
                  className={hours === value ? styles.optionSelected : styles.option}
                  aria-pressed={hours === value}
                  onClick={() => {
                    setHours(value);
                  }}
                >
                  {value} h
                </button>
              ))}
            </div>
            <p className={styles.quietNote}>
              Turns are sent as notifications. Quiet hours 22:00 to 08:00 are respected.
            </p>
          </div>
        )}

        <p className={styles.unrated}>
          <svg
            width="16"
            height="16"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            aria-hidden="true"
          >
            <circle cx="12" cy="12" r="9" />
            <path d="M12 8 V12.5 M12 16 H12.01" />
          </svg>
          Buddy games are unrated. Your rating does not change.
        </p>

        {sent ? (
          <p className={styles.sentNote} role="status">
            Challenge sent
          </p>
        ) : (
          <button
            type="button"
            className={styles.sendButton}
            onClick={() => {
              setSent(true);
            }}
          >
            Send {summary} challenge
          </button>
        )}
      </section>
    </div>
  );
}

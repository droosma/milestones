import { useEffect, useRef, useState } from 'react';
import type { JSX, KeyboardEvent } from 'react';

import { type ProfileId } from '@milestones/engine';
import { PACE_TEXT } from '@milestones/protocol';

import { type Presence, useAccount } from '../data/account';
import { navigate } from '../router';
import { Avatar } from '../ui/Avatar';
import { MODES, MODE_ORDER } from './modes';
import dialog from '../ui/Dialog.module.css';
import styles from './ChallengeSheet.module.css';

/** The two paces a challenge can name (DESIGN.md section 7). */
export type Pace = 'live' | 'async';

/** The async time per turn in hours (DESIGN.md section 6). */
export type TurnHours = 8 | 24 | 72;

/** The challenge the player picked on the sheet: the mode, the pace and the
 *  async time per turn. */
export type ChallengeChoice = { mode: ProfileId; pace: Pace; hours: TurnHours };

/** The time-per-turn choices of the async picker, DESIGN.md section 6. */
const TURN_HOURS: readonly TurnHours[] = [8, 24, 72];

/** The two paces of the picker: the name and the one-line description the
 *  design shows under it. */
const PACES: { id: Pace; name: string; description: string }[] = [
  { id: 'live', name: PACE_TEXT.live, description: 'Play now, turn timer on' },
  { id: 'async', name: PACE_TEXT.relaxed, description: 'Take turns whenever you like' },
];

/** The presence line under the name, one per presence value. */
const PRESENCE_TEXT: Record<Presence, string> = {
  online: 'Online now',
  'in-game': 'In a game',
  offline: 'Offline',
};

/** The id of the sheet title, so the dialog can label itself with it. */
const TITLE_ID = 'challenge-sheet-title';

/** How long "Challenge sent" stays on the sheet before it closes back to the
 *  buddies list, so the player sees that the challenge went out. */
const SENT_CLOSE_MS = 700;

/** Builds the summary the send button names: the pace and the mode, plus the
 *  async deadline. Live games have no deadline (DESIGN.md sections 6 and 7). */
export function challengeSummary(mode: ProfileId, pace: Pace, hours: TurnHours): string {
  const modeName = MODES[mode].name;
  return pace === 'live'
    ? `${PACE_TEXT.live} ${modeName}`
    : `${PACE_TEXT.relaxed} ${modeName} · ${hours} h`;
}

/** The challenge sheet of docs/design/Challenge.dc.html, shown over the dimmed
 *  Buddies list: the buddy with its presence, the mode picker, the pace picker,
 *  the async time-per-turn picker with the quiet-hours note, the unrated line
 *  and the send button. An unknown buddy id navigates back to #/buddies. */
export function ChallengeSheet(props: {
  buddyId: string;
  /** Receives the challenge when the player sends it. Delivering the challenge
   *  through the account layer is a later goal (DESIGN.md section 7); until
   *  then the parent can keep the picked values instead of losing them. */
  onSend?: (choice: ChallengeChoice) => void;
}): JSX.Element {
  const account = useAccount();
  const buddy = account.buddies().find((candidate) => candidate.id === props.buddyId);
  // The design opens on Flip, Async and 24 h, its default state.
  const [mode, setMode] = useState<ProfileId>('flip');
  const [pace, setPace] = useState<Pace>('async');
  const [hours, setHours] = useState<TurnHours>(24);
  const [sent, setSent] = useState(false);
  const sheetRef = useRef<HTMLElement>(null);

  // An unknown id has no sheet to show: back to the plain buddies list.
  // AccountClient.buddies() is synchronous by contract (it returns Buddy[],
  // never a promise), so the list is never still loading here: a deep link
  // cannot bounce before data arrives.
  useEffect(() => {
    if (buddy === undefined) {
      navigate({ screen: 'buddies', challenge: null });
    }
  }, [buddy]);

  // Focus moves into the sheet when it opens, so keyboard and screen-reader
  // users start inside the dialog instead of on the dimmed list behind it.
  useEffect(() => {
    if (buddy !== undefined) {
      sheetRef.current?.focus();
    }
  }, [buddy]);

  // Escape closes the sheet wherever the focus is: the listener sits on the
  // document, so a click on the dimmed overlay cannot strand the player.
  useEffect(() => {
    function onKeyDown(event: globalThis.KeyboardEvent): void {
      if (event.key === 'Escape') {
        navigate({ screen: 'buddies', challenge: null });
      }
    }
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('keydown', onKeyDown);
    };
  }, []);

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

  // Keep the focus inside the sheet: Tab from the last control wraps to the
  // first one, Shift+Tab from the first one (or the sheet itself) wraps to
  // the last, so the dimmed list behind the sheet stays out of reach.
  function onSheetKeyDown(event: KeyboardEvent<HTMLElement>): void {
    if (event.key !== 'Tab' || sheetRef.current === null) {
      return;
    }
    const controls = Array.from(
      sheetRef.current.querySelectorAll<HTMLElement>(
        'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
      ),
    );
    const first = controls.at(0);
    const last = controls.at(-1);
    if (first === undefined || last === undefined) {
      return;
    }
    const active = document.activeElement;
    if (event.shiftKey) {
      if (active === first || active === sheetRef.current) {
        event.preventDefault();
        last.focus();
      }
    } else if (active === last) {
      event.preventDefault();
      first.focus();
    }
  }

  return (
    <div className={`${styles.overlay} ${dialog.overlay}`}>
      <section
        ref={sheetRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={TITLE_ID}
        tabIndex={-1}
        className={`${styles.sheet} ${dialog.sheet}`}
        onKeyDown={onSheetKeyDown}
      >
        <div className={`${styles.grabber} ${dialog.handle}`} />

        <header className={styles.header}>
          <Avatar initials={buddy.initials} color={buddy.avatarColor} size={48} />
          <div className={styles.headerText}>
            <h1 id={TITLE_ID} className={styles.title}>
              Challenge {buddy.name}
            </h1>
            <div
              className={`${styles.presence} ${
                // The presence cue, the same colours as the presence dots of
                // the buddies list behind the sheet.
                buddy.presence === 'online'
                  ? styles.presenceOnline
                  : buddy.presence === 'in-game'
                    ? styles.presenceInGame
                    : styles.presenceOffline
              }`}
            >
              {PRESENCE_TEXT[buddy.presence]}
            </div>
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

        <div className={dialog.footer}>
          {sent ? (
            <p className={styles.sentNote} role="status">
              Challenge sent
            </p>
          ) : (
            <button
              type="button"
              className={styles.sendButton}
              onClick={() => {
                // TODO: hand the challenge to the account layer once it can
                // deliver one; until then the parent keeps the picked values.
                props.onSend?.({ mode, pace, hours });
                setSent(true);
              }}
            >
              Send {summary} challenge
            </button>
          )}
        </div>
      </section>
    </div>
  );
}

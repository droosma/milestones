import { type JSX, useContext, useRef, useState } from 'react';

import type { ReactionId } from '@milestones/protocol';

import { useOffline } from '../../data/offline';
import { REACTIONS, ReactionContext } from '../../data/reactions';
import { Avatar } from '../../ui/Avatar';
import styles from './Reactions.module.css';

const SMILEY = (
  <svg
    width="20"
    height="20"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="2"
    strokeLinecap="round"
    aria-hidden="true"
  >
    <circle cx="12" cy="12" r="9" />
    <path d="M8.5 14.5 Q12 17.5 15.5 14.5 M9 9.5 V10 M15 9.5 V10" />
  </svg>
);

/** The button that opens the six reactions; a tap on one sends it and closes
 *  them. With `you` it is your place on the table: your avatar, at which your
 *  own reaction pops up. `align` is the edge the choice lines up with. */
export function ReactionButton(props: {
  you?: { initials: string; color: string };
  align?: 'left' | 'right';
}): JSX.Element | null {
  const send = useContext(ReactionContext);
  const offline = useOffline();
  const [open, setOpen] = useState(false);
  const buttonRef = useRef<HTMLButtonElement>(null);

  if (send === null) {
    return null;
  }

  const close = (): void => {
    setOpen(false);
    buttonRef.current?.focus();
  };

  return (
    <div
      className={styles.reactions}
      data-reaction-anchor={props.you === undefined ? undefined : 0}
      onKeyDown={(event) => {
        if (event.key === 'Escape' && open) {
          // Only the choice closes, not a sheet around it.
          event.stopPropagation();
          close();
        }
      }}
    >
      <button
        ref={buttonRef}
        type="button"
        className={styles.button}
        aria-label="Send a reaction"
        aria-expanded={open}
        disabled={offline}
        onClick={() => {
          setOpen(!open);
        }}
      >
        {props.you === undefined ? (
          SMILEY
        ) : (
          <>
            <Avatar initials={props.you.initials} color={props.you.color} size={36} ariaHidden />
            <span className={styles.badge}>{SMILEY}</span>
          </>
        )}
      </button>
      {open && !offline && (
        <div
          className={`${styles.choice} ${props.align === 'right' ? styles.choiceRight : ''}`}
          role="group"
          aria-label="Reactions"
        >
          {(Object.keys(REACTIONS) as ReactionId[]).map((id) => (
            <button
              key={id}
              type="button"
              className={styles.option}
              aria-label={REACTIONS[id].name}
              onClick={() => {
                send(id);
                close();
              }}
            >
              <span aria-hidden="true">{REACTIONS[id].emoji}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

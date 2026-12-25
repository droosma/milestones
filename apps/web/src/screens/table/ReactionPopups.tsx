import { type CSSProperties, type JSX, useEffect, useRef, useState } from 'react';

import { type Reaction, REACTIONS, useReactionsHidden } from '../../data/reactions';
import styles from './Reactions.module.css';

/** How long a reaction shows, as long as its motion in Reactions.module.css. */
export const REACTION_MS = 2000;

/** The width and height of a popped-up reaction. */
const SIZE = 56;

type Popup = Reaction & { key: number; style: CSSProperties };

/** Beside the avatar of the sender, its bottom level with the avatar's: there
 *  it covers no card and no button. */
function placeAt(from: Reaction['from']): CSSProperties {
  const anchor = document.querySelector(`[data-reaction-anchor="${from}"]`);
  if (anchor === null) {
    return { left: SIZE, top: 0 };
  }
  const { right, bottom } = anchor.getBoundingClientRect();
  return { left: right + 2, top: Math.max(0, bottom - SIZE) };
}

/** The reactions that pop up large over the screen and float away, one for each
 *  player at most. They take no tap. */
export function ReactionPopups(props: {
  subscribe: (listener: (reaction: Reaction) => void) => () => void;
  /** The short name of the player at a seat, counted from yours. */
  nameOf: (seat: number) => string;
}): JSX.Element {
  const [popups, setPopups] = useState<Popup[]>([]);
  const hidden = useReactionsHidden();
  const count = useRef(0);
  const { subscribe } = props;

  useEffect(() => {
    const timers = new Set<ReturnType<typeof setTimeout>>();
    const unsubscribe = subscribe((reaction) => {
      count.current += 1;
      const popup = { ...reaction, key: count.current, style: placeAt(reaction.from) };
      setPopups((shown) => [...shown.filter((other) => other.from !== popup.from), popup]);
      const timer = setTimeout(() => {
        timers.delete(timer);
        setPopups((shown) => shown.filter((other) => other.key !== popup.key));
      }, REACTION_MS);
      timers.add(timer);
    });
    return () => {
      unsubscribe();
      timers.forEach(clearTimeout);
    };
  }, [subscribe]);

  return (
    // Stays mounted, so a screen reader announces each reaction.
    <div className={styles.popups} aria-live="polite">
      {popups
        .filter((popup) => !hidden || popup.from === 0)
        .map((popup) => (
          <div key={popup.key} className={styles.popup} style={popup.style}>
            <span aria-hidden="true">{REACTIONS[popup.reaction].emoji}</span>
            <span className={styles.spoken}>
              {props.nameOf(popup.from)}: {REACTIONS[popup.reaction].name}
            </span>
          </div>
        ))}
    </div>
  );
}

import type { JSX, ReactNode } from 'react';

import styles from './ListRow.module.css';

/** The list row of the design: an avatar, a two-line info column (a title and
 *  a muted subtitle) and an optional trailing element. The shape repeats as
 *  the buddy rows of Buddies.dc.html and the game, waiting and invite rows of
 *  Games.dc.html (issue #157). A row that is a button, such as the game rows
 *  of My games, keeps its button chrome around this row. */
export function ListRow(props: {
  /** The avatar on the left: an `Avatar`, or a wrapper with a presence dot. */
  avatar: ReactNode;
  title: ReactNode;
  subtitle: ReactNode;
  /** The element on the right: a button or a time. */
  trailing?: ReactNode;
}): JSX.Element {
  return (
    <span className={styles.row}>
      {props.avatar}
      <span className={styles.info}>
        <span className={styles.title}>{props.title}</span>
        <span className={styles.subtitle}>{props.subtitle}</span>
      </span>
      {props.trailing}
    </span>
  );
}

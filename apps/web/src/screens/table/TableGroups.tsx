// The groups on the table of a game of three and more on a phone: one line for
// each player who laid down, with the name. The area scrolls when it is full.

import type { JSX } from 'react';

import type { PlayerIndex } from '@milestones/engine';

import { useGameView } from '../../data/game';
import handStyles from './Hand.module.css';
import { type Hitting, LaidCards } from './LaidCards';
import styles from './Table.module.css';

export function TableGroups(props: {
  hitting: (seat: PlayerIndex) => Hitting | undefined;
}): JSX.Element {
  const view = useGameView();
  const players = [
    { name: 'You', owner: 'your', melds: view.you.melds },
    ...view.opponents.map(({ name, melds }) => ({ name, owner: `${name}'s`, melds })),
  ];
  return (
    <div className={styles.tableGroups} role="region" aria-label="Groups on the table">
      {view.recap !== undefined && <p className={styles.recap}>{view.recap}</p>}
      {!view.you.laidDown && !view.you.out && (
        <div className={handStyles.meldArea} data-zone="melds" data-owner={0}>
          Lay down your milestone to play cards here
        </div>
      )}
      {players.map(({ name, owner, melds }, index) => {
        const seat = index as PlayerIndex;
        return melds.length === 0 ? null : (
          <div
            key={seat}
            className={styles.groupLine}
            data-anchor={seat === 0 ? 'melds' : undefined}
          >
            <span className={styles.groupName}>{name}</span>
            <LaidCards
              grouped
              seat={seat}
              melds={melds}
              side={view.side}
              owner={owner}
              label={seat === 0 ? 'Your laid-down melds' : `${name}'s laid-down melds`}
              hitting={props.hitting(seat)}
            />
          </div>
        );
      })}
    </div>
  );
}

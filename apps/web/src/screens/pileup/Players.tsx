import type { JSX } from 'react';

import { initials } from '../../data/game';
import type { PileTableView } from '../../data/pileGame';
import { Avatar } from '../../ui/Avatar';
import { BotAvatar } from '../../ui/BotAvatar';
import { useSizes } from '../../ui/useSizes';
import styles from './PileTable.module.css';

const cards = (count: number): string => `${count} ${count === 1 ? 'card' : 'cards'}`;

export function Players({ view }: { view: PileTableView }): JSX.Element {
  const forward = view.direction === 1;
  const { wide } = useSizes();
  const alone = view.opponents.length === 1;
  const column = wide ? (alone ? '320px' : '160px') : '1fr';
  return (
    <div>
      <ul
        className={alone ? `${styles.players} ${styles.alone}` : styles.players}
        aria-label="Other players"
        style={{ gridTemplateColumns: `repeat(${view.opponents.length}, minmax(0, ${column}))` }}
      >
        {view.opponents.map((player, index) => {
          const seat = index + 1;
          const playing = view.turn === seat && view.winner === null;
          const label = [
            player.name,
            cards(player.handCount),
            !view.race && `${player.points} points`,
            player.out && 'out',
            playing && 'playing now',
          ]
            .filter(Boolean)
            .join(', ');
          return (
            <li
              key={seat}
              className={styles.player}
              aria-label={label}
              data-seat-place={seat}
              data-active={playing || undefined}
              data-out={player.out}
            >
              <span className={styles.anchor} data-reaction-anchor={seat}>
                {player.bot ? (
                  <BotAvatar size={24} initial={player.name.charAt(0)} />
                ) : (
                  <Avatar
                    initials={initials(player.name)}
                    color={player.avatarColor}
                    size={24}
                    ariaHidden
                  />
                )}
              </span>
              <span className={styles.playerName}>{player.name}</span>
              <span className={styles.numbers}>{player.out ? 'out' : cards(player.handCount)}</span>
              {!view.race && <span className={styles.numbers}>{player.points} pts</span>}
            </li>
          );
        })}
      </ul>
      {!alone && (
        <div
          className={styles.direction}
          data-anchor="direction"
          role="img"
          aria-label={`Play goes ${forward ? 'left to right' : 'right to left'}`}
        >
          <svg
            viewBox="0 0 100 10"
            preserveAspectRatio="none"
            className={forward ? undefined : styles.backward}
            aria-hidden="true"
          >
            <path d="M0 5 H99 M95 1 L99 5 L95 9" vectorEffect="non-scaling-stroke" />
          </svg>
        </div>
      )}
    </div>
  );
}

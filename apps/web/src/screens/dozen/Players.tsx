import type { JSX } from 'react';

import type { DozenTableView } from '../../data/dozenGame';
import { slotPlace } from '../../data/dozenGame';
import { DozenCardFace, slotWord } from './DozenCard';
import styles from './DozenTable.module.css';

const COLUMNS: Record<number, number> = { 1: 1, 2: 2, 3: 3, 4: 2, 5: 3 };

export function Players({ view }: { view: DozenTableView }): JSX.Element {
  const count = view.opponents.length;
  return (
    <ul
      className={count === 1 ? `${styles.players} ${styles.alone}` : styles.players}
      aria-label="Other players"
      style={{ gridTemplateColumns: `repeat(${COLUMNS[count] ?? 3}, minmax(0, 1fr))` }}
    >
      {view.opponents.map((player, index) => {
        const seat = index + 1;
        const playing = view.turn === seat && view.winner === null;
        const label = [
          player.name,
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
            <div className={styles.who}>
              <span className={styles.playerName} data-reaction-anchor={seat}>
                {player.name}
              </span>
              {player.out ? (
                <span className={styles.numbers}>out</span>
              ) : (
                !view.race && <span className={styles.numbers}>{player.points} pts</span>
              )}
            </div>
            <div className={styles.miniGrid}>
              {player.grid.map((slot, place) => (
                <span
                  key={place}
                  className={styles.cell}
                  data-spot={`${seat}-${place}`}
                  role="img"
                  aria-label={`${player.name}, ${slotPlace(place)}: ${slotWord(slot)}`}
                >
                  <DozenCardFace slot={slot} small />
                </span>
              ))}
            </div>
          </li>
        );
      })}
    </ul>
  );
}

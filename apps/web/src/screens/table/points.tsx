import type { JSX } from 'react';

import { type PointKind, type PointPart, type ProfileId, getProfile } from '@milestones/engine';

import styles from './points.module.css';

/** What a wild face is called: the Flip deck has Stars. */
const wildName = (mode: ProfileId): 'wild' | 'star' =>
  getProfile(mode).deck === 'flip' ? 'star' : 'wild';

/** "2 wilds", "3 low (1 to 9)": the cards of one kind. */
function cardsOf({ kind, count }: PointPart, mode: ProfileId): string {
  const plural = count === 1 ? '' : 's';
  const names: Record<PointKind, string> = {
    low: 'low (1 to 9)',
    high: 'high (10 to 12)',
    block: `block${plural}`,
    wild: `${wildName(mode)}${plural}`,
  };
  return `${count} ${names[kind]}`;
}

/** How the points of a hand are made up, from the parts the server counted. */
export function pointsLine(parts: PointPart[], points: number, mode: ProfileId): string {
  if (parts.length === 0) {
    return 'No cards left, no points';
  }
  const sum = parts.map((part) => `${cardsOf(part, mode)} × ${part.value}`).join(' + ');
  return `${sum} = ${points}`;
}

/** "How points work": opens the values of the mode, from its scoring table. */
export function PointsHelp(props: {
  mode: ProfileId;
  className?: string | undefined;
}): JSX.Element {
  const { scoring } = getProfile(props.mode);
  const rows: [string, number][] = [
    ['Low card (1 to 9)', scoring.low],
    ['High card (10 to 12)', scoring.high],
    ['Block', scoring.block],
    [wildName(props.mode) === 'star' ? 'Star' : 'Wild', scoring.wild],
  ];
  return (
    <details className={props.className}>
      <summary className={styles.summary}>How points work</summary>
      <table className={styles.table}>
        <caption className={styles.caption}>Points per card left in hand</caption>
        <tbody>
          {rows
            // A mode without such a card scores it 0: the Flip deck has no Blocks.
            .filter(([, value]) => value > 0)
            .map(([card, value]) => (
              <tr key={card}>
                <th scope="row">{card}</th>
                <td>{value}</td>
              </tr>
            ))}
        </tbody>
      </table>
    </details>
  );
}

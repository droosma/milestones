import { type JSX } from 'react';

import {
  type Card as EngineCard,
  type LaidMeld,
  type RunEnd,
  type Side,
  canHit,
  faceOf,
  hit,
} from '@milestones/engine';

import { Card } from '../../cards/Card';
import { useSizes } from '../../ui/useSizes';
import styles from './Table.module.css';

/** The selected hand card that may hit, and what a tap on a target does. */
export type Hitting = {
  card: EngineCard;
  onHit: (meldIndex: number, end?: RunEnd) => void;
};

/** The targets the card has on a meld, as the engine answers: none, the meld
 *  itself (no end), or both ends of a run where the two give different runs. */
function hitEnds(meld: LaidMeld, card: EngineCard, side: Side): (RunEnd | undefined)[] {
  if (!canHit(meld, card, side)) {
    return [];
  }
  const low = hit(meld, card, side, 'low');
  const high = hit(meld, card, side, 'high');
  return low.ok && high.ok && low.value.start !== high.value.start ? ['low', 'high'] : [undefined];
}

/** The laid-down melds of one player as small cards: one card per card the
 *  melds hold, in display order. With `hitting`, every meld the card may join
 *  is highlighted and tappable; `owner` names the melds' player in the names
 *  of those targets. */
export function LaidCards(props: {
  melds: readonly LaidMeld[];
  side: Side;
  owner: string;
  label?: string;
  hitting?: Hitting;
}): JSX.Element {
  const { side, owner, hitting } = props;
  const { meld: width } = useSizes();
  return (
    <div className={styles.melds} role="group" aria-label={props.label ?? 'Laid-down melds'}>
      {props.melds.map((meld, meldIndex) => {
        const cards = meld.cards.map((card) => (
          <Card key={card.id} face={faceOf(card, side)} side={side} width={width} />
        ));
        const ends = hitting === undefined ? [] : hitEnds(meld, hitting.card, side);
        const key = meld.cards.map((card) => card.id).join();
        const name = `${owner} meld ${meldIndex + 1}`;
        if (hitting === undefined || ends.length === 0) {
          return cards;
        }
        if (ends.length === 1) {
          return (
            <button
              key={key}
              type="button"
              className={`${styles.meldGroup} ${styles.hitTarget}`}
              aria-label={`Hit ${name}`}
              onClick={() => {
                hitting.onHit(meldIndex);
              }}
            >
              {cards}
            </button>
          );
        }
        const endButton = (end: RunEnd): JSX.Element => (
          <button
            type="button"
            className={`${styles.hitEnd} ${styles.hitTarget}`}
            aria-label={`Hit the ${end} end of ${name}`}
            onClick={() => {
              hitting.onHit(meldIndex, end);
            }}
          >
            {end === 'low' ? 'Low' : 'High'}
          </button>
        );
        return (
          <span key={key} className={styles.meldGroup}>
            {endButton('low')}
            {cards}
            {endButton('high')}
          </span>
        );
      })}
    </div>
  );
}

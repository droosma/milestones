import { type CSSProperties, type JSX, type ReactNode } from 'react';

import {
  type Card as EngineCard,
  type CardId,
  type LaidMeld,
  type PairHit,
  type PlayerIndex,
  type RunEnd,
  type Side,
  canHit,
  faceOf,
  hit,
  pairHits,
} from '@milestones/engine';

import { Card } from '../../cards/Card';
import { useOffline } from '../../data/offline';
import { useSizes } from '../../ui/useSizes';
import { runNumberAt } from './runNumbers';
import styles from './Table.module.css';

/** The selected hand card that may hit, the hand it comes from, and what a tap
 *  on a target does. `secondCardId` is the partner of a pair. */
export type Hitting = {
  card: EngineCard;
  hand: readonly EngineCard[];
  onHit: (meldIndex: number, end?: RunEnd, secondCardId?: CardId) => void;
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

/** What a pair target says it adds. */
function pairText({ value, withWild }: PairHit): string {
  return withWild ? `${value} + Wild` : `Both ${value}s`;
}

/** The laid-down melds of one player as small cards: one card per card the
 *  melds hold, in display order. With `hitting`, every meld the card may join
 *  is highlighted and tappable; `owner` names the melds' player in the names
 *  of those targets. A run of pairs also has a target at each end where a
 *  pair of the next number joins. With `grouped`, in a game of three and
 *  more, each meld is a box of its own that never wraps: its cards overlap
 *  when there is no room. */
export function LaidCards(props: {
  /** The seat of the melds' player, counted from yours. */
  seat: PlayerIndex;
  melds: readonly LaidMeld[];
  side: Side;
  owner: string;
  label?: string;
  hitting?: Hitting;
  grouped?: boolean;
  /** The width of a card, else the meld width of the window. */
  width?: number;
}): JSX.Element {
  const { side, owner, hitting, grouped = false } = props;
  const sizes = useSizes();
  const offline = useOffline();
  const width = props.width ?? sizes.meld;
  return (
    <div
      className={grouped ? `${styles.melds} ${styles.grouped}` : styles.melds}
      data-zone="melds"
      data-owner={props.seat}
      role="group"
      aria-label={props.label ?? 'Laid-down melds'}
    >
      {props.melds.map((meld, meldIndex) => {
        const faces = meld.cards.map((card, index) => {
          const face = faceOf(card, side);
          return (
            <Card
              key={card.id}
              motion={`card-${card.id}`}
              face={face}
              side={side}
              width={width}
              standsFor={face.kind === 'wild' ? runNumberAt(meld, index) : undefined}
            />
          );
        });
        const ends = hitting === undefined ? [] : hitEnds(meld, hitting.card, side);
        const pairs = hitting === undefined ? [] : pairHits(meld, hitting.card, hitting.hand, side);
        const key = meld.cards.map((card) => card.id).join();
        const name = `${owner} meld ${meldIndex + 1}`;
        const cards: ReactNode = grouped ? (
          // The style sheet makes the overlap from the card width and count.
          <span
            key="cards"
            className={styles.stack}
            style={
              { '--meld-width': `${width}px`, '--meld-count': meld.cards.length } as CSSProperties
            }
          >
            {faces}
          </span>
        ) : (
          faces
        );
        if (hitting === undefined || (ends.length === 0 && pairs.length === 0)) {
          return grouped ? (
            <span key={key} className={styles.meldGroup}>
              {cards}
            </span>
          ) : (
            cards
          );
        }
        // The meld itself as a target for the selected card alone.
        const meldButton = (): JSX.Element => {
          return (
            <button
              key={key}
              type="button"
              data-drop
              disabled={offline}
              className={`${styles.meldGroup} ${styles.hitTarget}`}
              aria-label={`Hit ${name}`}
              onClick={() => {
                hitting.onHit(meldIndex);
              }}
            >
              {cards}
            </button>
          );
        };
        if (ends.length === 1 && pairs.length === 0) {
          return meldButton();
        }
        const pairButton = (end: RunEnd): JSX.Element | null => {
          const pair = pairs.find((candidate) => candidate.end === end);
          return pair === undefined ? null : (
            <button
              type="button"
              data-drop
              disabled={offline}
              className={`${styles.hitEnd} ${styles.hitTarget}`}
              aria-label={`Hit ${name}: ${pairText(pair)}`}
              onClick={() => {
                hitting.onHit(meldIndex, undefined, pair.partnerId);
              }}
            >
              {pairText(pair)}
            </button>
          );
        };
        // Only a run of pairs has pair targets, and it has no single-card ends.
        if (ends.length < 2) {
          return (
            <span key={key} className={styles.meldGroup}>
              {pairButton('low')}
              {ends.length === 1 ? meldButton() : cards}
              {pairButton('high')}
            </span>
          );
        }
        // Two ends are offered for a wild only, which takes the number there.
        const endButton = (end: RunEnd): JSX.Element => {
          const after = hit(meld, hitting.card, side, end);
          const value = after.ok ? (end === 'low' ? after.value.start : after.value.end) : null;
          const text = `${end === 'low' ? 'Low' : 'High'} · ${value}`;
          return (
            <button
              type="button"
              data-drop
              disabled={offline}
              className={`${styles.hitEnd} ${styles.hitTarget}`}
              aria-label={`Hit the ${end} end of ${name}: ${text}`}
              onClick={() => {
                hitting.onHit(meldIndex, end);
              }}
            >
              {text}
            </button>
          );
        };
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

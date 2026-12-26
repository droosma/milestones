import type { CSSProperties, JSX } from 'react';

import type { CardId, PileCard } from '@milestones/engine';

import { useSizes } from '../../ui/useSizes';
import { useCardDrag } from '../table/useCardDrag';
import { PileCardFace, handCardName } from './PileCard';
import styles from './PileTable.module.css';

const PHONE_ROW = 10;
const WIDE_ROW = 24;

export function PileHand(props: {
  cards: PileCard[];
  playable: ReadonlySet<CardId>;
  selectedId: CardId | null;
  onTap: (card: PileCard) => void;
  onDrag: (id: CardId) => void;
}): JSX.Element {
  const { hand: width, wide } = useSizes();
  const drag = useCardDrag(props.onDrag, props.playable.size === 0);
  const { cards } = props;
  const limit = wide ? WIDE_ROW : PHONE_ROW;
  const perRow = cards.length > limit ? Math.ceil(cards.length / 2) : limit;
  const rows = [cards.slice(0, perRow), cards.slice(perRow)].filter((row) => row.length > 0);
  return (
    <div
      className={styles.hand}
      data-zone="hand"
      role="group"
      aria-label={`Your hand, ${cards.length} cards`}
    >
      {rows.map((row, index) => (
        <div
          key={index}
          className={styles.handRow}
          style={{ '--card-width': `${width}px`, '--card-count': row.length } as CSSProperties}
        >
          {row.map((card) => {
            const usable = props.playable.has(card.id);
            const selected = props.selectedId === card.id;
            return (
              <span
                key={card.id}
                className={`${styles.handCard} ${usable ? styles.draggable : ''}`}
                onPointerDown={usable ? (event) => drag(event, card.id) : undefined}
              >
                <button
                  type="button"
                  className={styles.cardButton}
                  aria-label={handCardName(card.face, usable)}
                  aria-pressed={selected}
                  disabled={!usable}
                  onClick={() => {
                    props.onTap(card);
                  }}
                >
                  <PileCardFace
                    motion={`card-${card.id}`}
                    face={card.face}
                    width={width}
                    usable={usable}
                    selected={selected}
                  />
                </button>
              </span>
            );
          })}
        </div>
      ))}
    </div>
  );
}

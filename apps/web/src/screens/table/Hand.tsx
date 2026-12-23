import { type CSSProperties, type JSX } from 'react';

import { type Card as EngineCard, type CardId, type Side, faceOf } from '@milestones/engine';

import { Card, UsablePointer } from '../../cards/Card';
import { useSizes } from '../../ui/useSizes';
import styles from './Hand.module.css';

/** The hand of the player at the bottom of docs/design/Main.dc.html: the
 *  cards overlap, the card drawn this turn is raised, and tapping a card
 *  selects it and lifts it. */
export function Hand(props: {
  cards: EngineCard[];
  side: Side;
  selectedId: CardId | null;
  raisedId: CardId | null;
  onSelect: (id: CardId) => void;
  /** The cards that get the mark of a card you can use now. */
  usable?: ReadonlySet<CardId>;
  /** True when no card can be tapped. */
  disabled?: boolean;
}): JSX.Element {
  const { hand } = useSizes();
  // The style sheet makes the overlap from the card width and the card count.
  const sizes = {
    '--hand-card-width': `${hand}px`,
    '--hand-count': props.cards.length,
  } as CSSProperties;
  return (
    <div className={styles.hand} data-zone="hand" role="group" aria-label="Your hand" style={sizes}>
      {props.cards.map((card) => {
        const selected = card.id === props.selectedId;
        const raised = card.id === props.raisedId || selected;
        const usable = props.usable?.has(card.id) === true;
        return (
          <span key={card.id} className={styles.handCard}>
            <Card
              motion={`card-${card.id}`}
              face={faceOf(card, props.side)}
              side={props.side}
              width={hand}
              raised={raised}
              usable={usable}
              selected={selected}
              disabled={props.disabled}
              onClick={() => {
                props.onSelect(card.id);
              }}
            />
            {usable && <UsablePointer raised={raised} />}
          </span>
        );
      })}
    </div>
  );
}

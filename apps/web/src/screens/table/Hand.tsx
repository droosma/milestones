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
  // On a phone twelve cards, the full hand after a draw, fit the 390 px
  // reference screen with the overlap of the style sheet.
  const { hand } = useSizes();
  // The wide overlap of the style sheet grows with the card.
  const width = { '--hand-card-width': `${hand}px` } as CSSProperties;
  return (
    <div className={styles.hand} role="group" aria-label="Your hand" style={width}>
      {props.cards.map((card) => {
        const selected = card.id === props.selectedId;
        const raised = card.id === props.raisedId || selected;
        const usable = props.usable?.has(card.id) === true;
        return (
          <span key={card.id} className={styles.handCard}>
            <Card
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

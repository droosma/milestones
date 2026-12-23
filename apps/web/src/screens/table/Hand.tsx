import { type JSX } from 'react';

import { type Card as EngineCard, type CardId, type Side, faceOf } from '@milestones/engine';

import { Card } from '../../cards/Card';
import styles from './Hand.module.css';

/** The width of a hand card in px. At this width twelve cards, the full hand
 *  after a draw, fit the 390 px reference screen with the overlap below. */
const CARD_WIDTH = 52;

/** The hand of the player at the bottom of docs/design/Main.dc.html: the
 *  cards overlap, the card drawn this turn is raised, and tapping a card
 *  selects it and lifts it. */
export function Hand(props: {
  cards: EngineCard[];
  side: Side;
  selectedId: CardId | null;
  raisedId: CardId | null;
  onSelect: (id: CardId) => void;
  /** True when no card can be tapped. */
  disabled?: boolean;
}): JSX.Element {
  return (
    <div className={styles.hand} role="group" aria-label="Your hand">
      {props.cards.map((card) => {
        const selected = card.id === props.selectedId;
        return (
          <span key={card.id} className={styles.handCard}>
            <Card
              face={faceOf(card, props.side)}
              side={props.side}
              width={CARD_WIDTH}
              raised={card.id === props.raisedId || selected}
              selected={selected}
              disabled={props.disabled}
              onClick={() => {
                props.onSelect(card.id);
              }}
            />
          </span>
        );
      })}
    </div>
  );
}

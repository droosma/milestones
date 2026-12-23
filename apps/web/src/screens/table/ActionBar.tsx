import { type JSX, useContext } from 'react';

import { type CardId, faceOf, getProfile } from '@milestones/engine';

import { cardLabel } from '../../cards/Card';
import { GameContext, useGameView } from '../../data/game';
import { navigate, useRoute } from '../../router';
import styles from './Hand.module.css';

/** The action bar at the bottom of docs/design/Main.dc.html: "Lay down"
 *  opens the lay-down sheet of the current scene, "Discard <card>" discards
 *  the selected card. Discard needs a selection in the play step; Lay down
 *  needs the play step before the milestone is laid down. The emphasis
 *  follows the mode's design: docs/design/Flip.dc.html makes "Lay down" the
 *  gold primary button of the Flip table, docs/design/Main.dc.html and the
 *  other modes make "Discard" the primary one. */
export function ActionBar(props: {
  selectedId: CardId | null;
  /** Opens the lay-down sheet of a table that is not on the table route. */
  onLayDown?: () => void;
}): JSX.Element {
  const view = useGameView();
  const route = useRoute();
  const client = useContext(GameContext);
  const selected =
    props.selectedId === null
      ? null
      : (view.you.hand.find((card) => card.id === props.selectedId) ?? null);
  const canDiscard = view.step === 'play' && selected !== null;
  const canLayDown = view.step === 'play' && !view.you.laidDown;
  // The label names the card only when a tap would discard it.
  const discardLabel = canDiscard ? `Discard ${cardLabel(faceOf(selected, view.side))}` : 'Discard';
  const flip = getProfile(view.mode).deck === 'flip';

  return (
    <div className={styles.actionBar}>
      <button
        type="button"
        className={`${styles.actionButton} ${flip ? styles.primaryAction : styles.secondaryAction}`}
        disabled={!canLayDown}
        onClick={() => {
          if (props.onLayDown !== undefined) {
            props.onLayDown();
            return;
          }
          navigate({
            screen: 'table',
            scene: route.screen === 'table' ? route.scene : '',
            sheet: 'laydown',
          });
        }}
      >
        Lay down
      </button>
      <button
        type="button"
        className={`${styles.actionButton} ${flip ? styles.secondaryAction : styles.primaryAction}`}
        disabled={!canDiscard}
        onClick={() => {
          if (selected !== null) {
            client?.discard(selected.id);
          }
        }}
      >
        {discardLabel}
      </button>
    </div>
  );
}

import { type JSX, useContext } from 'react';

import { type CardId, faceOf } from '@milestones/engine';

import { cardLabel } from '../../cards/Card';
import { GameContext, useGameView } from '../../data/game';
import { navigate, useRoute } from '../../router';
import styles from './Hand.module.css';
import sheetStyles from './LayDownSheet.module.css';

/** The action bar at the bottom of docs/design/Main.dc.html: "Lay down", or
 *  "Change" after the lay down of this turn, opens the lay-down sheet of the
 *  current scene, "Discard <card>" discards
 *  the selected card. Discard needs a selection in the play step; Lay down
 *  needs the play step before the milestone is laid down. In every mode "Lay
 *  down" is the gold button while the hand can complete the milestone, and
 *  "Discard" is otherwise. */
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
  // A lay down of this turn can still be changed, with the same sheet.
  const change = view.you.takeBack !== undefined;
  const canLayDown = view.step === 'play' && (!view.you.laidDown || change);
  // The label names the card only when a tap would discard it.
  const discardLabel = canDiscard ? `Discard ${cardLabel(faceOf(selected, view.side))}` : 'Discard';
  const ready = canLayDown && !change && view.you.progress.away === 0;

  return (
    <div className={styles.actionBar}>
      <button
        type="button"
        className={`${styles.actionButton} ${ready ? `${styles.primaryAction} ${sheetStyles.layDownReady}` : styles.secondaryAction}`}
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
        {change && view.step === 'play' ? 'Change' : 'Lay down'}
      </button>
      <button
        type="button"
        className={`${styles.actionButton} ${ready ? styles.secondaryAction : styles.primaryAction}`}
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

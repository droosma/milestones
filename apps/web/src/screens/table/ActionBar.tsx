import type { JSX } from 'react';

import { type CardId, faceOf } from '@milestones/engine';

import { cardLabel } from '../../cards/Card';
import { useGameView } from '../../data/game';
import { useOffline } from '../../data/offline';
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
  onDiscard: (cardId: CardId) => void;
}): JSX.Element {
  const view = useGameView();
  const route = useRoute();
  const selected =
    props.selectedId === null
      ? null
      : (view.you.hand.find((card) => card.id === props.selectedId) ?? null);
  const offline = useOffline();
  const canDiscard = view.step === 'play' && selected !== null && !offline;
  // A lay down of this turn can still be changed, with the same sheet.
  const change = view.you.takeBack !== undefined;
  const canLayDown = view.step === 'play' && (!view.you.laidDown || change) && !offline;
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
            props.onDiscard(selected.id);
          }
        }}
      >
        {discardLabel}
      </button>
    </div>
  );
}

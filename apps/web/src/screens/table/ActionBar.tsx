import { type JSX, useContext } from 'react';

import { type CardId, faceOf } from '@milestones/engine';

import { cardLabel } from '../../cards/Card';
import { GameContext, useGameView } from '../../data/game';
import { navigate, useRoute } from '../../router';
import styles from './Hand.module.css';

/** The action bar at the bottom of docs/design/Main.dc.html: "Lay down"
 *  opens the lay-down sheet of the current scene, "Discard <card>" discards
 *  the selected card. Discard needs a selection in the play step; Lay down
 *  needs the play step before the milestone is laid down. */
export function ActionBar(props: { selectedId: CardId | null }): JSX.Element {
  const view = useGameView();
  const route = useRoute();
  const client = useContext(GameContext);
  const selected =
    props.selectedId === null
      ? null
      : (view.you.hand.find((card) => card.id === props.selectedId) ?? null);
  const canDiscard = view.step === 'play' && selected !== null;
  const canLayDown = view.step === 'play' && !view.you.laidDown;
  const discardLabel =
    selected === null ? 'Discard' : `Discard ${cardLabel(faceOf(selected, view.side))}`;

  return (
    <div className={styles.actionBar}>
      <button
        type="button"
        className={`${styles.actionButton} ${styles.layDownButton}`}
        disabled={!canLayDown}
        onClick={() => {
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
        className={`${styles.actionButton} ${styles.discardButton}`}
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

import { type JSX, useMemo, useState } from 'react';

import { type CardId, getProfile } from '@milestones/engine';

import { GameContext, createFakeGameClient, useGameView } from '../../data/game';
import { Board, LaidCards } from './Board';
import { ActionBar } from './ActionBar';
import handStyles from './Hand.module.css';
import { Hand } from './Hand';
import { LayDownSheet } from './LayDownSheet';
import { MilestonePanel } from './MilestonePanel';
import styles from './Table.module.css';

/** The hand slot of the table: the milestone panel, the meld area, the hand
 *  and the action bar, as the bottom of docs/design/Main.dc.html draws them,
 *  with the Flip panel of docs/design/Flip.dc.html on the Flip table. The
 *  selection lives here, so the hand and the action bar share it. The `key`
 *  of the scene resets it when the scene changes. */
function HandArea(): JSX.Element {
  const view = useGameView();
  const [selectedId, setSelectedId] = useState<CardId | null>(null);
  // The Flip table follows docs/design/Flip.dc.html: its milestone panel
  // carries no group chips and no trail, unlike the other modes.
  const flip = getProfile(view.mode).deck === 'flip';
  // A selection that left the hand, by a discard or a lay down, is gone.
  const selected =
    selectedId !== null && view.you.hand.some((card) => card.id === selectedId) ? selectedId : null;

  return (
    <div className={handStyles.handArea}>
      <MilestonePanel
        progress={view.you.progress}
        laidDown={view.you.laidDown}
        note={
          view.side === 'wild'
            ? 'Wild side: pick the color when you lay the cards down.'
            : undefined
        }
        showProgress={!flip}
      />
      {view.you.laidDown ? (
        <div className={handStyles.meldAreaFilled}>
          <LaidCards melds={view.you.melds} side={view.side} label="Your laid-down melds" />
        </div>
      ) : (
        <div className={handStyles.meldArea}>Lay down your milestone to play cards here</div>
      )}
      <Hand
        cards={view.you.hand}
        side={view.side}
        selectedId={selected}
        raisedId={view.drawnCardId}
        onSelect={setSelectedId}
      />
      <ActionBar selectedId={selected} />
    </div>
  );
}

/** The table screen: a `GameContext` provider over the scripted scene of the
 *  route, the board and the hand slot at the bottom. The `sheet` prop names
 *  the sheet over the dimmed table; 'laydown' opens the lay-down sheet of
 *  LayDownSheet.tsx. */
export function TableScreen(props: { scene: string; sheet: 'laydown' | null }): JSX.Element {
  // One fake client per scene, rebuilt only when the scene changes.
  const client = useMemo(() => createFakeGameClient(props.scene), [props.scene]);
  return (
    <GameContext.Provider value={client}>
      <div className={styles.screen}>
        <Board />
        <div className={styles.handSlot}>
          <HandArea key={props.scene} />
        </div>
        {props.sheet === 'laydown' ? <LayDownSheet /> : null}
      </div>
    </GameContext.Provider>
  );
}

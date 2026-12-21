import { type JSX, useMemo } from 'react';

import { GameContext, createFakeGameClient } from '../../data/game';
import { Board } from './Board';
import styles from './Table.module.css';

/** The table screen: a `GameContext` provider over the scripted scene of the
 *  route, the board and the hand slot at the bottom. The `sheet` prop names
 *  the lay-down sheet; the sheet itself is a later task, so it stays null
 *  here and changes nothing on screen yet. */
export function TableScreen(props: { scene: string; sheet: 'laydown' | null }): JSX.Element {
  // One fake client per scene, rebuilt only when the scene changes.
  const client = useMemo(() => createFakeGameClient(props.scene), [props.scene]);
  return (
    <GameContext.Provider value={client}>
      <div className={styles.screen}>
        <Board />
        {/* The hand slot: the next task fills it with the player's hand. */}
        <div className={styles.handSlot} />
      </div>
    </GameContext.Provider>
  );
}

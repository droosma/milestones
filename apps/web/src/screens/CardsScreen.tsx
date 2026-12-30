import { GAMES } from '@milestones/engine';
import type { JSX } from 'react';

import styles from './CardsScreen.module.css';
import { GAME_SCREENS } from './games';

/** The gallery of docs/design/Cards.dc.html by game: every distinct face of the
 *  decks of its versions, built from the engine decks themselves. */
export function CardsScreen(): JSX.Element {
  return (
    <div className={styles.screen}>
      <header>
        <h1 className={styles.title}>Card faces</h1>
        <p className={styles.intro}>
          Every distinct face of the decks, by game, one card each. Each color has its own shape, so
          a card never relies on color alone. The gold badge marks a flip card.
        </p>
      </header>

      {GAMES.filter((game) => !game.unreleased).map(({ id }) => {
        const { Cards } = GAME_SCREENS[id];
        return <Cards key={id} />;
      })}
    </div>
  );
}

import { useId } from 'react';
import type { JSX, ReactNode } from 'react';

import type { GameChoice } from '../data/gameChoice';
import styles from './GamePicker.module.css';

export type PickerGame<V extends string> = {
  id: string;
  name: string;
  /** The well-known game it is like, as a reference. */
  like: string;
  line: string;
  icon: string;
  rules?: string;
  versions: readonly {
    id: V;
    name: string;
    length: string;
    description?: string;
    rules?: string;
  }[];
};

export function GamePicker<V extends string>({
  games,
  choice,
  children,
}: {
  games: readonly PickerGame<V>[];
  choice: GameChoice<V>;
  children?: ReactNode;
}): JSX.Element {
  const id = useId();
  return (
    <section className={styles.picker} aria-labelledby={`${id}-title`}>
      <h2 id={`${id}-title`} className={styles.title}>
        Choose a game
      </h2>
      {games.map((game) => {
        const open = game.id === choice.game;
        const only = game.versions.length === 1 ? game.versions[0] : undefined;
        const chosen = game.versions.find((version) => version.id === choice.version);
        const rules = chosen?.rules ?? game.rules;
        return (
          <div key={game.id} className={open ? styles.cardOpen : styles.card}>
            <button
              type="button"
              className={styles.head}
              aria-expanded={open}
              aria-pressed={open}
              onClick={() => {
                choice.openGame(game.id);
              }}
            >
              <span className={styles.icon}>
                <svg
                  width="22"
                  height="22"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                >
                  <path d={game.icon} />
                </svg>
              </span>
              <span className={styles.text}>
                <span className={styles.heading}>
                  <span className={styles.name}>{game.name}</span>
                  <span className={styles.spokenComma}>,</span>{' '}
                  <span className={styles.like}>{game.like}</span>
                </span>{' '}
                <span className={styles.line}>{game.line}</span>
              </span>{' '}
              <span className={styles.aside}>
                {only === undefined ? `${game.versions.length} versions` : only.length}
              </span>
            </button>
            {open && (
              <div className={styles.body}>
                {only === undefined && (
                  <>
                    <div
                      className={styles.versions}
                      role="radiogroup"
                      aria-label={`Version of ${game.name}`}
                    >
                      {game.versions.map((version) => (
                        <label key={version.id} className={styles.version}>
                          <input
                            type="radio"
                            className={styles.radio}
                            name={`${id}-version`}
                            checked={version.id === choice.version}
                            aria-describedby={
                              version.id === choice.version ? `${id}-description` : undefined
                            }
                            onChange={() => {
                              choice.chooseVersion(version.id);
                            }}
                          />
                          <span className={styles.versionName}>{version.name}</span>{' '}
                          <span className={styles.versionLength}>{version.length}</span>
                        </label>
                      ))}
                    </div>
                    <p id={`${id}-description`} className={styles.description}>
                      {chosen?.description}
                    </p>
                  </>
                )}
                {children}
                {rules !== undefined && (
                  <a className={styles.rules} href={rules} aria-label={`How to play ${game.name}`}>
                    How to play
                  </a>
                )}
              </div>
            )}
          </div>
        );
      })}
    </section>
  );
}

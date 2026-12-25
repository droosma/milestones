import { type JSX, type KeyboardEvent, useContext, useEffect, useRef, useState } from 'react';

import { GameContext, firstName } from '../../data/game';
import { ReactionContext, setReactionsHidden, useReactionsHidden } from '../../data/reactions';
import { BlockContext } from '../../data/search';
import { navigate } from '../../router';
import { SoundSwitch } from '../../sound/SoundSwitch';
import dialog from '../../ui/Dialog.module.css';
import { BlockButton, BlockSheet, useBlocked } from '../Block';
import { AddFriend } from '../AddFriend';
import { AnytimeTag } from '../GameName';
import { PointsHelp } from './points';
import styles from './TableMenu.module.css';

const TITLE_ID = 'resign-sheet-title';

/** The confirm sheet over the dimmed table. Focus starts on "Keep playing",
 *  the harmless choice, and stays inside the sheet; Escape keeps playing. */
function ResignSheet(props: { onResign: () => void; onKeep: () => void }): JSX.Element {
  const resignRef = useRef<HTMLButtonElement>(null);
  const keepRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    keepRef.current?.focus();
  }, []);

  function onKeyDown(event: KeyboardEvent<HTMLElement>): void {
    if (event.key === 'Escape') {
      props.onKeep();
    } else if (event.key === 'Tab') {
      // Two controls: Tab and Shift+Tab both move to the other one.
      event.preventDefault();
      const other = document.activeElement === keepRef.current ? resignRef : keepRef;
      other.current?.focus();
    }
  }

  return (
    <div className={`${styles.overlay} ${dialog.overlay}`}>
      <section
        role="dialog"
        aria-modal="true"
        aria-labelledby={TITLE_ID}
        className={`${styles.sheet} ${dialog.sheet}`}
        onKeyDown={onKeyDown}
      >
        <h2 id={TITLE_ID} className={styles.title}>
          Resign this game?
        </h2>
        <div className={dialog.footer}>
          <button ref={resignRef} type="button" className={styles.resign} onClick={props.onResign}>
            Resign
          </button>
          <button ref={keepRef} type="button" className={styles.keep} onClick={props.onKeep}>
            Keep playing
          </button>
        </div>
      </section>
    </div>
  );
}

/** The menu of the table header: "Resign" asks for a confirmation before it
 *  resigns the game. A game against the bot and a relaxed one can be left at
 *  any time, so there the menu says so and leads Home. */
export function TableMenu(props: {
  leavable?: boolean | undefined;
  severalDays?: boolean | undefined;
}): JSX.Element {
  const client = useContext(GameContext);
  const reactions = useContext(ReactionContext) !== null;
  const reactionsHidden = useReactionsHidden();
  const [open, setOpen] = useState<'menu' | 'confirm' | 'block' | null>(null);
  const blockGameId = useContext(BlockContext);
  const [blocked, markBlocked] = useBlocked(blockGameId);
  const table = client?.view();
  const group = (table?.opponents.length ?? 1) > 1;
  const out = table?.you.out === true;
  const name = firstName(table?.opponents[0]?.name ?? '');
  // A race has no points.
  const pointsMode = client === null || client.view().race ? null : client.view().mode;
  const buttonRef = useRef<HTMLButtonElement>(null);

  const close = (): void => {
    setOpen(null);
    buttonRef.current?.focus();
  };

  return (
    <div
      className={styles.menu}
      onKeyDown={(event) => {
        if (event.key === 'Escape' && open === 'menu') {
          close();
        }
      }}
    >
      <button
        ref={buttonRef}
        type="button"
        className={styles.menuButton}
        aria-label="Game menu"
        aria-expanded={open === 'menu'}
        onClick={() => {
          setOpen(open === 'menu' ? null : 'menu');
        }}
      >
        <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
          <circle cx="5" cy="12" r="2" />
          <circle cx="12" cy="12" r="2" />
          <circle cx="19" cy="12" r="2" />
        </svg>
      </button>
      {open === 'menu' && (
        <div className={styles.popover}>
          {props.leavable && (
            <>
              {props.severalDays && (
                <p className={styles.note}>
                  <AnytimeTag />
                </p>
              )}
              <p className={styles.note}>You can leave, your game waits here.</p>
              <button
                type="button"
                className={styles.menuItem}
                onClick={() => {
                  navigate({ screen: 'home' });
                }}
              >
                Home
              </button>
            </>
          )}
          {pointsMode !== null && <PointsHelp mode={pointsMode} className={styles.points} />}
          <SoundSwitch className={`${styles.menuItem} ${styles.switch}`} track={styles.track!} />
          {reactions && (
            <button
              type="button"
              className={styles.menuItem}
              onClick={() => {
                setReactionsHidden(!reactionsHidden);
                close();
              }}
            >
              {reactionsHidden ? 'Show reactions' : 'Hide reactions'}
            </button>
          )}
          {group &&
            blockGameId !== null &&
            table!.opponents
              .filter((opponent) => !opponent.bot)
              .map((opponent, index) => (
                <div key={opponent.serverSeat ?? index} className={styles.player}>
                  <AddFriend
                    gameId={blockGameId}
                    seat={opponent.serverSeat}
                    status="none"
                    opponent={firstName(opponent.name)}
                  />
                  <BlockButton
                    gameId={blockGameId}
                    seat={opponent.serverSeat}
                    name={firstName(opponent.name)}
                  />
                </div>
              ))}
          {!group &&
            blockGameId !== null &&
            (blocked ? (
              <p className={styles.note}>{name} is blocked</p>
            ) : (
              <button
                type="button"
                className={styles.menuItem}
                onClick={() => {
                  setOpen('block');
                }}
              >
                Block {name}
              </button>
            ))}
          {!out && (
            <button
              type="button"
              className={styles.menuItem}
              onClick={() => {
                setOpen('confirm');
              }}
            >
              Resign
            </button>
          )}
        </div>
      )}
      {open === 'block' && blockGameId !== null && (
        <BlockSheet
          gameId={blockGameId}
          name={name}
          onBlocked={() => {
            markBlocked();
            close();
          }}
          onClose={close}
        />
      )}
      {open === 'confirm' && (
        <ResignSheet
          onResign={() => {
            client?.resign();
            close();
          }}
          onKeep={close}
        />
      )}
    </div>
  );
}

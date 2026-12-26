import {
  type JSX,
  type KeyboardEvent,
  type ReactNode,
  useContext,
  useEffect,
  useRef,
  useState,
} from 'react';

import { firstName } from '../../data/game';
import { useOffline } from '../../data/offline';
import { ReactionContext, setReactionsHidden, useReactionsHidden } from '../../data/reactions';
import { BlockContext } from '../../data/search';
import { TableContext } from '../../data/tableContext';
import { navigate } from '../../router';
import { SoundSwitch } from '../../sound/SoundSwitch';
import dialog from '../../ui/Dialog.module.css';
import { BlockButton, BlockSheet, useBlocked } from '../Block';
import { AddFriend } from '../AddFriend';
import { AnytimeTag } from '../GameName';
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

/** The menu of the table header: "Home" leaves the game, which can be opened
 *  again, and "Resign" asks for a confirmation before it resigns. `waits` marks
 *  a game whose clock does not run on: against the bot, over several days, or
 *  one you are out of. */
export function TableMenu(props: {
  waits?: boolean | undefined;
  severalDays?: boolean | undefined;
  /** What the table's mode adds: how its game counts, or its rules. */
  help?: ReactNode | ((classes: { note: string; item: string }) => ReactNode);
}): JSX.Element {
  const client = useContext(TableContext);
  const offline = useOffline();
  const reactions = useContext(ReactionContext) !== null;
  const reactionsHidden = useReactionsHidden();
  const [open, setOpen] = useState<'menu' | 'confirm' | 'block' | null>(null);
  const blockGameId = useContext(BlockContext);
  const [blocked, markBlocked] = useBlocked(blockGameId);
  const table = client?.view();
  const group = (table?.opponents.length ?? 1) > 1;
  const out = table?.you.out === true;
  const name = firstName(table?.opponents[0]?.name ?? '');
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
          {props.severalDays && (
            <p className={styles.note}>
              <AnytimeTag />
            </p>
          )}
          <p className={styles.note}>
            {props.waits
              ? 'You can leave, your game waits here.'
              : 'You can come back. The clock of your turn goes on.'}
          </p>
          <button
            type="button"
            className={styles.menuItem}
            onClick={() => {
              navigate({ screen: 'home' });
            }}
          >
            Home
          </button>
          {typeof props.help === 'function'
            ? props.help({ note: styles.note!, item: styles.menuItem! })
            : props.help}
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
                disabled={offline}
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
              disabled={table?.connection.stopped}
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

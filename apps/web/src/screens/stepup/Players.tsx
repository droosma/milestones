import { type JSX, useId, useState } from 'react';

import { initials } from '../../data/game';
import { type StepupPlayerView, type StepupTableView, stepupCardName } from '../../data/stepupGame';
import { Avatar } from '../../ui/Avatar';
import dialog from '../../ui/Dialog.module.css';
import { useSheetFocus } from '../../ui/useSheetFocus';
import { MiniCard, PileTop } from './StepupCard';
import styles from './StepupTable.module.css';

const COLUMNS: Record<number, number> = { 1: 1, 2: 2, 3: 3, 4: 2, 5: 3 };

const topName = (player: StepupPlayerView): string =>
  player.pileTop === null ? 'empty' : `${stepupCardName(player.pileTop)} on top`;

export function Players({ view }: { view: StepupTableView }): JSX.Element {
  const [open, setOpen] = useState<number | null>(null);
  const count = view.opponents.length;
  return (
    <>
      <ul
        className={styles.players}
        aria-label="Other players"
        style={{ gridTemplateColumns: `repeat(${COLUMNS[count] ?? 3}, minmax(0, 1fr))` }}
      >
        {view.opponents.map((player, index) => {
          const seat = index + 1;
          const playing = view.turn === seat && view.winner === null;
          const label = [
            player.name,
            player.out ? 'out' : `${player.pileCount} left, ${topName(player)}`,
            playing && 'playing now',
          ]
            .filter(Boolean)
            .join(', ');
          return (
            <li key={seat} data-seat-place={seat}>
              <button
                type="button"
                className={styles.player}
                aria-label={`${label}. Show the discard piles`}
                data-active={playing || undefined}
                data-out={player.out}
                onClick={() => {
                  setOpen(seat);
                }}
              >
                <span className={styles.who}>
                  <Avatar
                    initials={initials(player.name)}
                    color={player.avatarColor}
                    size={24}
                    ariaHidden
                  />
                  <span className={styles.playerName} data-reaction-anchor={seat}>
                    {player.name}
                  </span>
                </span>
                <span className={styles.theirTop} data-spot={`seat-own-${seat}`} aria-hidden="true">
                  {player.pileTop === null ? (
                    <PileTop card={null} width={24} />
                  ) : (
                    <MiniCard card={player.pileTop} />
                  )}
                </span>
                <span className={styles.theirs}>
                  <span className={styles.left}>
                    {player.out ? 'out' : `${player.pileCount} left`}
                  </span>
                  <span className={styles.tops} aria-hidden="true">
                    {player.discards.map((cards, pile) => (
                      <span key={pile} className={styles.spot} data-spot={`theirs-${seat}-${pile}`}>
                        <MiniCard card={cards.at(-1) ?? null} />
                      </span>
                    ))}
                  </span>
                </span>
              </button>
            </li>
          );
        })}
      </ul>
      {open !== null && view.opponents[open - 1] !== undefined && (
        <DiscardsSheet
          player={view.opponents[open - 1]!}
          close={() => {
            setOpen(null);
          }}
        />
      )}
    </>
  );
}

function DiscardsSheet(props: { player: StepupPlayerView; close: () => void }): JSX.Element {
  const { ref, onKeyDown } = useSheetFocus(props.close);
  const titleId = useId();
  return (
    <div className={`${styles.overlay} ${dialog.overlay}`} onClick={props.close}>
      <section
        ref={ref}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        className={`${styles.sheet} ${dialog.sheet}`}
        onKeyDown={onKeyDown}
        onClick={(event) => {
          event.stopPropagation();
        }}
      >
        <h2 id={titleId} className={styles.sheetTitle}>
          {props.player.name}: discard piles
        </h2>
        <ol className={styles.opened}>
          {props.player.discards.map((cards, pile) => (
            <li
              key={pile}
              aria-label={`Pile ${pile + 1}: ${
                cards.length === 0
                  ? 'empty'
                  : [...cards].reverse().map(stepupCardName).join(', then ')
              }`}
            >
              {cards.length === 0 ? (
                <MiniCard card={null} />
              ) : (
                cards.map((card) => <MiniCard key={card.id} card={card} />)
              )}
            </li>
          ))}
        </ol>
        <div className={dialog.footer}>
          <button type="button" className={styles.button} onClick={props.close}>
            Close
          </button>
        </div>
      </section>
    </div>
  );
}

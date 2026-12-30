import { type JSX, useId } from 'react';

import { DOZEN_TARGET_POINTS } from '@milestones/engine';

import {
  type DozenClient,
  type DozenHandSummary,
  type DozenTableView,
  slotPlace,
} from '../../data/dozenGame';
import { initials, seatName } from '../../data/game';
import { YOUR_COLOR } from '../../data/gameConnection';
import { CountUp } from '../../motion/CountUp';
import dialog from '../../ui/Dialog.module.css';
import { useSheetFocus } from '../../ui/useSheetFocus';
import styles from '../table/HandEndSheet.module.css';
import { ReactionButton } from '../table/ReactionButton';
import { DozenCardFace, slotWord } from './DozenCard';
import tableStyles from './DozenTable.module.css';

export function DozenHandSheet(props: {
  client: DozenClient;
  view: DozenTableView;
  summary: DozenHandSummary;
}): JSX.Element {
  const { client, view, summary } = props;
  const titleId = useId();
  const sheet = useSheetFocus(client.closeHandSummary);
  const nameOf = (seat: number): string => seatName(view, seat);
  const { starter, closer } = summary;
  const title =
    view.winner === null
      ? `${nameOf(closer)} closed the hand`
      : view.winner === 0
        ? 'You win!'
        : `${nameOf(view.winner)} wins`;

  return (
    <div
      className={`${styles.overlay} ${dialog.overlay}`}
      onClick={(event) => {
        if (event.target === event.currentTarget) client.closeHandSummary();
      }}
    >
      <section
        ref={sheet.ref}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        className={`${styles.sheet} ${dialog.sheet} ${tableStyles.handSheet}`}
        onKeyDown={sheet.onKeyDown}
      >
        <header className={styles.header}>
          <div>
            <p className={styles.caption}>Hand {summary.handNumber} ended</p>
            <h1 className={styles.title} id={titleId}>
              {title}
            </h1>
          </div>
          <ReactionButton you={{ initials: initials(view.you.name), color: YOUR_COLOR }} />
        </header>
        <p className={styles.line}>
          {view.race
            ? 'The lowest sum wins.'
            : `Fewer points is better. The game ends at ${DOZEN_TARGET_POINTS}.`}
        </p>
        <ul className={`${styles.players} ${tableStyles.endPlayers}`}>
          {summary.rows.map((row, seat) => {
            const name = nameOf(seat);
            const sum = row.grid.reduce((total, card) => total + (card?.value ?? 0), 0);
            const doubled = summary.doubled && seat === closer;
            return (
              <li key={seat} className={`${styles.player} ${tableStyles.endPlayer}`}>
                <div className={tableStyles.endInfo}>
                  <span className={styles.name}>
                    {name}
                    {seat === closer && ' · closed the hand'}
                    {row.out && ' · Out'}
                  </span>
                  {!row.out && (
                    <span>
                      Sum {sum}
                      {doubled && (
                        <strong className={tableStyles.doubled}> · Doubled: {row.points}</strong>
                      )}
                    </span>
                  )}
                  {!view.race && (
                    <>
                      <span>
                        {row.points > 0 && '+'}
                        <CountUp to={row.points} /> points ·{' '}
                        <CountUp to={row.total} from={row.total - row.points} /> of{' '}
                        {DOZEN_TARGET_POINTS}
                      </span>
                      <progress
                        className={tableStyles.bar}
                        aria-label={`${name}: ${row.total} of ${DOZEN_TARGET_POINTS} points, fewer is better`}
                        max={DOZEN_TARGET_POINTS}
                        value={Math.max(0, row.total)}
                      />
                    </>
                  )}
                </div>
                {!row.out && (
                  <div className={tableStyles.endGrid}>
                    {row.grid.map((card, place) => (
                      <span
                        key={place}
                        className={tableStyles.cell}
                        role="img"
                        aria-label={`${name}, ${slotPlace(place)}: ${slotWord(card)}`}
                        data-reveal={card && row.turned[place] ? seat : undefined}
                      >
                        <DozenCardFace slot={card} small />
                      </span>
                    ))}
                  </div>
                )}
              </li>
            );
          })}
        </ul>
        {starter !== null && (
          <p className={styles.line}>
            {starter === 0 ? 'You start' : `${nameOf(starter)} starts`} the next hand.
          </p>
        )}
        <p className={styles.turn} role="status">
          {view.step === 'play' && view.winner === null ? 'It is your turn.' : ''}
        </p>
        <div className={dialog.footer}>
          <button type="button" className={styles.nextButton} onClick={client.closeHandSummary}>
            {starter === null ? 'See result' : 'Next hand'}
          </button>
        </div>
      </section>
    </div>
  );
}

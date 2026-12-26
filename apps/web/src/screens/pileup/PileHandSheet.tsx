import { type JSX, useId } from 'react';

import { PILE_TARGET_POINTS, type PileHeld } from '@milestones/engine';

import { initials, seatName } from '../../data/game';
import { YOUR_COLOR } from '../../data/gameConnection';
import type { PileClient, PileHandSummary, PileTableView } from '../../data/pileGame';
import { CountUp } from '../../motion/CountUp';
import dialog from '../../ui/Dialog.module.css';
import { useSheetFocus } from '../../ui/useSheetFocus';
import styles from '../table/HandEndSheet.module.css';
import { ReactionButton } from '../table/ReactionButton';
import pileStyles from './PileTable.module.css';

/** "Holds 2 × 20 + 1 × 50 + numbers 12 = 102". */
function heldLine({ numbers, twenties, fifties }: PileHeld): string {
  const parts = [
    twenties > 0 && `${twenties} × 20`,
    fifties > 0 && `${fifties} × 50`,
    numbers > 0 && `numbers ${numbers}`,
  ].filter(Boolean);
  return parts.length === 0
    ? 'No points in hand'
    : `Holds ${parts.join(' + ')} = ${twenties * 20 + fifties * 50 + numbers}`;
}

export function PileHandSheet(props: {
  client: PileClient;
  view: PileTableView;
  summary: PileHandSummary;
}): JSX.Element {
  const { client, view, summary } = props;
  const titleId = useId();
  const sheet = useSheetFocus(client.closeHandSummary);
  const nameOf = (seat: number): string => seatName(view, seat as 0);
  const { wentOut, starter } = summary;
  const scores = [view.you, ...view.opponents];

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
        className={`${styles.sheet} ${dialog.sheet} ${pileStyles.handSheet}`}
        onKeyDown={sheet.onKeyDown}
      >
        <header className={styles.header}>
          <div>
            <p className={styles.caption}>Hand {summary.handNumber} ended</p>
            <h1 className={styles.title} id={titleId}>
              {wentOut === null
                ? 'Nobody won the hand'
                : `${wentOut === 0 ? 'You' : nameOf(wentOut)} won the hand`}
            </h1>
          </div>
          <ReactionButton you={{ initials: initials(view.you.name), color: YOUR_COLOR }} />
        </header>
        <ul className={`${styles.players} ${pileStyles.scores}`}>
          {scores.map((player, seat) => {
            const gained = seat === wentOut ? summary.scored : 0;
            const held = summary.held?.[seat];
            const name = nameOf(seat);
            return (
              <li
                key={seat}
                className={styles.player}
                data-anchor={seat === wentOut ? 'winner' : undefined}
              >
                <span className={styles.name}>
                  {name}
                  {player.out && ' · Out'}
                </span>
                {!view.race && (
                  <>
                    <span>
                      +<CountUp to={gained} /> points ·{' '}
                      <CountUp to={player.points} from={player.points - gained} /> of{' '}
                      {PILE_TARGET_POINTS}
                    </span>
                    <progress
                      className={pileStyles.bar}
                      aria-label={`${name}: ${player.points} of ${PILE_TARGET_POINTS} points`}
                      max={PILE_TARGET_POINTS}
                      value={player.points}
                    />
                    {held !== undefined && seat !== wentOut && !player.out && (
                      <span className={styles.parts}>{heldLine(held)}</span>
                    )}
                  </>
                )}
              </li>
            );
          })}
        </ul>
        <p className={styles.line}>
          {starter === 0 ? 'You start' : `${nameOf(starter)} starts`} the next hand.
        </p>
        <p className={styles.turn} role="status">
          {view.step === 'done' ? '' : 'It is your turn.'}
        </p>
        <div className={dialog.footer}>
          <button type="button" className={styles.nextButton} onClick={client.closeHandSummary}>
            Next hand
          </button>
        </div>
      </section>
    </div>
  );
}

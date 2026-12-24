import { useContext, useId } from 'react';
import type { JSX } from 'react';

import {
  onlyOpponent,
  GameContext,
  type HandSummary,
  firstName,
  useGameView,
} from '../../data/game';
import { CountUp } from '../../motion/CountUp';
import { useSheetFocus } from '../../ui/useSheetFocus';
import dialog from '../../ui/Dialog.module.css';
import styles from './HandEndSheet.module.css';
import { PointsHelp, pointsLine } from './points';
import { ReactionButton } from './ReactionButton';

/** The title and the line that explains it. */
function howItEnded(summary: HandSummary, opponent: string): [string, string] {
  if (summary.bothLaidDown) {
    return ['Both laid down', 'You have both laid down, so the hand is over.'];
  }
  if (summary.wentOut === null) {
    return ['The draw pile ran out', 'No cards were left to draw, so the hand is over.'];
  }
  const [who, whose] = summary.wentOut === 'you' ? ['You', 'your'] : [opponent, 'their'];
  return [
    `${who} went out`,
    summary.byDiscard
      ? `${who} discarded ${whose} last card, so the hand is over.`
      : `${who} played ${whose} last card, so the hand is over. No discard is needed.`,
  ];
}

/** The sheet over the table after a hand: how it ended, what it brought each
 *  player and who starts the next one. The next hand is already dealt, so the
 *  other player may play on behind it; only the player closes it. */
export function HandEndSheet(props: { summary: HandSummary }): JSX.Element {
  const { summary } = props;
  const view = useGameView();
  const client = useContext(GameContext);
  const titleId = useId();
  const close = (): void => {
    client?.closeHandSummary();
  };
  const sheet = useSheetFocus(close);
  const opponent = firstName(onlyOpponent(view.opponents).name);
  const [title, explanation] = howItEnded(summary, opponent);

  return (
    <div
      className={`${styles.overlay} ${dialog.overlay}`}
      onClick={(event) => {
        if (event.target === event.currentTarget) {
          close();
        }
      }}
    >
      <section
        ref={sheet.ref}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        className={`${styles.sheet} ${dialog.sheet}`}
        onKeyDown={sheet.onKeyDown}
      >
        <header className={styles.header}>
          <div>
            <p className={styles.caption}>Hand {summary.handNumber} ended</p>
            <h1 className={styles.title} id={titleId}>
              {title}
            </h1>
          </div>
          <ReactionButton align="right" />
        </header>
        <p className={styles.line}>{explanation}</p>
        <ul className={styles.players}>
          {(['you', 'opponent'] as const).map((player) => {
            const score = player === 'you' ? summary.you : onlyOpponent(summary.opponents);
            // Sudden death sends a player who laid down back to the last milestone.
            const next = score.advanced && !summary.suddenDeath ? 'next' : 'again';
            return (
              <li key={player} className={styles.player} data-anchor={`milestone-${player}`}>
                <span className={styles.name}>{player === 'you' ? 'You' : opponent}</span>
                {!view.race && (
                  <span>
                    +<CountUp to={score.points} /> points ·{' '}
                    <CountUp to={score.total} from={score.total - score.points} /> total
                  </span>
                )}
                {!view.race && score.parts !== undefined && (
                  <span className={styles.parts}>
                    {pointsLine(score.parts, score.points, view.mode)}
                  </span>
                )}
                <span className={styles.milestone}>
                  Milestone {score.milestone} {next}
                </span>
              </li>
            );
          })}
        </ul>
        {!view.race && summary.you.parts !== undefined && (
          <PointsHelp mode={view.mode} className={styles.help} />
        )}
        {summary.suddenDeath && (
          <p className={styles.line}>Sudden death: both play the last milestone.</p>
        )}
        <p className={styles.line}>
          {summary.starter === 'you' ? 'You start' : `${opponent} starts`} the next hand.
        </p>
        {/* Stays mounted, so a screen reader announces that the turn came. */}
        <p className={styles.turn} role="status">
          {view.step === 'done' ? '' : 'It is your turn.'}
        </p>
        <div className={dialog.footer}>
          <button type="button" className={styles.nextButton} onClick={close}>
            Next hand
          </button>
        </div>
      </section>
    </div>
  );
}

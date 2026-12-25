import { useContext, useId } from 'react';
import type { JSX } from 'react';

import { getProfile, type PlayerIndex, rankPlaces } from '@milestones/engine';

import {
  GameContext,
  type HandScore,
  type HandSummary,
  seatName,
  useGameView,
} from '../../data/game';
import { CountUp } from '../../motion/CountUp';
import { useSheetFocus } from '../../ui/useSheetFocus';
import dialog from '../../ui/Dialog.module.css';
import styles from './HandEndSheet.module.css';
import { PointsHelp, pointsLine } from './points';
import { ReactionButton } from './ReactionButton';

/** The title and the line that explains it. */
function howItEnded(summary: HandSummary, nameOf: (seat: PlayerIndex) => string): [string, string] {
  if (summary.bothLaidDown) {
    return summary.opponents.length > 1
      ? ['Everybody laid down', 'Everybody has laid down, so the hand is over.']
      : ['Both laid down', 'You have both laid down, so the hand is over.'];
  }
  if (summary.wentOut === null) {
    return ['The draw pile ran out', 'No cards were left to draw, so the hand is over.'];
  }
  const [who, whose] = summary.wentOut === 0 ? ['You', 'your'] : [nameOf(summary.wentOut), 'their'];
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
  const nameOf = (seat: PlayerIndex): string => seatName(view, seat);
  const [title, explanation] = howItEnded(summary, nameOf);
  const group = view.opponents.length > 1;
  const scores: HandScore[] = [summary.you, ...summary.opponents];
  const isOut = (seat: number): boolean =>
    (seat === 0 ? view.you.out : view.opponents[seat - 1]?.out) === true;
  const last = getProfile(view.mode).milestones.length;
  /** The milestone a player is ranked by; who left comes last. In sudden death
   *  "out" also means not in the deciding hand, and everybody in it has
   *  completed the last milestone, as in `places` of the server. */
  const rankedBy = (milestone: number, seat: number): number => {
    if (!summary.suddenDeath) return isOut(seat) ? 0 : milestone;
    return isOut(seat) ? milestone : last + 1;
  };
  // A group is listed by where everybody stands.
  const places = rankPlaces(
    scores.map(({ milestone, total }, seat) => ({
      milestone: rankedBy(milestone, seat),
      penalty: total,
    })),
  );
  const seats = scores.map((_, seat) => seat as PlayerIndex);
  if (group) seats.sort((a, b) => places[a]! - places[b]!);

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
          {seats.map((seat) => {
            const score = scores[seat]!;
            // Sudden death sends a player who laid down back to the last milestone.
            const next = score.advanced && !summary.suddenDeath ? 'next' : 'again';
            return (
              <li key={seat} className={styles.player} data-anchor={`milestone-${seat}`}>
                <span className={styles.name}>
                  {group && !isOut(seat) && `${places[seat]}. `}
                  {nameOf(seat)}
                  {isOut(seat) && ' · Out'}
                </span>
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
          <p className={styles.line}>
            Sudden death: {group ? 'those who are tied' : 'both'} play the last milestone.
          </p>
        )}
        <p className={styles.line}>
          {summary.starter === 0 ? 'You start' : `${nameOf(summary.starter)} starts`} the next hand.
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

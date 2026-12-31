import { type JSX, useEffect, useState } from 'react';

import { canTakeDiscard, faceOf } from '@milestones/engine';

import { type TableView, nextToPlay, seatName, useGameView } from '../../data/game';
import { useTimeIsUp } from '../../ui/useCountdown';
import styles from './Table.module.css';
import { lastPair, usableCards } from './usableCards';

/** True when the discard pile holds a top card that the engine lets you take. */
export function discardTakable(view: TableView): boolean {
  return view.discardTop !== null && canTakeDiscard(faceOf(view.discardTop, view.side));
}

/** What the player can do now, in words. */
function stepText(view: TableView, timeIsUp: boolean): string {
  const group = view.opponents.length > 1;
  if (view.you.out) return 'You are out. You can watch how it ends.';
  if (view.step === 'done') {
    const opponent = seatName(view, Math.max(view.turn, 1));
    const next = group && nextToPlay(view) === 0 ? ' · you are next' : '';
    if (timeIsUp) return `${opponent} has not played for a while${next}`;
    // A race has nothing left to win after your lay down. On your own turn the
    // line still says how to end it.
    if (view.race && view.you.laidDown) {
      const done = group
        ? `${opponent} ${view.relaxed ? 'can play now' : 'is playing'}${next}. You are done. The hand ends when everybody has laid down, or when somebody has no cards left.`
        : `You are done. The hand ends when ${opponent} lays down too, or when one of you has no cards left.`;
      return view.relaxed ? `${done} You can leave, your game waits here.` : done;
    }
    const skipped = view.you.turnSkipped ? 'Your turn is skipped. ' : '';
    return view.relaxed
      ? `${skipped}${opponent} can play now${next}. You can leave, your game waits here`
      : `${skipped}${opponent} is playing${next}`;
  }
  const ready = !view.you.laidDown && view.you.progress.away === 0;
  if (view.step === 'draw') {
    if (ready) {
      return 'Draw a card first, then you can lay down your milestone';
    }
    return discardTakable(view)
      ? 'Draw a card: tap the draw pile or the discard pile'
      : 'Draw a card: tap the draw pile';
  }
  if (!view.you.laidDown) {
    return ready
      ? 'Your milestone is ready: tap Lay down'
      : 'Tap a card, then Discard to end your turn';
  }
  const canAdd = usableCards(view).size > 0;
  if (view.you.hand.length === 1) {
    return canAdd
      ? 'Last card: add it to a highlighted meld or Discard it. Either one ends the hand'
      : 'Last card: tap it, then Discard to end the hand';
  }
  if (lastPair(view)) {
    return 'Two cards left: add both to a highlighted meld to end the hand';
  }
  if (view.you.takeBack !== undefined) {
    return 'Your milestone is down. You can still change it until you discard.';
  }
  return canAdd
    ? 'Your milestone is down: tap a card to add it to a highlighted meld, or Discard it to end your turn'
    : 'Your milestone is down. Tap a card, then Discard to end your turn';
}

/** How long the text of a refused move stands in place of the step line. */
export const MOVE_ERROR_MS = 5000;

/** The refused move to show now: none once its time is over, as a refused
 *  move need not bring a new state. */
function useMoveError(moveError: string | null): string | null {
  const [expired, setExpired] = useState<string | null>(null);
  if (expired !== null && expired !== moveError) {
    setExpired(null);
  }
  useEffect(() => {
    if (moveError === null) return;
    const timer = setTimeout(() => {
      setExpired(moveError);
    }, MOVE_ERROR_MS);
    return () => {
      clearTimeout(timer);
    };
  }, [moveError]);
  return moveError === expired ? null : moveError;
}

/** The line next to the piles that says what to do in this step of the turn,
 *  and once your time is over, what the other player may do.
 *  The element stays mounted, so a screen reader announces each new text.
 *  `nudge` counts the taps that did nothing yet in the draw step: each one
 *  makes the line flash again, and the line stays marked until the draw. */
export function StepLine(props: { nudge?: number }): JSX.Element {
  const view = useGameView();
  const nudge = view.step === 'draw' ? (props.nudge ?? 0) : 0;
  const timeIsUp = useTimeIsUp(view.deadline, view.paused);
  const moveError = useMoveError(view.moveError);
  return (
    <p className={styles.stepLine} role="status" data-error={moveError !== null || undefined}>
      {view.you.blocked && view.you.blockedBy === undefined && (
        <span className={styles.stepLate}>You lose your next turn</span>
      )}
      {view.you.blockedBy !== undefined && (
        <span className={styles.stepLate}>{view.you.blockedBy} blocked you</span>
      )}
      {timeIsUp && view.step !== 'done' && (
        <span className={styles.stepLate}>
          {view.relaxed ? 'Your time is up:' : 'Take your time, but'}{' '}
          {view.opponents.length > 1
            ? 'the others may now go on without you'
            : `${seatName(view, 1)} may now end the game`}
        </span>
      )}
      <span key={nudge} className={nudge > 0 ? styles.stepNudge : undefined}>
        {stepText(view, timeIsUp)}
      </span>
      {moveError !== null && <span className={styles.stepError}>{moveError}</span>}
    </p>
  );
}

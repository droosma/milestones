import { type JSX } from 'react';

import { canHit, canTakeDiscard, faceOf } from '@milestones/engine';

import { type TableView, firstName, useGameView } from '../../data/game';
import styles from './Table.module.css';

/** True when the discard pile holds a top card that the engine lets you take. */
export function discardTakable(view: TableView): boolean {
  return view.discardTop !== null && canTakeDiscard(faceOf(view.discardTop, view.side));
}

/** What the player can do now, in words. */
function stepText(view: TableView): string {
  if (view.step === 'done') {
    return `${firstName(view.opponent.name)} is playing`;
  }
  if (view.step === 'draw') {
    return discardTakable(view)
      ? 'Draw a card: tap the draw pile or the discard pile'
      : 'Draw a card: tap the draw pile';
  }
  const end = 'tap a card, then Discard to end your turn';
  if (!view.you.laidDown) {
    return view.you.progress.away === 0
      ? `Your milestone is ready: tap Lay down, or ${end}`
      : 'Tap a card, then Discard to end your turn';
  }
  const melds = [...view.you.melds, ...view.opponent.melds];
  const canAdd = view.you.hand.some((card) => melds.some((meld) => canHit(meld, card, view.side)));
  return canAdd
    ? 'Your milestone is down: tap a card to add it to a highlighted meld, or Discard it to end your turn'
    : 'Your milestone is down. Tap a card, then Discard to end your turn';
}

/** The line next to the piles that says what to do in this step of the turn.
 *  The element stays mounted, so a screen reader announces each new text.
 *  `nudge` counts the taps that did nothing yet in the draw step: each one
 *  makes the line flash again, and the line stays marked until the draw. */
export function StepLine(props: { nudge?: number }): JSX.Element {
  const view = useGameView();
  const nudge = view.step === 'draw' ? (props.nudge ?? 0) : 0;
  return (
    <p className={styles.stepLine} role="status">
      <span key={nudge} className={nudge > 0 ? styles.stepNudge : undefined}>
        {stepText(view)}
      </span>
    </p>
  );
}

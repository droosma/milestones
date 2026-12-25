// Which sound belongs to which change of the game: pure decisions over the view
// before and after. They follow the moments of the motion (motion/moments.ts).

import { faceOf } from '@milestones/engine';

import type { GameResult, TableView } from '../data/game';
import { momentsBetween } from '../motion/moments';
import type { SoundName } from './sounds';

/** A sound and how loud: a move of the opponent is softer than your own. */
export type Cue = { name: SoundName; level: number };

const OPPONENT_LEVEL = 0.45;

const cue = (name: SoundName, own = true): Cue => ({ name, level: own ? 1 : OPPONENT_LEVEL });

/** False for the empty table before the deal. */
const dealt = (view: TableView): boolean =>
  view.opponents.reduce((sum, { handCount }) => sum + handCount, view.you.hand.length) > 0;

/** A first hand that nobody has played in. The server sends no event for its
 *  deal, so the table tells. */
const fresh = (view: TableView): boolean =>
  view.handNumber === 1 &&
  view.discardCount === 1 &&
  !view.you.laidDown &&
  view.opponents.every(
    ({ laidDown, handCount }) => !laidDown && view.you.hand.length === handCount,
  );

const meldCards = (view: TableView): number =>
  [...view.you.melds, ...view.opponents.flatMap((opponent) => opponent.melds)].reduce(
    (sum, meld) => sum + meld.cards.length,
    0,
  );

/** The cards that moved within one hand. */
function moveCues(was: TableView, view: TableView): Cue[] {
  const cues: Cue[] = [];
  const played = view.you.hand.length < was.you.hand.length;
  if (view.you.hand.length > was.you.hand.length) {
    cues.push(cue('draw'));
  } else if (
    view.opponents.some(({ handCount }, index) => handCount > was.opponents[index]!.handCount)
  ) {
    cues.push(cue('draw', false));
  }
  const moments = momentsBetween(was, view);
  const laid = moments.find((moment) => moment.type === 'laid-down');
  if (laid !== undefined) {
    cues.push(cue('milestone', laid.who === 0));
  } else if (meldCards(view) > meldCards(was)) {
    cues.push(cue('add', played));
  }
  const top = view.discardTop;
  // A block has its own sound, in place of that of the discard.
  if (
    view.discardCount > was.discardCount &&
    !(top !== null && faceOf(top, view.side).kind === 'block')
  ) {
    cues.push(cue('discard', played));
  }
  for (const moment of moments) {
    // Your own block plays at full level, one of an opponent softer.
    if (moment.type === 'blocked') cues.push(cue('block', was.turn === 0));
  }
  return cues;
}

/** The sounds of the change from `was` to `view`, in the order they play. The
 *  first view of a table, after a load or a reload, is no change, and so has
 *  none; the state after a reconnect has none either. */
export function cuesBetween(was: TableView, view: TableView): Cue[] {
  if (view.joins !== was.joins && dealt(was)) return [];
  if (!dealt(was)) {
    return dealt(view) && fresh(view) ? [cue('deal')] : [];
  }
  const cues: Cue[] = [];
  if (was.handNumber === view.handNumber && view.handSummary === null) {
    if (was.handSummary !== null) {
      cues.push(cue('deal')); // the sheet of the last hand closed
    } else {
      cues.push(...moveCues(was, view));
    }
  } else if (view.handSummary !== null) {
    // The sheet covers the new hand until it closes.
    if (view.handSummary.handNumber !== was.handSummary?.handNumber) {
      cues.push(cue('hand-end'));
    }
  } else {
    cues.push(cue('deal'));
  }
  // Once a turn: the step leaves 'draw' with your card and returns next turn.
  if (was.step !== 'draw' && view.step === 'draw') {
    cues.push(cue('your-turn'));
  }
  return cues;
}

/** The sound of a game that just ended. None for a game that was over when this
 *  device opened it or came back to it. */
export function resultCues(was: GameResult | null, result: GameResult | null): Cue[] {
  if (was !== null || result === null || result.replay || result.resumed) return [];
  return [cue(result.winner === 0 ? 'win' : 'lose')];
}

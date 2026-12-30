import { type StepupAction } from '../actions.js';
import { STEPUP_DISCARD_PILES } from '../state.js';
import { type StepupView } from '../view.js';
import { build, lastCards, ownPlays } from './plays.js';
import { randomLooking } from './seen.js';

export function easyAction(view: StepupView): StepupAction {
  const play =
    ownPlays(view)[0] ?? view.fits.find(({ from }) => from.kind === 'hand') ?? lastCards(view);
  if (play !== undefined) {
    return build(play);
  }
  if (view.hand.length === 0) {
    return { type: 'endTurnEmpty' };
  }
  const piles = [...Array(STEPUP_DISCARD_PILES).keys()];
  return {
    type: 'endTurn',
    cardId: randomLooking(view, 'card', view.hand).id,
    pile: randomLooking(view, 'pile', piles),
  };
}

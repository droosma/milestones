// The bot's next action (DESIGN.md roadmap goal 2, "the bot"): one function
// that turns a view into the next action, which completes the bot. Pure: no
// I/O, no state, and deterministic for a given view. The modules behind it
// choose one decision each: the draw, the play and the discard.

import { type Action } from '../actions.js';
import { type PlayerView } from '../view.js';
import { chooseDiscard } from './discard.js';
import { chooseDraw } from './draw.js';
import { choosePlay } from './play.js';

// The hand planner is part of the public API too: a caller that shows how far
// a hand is from its milestone reads the plan instead of working the fitting
// rules out a second time.
export { type MilestonePlan, planMilestone } from './plan.js';

/** The bot's next action for `view`: the draw of step 'draw', and of step
 *  'play' the lay-down or the hit `choosePlay` finds, or the discard when the
 *  hand has neither.
 *
 *  Never call `chooseAction` when it is not the bot's turn (`view.current` is
 *  not `view.you`) or the game is over (`view.status` is 'finished' or
 *  `view.step` is 'hand-over'): the caller drives the bot only on the bot's
 *  own turn, while the hand is still in play. */
export function chooseAction(view: PlayerView): Action {
  if (view.step === 'draw') {
    return chooseDraw(view);
  }
  // Step 'play': lay down or hit when the hand allows it, else discard.
  return choosePlay(view) ?? chooseDiscard(view);
}

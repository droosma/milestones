// The bot's next action (DESIGN.md roadmap goal 2, "the bot"): one function
// that turns a view into the next action, at one of three levels. Pure: no
// I/O, no state, and deterministic for a given view, level and memory. Normal
// is made of one module for each decision: the draw, the play and the discard.
// Easy and Hard build on them.

import { type Action, type PlayerAction } from '../actions.js';
import { type PlayerView } from '../view.js';
import { chooseDiscard } from './discard.js';
import { chooseDraw } from './draw.js';
import { chooseEasy } from './easy.js';
import { chooseHard } from './hard.js';
import { type BotLevel, type BotMemory, NO_MEMORY } from './level.js';
import { choosePlay } from './play.js';
import { blockTarget } from './table.js';

// The hand planner is part of the public API too: a caller that shows how far
// a hand is from its milestone reads the plan instead of working the fitting
// rules out a second time.
export { type MilestonePlan, planMilestone } from './plan.js';
export {
  BOT_LEVELS,
  type BotLevel,
  type BotMemory,
  NO_MEMORY,
  notePickups,
  recall,
} from './level.js';

/** The bot's next action for `view`: the draw of step 'draw', and of step
 *  'play' the lay-down or a hit, else the discard. `memory` is what the bot
 *  knows besides the view (`recall`).
 *
 *  Never call `chooseAction` when it is not the bot's turn (`view.current` is
 *  not `view.you`) or the game is over (`view.status` is 'finished' or
 *  `view.step` is 'hand-over'): the caller drives the bot only on the bot's
 *  own turn, while the hand is still in play. */
export function chooseAction(
  view: PlayerView,
  level: BotLevel = 'normal',
  memory: BotMemory = NO_MEMORY,
): PlayerAction {
  // No decision ever resigns or leaves.
  const action = chooseAt(view, level, memory) as PlayerAction;
  // Every level blocks the same player.
  if (action.type !== 'discard') {
    return action;
  }
  const card = view.hand.find((held) => held.id === action.cardId);
  const target = card?.face.kind === 'block' ? blockTarget(view) : undefined;
  return target === undefined ? action : { ...action, target };
}

function chooseAt(view: PlayerView, level: BotLevel, memory: BotMemory): Action {
  if (level === 'easy') {
    return chooseEasy(view, memory);
  }
  if (level === 'hard') {
    return chooseHard(view, memory);
  }
  if (view.step === 'draw') {
    return chooseDraw(view);
  }
  // Step 'play': lay down or hit when the hand allows it, else discard.
  return choosePlay(view) ?? chooseDiscard(view);
}

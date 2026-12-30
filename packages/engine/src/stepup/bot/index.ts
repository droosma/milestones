import { type BotLevel } from '../../bot/level.js';
import { type StepupAction } from '../actions.js';
import { type StepupView } from '../view.js';
import { easyAction } from './easy.js';
import { hardAction } from './hard.js';
import { normalAction } from './normal.js';

const POLICIES = { easy: easyAction, normal: normalAction, hard: hardAction };

export function chooseStepupAction(
  view: StepupView,
  level: BotLevel = 'normal',
): StepupAction | null {
  if (view.status !== 'playing' || view.current !== view.you) {
    return null;
  }
  return POLICIES[level](view);
}

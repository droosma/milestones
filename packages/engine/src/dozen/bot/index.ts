import { type BotLevel } from '../../bot/level.js';
import { type DozenAction } from '../actions.js';
import { type DozenView } from '../view.js';
import { easyFlip, easySwap } from './easy.js';
import { hardFlip, hardSwap } from './hard.js';
import { normalFlip, normalSwap } from './normal.js';

const POLICIES = {
  easy: { swap: easySwap, flip: easyFlip },
  normal: { swap: normalSwap, flip: normalFlip },
  hard: { swap: hardSwap, flip: hardFlip },
};

export function chooseDozenAction(view: DozenView, level: BotLevel = 'normal'): DozenAction | null {
  if (view.status !== 'playing' || view.current !== view.you) {
    return null;
  }
  const { swap, flip } = POLICIES[level];
  const slot = swap(view);
  if (slot !== null) {
    return { type: view.step === 'drawn' ? 'place' : 'takeDiscard', slot };
  }
  return view.step === 'drawn' ? { type: 'flip', slot: flip(view) } : { type: 'draw' };
}

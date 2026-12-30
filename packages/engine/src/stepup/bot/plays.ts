import { type StepupAction } from '../actions.js';
import { type StepupBuild } from '../rules.js';
import { type StepupCard } from '../cards.js';
import { type StepupView } from '../view.js';
import { numberOf } from './seen.js';

export const build = (play: StepupBuild): StepupAction => ({ type: 'build', ...play });

export function cardOf(view: StepupView, { from }: StepupBuild): StepupCard {
  const own = view.players[view.you]!;
  if (from.kind === 'hand') {
    return view.hand.find((card) => card.id === from.cardId)!;
  }
  return from.kind === 'own' ? own.pileTop! : own.discards[from.pile]!.at(-1)!;
}

export function ownPlays(view: StepupView): StepupBuild[] {
  return view.fits.filter((play) => play.from.kind === 'own');
}

export function lastCards(view: StepupView): StepupBuild | undefined {
  if (view.hand.length > 0) {
    return undefined;
  }
  return view.fits.find((play) => numberOf(cardOf(view, play)) > 0) ?? view.fits[0];
}

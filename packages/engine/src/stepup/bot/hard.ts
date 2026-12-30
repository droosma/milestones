import { type StepupAction } from '../actions.js';
import { type StepupBuild } from '../rules.js';
import { type StepupView } from '../view.js';
import { emptiesHand, endOfTurn } from './normal.js';
import { build, cardOf, lastCards, ownPlays } from './plays.js';
import { nextTop, raised } from './seen.js';
import { rowToOwn } from './search.js';

function ownPlay(view: StepupView): StepupBuild | undefined {
  const threat = nextTop(view) - 1;
  const plays = ownPlays(view);
  const safe = plays.find(({ onto }) =>
    view.building.every(({ number }, pile) => (pile === onto ? raised(number) : number) !== threat),
  );
  return safe ?? plays[0];
}

function block(view: StepupView): StepupBuild | undefined {
  const threat = nextTop(view) - 1;
  const used = new Set<string>();
  let first: StepupBuild | undefined;
  for (const [onto, { number }] of view.building.entries()) {
    if (number !== threat) {
      continue;
    }
    const play = view.fits.find(
      (fit) =>
        fit.onto === onto &&
        cardOf(view, fit).kind === 'number' &&
        !used.has(JSON.stringify(fit.from)),
    );
    if (play === undefined) {
      return undefined;
    }
    used.add(JSON.stringify(play.from));
    first ??= play;
  }
  return first;
}

export function hardAction(view: StepupView): StepupAction {
  const play =
    ownPlay(view) ??
    rowToOwn(view) ??
    emptiesHand(
      view.hand,
      view.building.map((pile) => pile.number),
    ) ??
    block(view) ??
    lastCards(view);
  return play === undefined ? endOfTurn(view) : build(play);
}

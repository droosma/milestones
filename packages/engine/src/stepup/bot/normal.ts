import { type StepupAction } from '../actions.js';
import { type StepupCard } from '../cards.js';
import { type StepupBuild } from '../rules.js';
import { type StepupView } from '../view.js';
import { orderedDiscard } from './discard.js';
import { build, lastCards, ownPlays } from './plays.js';
import { fitsNumber, numberOf, raised } from './seen.js';

type Run = { first: StepupBuild; wilds: number; length: number };

function runTo(view: StepupView, onto: number): Run | undefined {
  const own = view.players[view.you]!;
  const goal = numberOf(own.pileTop ?? undefined);
  const hand = [...view.hand];
  const discards = own.discards.map((cards) => [...cards]);
  const plays: StepupBuild[] = [];
  let wilds = 0;
  for (let number = view.building[onto]!.number; number !== goal - 1; number++) {
    if (number >= goal) {
      return undefined;
    }
    const named = (card: StepupCard | undefined) => numberOf(card) === number + 1;
    const wild = (card: StepupCard | undefined) => card?.kind === 'wild';
    const take = (wanted: typeof named): boolean => {
      const held = hand.findIndex(wanted);
      if (held >= 0) {
        const [card] = hand.splice(held, 1);
        plays.push({ from: { kind: 'hand', cardId: card!.id }, onto });
        return true;
      }
      const pile = discards.findIndex((cards) => wanted(cards.at(-1)));
      if (pile >= 0) {
        discards[pile]!.pop();
        plays.push({ from: { kind: 'discard', pile }, onto });
        return true;
      }
      return false;
    };
    if (!take(named)) {
      if (!take(wild)) {
        return undefined;
      }
      wilds += 1;
    }
  }
  return plays[0] && { first: plays[0], wilds, length: plays.length };
}

export function shortestRun(view: StepupView): Run | undefined {
  if (view.players[view.you]!.pileTop?.kind !== 'number') {
    return undefined;
  }
  return view.building
    .flatMap((_, onto) => runTo(view, onto) ?? [])
    .sort((a, b) => a.wilds - b.wilds || a.length - b.length)[0];
}

export function leadToOwn(view: StepupView): StepupBuild | undefined {
  return shortestRun(view)?.first;
}

export function emptiesHand(
  hand: readonly StepupCard[],
  numbers: readonly number[],
): StepupBuild | undefined {
  if (hand.some((card) => card.kind === 'wild')) {
    return undefined;
  }
  for (const card of hand) {
    const onto = numbers.findIndex((number) => fitsNumber(card, number));
    if (onto === -1) {
      continue;
    }
    const rest = hand.filter((other) => other !== card);
    const after = numbers.map((number, pile) => (pile === onto ? raised(number) : number));
    if (rest.length === 0 || emptiesHand(rest, after) !== undefined) {
      return { from: { kind: 'hand', cardId: card.id }, onto };
    }
  }
  return undefined;
}

export function endOfTurn(view: StepupView): StepupAction {
  return view.hand.length === 0 ? { type: 'endTurnEmpty' } : orderedDiscard(view);
}

export function normalAction(view: StepupView): StepupAction {
  const play =
    ownPlays(view)[0] ??
    leadToOwn(view) ??
    emptiesHand(
      view.hand,
      view.building.map((pile) => pile.number),
    ) ??
    lastCards(view);
  return play === undefined ? endOfTurn(view) : build(play);
}

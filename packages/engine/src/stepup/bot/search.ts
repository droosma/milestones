import { type StepupCard } from '../cards.js';
import { type StepupBuild } from '../rules.js';
import { type StepupView } from '../view.js';
import { fitsNumber, nextTop, numberOf, raised } from './seen.js';

const SEARCH_STEPS = 500;

const WILD_COST = 1000;
const THREAT_COST = 100;

type Table = { hand: StepupCard[]; discards: StepupCard[][]; numbers: number[] };
type Move = { play: StepupBuild; card: StepupCard; after: Table };

function moves({ hand, discards, numbers }: Table): Move[] {
  const sources = [
    ...hand
      .filter((card, at) => hand.findIndex((other) => numberOf(other) === numberOf(card)) === at)
      .map((card) => ({
        from: { kind: 'hand' as const, cardId: card.id },
        card,
        hand: hand.filter((other) => other !== card),
        discards,
      })),
    ...discards.flatMap((cards, pile) => {
      const card = cards.at(-1);
      return card === undefined
        ? []
        : [
            {
              from: { kind: 'discard' as const, pile },
              card,
              hand,
              discards: discards.map((other, at) => (at === pile ? other.slice(0, -1) : other)),
            },
          ];
    }),
  ];
  return sources.flatMap(({ from, card, ...left }) =>
    numbers.flatMap((number, onto) =>
      numbers.indexOf(number) === onto && fitsNumber(card, number)
        ? [
            {
              play: { from, onto },
              card,
              after: {
                ...left,
                numbers: numbers.map((other, pile) => (pile === onto ? raised(other) : other)),
              },
            },
          ]
        : [],
    ),
  );
}

export function rowToOwn(view: StepupView): StepupBuild | undefined {
  const { pileTop, discards } = view.players[view.you]!;
  if (pileTop === null) {
    return undefined;
  }
  const threat = nextTop(view) - 1;
  let steps = 0;
  let best: { play: StepupBuild; cost: number } | undefined;
  const look = (table: Table, first: StepupBuild | undefined, cost: number): void => {
    steps += 1;
    if (steps > SEARCH_STEPS || (best !== undefined && cost >= best.cost)) {
      return;
    }
    table.numbers.forEach((number, onto) => {
      if (first !== undefined && fitsNumber(pileTop, number)) {
        const left = table.numbers.map((other, pile) => (pile === onto ? raised(other) : other));
        const total = cost + (left.includes(threat) ? THREAT_COST : 0);
        if (best === undefined || total < best.cost) {
          best = { play: first, cost: total };
        }
      }
    });
    for (const { play, card, after } of moves(table)) {
      look(after, first ?? play, cost + 1 + (card.kind === 'wild' ? WILD_COST : 0));
    }
  };
  const numbers = view.building.map((pile) => pile.number);
  look({ hand: view.hand, discards, numbers }, undefined, 0);
  return best?.play;
}

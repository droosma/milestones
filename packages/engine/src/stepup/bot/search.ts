import { type StepupCard } from '../cards.js';
import { type StepupBuild } from '../rules.js';
import { type StepupView } from '../view.js';
import { shortestRun } from './normal.js';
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
  sources.sort((a, b) => Number(a.card.kind === 'wild') - Number(b.card.kind === 'wild'));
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

function stateKey({ hand, discards, numbers }: Table): string {
  const values = (items: number[]) => items.sort((a, b) => a - b).join();
  return [
    values(hand.map(numberOf)),
    discards.map((cards) => cards.length).join(),
    values([...numbers]),
  ].join('|');
}

export function rowToOwn(view: StepupView): StepupBuild | undefined {
  const { pileTop, discards } = view.players[view.you]!;
  if (pileTop === null) {
    return undefined;
  }
  const threat = nextTop(view) - 1;
  const costAfter = (numbers: number[], onto: number): number =>
    numbers.map((other, pile) => (pile === onto ? raised(other) : other)).includes(threat)
      ? THREAT_COST
      : 0;
  const numbers = view.building.map((pile) => pile.number);
  const run = shortestRun(view);
  let best: { play: StepupBuild; cost: number } | undefined = run && {
    play: run.first,
    cost:
      run.length +
      run.wilds * WILD_COST +
      costAfter(
        numbers.map((other, pile) => (pile === run.first.onto ? numberOf(pileTop) - 1 : other)),
        run.first.onto,
      ),
  };
  const seen = new Map<string, number>();
  let steps = 0;
  const look = (table: Table, first: StepupBuild | undefined, cost: number): void => {
    steps += 1;
    if (steps > SEARCH_STEPS || (best !== undefined && cost >= best.cost)) {
      return;
    }
    const key = stateKey(table);
    if (first !== undefined && cost >= (seen.get(key) ?? Infinity)) {
      return;
    }
    seen.set(key, cost);
    table.numbers.forEach((number, onto) => {
      if (first !== undefined && fitsNumber(pileTop, number)) {
        const total = cost + costAfter(table.numbers, onto);
        if (best === undefined || total < best.cost) {
          best = { play: first, cost: total };
        }
      }
    });
    for (const { play, card, after } of moves(table)) {
      look(after, first ?? play, cost + 1 + (card.kind === 'wild' ? WILD_COST : 0));
    }
  };
  look({ hand: view.hand, discards, numbers }, undefined, 0);
  return best?.play;
}

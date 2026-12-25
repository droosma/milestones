import { type BotLevel } from '../../bot/level.js';
import { type CardId, type Color, COLORS } from '../../cards.js';
import { type PlayerIndex } from '../../state.js';
import { type PileAction } from '../actions.js';
import { type PileCard, pilePoints } from '../cards.js';
import { type PileView, type PublicPilePlayer } from '../view.js';

const NEXT_IS_LOW = 2;
const SOMEBODY_IS_CLOSE = 1;
const WORTH_DRAWING_FOR = 3;

const ACTION_ORDER = ['wildFour', 'plusTwo', 'block', 'turn'];

export function choosePileAction(view: PileView, level: BotLevel = 'normal'): PileAction | null {
  if (view.status !== 'playing' || view.players[view.you]!.out) {
    return null;
  }
  if (view.exposed !== null && level !== 'easy') {
    if (view.exposed === view.you) {
      return { type: 'call' };
    }
    if (level === 'hard' || oneIn(2, view, view.discardTop.id + view.exposed)) {
      return { type: 'catch' };
    }
  }
  if (view.current !== view.you) {
    return null;
  }
  const card = chooseCard(view, level);
  if (card === undefined) {
    if (view.penalty !== null) {
      return { type: 'take' };
    }
    return { type: view.step === 'drawn' ? 'keep' : 'draw' };
  }
  return {
    type: 'play',
    cardId: card.id,
    ...(card.face.color === null && { color: chooseColor(view, level, card.id) }),
    ...(view.hand.length === 2 && {
      call: level !== 'easy' || !oneIn(4, view, card.id),
    }),
  };
}

function oneIn(of: number, view: PileView, fact: CardId): boolean {
  return (fact + view.handNumber + view.drawCount + view.you) % of === 0;
}

function chooseCard(view: PileView, level: BotLevel): PileCard | undefined {
  const fitting = view.hand.filter((card) => view.playable.includes(card.id));
  if (level === 'easy') {
    const declines = view.penalty !== null && oneIn(2, view, view.discardTop.id);
    return declines ? undefined : fitting[0];
  }
  if (view.penalty !== null) {
    return fitting.find((card) => card.face.kind === 'plusTwo') ?? fitting[0];
  }
  const next = view.players[nextSeat(view)]!;
  return level === 'hard' ? chooseHard(view, fitting, next) : chooseNormal(fitting, next);
}

function chooseNormal(fitting: PileCard[], next: PublicPilePlayer): PileCard | undefined {
  return (
    (next.handCount <= NEXT_IS_LOW ? attack(fitting) : undefined) ??
    fitting.find((card) => card.face.color !== null) ??
    fitting[0]
  );
}

function chooseHard(
  view: PileView,
  fitting: PileCard[],
  next: PublicPilePlayer,
): PileCard | undefined {
  let choices = withoutReserve(view, fitting);
  if (mayTurnToFewerCards(view, next)) {
    const straight = choices.filter((card) => card.face.kind !== 'turn');
    choices = straight.length > 0 ? straight : choices;
  }
  if (next.handCount <= NEXT_IS_LOW) {
    const action = attack(choices);
    if (action !== undefined) {
      return action;
    }
  }
  if (!view.race && others(view).some((seat) => seat.handCount <= SOMEBODY_IS_CLOSE)) {
    return best(choices, (card) => pilePoints(card.face));
  }
  const colored = bestColored(view, choices);
  if (colored !== undefined) {
    return colored;
  }
  const drawsInstead =
    view.step === 'play' && view.hand.length > WORTH_DRAWING_FOR && next.handCount > NEXT_IS_LOW;
  return drawsInstead ? bestColored(view, fitting) : choices[0];
}

function bestColored(view: PileView, cards: PileCard[]): PileCard | undefined {
  return best(
    cards.filter((card) => card.face.color !== null),
    (card) => keepingValue(view, card),
  );
}

function attack(choices: PileCard[]): PileCard | undefined {
  return best(
    choices.filter((card) => ACTION_ORDER.includes(card.face.kind)),
    (card) => -ACTION_ORDER.indexOf(card.face.kind),
  );
}

function mayTurnToFewerCards(view: PileView, next: PublicPilePlayer): boolean {
  const direction = view.direction === 1 ? -1 : 1;
  const previous = view.players[nextSeat({ ...view, direction })]!;
  return others(view).length > 1 && previous.handCount < next.handCount;
}

function keepingValue(view: PileView, card: PileCard): number {
  const { face } = card;
  const bridges = view.hand.filter(
    ({ face: other }) =>
      other.color !== null &&
      other.color !== face.color &&
      (face.kind === 'number'
        ? other.kind === 'number' && other.value === face.value
        : other.kind === face.kind),
  );
  return colorValue(view, face.color!, card.id) - bridges.length;
}

function withoutReserve(view: PileView, fitting: PileCard[]): PileCard[] {
  const reserve = view.hand.filter(
    ({ face }) => face.kind === 'plusTwo' || face.kind === 'wildFour',
  );
  const holdBack =
    view.passOn &&
    reserve.length === 1 &&
    view.hand.length > 2 &&
    view.players[nextSeat(view)]!.handCount > 1 &&
    others(view).some((seat) => seat.handCount <= NEXT_IS_LOW);
  const rest = holdBack ? fitting.filter((card) => card.id !== reserve[0]!.id) : fitting;
  return rest.length > 0 ? rest : fitting;
}

function chooseColor(view: PileView, level: BotLevel, played: CardId): Color {
  const rest = view.hand.filter((card) => card.id !== played);
  if (level === 'easy') {
    return rest.find((card) => card.face.color !== null)?.face.color ?? COLORS[0];
  }
  return best([...COLORS], (color) =>
    level === 'hard' ? colorValue(view, color, played) : held(rest, color),
  )!;
}

function colorValue(view: PileView, color: Color, played: CardId): number {
  const rest = view.hand.filter((card) => card.id !== played);
  const blocks = view.players[nextSeat(view)]!.lacks?.includes(color) === true;
  const count = held(rest, color);
  return count + (blocks && count > 0 ? 1 : 0);
}

function held(hand: readonly PileCard[], color: Color): number {
  return hand.filter((card) => card.face.color === color).length;
}

function best<T>(items: readonly T[], value: (item: T) => number): T | undefined {
  return items.reduce<T | undefined>(
    (found, item) => (found === undefined || value(item) > value(found) ? item : found),
    undefined,
  );
}

function others(view: PileView): PublicPilePlayer[] {
  return view.players.filter((seat, index) => index !== view.you && !seat.out);
}

function nextSeat(view: PileView): PlayerIndex {
  const count = view.players.length;
  let seat: number = view.you;
  do {
    seat = (seat + view.direction + count) % count;
  } while (view.players[seat]!.out);
  return seat as PlayerIndex;
}

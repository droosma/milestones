// Three scripted scenes for the fake game client, built from real engine
// cards: the standard table of docs/design/Main.dc.html, the Flip table of
// docs/design/Flip.dc.html and the end state of the result screen.

import {
  type Card,
  type CardId,
  type Color,
  type Face,
  type Side,
  createDeck,
  faceOf,
  formMeld,
} from '@milestones/engine';

import type { SceneData } from './game';

type FaceMatcher = (face: Face) => boolean;

const isNumber =
  (value: number, color: Color | null): FaceMatcher =>
  (face) =>
    face.kind === 'number' && face.value === value && face.color === color;

const isWild =
  (color: Color | null): FaceMatcher =>
  (face) =>
    face.kind === 'wild' && face.color === color;

const isBlock: FaceMatcher = (face) => face.kind === 'block';

/** Hands out distinct cards from one deck by the face seen from `side`. */
function makePicker(deck: Card[]) {
  const used = new Set<CardId>();
  return (side: Side, matches: FaceMatcher): Card => {
    const card = deck.find(
      (candidate) => !used.has(candidate.id) && matches(faceOf(candidate, side)),
    );
    if (card === undefined) {
      throw new Error('scene: no unused card matches the face');
    }
    used.add(card.id);
    return card;
  };
}

/** The standard table of docs/design/Main.dc.html: Standard, hand 3, step
 *  draw, you 20 pts on milestone 3, Mira K. 35 pts with a run of 7 laid
 *  down. The first scripted draw is a 7: it completes the set of 4. */
function standardHand3(): SceneData {
  const pick = makePicker(createDeck('classic'));

  // The hand of the design file.
  const hand = [
    pick('color', isNumber(7, 'amber')),
    pick('color', isNumber(7, 'violet')),
    pick('color', isWild(null)),
    pick('color', isNumber(9, 'teal')),
    pick('color', isNumber(10, 'coral')),
    pick('color', isNumber(11, 'amber')),
    pick('color', isNumber(12, 'violet')),
    pick('color', isNumber(3, 'coral')),
    pick('color', isNumber(5, 'teal')),
    pick('color', isBlock),
    pick('color', isNumber(2, 'amber')),
  ];

  // A scripted draw order: the first card, a teal 7, completes the set of 4.
  const scriptedDraws = [
    pick('color', isNumber(7, 'teal')),
    pick('color', isNumber(1, 'amber')),
    pick('color', isNumber(6, 'coral')),
  ];

  // Mira's laid down run of 7 from the design file: 3, 4, wild, 6, 7, 8, 9.
  const runCards = [
    pick('color', isNumber(3, 'teal')),
    pick('color', isNumber(4, 'amber')),
    pick('color', isWild(null)),
    pick('color', isNumber(6, 'coral')),
    pick('color', isNumber(7, 'violet')),
    pick('color', isNumber(8, 'teal')),
    pick('color', isNumber(9, 'amber')),
  ];
  const run = formMeld({ kind: 'run', size: 7 }, runCards, 'color');
  if (!run.ok) {
    throw new Error('scene: the design cards do not form the run of 7');
  }

  return {
    mode: 'standard',
    handNumber: 3,
    step: 'draw',
    secondsLeft: 18,
    secondsTotal: 60,
    side: 'color',
    you: {
      name: 'You',
      points: 20,
      milestone: 3,
      hand,
      melds: [],
      laidDown: false,
    },
    opponent: {
      name: 'Mira K.',
      rating: 1512,
      points: 35,
      milestone: 4,
      handCount: 8,
      melds: [run.value],
      laidDown: true,
      otherSide: [],
    },
    drawCount: 61,
    scriptedDraws,
    discardPile: [pick('color', isNumber(3, 'coral'))],
    drawnCardId: null,
    lastEvent: null,
    result: null,
  };
}

/** The Flip table of docs/design/Flip.dc.html: Flip, hand 2, the wild side in
 *  play, your wild-side hand and the other side of Mira's hand. */
function flipWild(): SceneData {
  const pick = makePicker(createDeck('flip'));

  // Your hand, seen from the wild side.
  const hand = [
    pick('wild', isNumber(4, null)),
    pick('wild', isNumber(5, null)),
    pick('wild', isNumber(9, null)),
    pick('wild', isNumber(9, null)),
    pick('wild', isWild(null)),
    pick('wild', isNumber(2, null)),
    pick('wild', isNumber(7, null)),
    pick('wild', isNumber(11, null)),
    pick('wild', isNumber(12, null)),
    pick('wild', isNumber(1, null)),
  ];

  // The other side of Mira's hand: the color side.
  const otherSide = [
    pick('color', isNumber(3, 'amber')),
    pick('color', isNumber(8, 'teal')),
    pick('color', isWild('violet')),
    pick('color', isNumber(12, 'coral')),
    pick('color', isNumber(1, 'teal')),
    pick('color', isNumber(6, 'violet')),
    pick('color', isNumber(10, 'amber')),
    pick('color', isNumber(4, 'coral')),
  ];

  return {
    mode: 'flip',
    handNumber: 2,
    step: 'play',
    secondsLeft: 25,
    secondsTotal: 30,
    side: 'wild',
    you: {
      name: 'You',
      points: 15,
      milestone: 3,
      hand,
      melds: [],
      laidDown: false,
    },
    opponent: {
      name: 'Mira K.',
      rating: 1512,
      points: 30,
      milestone: 2,
      handCount: otherSide.length,
      melds: [],
      laidDown: false,
      otherSide,
    },
    drawCount: 61,
    scriptedDraws: [],
    // The design file shows the discard as a wild-side 5: "Mira flipped it".
    discardPile: [pick('wild', isNumber(5, null))],
    drawnCardId: null,
    lastEvent: 'Mira flipped it',
    result: null,
  };
}

/** The end state of the result screen: Standard, 9 hands, you win with 85
 *  penalty points against Mira's 120. */
function standardWin(): SceneData {
  return {
    mode: 'standard',
    handNumber: 9,
    step: 'done',
    secondsLeft: 0,
    secondsTotal: 30,
    side: 'color',
    you: {
      name: 'You',
      points: 85,
      milestone: 10,
      hand: [],
      melds: [],
      laidDown: true,
    },
    opponent: {
      name: 'Mira K.',
      rating: 1512,
      points: 120,
      milestone: 10,
      handCount: 3,
      melds: [],
      laidDown: false,
      otherSide: [],
    },
    drawCount: 0,
    scriptedDraws: [],
    discardPile: [],
    drawnCardId: null,
    lastEvent: null,
    result: {
      winner: 'you',
      handsPlayed: 9,
      handPenalties: [
        { hand: 1, you: 0, opponent: 20 },
        { hand: 2, you: 12, opponent: 0 },
        { hand: 3, you: 0, opponent: 18 },
        { hand: 4, you: 8, opponent: 0 },
        { hand: 5, you: 0, opponent: 22 },
        { hand: 6, you: 25, opponent: 0 },
        { hand: 7, you: 0, opponent: 30 },
        { hand: 8, you: 40, opponent: 0 },
        { hand: 9, you: 0, opponent: 30 },
      ],
    },
  };
}

/** Every scene the fake client knows, by id. */
export const SCENES: Record<string, () => SceneData> = {
  'standard-hand3': standardHand3,
  'flip-wild': flipWild,
  'standard-win': standardWin,
};

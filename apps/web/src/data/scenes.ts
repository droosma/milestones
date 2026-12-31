// The scripted scenes for the fake game client, built from real engine
// cards: the standard table of docs/design/Main.dc.html, the Flip table of
// docs/design/Flip.dc.html, the end state of the result screen and the standard
// table once a turn's time is over.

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

  // The lay-down sheet's scripted arrangement, as docs/design/LayDown.dc.html
  // draws it: the set of 4 takes the two 7s, the wild and the scripted teal 7
  // draw; the run of 4 takes the 9, 10 and 12, leaving the 11 in the hand.
  // Before the draw the sheet skips the teal 7, which is not in the hand yet.
  const arrangement: CardId[][] = [
    [hand[0]!.id, hand[1]!.id, hand[2]!.id, scriptedDraws[0]!.id],
    [hand[3]!.id, hand[4]!.id, hand[6]!.id],
  ];

  return {
    mode: 'standard',
    handNumber: 3,
    step: 'draw',
    secondsLeft: 18,
    secondsTotal: 60,
    deadline: null,
    paused: false,
    side: 'color',
    you: {
      name: 'You',
      points: 20,
      milestone: 3,
      hand,
      melds: [],
      laidDown: false,
    },
    opponents: [
      {
        name: 'Mira K.',
        avatarColor: '#3A2E5C',
        rating: 1512,
        points: 35,
        milestone: 4,
        handCount: 8,
        melds: [run.value],
        laidDown: true,
        otherSide: [],
      },
    ],
    drawCount: 61,
    drawTopOtherSide: null,
    scriptedDraws,
    discardPile: [pick('color', isNumber(3, 'coral'))],
    drawnCardId: null,
    lastEvent: null,
    result: null,
    arrangement,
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

  // The design draws the other side of the draw pile's top card under the
  // pile: a teal 9 on the color side, while the wild side is in play
  // (docs/design/Flip.dc.html, DESIGN.md 5).
  const drawTop = pick('color', isNumber(9, 'teal'));

  return {
    mode: 'flip',
    handNumber: 2,
    step: 'play',
    secondsLeft: 25,
    secondsTotal: 60,
    deadline: null,
    paused: false,
    side: 'wild',
    you: {
      name: 'You',
      points: 15,
      milestone: 3,
      hand,
      melds: [],
      laidDown: false,
    },
    opponents: [
      {
        name: 'Mira K.',
        avatarColor: '#3A2E5C',
        rating: 1512,
        points: 30,
        milestone: 2,
        handCount: otherSide.length,
        melds: [],
        laidDown: false,
        otherSide,
      },
    ],
    drawCount: 61,
    // The color side is the other side of the wild side in play.
    drawTopOtherSide: faceOf(drawTop, 'color'),
    scriptedDraws: [],
    // The design file shows the discard as a wild-side 5: "Mira flipped it".
    discardPile: [pick('wild', isNumber(5, null))],
    drawnCardId: null,
    lastEvent: 'Mira flipped it',
    result: null,
    arrangement: null,
  };
}

/** A sample seed and its real SHA-256, so the check of the fake passes. */
export const SAMPLE_SHUFFLE = {
  seed: '7f3a9c2e1b',
  seedHash: '607199ac53c0e16ac71e6930caaaa581e0921777048f61f0e63cae0624183d8f',
};

/** The end state of the result screen: Standard, 9 hands, 31 minutes, you win
 *  with 85 penalty points against Mira's 120, and the rating goes from 1602
 *  to 1616 (+14). The KPI tiles, the rating before and after, the player
 *  avatars and the fair shuffle seed are the sample values of
 *  docs/design/Result.dc.html, in the shape the Accounts and stats goal and
 *  the server will serve them in later. */
function standardWin(): SceneData {
  return {
    mode: 'standard',
    handNumber: 9,
    step: 'done',
    secondsLeft: 0,
    secondsTotal: 60,
    deadline: null,
    paused: false,
    side: 'color',
    you: {
      name: 'You',
      points: 85,
      milestone: 10,
      hand: [],
      melds: [],
      laidDown: true,
    },
    opponents: [
      {
        name: 'Mira K.',
        avatarColor: '#3A2E5C',
        rating: 1512,
        points: 120,
        milestone: 10,
        handCount: 3,
        melds: [],
        laidDown: false,
        otherSide: [],
      },
    ],
    drawCount: 0,
    drawTopOtherSide: null,
    scriptedDraws: [],
    discardPile: [],
    drawnCardId: null,
    lastEvent: null,
    result: {
      winner: 0,
      endReason: 'completed',
      rematchAsked: { you: false, opponents: [false] },
      rematchGameId: null,
      hands: [
        { you: 0, opponents: [20] },
        { you: 12, opponents: [0] },
        { you: 0, opponents: [18] },
        { you: 8, opponents: [0] },
        { you: 0, opponents: [22] },
        { you: 25, opponents: [0] },
        { you: 0, opponents: [30] },
        { you: 40, opponents: [0] },
        { you: 0, opponents: [30] },
      ],
      minutes: 31,
      // The sample rows of docs/design/Result.dc.html: the avatars use the
      // initials and colours the fake account client serves for the same two
      // players.
      players: [
        { name: 'You', initials: 'AR', avatarColor: '#1F4A47', milestonesDone: 10, points: 85 },
        {
          name: 'Mira K.',
          initials: 'MK',
          avatarColor: '#3A2E5C',
          milestonesDone: 9,
          points: 120,
        },
      ],
      // The rating history of the Accounts and stats goal, as sample values:
      // the game added the 14 points to 1602.
      rating: { before: 1602, after: 1616, change: 14 },
      // The six KPI tiles of the design, derived from the game record by the
      // Accounts and stats goal later (DESIGN.md section 9).
      kpis: [
        { label: 'Avg turn', value: '6.2 s' },
        { label: 'Hands won', value: '5 of 9' },
        { label: 'Hits', value: '14' },
        { label: 'Blocks played', value: '2' },
        { label: 'Wilds used', value: '4' },
        { label: 'Milestones', value: '10' },
      ],
      fairShuffle: SAMPLE_SHUFFLE,
    },
    arrangement: null,
  };
}

/** The standard table once your time is over: the other player may end the
 *  game (DESIGN.md 6). */
function standardLate(): SceneData {
  return { ...standardHand3(), secondsLeft: 0, deadline: 0 };
}

/** The standard table once the time of the opponent is over: the game waits, and
 *  you may end it. */
function standardWaiting(): SceneData {
  return { ...standardLate(), step: 'done' };
}

/** The standard table right after you won hand 2 by adding your last card: the
 *  sheet over it says how the hand ended. */
function standardHandWon(): SceneData {
  return {
    ...standardHand3(),
    handSummary: {
      handNumber: 2,
      wentOut: 0,
      byDiscard: false,
      you: { points: 0, total: 20, milestone: 3, advanced: true, parts: [] },
      opponents: [
        {
          points: 35,
          total: 35,
          milestone: 3,
          advanced: true,
          parts: [
            { kind: 'wild', count: 1, value: 25 },
            { kind: 'low', count: 2, value: 5 },
          ],
        },
      ],
      starter: 0,
      suddenDeath: false,
    },
  };
}

/** The same after the opponent went out by a discard while you had not laid
 *  down, and now plays the next hand. */
function standardHandLost(): SceneData {
  return {
    ...standardHand3(),
    step: 'done',
    handSummary: {
      handNumber: 2,
      wentOut: 1,
      byDiscard: true,
      you: {
        points: 45,
        total: 65,
        milestone: 3,
        advanced: false,
        parts: [
          { kind: 'wild', count: 1, value: 25 },
          { kind: 'block', count: 1, value: 15 },
          { kind: 'low', count: 1, value: 5 },
        ],
      },
      opponents: [{ points: 0, total: 35, milestone: 3, advanced: true, parts: [] }],
      starter: 1,
      suddenDeath: false,
    },
  };
}

const NAMES = ['Mira K.', 'Ben', 'Noor', 'Sam', 'Lena'];
const AVATARS = ['#3A2E5C', '#5B3A6E', '#23456B', '#6B4A23', '#2F5B45'];

/** A table of `players` in the play step of your turn. Everybody but the last
 *  opponent has a set of 7s down, you hold two Blocks and the cards for your
 *  own milestone. In Flip the wild side is not in play and each opponent shows
 *  the other side of their hand. */
/** `ready`: the hand holds the milestone, and the sheet can arrange it; the
 *  others hold two-digit card counts and three-digit points. */
function group(players: number, mode: 'standard' | 'flip' = 'standard', ready = false): SceneData {
  const flip = mode === 'flip';
  const pick = makePicker(createDeck(flip ? 'flip' : 'classic'));
  const number = (value: number): Card =>
    pick('color', (face) => face.kind === 'number' && face.value === value);
  const coral = (value: number): Card =>
    pick(
      'color',
      (face) => face.kind === 'number' && face.value === value && face.color === 'coral',
    );
  const set = (value: number) => {
    const meld = formMeld(
      { kind: 'set', size: 3 },
      [number(value), number(value), number(value)],
      'color',
    );
    if (!meld.ok) {
      throw new Error('scene: the cards do not form a set');
    }
    return meld.value;
  };
  // The deck has too few cards for five long hands: the cards past the seventh
  // are copies with ids of their own, as the server's other sides have.
  const otherSideOf = (index: number): Card[] => {
    const seven = Array.from({ length: 7 }, (_, card) =>
      pick('wild', isNumber(((card + index) % 12) + 1, null)),
    );
    const copies = seven.slice(0, ready ? 5 : 0);
    return [...seven, ...copies.map((card, at) => ({ ...card, id: -1 - index * 5 - at }))];
  };
  const opponents = NAMES.slice(0, players - 1).map((name, index) => ({
    name,
    avatarColor: AVATARS[index]!,
    rating: null,
    // The ready scenes hold the longest numbers a tile must show.
    points: (ready ? 100 : 0) + 10 * index,
    milestone: 2,
    handCount: ready ? 12 : 7,
    melds: index === players - 2 ? [] : [set(index + 2), set(index + 7)],
    laidDown: index !== players - 2,
    otherSide: flip ? otherSideOf(index) : [],
  }));
  const hand = [
    number(9),
    number(9),
    number(11),
    number(11),
    number(11),
    ...(ready && flip ? [coral(2), coral(3)] : [number(2), number(3)]),
    number(ready ? 9 : 12),
    ...(ready && flip
      ? [coral(5), coral(6)]
      : flip
        ? [number(5), number(6)]
        : [pick('color', isBlock), pick('color', isBlock)]),
  ];
  // The places in the hand of the two groups: two color runs in Flip, else two sets.
  const groups = flip
    ? [
        [5, 6],
        [8, 9],
      ]
    : [
        [0, 1, 7],
        [2, 3, 4],
      ];
  return {
    mode,
    handNumber: 3,
    step: 'play',
    secondsLeft: 40,
    secondsTotal: 60,
    deadline: null,
    paused: false,
    side: 'color',
    you: { name: 'You', points: 20, milestone: 1, hand, melds: [], laidDown: false },
    opponents,
    drawCount: 40,
    drawTopOtherSide: flip ? faceOf(pick('wild', isNumber(4, null)), 'wild') : null,
    scriptedDraws: [],
    discardPile: [number(4)],
    drawnCardId: null,
    lastEvent: null,
    result: null,
    arrangement: ready ? groups.map((places) => places.map((place) => hand[place]!.id)) : null,
  };
}

/** The end of a hand of a group: the second player went out. */
function groupHandEnd(players: number): SceneData {
  const score = (index: number) => ({
    points: index === 1 ? 0 : 15 + index,
    total: 20 + index,
    milestone: 2,
    advanced: index % 2 === 0,
    parts: index === 1 ? [] : [{ kind: 'low' as const, count: 3 + index, value: 5 }],
  });
  return {
    ...group(players),
    handSummary: {
      handNumber: 2,
      wentOut: 2,
      byDiscard: true,
      you: score(0),
      opponents: Array.from({ length: players - 1 }, (_, index) => score(index + 1)),
      starter: 1,
      suddenDeath: false,
    },
  };
}

/** A group where everybody, you too, has two sets of six down, each with two
 *  Wilds: the longest groups a table must show. The cards are copies with ids of
 *  their own, as the deck has too few for six players. */
function groupFull(players: number, mode: 'standard' | 'flip' = 'standard'): SceneData {
  const base = group(players, mode);
  const pick = makePicker(createDeck(mode === 'flip' ? 'flip' : 'classic'));
  const faces = [
    ...Array.from({ length: 4 }, () =>
      pick('color', (face) => face.kind === 'number' && face.value === 10),
    ),
    pick('color', (face) => face.kind === 'wild'),
    pick('color', (face) => face.kind === 'wild'),
  ];
  const melds = (seat: number) =>
    [0, 1].map((place) => {
      const cards = faces.map((card, at) => ({ ...card, id: 1000 + seat * 20 + place * 6 + at }));
      const meld = formMeld({ kind: 'set', size: 6 }, cards, 'color');
      if (!meld.ok) {
        throw new Error('scene: the cards do not form a set');
      }
      return meld.value;
    });
  return {
    ...base,
    // Your Wild fits every group.
    you: {
      ...base.you,
      hand: [...base.you.hand.slice(0, 6), { ...faces[4]!, id: 999 }],
      melds: melds(0),
      laidDown: true,
    },
    opponents: base.opponents.map((opponent, index) => ({
      ...opponent,
      ...(index === 0 && { bot: true as const }),
      melds: melds(index + 1),
      laidDown: true,
    })),
  };
}

/** The full groups, but the first group of everybody is a run of 12 cards: it
 *  does not fit in a column of a wide window without overlap. */
function groupLong(players: number): SceneData {
  const base = groupFull(players);
  const pick = makePicker(createDeck('classic'));
  const faces = Array.from({ length: 12 }, (_, at) =>
    pick('color', (face) => face.kind === 'number' && face.value === at + 1),
  );
  const run = (seat: number) => {
    const cards = faces.map((card, at) => ({ ...card, id: 2000 + seat * 20 + at }));
    const meld = formMeld({ kind: 'run', size: 12 }, cards, 'color');
    if (!meld.ok) {
      throw new Error('scene: the cards do not form a run');
    }
    return meld.value;
  };
  const long = (melds: SceneData['you']['melds'], seat: number) => [run(seat), ...melds.slice(1)];
  return {
    ...base,
    you: { ...base.you, melds: long(base.you.melds, 0) },
    opponents: base.opponents.map((opponent, index) => ({
      ...opponent,
      melds: long(opponent.melds, index + 1),
    })),
  };
}

/** The result of a group: the first opponent won, the last one left. */
function groupWin(players: number): SceneData {
  const base = group(players);
  const last = players - 1;
  return {
    ...base,
    step: 'done',
    opponents: base.opponents.map((opponent, index) =>
      index === last - 1 ? { ...opponent, out: true as const } : opponent,
    ),
    result: {
      winner: 1,
      endReason: 'completed',
      rematchAsked: { you: false, opponents: base.opponents.map(() => false) },
      rematchGameId: null,
      hands: [
        { you: 15, opponents: base.opponents.map((_, index) => index * 5) },
        { you: 5, opponents: base.opponents.map(() => 0) },
      ],
      minutes: 24,
      players: ['You', ...base.opponents.map(({ name }) => name)].map((name, seat) => ({
        name,
        initials: name.slice(0, 2).toUpperCase(),
        avatarColor: seat === 0 ? '#1F4A47' : AVATARS[seat - 1]!,
        milestonesDone: seat === 1 ? 10 : 8 - seat,
        points: 20 + 5 * seat,
        place: seat === 1 ? 1 : seat === 0 ? 2 : seat + 1,
        ...(seat === last && { out: true as const }),
      })),
      rating: null,
      kpis: [],
      fairShuffle: SAMPLE_SHUFFLE,
    },
  };
}

const LONGEST_NAME = 'Maximiliaanalexander';

function express(): SceneData {
  const pick = makePicker(createDeck('express'));
  const number = (value: number, color: Color): Card => pick('color', isNumber(value, color));
  return {
    mode: 'express',
    handNumber: 2,
    step: 'draw',
    secondsLeft: 42,
    secondsTotal: 60,
    deadline: null,
    paused: false,
    side: 'color',
    you: {
      name: 'You',
      points: 10,
      milestone: 2,
      hand: [
        number(2, 'amber'),
        number(2, 'teal'),
        number(5, 'violet'),
        number(8, 'coral'),
        number(11, 'teal'),
      ],
      melds: [],
      laidDown: false,
    },
    opponents: [
      {
        name: 'Sylvana',
        avatarColor: '#3A2E5C',
        rating: null,
        points: 25,
        milestone: 2,
        handCount: 5,
        melds: [],
        laidDown: false,
        otherSide: [],
      },
    ],
    drawCount: 41,
    drawTopOtherSide: null,
    scriptedDraws: [number(6, 'amber')],
    discardPile: [number(9, 'violet')],
    drawnCardId: null,
    lastEvent: null,
    result: null,
    arrangement: null,
  };
}

function drewFrom(scene: SceneData, source: 'pile' | 'discard', name?: string): SceneData {
  const [first, ...rest] = scene.opponents;
  return {
    ...scene,
    opponents: [{ ...first!, ...(name !== undefined && { name }) }, ...rest],
    lastEvent: `${(name ?? first!.name).split(' ')[0]} drew from the ${source}`,
    lastDraw: { seat: 1, source },
  };
}

/** The scene after its opponent laid down two sets of `size` cards. */
function opponentDown(scene: SceneData, size: number): SceneData {
  const pick = makePicker(createDeck(scene.mode === 'flip' ? 'flip' : 'classic'));
  const [first, ...rest] = scene.opponents;
  const melds = [0, 1].map((place) => {
    const one = pick('color', (face) => face.kind === 'number' && face.value === 10);
    const cards = Array.from({ length: size }, (_, at) => ({
      ...one,
      id: 3000 + place * size + at,
    }));
    const meld = formMeld({ kind: 'set', size }, cards, 'color');
    if (!meld.ok) {
      throw new Error('scene: the cards do not form a set');
    }
    return meld.value;
  });
  return { ...scene, opponents: [{ ...first!, melds, laidDown: true }, ...rest] };
}

const away = (scene: SceneData): SceneData => ({ ...scene, away: true });

/** Every scene the fake client knows, by id. */
export const SCENES: Record<string, () => SceneData> = {
  express,
  'express-drew-pile': () => drewFrom(express(), 'pile'),
  'express-drew-discard': () => drewFrom(express(), 'discard'),
  'express-drew-long': () => drewFrom(express(), 'discard', LONGEST_NAME),
  'flip-drew-pile': () => drewFrom(flipWild(), 'pile'),
  'flip-drew-discard': () => drewFrom(flipWild(), 'discard'),
  'group-6-drew-pile': () => drewFrom(group(6), 'pile'),
  'group-6-drew-discard': () => drewFrom(group(6), 'discard'),
  'express-laid-down': () => opponentDown(express(), 3),
  'express-away': () => away(opponentDown(express(), 3)),
  'flip-away': () => away(opponentDown(flipWild(), 3)),
  'group-6-away': () => away(groupFull(6)),
  'group-flip-6-away': () => away(groupFull(6, 'flip')),
  'express-long-melds': () => opponentDown(express(), 9),
  'express-move-error': () => ({
    ...express(),
    moveError: 'That card cannot be taken from the discard pile right now',
  }),
  'flip-laid-down': () => opponentDown(flipWild(), 3),
  'flip-long-melds': () => opponentDown(flipWild(), 9),
  'standard-hand3': standardHand3,
  'flip-wild': flipWild,
  'standard-win': standardWin,
  'standard-late': standardLate,
  'standard-waiting': standardWaiting,
  'standard-hand-won': standardHandWon,
  'standard-hand-lost': standardHandLost,
  'group-3': () => group(3),
  'group-4': () => group(4),
  'group-6': () => group(6),
  'group-flip-6': () => group(6, 'flip'),
  'group-6-ready': () => group(6, 'standard', true),
  'group-flip-6-ready': () => group(6, 'flip', true),
  'group-3-hand-end': () => groupHandEnd(3),
  'group-6-hand-end': () => groupHandEnd(6),
  'group-3-full': () => groupFull(3),
  'group-4-full': () => groupFull(4),
  'group-6-full': () => groupFull(6),
  'group-flip-6-full': () => groupFull(6, 'flip'),
  'group-6-long': () => groupLong(6),
  'group-3-win': () => groupWin(3),
  'group-6-win': () => groupWin(6),
};

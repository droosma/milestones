import { type Card, type Color, createDeck, faceOf, getProfile } from '@milestones/engine';
import { act, renderHook } from '@testing-library/react';
import { createElement, type ReactNode } from 'react';
import { describe, expect, it, vi } from 'vitest';

import {
  type GameClient,
  GameContext,
  type SceneData,
  createFakeGameClient,
  initials,
  onlyOpponent,
  useGameView,
} from './game';
import { SCENES } from './scenes';
import { checkShuffle } from './shuffle';

type FaceSpec =
  { kind: 'number'; value: number; color: Color } | { kind: 'wild' } | { kind: 'block' };

/** Finds a card in `cards` by the face seen from `side`. */
function findCard(cards: readonly Card[], side: 'color' | 'wild', spec: FaceSpec): Card {
  const card = cards.find((candidate) => {
    const face = faceOf(candidate, side);
    return (
      face.kind === spec.kind &&
      (spec.kind !== 'number' ||
        (face.kind === 'number' && face.value === spec.value && face.color === spec.color))
    );
  });
  if (card === undefined) {
    throw new Error(`test: no card matches ${JSON.stringify(spec)}`);
  }
  return card;
}

/** Builds the standard-hand3 client with a changed scene. */
function createChangedClient(change: (scene: SceneData) => SceneData): GameClient {
  const original = SCENES['standard-hand3']!;
  const spy = vi.spyOn(SCENES, 'standard-hand3').mockImplementation(() => change(original()));
  const client = createFakeGameClient('standard-hand3');
  spy.mockRestore();
  return client;
}

/** A card of the classic deck that the scene does not use. */
function spareCard(scene: SceneData, spec: FaceSpec): Card {
  const used = [
    ...scene.you.hand,
    ...scene.scriptedDraws,
    ...scene.discardPile,
    ...scene.opponents[0]!.melds.flatMap((meld) => meld.cards),
  ];
  const usedIds = new Set(used.map((card) => card.id));
  const unused = createDeck('classic').filter((card) => !usedIds.has(card.id));
  return findCard(unused, 'color', spec);
}

/** Lays down milestone 3 after the scripted draw: the set of 7s with the
 *  wild, and the run of 9 to 12. */
function layDownMilestone(client: GameClient): void {
  const hand = client.view().you.hand;
  const number = (value: number, color: Color): Card =>
    findCard(hand, 'color', { kind: 'number', value, color });
  const set = [
    number(7, 'amber'),
    number(7, 'violet'),
    number(7, 'teal'),
    findCard(hand, 'color', { kind: 'wild' }),
  ];
  const run = [number(9, 'teal'), number(10, 'coral'), number(11, 'amber'), number(12, 'violet')];
  const result = client.layDown([
    { cardIds: set.map((card) => card.id) },
    { cardIds: run.map((card) => card.id) },
  ]);
  expect(result.ok).toBe(true);
}

/** The card count the conservation rule protects: your hand, your melds, the
 *  discard pile and the draw pile. */
function cardCount(client: GameClient): number {
  const view = client.view();
  const meldCards = view.you.melds.reduce((sum, meld) => sum + meld.cards.length, 0);
  return view.you.hand.length + meldCards + view.discardCount + view.drawCount;
}

describe('createFakeGameClient', () => {
  it('throws on an unknown scene', () => {
    expect(() => createFakeGameClient('nope')).toThrow('unknown scene');
  });

  it('knows the scenes', () => {
    expect(Object.keys(SCENES).sort()).toEqual([
      'express',
      'express-away',
      'express-drew-discard',
      'express-drew-long',
      'express-drew-pile',
      'express-laid-down',
      'express-long-melds',
      'express-move-error',
      'flip-away',
      'flip-drew-discard',
      'flip-drew-pile',
      'flip-laid-down',
      'flip-long-melds',
      'flip-wild',
      'group-3',
      'group-3-full',
      'group-3-hand-end',
      'group-3-win',
      'group-4',
      'group-4-full',
      'group-6',
      'group-6-away',
      'group-6-drew-discard',
      'group-6-drew-pile',
      'group-6-full',
      'group-6-hand-end',
      'group-6-long',
      'group-6-ready',
      'group-6-win',
      'group-flip-6',
      'group-flip-6-away',
      'group-flip-6-full',
      'group-flip-6-ready',
      'standard-hand-lost',
      'standard-hand-won',
      'standard-hand3',
      'standard-late',
      'standard-waiting',
      'standard-win',
    ]);
  });

  it('serves the opponent avatar colour of the design on every scene', () => {
    for (const sceneId of Object.keys(SCENES)) {
      const view = createFakeGameClient(sceneId).view();
      // The avatar colour docs/design/Main.dc.html draws for Mira K., the same
      // colour the fake account client serves for her.
      expect(view.opponents[0]!.avatarColor).toBe('#3A2E5C');
    }
  });
});

describe('standard-hand3 draw', () => {
  it('draw from the pile adds one card and sets step play', () => {
    const client = createFakeGameClient('standard-hand3');
    const before = client.view();
    expect(before.step).toBe('draw');
    expect(before.you.hand).toHaveLength(11);
    expect(before.drawCount).toBe(61);
    expect(before.drawnCardId).toBeNull();

    client.draw('pile');

    const after = client.view();
    expect(after).not.toBe(before); // a new view object
    expect(before.you.hand).toHaveLength(11); // the old view never mutates
    expect(after.step).toBe('play');
    expect(after.you.hand).toHaveLength(12);
    expect(after.drawCount).toBe(60);
    // The first scripted card is a teal 7: it completes the set of 4.
    const drawn = findCard(after.you.hand, 'color', { kind: 'number', value: 7, color: 'teal' });
    expect(after.drawnCardId).toBe(drawn.id);
  });

  it('ignores a second draw', () => {
    const client = createFakeGameClient('standard-hand3');
    client.draw('pile');
    const afterFirst = client.view();
    const listener = vi.fn();
    client.subscribe(listener);

    client.draw('pile');
    client.draw('discard');

    expect(listener).not.toHaveBeenCalled();
    expect(client.view()).toBe(afterFirst);
  });

  it('draws the discard top from the discard pile', () => {
    const client = createFakeGameClient('standard-hand3');
    const before = client.view();
    expect(before.discardTop).not.toBeNull();
    expect(before.discardCount).toBe(1);

    client.draw('discard');

    const after = client.view();
    expect(after.step).toBe('play');
    expect(after.you.hand).toHaveLength(12);
    expect(after.discardTop).toBeNull();
    expect(after.discardCount).toBe(0);
    expect(after.drawCount).toBe(61); // the draw pile is untouched
    expect(after.drawnCardId).toBe(before.discardTop?.id);
  });
});

describe('standard-hand3 discard', () => {
  it('ignores a discard of a card that is not in hand', () => {
    const client = createFakeGameClient('standard-hand3');
    client.draw('pile'); // step 'play'
    const afterDraw = client.view();
    const listener = vi.fn();
    client.subscribe(listener);

    client.discard(9999);

    expect(listener).not.toHaveBeenCalled();
    expect(client.view()).toBe(afterDraw);
  });

  it('ignores a discard in the draw step', () => {
    const client = createFakeGameClient('standard-hand3');
    const before = client.view();
    const card = before.you.hand[0]!;

    client.discard(card.id);

    expect(client.view()).toBe(before);
  });

  it('sets discardTop and step done', () => {
    const client = createFakeGameClient('standard-hand3');
    client.draw('pile');
    const card = findCard(client.view().you.hand, 'color', {
      kind: 'number',
      value: 3,
      color: 'coral',
    });

    client.discard(card.id);

    const after = client.view();
    expect(after.step).toBe('done');
    expect(after.discardTop?.id).toBe(card.id);
    expect(after.discardCount).toBe(2);
    expect(after.you.hand).toHaveLength(11);
    expect(after.drawnCardId).toBeNull();
  });
});

describe('standard-hand3 layDown', () => {
  /** Draws the scripted teal 7 so the step is 'play' and the set is complete. */
  function inPlayStep(): GameClient {
    const client = createFakeGameClient('standard-hand3');
    client.draw('pile');
    return client;
  }

  it('moves a valid set of 4 and run of 4 into you.melds', () => {
    const client = inPlayStep();
    const hand = client.view().you.hand;
    const set = [
      findCard(hand, 'color', { kind: 'number', value: 7, color: 'amber' }),
      findCard(hand, 'color', { kind: 'number', value: 7, color: 'violet' }),
      findCard(hand, 'color', { kind: 'number', value: 7, color: 'teal' }),
      findCard(hand, 'color', { kind: 'wild' }),
    ];
    const run = [
      findCard(hand, 'color', { kind: 'number', value: 9, color: 'teal' }),
      findCard(hand, 'color', { kind: 'number', value: 10, color: 'coral' }),
      findCard(hand, 'color', { kind: 'number', value: 11, color: 'amber' }),
      findCard(hand, 'color', { kind: 'number', value: 12, color: 'violet' }),
    ];

    const result = client.layDown([
      { cardIds: set.map((card) => card.id) },
      { cardIds: run.map((card) => card.id) },
    ]);

    expect(result.ok).toBe(true);
    const after = client.view();
    expect(after.you.laidDown).toBe(true);
    expect(after.you.melds).toHaveLength(2);
    expect(after.you.melds[0]!.kind).toBe('set');
    expect(after.you.melds[0]!.value).toBe(7);
    expect(after.you.melds[1]!.kind).toBe('run');
    expect(after.you.melds[1]!.start).toBe(9);
    expect(after.you.melds[1]!.end).toBe(12);
    expect(after.you.hand).toHaveLength(4); // 12 - 8 cards laid down
    expect(after.step).toBe('play'); // the turn continues: discard next
  });

  it('refuses a run with a gap and changes nothing', () => {
    const client = inPlayStep();
    const hand = client.view().you.hand;
    const before = client.view();
    const set = [
      findCard(hand, 'color', { kind: 'number', value: 7, color: 'amber' }),
      findCard(hand, 'color', { kind: 'number', value: 7, color: 'violet' }),
      findCard(hand, 'color', { kind: 'number', value: 7, color: 'teal' }),
      findCard(hand, 'color', { kind: 'wild' }),
    ];
    // A "run" 2, 9, 10, 11: the gap makes it invalid.
    const gapped = [
      findCard(hand, 'color', { kind: 'number', value: 2, color: 'amber' }),
      findCard(hand, 'color', { kind: 'number', value: 9, color: 'teal' }),
      findCard(hand, 'color', { kind: 'number', value: 10, color: 'coral' }),
      findCard(hand, 'color', { kind: 'number', value: 11, color: 'amber' }),
    ];

    const result = client.layDown([
      { cardIds: set.map((card) => card.id) },
      { cardIds: gapped.map((card) => card.id) },
    ]);

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.group).toBe(1);
      expect(result.error.error).toBe('not-consecutive');
    }
    expect(client.view()).toBe(before); // nothing changed, no new view
    expect(before.you.laidDown).toBe(false);
    expect(before.you.melds).toHaveLength(0);
    expect(before.you.hand).toHaveLength(12);
  });

  it('refuses a lay down in the draw step and after laidDown', () => {
    const fresh = createFakeGameClient('standard-hand3');
    const inDraw = fresh.layDown([]);
    expect(inDraw.ok).toBe(false);
    if (!inDraw.ok) {
      expect(inDraw.error.error).toBe('wrong-step');
    }

    const client = inPlayStep();
    const hand = client.view().you.hand;
    const set = [
      findCard(hand, 'color', { kind: 'number', value: 7, color: 'amber' }),
      findCard(hand, 'color', { kind: 'number', value: 7, color: 'violet' }),
      findCard(hand, 'color', { kind: 'number', value: 7, color: 'teal' }),
      findCard(hand, 'color', { kind: 'wild' }),
    ];
    const run = [
      findCard(hand, 'color', { kind: 'number', value: 9, color: 'teal' }),
      findCard(hand, 'color', { kind: 'number', value: 10, color: 'coral' }),
      findCard(hand, 'color', { kind: 'number', value: 11, color: 'amber' }),
      findCard(hand, 'color', { kind: 'number', value: 12, color: 'violet' }),
    ];
    expect(
      client.layDown([
        { cardIds: set.map((card) => card.id) },
        { cardIds: run.map((card) => card.id) },
      ]).ok,
    ).toBe(true);

    const again = client.layDown([]);
    expect(again.ok).toBe(false);
    if (!again.ok) {
      expect(again.error.error).toBe('already-laid-down');
    }
  });

  it('refuses a lay down whose group count does not match the milestone', () => {
    const client = inPlayStep();
    const hand = client.view().you.hand;
    const before = client.view();
    const set = [
      findCard(hand, 'color', { kind: 'number', value: 7, color: 'amber' }),
      findCard(hand, 'color', { kind: 'number', value: 7, color: 'violet' }),
      findCard(hand, 'color', { kind: 'number', value: 7, color: 'teal' }),
      findCard(hand, 'color', { kind: 'wild' }),
    ];

    // Milestone 3 is "1 set of 4 + 1 run of 4": it needs exactly two groups.
    const empty = client.layDown([]);
    expect(empty.ok).toBe(false);
    if (!empty.ok) {
      expect(empty.error.group).toBe(-1);
      expect(empty.error.error).toBe('wrong-group-count');
    }

    const single = client.layDown([{ cardIds: set.map((card) => card.id) }]);
    expect(single.ok).toBe(false);
    if (!single.ok) {
      expect(single.error.group).toBe(-1);
      expect(single.error.error).toBe('wrong-group-count');
    }

    expect(client.view()).toBe(before); // nothing changed, no new view
    expect(before.you.laidDown).toBe(false);
  });
});

describe('standard-hand3 hit', () => {
  /** Draws the scripted teal 7 and lays the milestone down, so a hit is
   *  allowed. A coral 8 and a second wild are added to the hand: they stay
   *  in it after the lay down. */
  function inPlayStep(): GameClient {
    const client = createChangedClient((scene) => {
      const spares = [
        spareCard(scene, { kind: 'number', value: 8, color: 'coral' }),
        spareCard(scene, { kind: 'wild' }),
      ];
      return { ...scene, you: { ...scene.you, hand: [...scene.you.hand, ...spares] } };
    });
    client.draw('pile');
    layDownMilestone(client);
    return client;
  }

  it('moves a legal hit from the hand onto the opponent meld and notifies', () => {
    const client = inPlayStep();
    const hand = client.view().you.hand;
    // The amber 2 fits the low end of Mira's run of 7 (3 to 9).
    const two = findCard(hand, 'color', { kind: 'number', value: 2, color: 'amber' });
    const before = client.view();
    const listener = vi.fn();
    client.subscribe(listener);

    const result = client.hit(two.id, 1, 0);

    expect(result.ok).toBe(true);
    expect(listener).toHaveBeenCalledTimes(1);
    const after = client.view();
    expect(after).not.toBe(before); // a new view object
    expect(before.you.hand).toHaveLength(6); // the old view never mutates
    expect(after.you.hand).toHaveLength(5);
    expect(after.you.hand.some((card) => card.id === two.id)).toBe(false);
    const meld = after.opponents[0]!.melds[0]!;
    expect(meld.kind).toBe('run');
    expect(meld.start).toBe(2); // the run grew at the low end
    expect(meld.end).toBe(9);
    expect(meld.cards).toHaveLength(8);
    expect(after.step).toBe('play'); // the turn continues
  });

  it('joins a wild face at the end the hit picks', () => {
    const client = inPlayStep();
    const wild = findCard(client.view().you.hand, 'color', { kind: 'wild' });

    const result = client.hit(wild.id, 1, 0, 'low');

    expect(result.ok).toBe(true);
    const meld = client.view().opponents[0]!.melds[0]!;
    // Without `end` the wild would have joined the high end, making 10.
    expect(meld.start).toBe(2);
    expect(meld.end).toBe(9);
    expect(meld.cards).toHaveLength(8);
  });

  it('routes the hit by the owner seat', () => {
    const client = inPlayStep();
    const two = findCard(client.view().you.hand, 'color', {
      kind: 'number',
      value: 2,
      color: 'amber',
    });
    // Meld 0 of seat 0 is your set of 7s, meld 0 of seat 1 Mira's run.
    expect(client.hit(two.id, 0, 0)).toEqual({ ok: false, error: 'card-does-not-fit' });
    expect(client.hit(two.id, 1, 0).ok).toBe(true);
  });

  it('moves a legal hit from the hand onto your own meld', () => {
    const client = inPlayStep();
    const eight = findCard(client.view().you.hand, 'color', {
      kind: 'number',
      value: 8,
      color: 'coral',
    });
    const before = client.view();
    const listener = vi.fn();
    client.subscribe(listener);

    const result = client.hit(eight.id, 0, 1);

    expect(result.ok).toBe(true);
    expect(listener).toHaveBeenCalledTimes(1);
    const after = client.view();
    const run = after.you.melds[1]!;
    expect(run.start).toBe(8);
    expect(run.end).toBe(12);
    expect(run.cards).toHaveLength(5);
    expect(after.you.melds[0]).toEqual(before.you.melds[0]);
    expect(after.you.hand).toHaveLength(before.you.hand.length - 1);
    expect(after.you.hand.some((card) => card.id === eight.id)).toBe(false);
    expect(after.opponents[0]!.melds).toEqual(before.opponents[0]!.melds);
    expect(after.step).toBe('play');
  });

  it('refuses a hit before your milestone is down and changes nothing', () => {
    const client = createFakeGameClient('standard-hand3');
    client.draw('pile');
    const two = findCard(client.view().you.hand, 'color', {
      kind: 'number',
      value: 2,
      color: 'amber',
    });
    const before = client.view();

    expect(client.hit(two.id, 1, 0)).toEqual({ ok: false, error: 'must-lay-down-first' });
    expect(client.view()).toBe(before);
  });

  it('ends the turn when the hit empties the hand', () => {
    // The milestone cards and a coral 8 only: the hit goes out.
    const client = createChangedClient((scene) => {
      const hand = [
        ...[0, 1, 2, 3, 4, 5, 6].map((index) => scene.you.hand[index]!),
        spareCard(scene, { kind: 'number', value: 8, color: 'coral' }),
      ];
      return { ...scene, you: { ...scene.you, hand } };
    });
    client.draw('pile');
    layDownMilestone(client);
    const last = client.view().you.hand[0]!;

    expect(client.hit(last.id, 0, 1).ok).toBe(true);

    const after = client.view();
    expect(after.you.hand).toHaveLength(0);
    expect(after.step).toBe('done');
    expect(after.drawnCardId).toBeNull();
  });

  it('returns the engine error and changes nothing on an illegal hit', () => {
    const client = inPlayStep();
    const five = findCard(client.view().you.hand, 'color', {
      kind: 'number',
      value: 5,
      color: 'teal',
    });
    const before = client.view();
    const listener = vi.fn();
    client.subscribe(listener);

    // The teal 5 fits neither end of the run of 7 (3 to 9).
    const result = client.hit(five.id, 1, 0);

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error).toBe('card-does-not-fit');
    }
    expect(listener).not.toHaveBeenCalled();
    expect(client.view()).toBe(before);
    expect(before.opponents[0]!.melds[0]!.cards).toHaveLength(7);
    expect(before.you.hand).toHaveLength(6);
  });

  it('refuses a hit outside the play step', () => {
    const fresh = createFakeGameClient('standard-hand3');
    const inDraw = fresh.hit(fresh.view().you.hand[0]!.id, 1, 0);
    expect(inDraw.ok).toBe(false);
    if (!inDraw.ok) {
      expect(inDraw.error).toBe('wrong-step');
    }

    const client = inPlayStep();
    client.discard(client.view().you.hand[0]!.id); // step 'done'
    const inDone = client.hit(client.view().you.hand[0]!.id, 1, 0);
    expect(inDone.ok).toBe(false);
    if (!inDone.ok) {
      expect(inDone.error).toBe('wrong-step');
    }
  });

  it('reports unknown-card for a card that is not in the hand', () => {
    const client = inPlayStep();
    const before = client.view();

    const result = client.hit(9999, 1, 0);

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error).toBe('unknown-card');
    }
    expect(client.view()).toBe(before); // nothing changed, no new view
  });
});

describe('you.progress', () => {
  /** Checks the contract of the progress: one group per requirement, every
   *  count within its requirement's size, and the counts plus the cards away
   *  making up the whole milestone. */
  function expectProgressAddsUp(view: ReturnType<GameClient['view']>): void {
    const progress = view.you.progress;
    const { milestones } = getProfile(view.mode);
    const milestone = milestones[view.you.milestone - 1]!;
    expect(progress.milestone).toBe(view.you.milestone);
    expect(progress.total).toBe(milestones.length);
    expect(progress.label).toBe(milestone.label);
    expect(progress.groups).toHaveLength(milestone.requirements.length);
    let placed = 0;
    milestone.requirements.forEach((requirement, index) => {
      expect(progress.groups[index]!.requirement).toEqual(requirement);
      const have = progress.groups[index]!.have;
      expect(have).toBeGreaterThanOrEqual(0);
      expect(have).toBeLessThanOrEqual(requirement.size);
      placed += have;
    });
    expect(placed + progress.away).toBe(
      milestone.requirements.reduce((sum, requirement) => sum + requirement.size, 0),
    );
  }

  it('reports the engine plan for the hand of the scene', () => {
    const view = createFakeGameClient('standard-hand3').view();
    expectProgressAddsUp(view);
    // Two 7s and a wild for the set of 4, and 9, 10, 11, 12 for the run.
    expect(view.you.progress.groups.map((group) => group.have)).toEqual([3, 4]);
    expect(view.you.progress.away).toBe(1);
  });

  it('follows the hand when a card is drawn', () => {
    const client = createFakeGameClient('standard-hand3');
    expect(client.view().you.progress.away).toBe(1);

    // The scripted draw is a teal 7, which completes the set of 4.
    client.draw('pile');
    const view = client.view();
    expectProgressAddsUp(view);
    expect(view.you.progress.away).toBe(0);
    expect(view.you.progress.groups.map((group) => group.have)).toEqual([4, 4]);
  });

  it('follows the hand when a card is discarded', () => {
    const client = createFakeGameClient('standard-hand3');
    client.draw('pile');
    const drawn = client.view().drawnCardId!;

    client.discard(drawn);
    const view = client.view();
    expectProgressAddsUp(view);
    // The drawn 7 was the card that completed the set: it is away again.
    expect(view.you.progress.away).toBe(1);
  });

  it('reads the hand from the side in play', () => {
    const view = createFakeGameClient('flip-wild').view();
    expect(view.side).toBe('wild');
    expectProgressAddsUp(view);
  });

  it('keeps the progress of an old view when the hand changes', () => {
    const client = createFakeGameClient('standard-hand3');
    const before = client.view();
    client.draw('pile');
    expect(before.you.progress.away).toBe(1);
    expect(client.view().you.progress.away).toBe(0);
  });
});

describe('flip-wild', () => {
  it('shows the wild side and the other side of the opponent hand', () => {
    const view = createFakeGameClient('flip-wild').view();
    expect(view.mode).toBe('flip');
    expect(view.handNumber).toBe(2);
    expect(view.side).toBe('wild');
    expect(view.you.hand).toHaveLength(10);
    expect(view.opponents[0]!.otherSide).toHaveLength(view.opponents[0]!.handCount);
    expect(view.opponents[0]!.otherSide).toHaveLength(8);
    expect(view.lastEvent).toBe('Mira flipped it');
    // Every card of your hand is a Flip card seen from the wild side.
    for (const card of view.you.hand) {
      expect(card.back).not.toBeNull();
      const face = faceOf(card, 'wild');
      expect(face.kind === 'number' || face.kind === 'wild').toBe(true);
    }
  });

  it('carries the other side of the draw pile top card', () => {
    const view = createFakeGameClient('flip-wild').view();
    // docs/design/Flip.dc.html draws a teal 9 under the draw pile: the other
    // side of its top card, on the color side while the wild side is in play.
    expect(view.drawTopOtherSide).toEqual({ kind: 'number', value: 9, color: 'teal', flip: false });
  });

  it('fills milestone 3 with a wild-side color run and a set', () => {
    // The wild side of the Flip deck: numbers carry no color, so the color
    // run takes any consecutive numbers and the color is picked when the
    // cards are laid down (DESIGN.md 5). The hand fills the milestone with
    // a color run of 4-5 and a set of 9, 9 and a wild star, so the panel
    // reads "Ready to lay down" as docs/design/Flip.dc.html draws it.
    const view = createFakeGameClient('flip-wild').view();
    expect(view.you.progress.away).toBe(0);
    expect(view.you.progress.groups.map((group) => group.have)).toEqual([2, 3]);
  });

  it('carries no draw pile other side outside Flip', () => {
    expect(createFakeGameClient('standard-hand3').view().drawTopOtherSide).toBeNull();
    expect(createFakeGameClient('standard-win').view().drawTopOtherSide).toBeNull();
  });
});

describe('view().connection and the turn deadline', () => {
  it('reports every player connected, but the first opponent of an away scene', () => {
    for (const sceneId of Object.keys(SCENES)) {
      const view = createFakeGameClient(sceneId).view();
      expect(view.connection).toEqual({
        you: 'connected',
        opponents: view.opponents.map((_, index) =>
          index === 0 && sceneId.endsWith('-away') ? 'reconnecting' : 'connected',
        ),
      });
    }
  });

  it('serves a deadline that is over only in the scenes of a waiting game', () => {
    for (const sceneId of Object.keys(SCENES)) {
      const view = createFakeGameClient(sceneId).view();
      const waiting = sceneId === 'standard-late' || sceneId === 'standard-waiting';
      expect(view.deadline).toBe(waiting ? 0 : null);
      expect(view.paused).toBe(false);
    }
  });

  it('ends a waiting scene on a claim, and no other', () => {
    for (const sceneId of ['standard-hand3', 'standard-late']) {
      const client = createFakeGameClient(sceneId);
      client.claimTimeout();
      expect(client.result()).toBeNull();
    }
    const client = createFakeGameClient('standard-waiting');
    client.claimTimeout();
    expect(client.result()).toMatchObject({ winner: 0, endReason: 'timeout-forfeit' });
  });
});

describe('result()', () => {
  it('is null while the game runs', () => {
    expect(createFakeGameClient('standard-hand3').result()).toBeNull();
    expect(createFakeGameClient('flip-wild').result()).toBeNull();
  });

  it('returns the end state of standard-win', async () => {
    const client = createFakeGameClient('standard-win');
    const result = client.result();
    expect(result).not.toBeNull();
    expect(result?.winner).toBe(0);
    expect(result?.hands).toHaveLength(9);
    expect(result?.minutes).toBe(31);
    expect(result?.rating?.change).toBe(14);
    // The hand totals are the penalty points both players carry.
    const view = client.view();
    const youTotal = result?.hands.reduce((sum, hand) => sum + hand.you, 0);
    const opponentTotal = result?.hands.reduce((sum, hand) => sum + hand.opponents[0]!, 0);
    expect(youTotal).toBe(view.you.points);
    expect(opponentTotal).toBe(view.opponents[0]!.points);
    // The player rows carry the same totals, with the design's avatars and
    // milestone counts.
    expect(result?.players).toHaveLength(2);
    expect(result?.players[0]).toMatchObject({
      name: 'You',
      initials: 'AR',
      milestonesDone: 10,
      points: youTotal,
    });
    expect(result?.players[1]).toMatchObject({
      name: 'Mira K.',
      initials: 'MK',
      milestonesDone: 9,
      points: opponentTotal,
    });
    // The rating before and after differ by the change.
    expect(result?.rating?.before).toBe(1602);
    expect(result!.rating!.after).toBe(result!.rating!.before + result!.rating!.change);
    // The six KPI tiles and the fair shuffle proof of the design.
    expect(result?.kpis).toHaveLength(6);
    expect(result?.kpis.map((kpi) => kpi.label)).toEqual([
      'Avg turn',
      'Hands won',
      'Hits',
      'Blocks played',
      'Wilds used',
      'Milestones',
    ]);
    await expect(checkShuffle(result!.fairShuffle)).resolves.toBe('match');
  });
});

describe('resign()', () => {
  it('sets a result with the opponent as winner', () => {
    const client = createFakeGameClient('standard-hand3');
    expect(client.result()).toBeNull();
    const listener = vi.fn();
    client.subscribe(listener);

    client.resign();

    expect(listener).toHaveBeenCalledTimes(1);
    const result = client.result();
    expect(result).not.toBeNull();
    expect(result?.winner).toBe(1);
    // The game is over: the step refuses further moves.
    expect(client.view().step).toBe('done');
  });

  it('derives the opponent initials from the name', () => {
    const client = createChangedClient((scene) => ({
      ...scene,
      opponents: [{ ...scene.opponents[0]!, name: 'Jo de Vries' }],
    }));

    client.resign();

    expect(client.result()?.players[1]).toMatchObject({ name: 'Jo de Vries', initials: 'JD' });
  });

  it('keeps an emoji whole in the initials', () => {
    expect(initials('\u{1F3B2} bo')).toBe('\u{1F3B2}B');
  });

  it('is ignored when the game is already over', () => {
    const client = createFakeGameClient('standard-win');
    const before = client.result();
    const listener = vi.fn();
    client.subscribe(listener);

    client.resign();

    expect(listener).not.toHaveBeenCalled();
    expect(client.result()).toBe(before);
    expect(client.result()?.winner).toBe(0);
  });
});

describe('arrangement()', () => {
  it('returns the scripted arrangement of standard-hand3', () => {
    const client = createFakeGameClient('standard-hand3');
    const arrangement = client.arrangement();
    expect(arrangement).not.toBeNull();
    // Milestone 3 has two requirements: the set of 4 and the run of 4.
    expect(arrangement).toHaveLength(2);
    // The set of 4 takes three cards of the hand plus the scripted teal 7,
    // which is not in the hand until the draw.
    const handIds = new Set(client.view().you.hand.map((card) => card.id));
    const setGroup = arrangement?.[0] ?? [];
    expect(setGroup).toHaveLength(4);
    expect(setGroup.filter((id) => handIds.has(id))).toHaveLength(3);
    // The run of 4 takes three cards of the hand; the amber 11 stays out.
    expect(arrangement?.[1]).toHaveLength(3);
    expect(arrangement?.[1]?.every((id) => handIds.has(id))).toBe(true);
  });

  it('returns a copy that does not touch the client', () => {
    const client = createFakeGameClient('standard-hand3');
    const first = client.arrangement();
    first?.[0]?.push(999999);
    expect(client.arrangement()?.[0]).not.toContain(999999);
  });

  it('is null for the scenes without an arrangement', () => {
    expect(createFakeGameClient('flip-wild').arrangement()).toBeNull();
    expect(createFakeGameClient('standard-win').arrangement()).toBeNull();
  });
});

describe('card conservation', () => {
  it('keeps hand + melds + discard + draw constant across scripted actions', () => {
    const client = createFakeGameClient('standard-hand3');
    const start = cardCount(client);

    client.draw('pile');
    expect(cardCount(client)).toBe(start);

    const hand = client.view().you.hand;
    const set = [
      findCard(hand, 'color', { kind: 'number', value: 7, color: 'amber' }),
      findCard(hand, 'color', { kind: 'number', value: 7, color: 'violet' }),
      findCard(hand, 'color', { kind: 'number', value: 7, color: 'teal' }),
      findCard(hand, 'color', { kind: 'wild' }),
    ];
    const run = [
      findCard(hand, 'color', { kind: 'number', value: 9, color: 'teal' }),
      findCard(hand, 'color', { kind: 'number', value: 10, color: 'coral' }),
      findCard(hand, 'color', { kind: 'number', value: 11, color: 'amber' }),
      findCard(hand, 'color', { kind: 'number', value: 12, color: 'violet' }),
    ];
    client.layDown([
      { cardIds: set.map((card) => card.id) },
      { cardIds: run.map((card) => card.id) },
    ]);
    expect(cardCount(client)).toBe(start);

    const discardCard = client.view().you.hand[0]!;
    client.discard(discardCard.id);
    expect(cardCount(client)).toBe(start);
  });

  it('keeps the count constant when drawing from the discard', () => {
    const client = createFakeGameClient('standard-hand3');
    const start = cardCount(client);
    client.draw('discard');
    expect(cardCount(client)).toBe(start);
  });
});

describe('subscribers', () => {
  it('notifies subscribers with a new view object on every change', () => {
    const client = createFakeGameClient('standard-hand3');
    const listener = vi.fn();
    const unsubscribe = client.subscribe(listener);

    client.draw('pile');
    expect(listener).toHaveBeenCalledTimes(1);
    const afterDraw = client.view();

    const card = afterDraw.you.hand[0]!;
    client.discard(card.id);
    expect(listener).toHaveBeenCalledTimes(2);
    const afterDiscard = client.view();
    expect(afterDiscard).not.toBe(afterDraw);

    unsubscribe();
    // Step is 'done' now; a refused call does not notify.
    client.discard(card.id);
    expect(listener).toHaveBeenCalledTimes(2);
  });
});

describe('useGameView', () => {
  it('subscribes and re-renders on every change', () => {
    const client = createFakeGameClient('standard-hand3');
    const wrapper = ({ children }: { children: ReactNode }) =>
      createElement(GameContext.Provider, { value: client }, children);
    const { result } = renderHook(() => useGameView(), { wrapper });

    expect(result.current.step).toBe('draw');

    act(() => {
      client.draw('pile');
    });

    expect(result.current.step).toBe('play');
    expect(result.current.you.hand).toHaveLength(12);

    act(() => {
      client.discard(result.current.you.hand[0]!.id);
    });

    expect(result.current.step).toBe('done');
  });

  it('throws outside a provider with a client', () => {
    expect(() => renderHook(() => useGameView())).toThrow(/GameContext/);
  });
});

describe('onlyOpponent', () => {
  it('gives the one opponent of a duel', () => {
    expect(onlyOpponent(['Mira'])).toBe('Mira');
  });

  it.each([[[]], [['Mira', 'Jo']]])('refuses %j', (opponents) => {
    expect(() => onlyOpponent(opponents)).toThrow('a duel has 1 opponent');
  });
});

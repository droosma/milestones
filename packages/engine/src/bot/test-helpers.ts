// Card, meld and view builders shared by the bot tests. Test-only: this
// module is not part of the public API and is not exported from index.ts.
// Every built card gets its own id from a module-level counter; ids only need
// to be unique within one test.

import { expect } from 'vitest';

import { type MeldGroup } from '../actions.js';
import { type Card, type CardId, type Color } from '../cards.js';
import { type MeldRequirement, formMeld } from '../melds.js';
import { type ProfileId } from '../profiles.js';
import { type PlayerView, type PublicPlayer, type ViewMeld, type VisibleCard } from '../view.js';

let nextCardId = 0;

export function bestCpuMs(rounds: number, work: () => void): number {
  let best = Number.POSITIVE_INFINITY;
  for (let round = 0; round < rounds; round++) {
    const start = process.cpuUsage();
    work();
    const used = process.cpuUsage(start);
    best = Math.min(best, (used.user + used.system) / 1000);
  }
  return best;
}

// Hand builders: a VisibleCard is the id plus the face that lies up, which is
// all the bot sees.
export const num = (color: Color | null, value: number): VisibleCard => ({
  id: nextCardId++,
  face: { kind: 'number', value, color, flip: false },
});
export const star = (color: Color | null = null): VisibleCard => ({
  id: nextCardId++,
  face: { kind: 'wild', color, flip: false },
});
export const block = (): VisibleCard => ({ id: nextCardId++, face: { kind: 'block' } });

/** A meld on the table, as the view carries it: the cards with the faces that
 *  lie up, and the fields of the laid meld. */
export const meld = (
  kind: ViewMeld['kind'],
  cards: VisibleCard[],
  fields: Pick<ViewMeld, 'value' | 'color' | 'start' | 'end'>,
): ViewMeld => ({ kind, cards, faces: cards.map((card) => card.face), ...fields });

export const set = (cards: VisibleCard[], value: number): ViewMeld =>
  meld('set', cards, { value, color: null, start: null, end: null });

export const run = (cards: VisibleCard[], start: number, end: number): ViewMeld =>
  meld('run', cards, { value: null, color: null, start, end });

export const colorRun = (
  color: Color,
  cards: VisibleCard[],
  start: number,
  end: number,
): ViewMeld => meld('colorRun', cards, { value: null, color, start, end });

export type Setup = {
  hand: VisibleCard[];
  discardTop?: VisibleCard | null;
  laidDown?: boolean;
  melds?: ViewMeld[]; // the bot's own melds on the table
  opponentMelds?: ViewMeld[];
  profileId?: ProfileId;
  milestone?: number; // index into the profile's milestone list
  you?: 0 | 1;
  step?: 'draw' | 'play';
};

/** A hand-built view: the bot is a pure unit on views, so the tests build the
 *  PlayerView directly instead of playing a game. */
export function viewOf(setup: Setup): PlayerView {
  const you = setup.you ?? 0;
  const step = setup.step ?? 'play';
  const discardTop = setup.discardTop ?? null;
  const publicPlayerOf = (handCount: number, over: Partial<PublicPlayer>): PublicPlayer => ({
    handCount,
    milestone: 0,
    laidDown: false,
    melds: [],
    penalty: 0,
    ...over,
  });
  const me = publicPlayerOf(setup.hand.length, {
    milestone: setup.milestone ?? 0,
    laidDown: setup.laidDown ?? false,
    melds: setup.melds ?? [],
  });
  const opponent = publicPlayerOf(5, { melds: setup.opponentMelds ?? [] });
  return {
    profileId: setup.profileId ?? 'standard',
    you,
    side: 'color',
    hand: setup.hand,
    opponentOtherSide: null,
    drawTopOtherSide: null,
    players: you === 0 ? [me, opponent] : [opponent, me],
    discardTop,
    discardCount: discardTop === null ? 0 : 1,
    drawCount: 20,
    current: you,
    step,
    handNumber: 1,
    handStarter: 0,
    suddenDeath: false,
    status: 'playing',
    winner: null,
    endReason: null,
  };
}

/** Rebuilds the cards of a group from the hand and checks the group against
 *  its requirement with formMeld, the way applyLayDown would. */
export function expectGroupIsLayDown(
  group: MeldGroup,
  requirement: MeldRequirement,
  hand: readonly VisibleCard[],
): void {
  const byId = new Map<CardId, VisibleCard>(hand.map((card) => [card.id, card]));
  const cards: Card[] = group.cardIds.map((cardId) => {
    const visible = byId.get(cardId);
    if (visible === undefined) {
      throw new Error(`group references card ${cardId} that is not in the hand`);
    }
    return { id: visible.id, front: visible.face, back: null };
  });
  const options = group.runStart === undefined ? undefined : { runStart: group.runStart };
  const formed = formMeld(requirement, cards, 'color', options);
  if (!formed.ok) {
    throw new Error(`group does not form its meld: ${formed.error}`);
  }
  expect(formed.ok).toBe(true);
}

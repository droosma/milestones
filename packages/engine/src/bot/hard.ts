// The Hard bot: Normal that looks ahead and at what the opponent needs. It
// keeps the cards with the most ways forward, does not discard a card that
// fits their laid groups or what they picked up, holds a Block for a good
// moment, and finds the hits that let it go out. Pure: no I/O and no state.

import { type Action } from '../actions.js';
import { type Card, type Color, type Face, createDeck, faceOf, penaltyPoints } from '../cards.js';
import { type RunEnd, canHit, hit, hitPair, pairHits } from '../hits.js';
import { type LaidMeld } from '../melds.js';
import { type Milestone, getProfile } from '../profiles.js';
import { type PlayerIndex, otherSeats } from '../state.js';
import { type PlayerView, type VisibleCard } from '../view.js';
import { chooseDraw } from './draw.js';
import { toCard, toLaidMeld } from './laid.js';
import { type BotMemory } from './level.js';
import { choosePlay } from './play.js';
import { currentMilestoneForView, planMilestone } from './plan.js';
import { blockTarget, nextPlayer } from './table.js';

/** An opponent with this many cards or fewer is close to going out. */
const FEW_CARDS = 4;
/** For how many level cards the ways forward are counted, which keeps a move
 *  quick. */
const LOOK_AHEAD = 8;

export function chooseHard(view: PlayerView, memory: BotMemory): Action {
  // Normal's draw is good enough.
  if (view.step === 'draw') {
    return chooseDraw(view);
  }
  if (view.players[view.you]!.laidDown) {
    const out = goingOut(view);
    if (out !== null) {
      return out;
    }
  }
  return choosePlay(view) ?? discardFor(view, memory);
}

/** Rates a hand for the milestone of the view: `missingOf` is the number of
 *  cards still missing, `outsOf` how many cards of the deck would lower it. */
function outlookOf(view: PlayerView) {
  const milestone = currentMilestoneForView(view);
  const faces = drawableFaces(view, milestone);
  const seen = new Map<string, number>();
  const missingOf = (hand: readonly VisibleCard[]): number => {
    const key = hand
      .map((card) => faceKey(card.face))
      .sort()
      .join();
    let missing = seen.get(key);
    if (missing === undefined) {
      missing = planMilestone(hand, milestone).missing;
      seen.set(key, missing);
    }
    return missing;
  };
  const outsOf = (hand: readonly VisibleCard[]): number => {
    const missing = missingOf(hand);
    return faces
      .filter(({ face }) => missing > 0 && missingOf([...hand, { id: -1, face }]) < missing)
      .reduce((outs, { count }) => outs + count, 0);
  };
  return { missingOf, outsOf };
}

const faceKey = (face: Face): string =>
  face.kind === 'number' ? `${face.value}${face.color}` : `${face.kind}`;

/** The number faces of the side in play with how often the deck holds them.
 *  A milestone that names no color reads no color, so those count as one. */
function drawableFaces(view: PlayerView, milestone: Milestone): { face: Face; count: number }[] {
  const colored = milestone.requirements.some(
    ({ kind }) => kind === 'color' || kind === 'colorRun',
  );
  const faces = new Map<string, { face: Face; count: number }>();
  for (const card of createDeck(getProfile(view.profileId).deck)) {
    const face = faceOf(card, view.side);
    if (face.kind !== 'number') {
      continue;
    }
    const color: Color | null = colored ? face.color : null;
    const key = `${face.value}${color}`;
    const entry = faces.get(key);
    if (entry === undefined) {
      faces.set(key, { face: { ...face, color }, count: 1 });
    } else {
      entry.count += 1;
    }
  }
  return [...faces.values()];
}

/** How much the next player gains from `card` on top of the discard pile: 2 when
 *  they can hit it on the table, 1 when it goes with what they picked up. */
function dangerOf(view: PlayerView, memory: BotMemory): (card: VisibleCard) => number {
  const them = view.players[nextPlayer(view)]!;
  const melds = view.players.flatMap((player) => player.melds).map(toLaidMeld);
  const { milestones } = getProfile(view.profileId);
  const milestone = milestones[them.milestone]!;
  const theirs = them.melds.map(toLaidMeld);
  const held = memory.pickedUp;
  return (card) => {
    // Once laid down they can hit every meld; before that, a card that fits
    // their groups is one they can use later.
    const fits = (them.laidDown ? melds : theirs).some((meld) =>
      canHit(meld, toCard(card), view.side),
    );
    if (fits) {
      return 2;
    }
    if (them.laidDown || held.length === 0) {
      return 0;
    }
    return held.some((taken) => goesWith(taken.face, card.face, milestone)) ? 1 : 0;
  };
}

/** Whether the two number faces can share a meld of the milestone, close
 *  enough to each other to be worth collecting. */
function goesWith(taken: Face, face: Face, milestone: Milestone): boolean {
  if (taken.kind !== 'number' || face.kind !== 'number') {
    return false;
  }
  const apart = Math.abs(taken.value - face.value);
  const sameColor = taken.color === face.color;
  return milestone.requirements.some(({ kind }) => {
    switch (kind) {
      case 'set':
        return apart === 0;
      case 'pairRun':
        return apart <= 1;
      case 'run':
        return apart === 1;
      case 'colorRun':
        return apart === 1 && sameColor;
      case 'color':
        return sameColor;
      case 'oddRun':
        return apart === 2 && face.value % 2 === 1;
      case 'evenRun':
        return apart === 2 && face.value % 2 === 0;
      case 'odd':
        return taken.value % 2 === 1 && face.value % 2 === 1;
      case 'even':
        return taken.value % 2 === 0 && face.value % 2 === 0;
    }
  });
}

/** Whether a discarded Block, which gives another turn, is worth most now:
 *  the opponent is about to score, or the extra turn can finish something. */
function goodMomentForBlock(view: PlayerView): boolean {
  const me = view.players[view.you]!;
  // The player the Block would hit; between two, the opponent.
  const them = view.players[blockTarget(view) ?? nextPlayer(view)]!;
  return (
    me.laidDown ||
    them.laidDown ||
    them.handCount <= FEW_CARDS ||
    view.hand.length <= 2 ||
    planMilestone(view.hand, currentMilestoneForView(view)).missing <= 1
  );
}

/** The discard: a Block at a good moment, else the card whose loss leaves the
 *  best hand, among those the one that helps the opponent least. */
function discardFor(view: PlayerView, memory: BotMemory): Action {
  const { hand } = view;
  const block = hand.find((card) => card.face.kind === 'block');
  if (block !== undefined && goodMomentForBlock(view)) {
    return { type: 'discard', cardId: block.id };
  }
  const numbers = hand.filter((card) => card.face.kind === 'number');
  // Only Blocks and wilds: a Block goes before a wild.
  const candidates = numbers.length > 0 ? numbers : [block ?? hand[0]!];
  const laidDown = view.players[view.you]!.laidDown;
  const outlook = laidDown ? null : outlookOf(view);
  const danger = dangerOf(view, memory);
  const scoring = getProfile(view.profileId).scoring;

  const without = (card: VisibleCard) => hand.filter((held) => held.id !== card.id);
  // Lower is better, compared place by place. The ways forward are counted
  // last, and only for the cards that are still level: they cost the most.
  const rated = candidates.map((card) => ({
    card,
    score: [outlook?.missingOf(without(card)) ?? 0, danger(card)],
  }));
  const least = rated.reduce((best, next) => (isLower(next.score, best.score) ? next : best));
  const level = rated
    .filter((next) => !isLower(least.score, next.score))
    .sort((a, b) => penaltyPoints(b.card.face, scoring) - penaltyPoints(a.card.face, scoring))
    .slice(0, LOOK_AHEAD)
    .map(({ card }) => ({
      card,
      score: [-(outlook?.outsOf(without(card)) ?? 0), -penaltyPoints(card.face, scoring)],
    }));
  const best = level.reduce((best, next) => (isLower(next.score, best.score) ? next : best));
  return { type: 'discard', cardId: best.card.id };
}

function isLower(a: readonly number[], b: readonly number[]): boolean {
  const index = a.findIndex((value, i) => value !== b[i]);
  return index !== -1 && a[index]! < b[index]!;
}

type Hit = Extract<Action, { type: 'hit' }>;
type Table = { owner: PlayerIndex; meldIndex: number; meld: LaidMeld }[];

/** The search stops after this many positions, which keeps a move quick. */
const SEARCH_LIMIT = 2000;

/** The first of the hits that leave at most one card, the last discard, or
 *  null when there are none. Unlike the plain hits it tries every order and
 *  both ends of a run for a wild. */
function goingOut(view: PlayerView): Hit | null {
  const owners = [view.you, ...otherSeats(view.you, view.players.length)];
  const table: Table = owners.flatMap((owner) =>
    view.players[owner]!.melds.map((meld, meldIndex) => ({
      owner,
      meldIndex,
      meld: toLaidMeld(meld),
    })),
  );
  let budget = SEARCH_LIMIT;
  const search = (hand: readonly Card[], melds: Table): Hit[] | null => {
    if (hand.length === 0 || (hand.length === 1 && budget < SEARCH_LIMIT)) {
      return [];
    }
    for (const card of hand) {
      for (const [index, { owner, meldIndex, meld }] of melds.entries()) {
        const moves: { action: Hit; next: LaidMeld }[] = [];
        const move = { type: 'hit', cardId: card.id, owner, meldIndex } as const;
        const ends: (RunEnd | undefined)[] =
          faceOf(card, view.side).kind === 'wild' ? ['high', 'low'] : [undefined];
        for (const end of ends) {
          const result = hit(meld, card, view.side, end);
          if (result.ok) {
            moves.push({ action: end ? { ...move, end } : move, next: result.value });
          }
        }
        for (const { partnerId } of pairHits(meld, card, hand, view.side)) {
          const partner = hand.find((held) => held.id === partnerId)!;
          const result = hitPair(meld, [card, partner], view.side);
          if (result.ok) {
            moves.push({ action: { ...move, secondCardId: partnerId }, next: result.value });
          }
        }
        for (const { action, next } of moves) {
          if (budget-- <= 0) {
            return null;
          }
          const rest = hand.filter(
            (held) => held.id !== action.cardId && held.id !== action.secondCardId,
          );
          const after = search(rest, melds.with(index, { owner, meldIndex, meld: next }));
          if (after !== null) {
            return [action, ...after];
          }
        }
      }
    }
    return null;
  };
  // With one card left already, the discard goes out.
  return view.hand.length < 2 ? null : (search(view.hand.map(toCard), table)?.[0] ?? null);
}

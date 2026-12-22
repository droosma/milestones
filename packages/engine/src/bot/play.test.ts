import { describe, expect, it } from 'vitest';

import { type MeldGroup } from '../actions.js';
import { type Milestone, getProfile } from '../profiles.js';
import { type PlayerView, type VisibleCard } from '../view.js';
import { choosePlay } from './play.js';
import {
  block,
  colorRun,
  expectGroupIsLayDown,
  num,
  run,
  set,
  star,
  viewOf,
} from './test-helpers.js';

/** The milestone the view's player must lay down, read the way
 *  `currentMilestoneForView` reads it. */
function milestoneFor(view: PlayerView): Milestone {
  const { milestones } = getProfile(view.profileId);
  return milestones[view.players[view.you]!.milestone]!;
}

/** Checks every group of a lay-down against the milestone's requirements, in
 *  order. */
function expectLayDownIsMilestone(
  groups: MeldGroup[] | null,
  milestone: Milestone,
  hand: readonly VisibleCard[],
): void {
  expect(groups).not.toBeNull();
  if (groups === null) {
    return;
  }
  expect(groups).toHaveLength(milestone.requirements.length);
  groups.forEach((group, index) => {
    expectGroupIsLayDown(group, milestone.requirements[index]!, hand);
  });
}

describe('choosePlay', () => {
  it('lays down a complete milestone', () => {
    // Standard milestone 1 is 2 sets of 3: the hand holds both sets plus two
    // cards the plan leaves for later.
    const hand: VisibleCard[] = [
      num('amber', 7),
      num('teal', 7),
      num('violet', 7),
      num('amber', 3),
      num('teal', 3),
      num('coral', 3),
      num('amber', 10),
      num('teal', 2),
    ];
    const view = viewOf({ hand });
    const action = choosePlay(view);
    expect(action).not.toBeNull();
    if (action === null || action.type !== 'layDown') {
      return;
    }
    expectLayDownIsMilestone(action.groups, milestoneFor(view), hand);

    // The lay-down uses exactly the six 7s and 3s; the 10 and the 2 stay.
    const laidIds = action.groups.flatMap((group) => group.cardIds).sort((a, b) => a - b);
    const setIds = hand
      .filter((card) => card.face.kind === 'number' && [7, 3].includes(card.face.value))
      .map((card) => card.id)
      .sort((a, b) => a - b);
    expect(laidIds).toEqual(setIds);
  });

  it('lays down when the whole hand completes the milestone', () => {
    // Every card goes down with the milestone, which also goes out.
    const hand: VisibleCard[] = [
      num('amber', 7),
      num('teal', 7),
      num('violet', 7),
      num('amber', 3),
      num('teal', 3),
      num('coral', 3),
    ];
    const view = viewOf({ hand });
    const action = choosePlay(view);
    expect(action).not.toBeNull();
    if (action === null || action.type !== 'layDown') {
      return;
    }
    expectLayDownIsMilestone(action.groups, milestoneFor(view), hand);
    const laidIds = action.groups.flatMap((group) => group.cardIds).sort((a, b) => a - b);
    expect(laidIds).toEqual(hand.map((card) => card.id).sort((a, b) => a - b));
  });

  it('lays down an Express milestone with a wild', () => {
    // Express milestone 1 is 4 odd: three odd number cards and a wild face.
    const hand: VisibleCard[] = [num('amber', 1), num('teal', 3), num('violet', 5), star()];
    const view = viewOf({ hand, profileId: 'express' });
    expect(milestoneFor(view).label).toBe('4 odd');
    const action = choosePlay(view);
    expect(action).not.toBeNull();
    if (action === null || action.type !== 'layDown') {
      return;
    }
    expectLayDownIsMilestone(action.groups, milestoneFor(view), hand);
  });

  it('does not lay down while the milestone is incomplete', () => {
    // Two 7s miss one card for two sets of 3, so the plan has no groups. The
    // 6 fits the opponent's run, but a hit needs the milestone down first.
    const view = viewOf({
      hand: [num('amber', 7), num('teal', 7), num('coral', 6)],
      opponentMelds: [run([num('amber', 3), num('teal', 4), num('violet', 5)], 3, 5)],
    });
    expect(choosePlay(view)).toBeNull();
  });

  it('hits its own set once laid down', () => {
    const five = num('violet', 5);
    const view = viewOf({
      hand: [five],
      laidDown: true,
      melds: [set([num('amber', 5), num('teal', 5)], 5)],
    });
    expect(choosePlay(view)).toEqual({ type: 'hit', cardId: five.id, owner: 0, meldIndex: 0 });
  });

  it('walks past an own meld that does not fit', () => {
    const two = num('coral', 2);
    const view = viewOf({
      hand: [two],
      laidDown: true,
      melds: [
        set([num('amber', 7), num('teal', 7)], 7),
        run([num('amber', 3), num('teal', 4)], 3, 4),
      ],
    });
    // The 2 does not fit the set of 7s but extends the run 3, 4 at its low
    // end, the second own meld.
    expect(choosePlay(view)).toEqual({ type: 'hit', cardId: two.id, owner: 0, meldIndex: 1 });
  });

  it("hits the opponent's meld when nothing own fits", () => {
    const six = num('coral', 6);
    const view = viewOf({
      hand: [six],
      laidDown: true,
      melds: [set([num('amber', 7), num('teal', 7)], 7)],
      opponentMelds: [run([num('amber', 3), num('teal', 4), num('violet', 5)], 3, 5)],
    });
    expect(choosePlay(view)).toEqual({ type: 'hit', cardId: six.id, owner: 1, meldIndex: 0 });
  });

  it('prefers its own meld when one card fits both', () => {
    const seven = num('coral', 7);
    const view = viewOf({
      hand: [seven],
      laidDown: true,
      melds: [set([num('amber', 7), num('teal', 7), num('violet', 7)], 7)],
      opponentMelds: [run([num('amber', 4), num('teal', 5), num('violet', 6)], 4, 6)],
    });
    // The 7 fits the own set of 7s and the high end of the opponent's run;
    // the own meld comes first.
    expect(choosePlay(view)).toEqual({ type: 'hit', cardId: seven.id, owner: 0, meldIndex: 0 });
  });

  it('reads the bot melds from the view player, not from seat 0', () => {
    const six = num('coral', 6);
    const view = viewOf({
      hand: [six],
      laidDown: true,
      melds: [set([num('amber', 7), num('teal', 7)], 7)],
      opponentMelds: [run([num('amber', 3), num('teal', 4), num('violet', 5)], 3, 5)],
      you: 1,
    });
    // The bot is player 1 here; the fitting meld belongs to player 0.
    expect(choosePlay(view)).toEqual({ type: 'hit', cardId: six.id, owner: 0, meldIndex: 0 });
  });

  it('prefers number faces before wild faces', () => {
    const wild = star();
    const five = num('coral', 5);
    const view = viewOf({
      hand: [wild, five],
      laidDown: true,
      melds: [set([num('amber', 5), num('teal', 5)], 5)],
    });
    // Both cards fit the own set of 5s; the wild lies first in the hand but
    // the number face is hit first.
    expect(choosePlay(view)).toEqual({ type: 'hit', cardId: five.id, owner: 0, meldIndex: 0 });
  });

  it('hits with a wild and empties the hand', () => {
    // The wild joins the high end of the run and empties the hand, which
    // goes out: no card is left to keep for the discard.
    const view = viewOf({
      hand: [star()],
      laidDown: true,
      melds: [run([num('amber', 3), num('teal', 4), num('violet', 5)], 3, 5)],
    });
    expect(choosePlay(view)).toEqual({
      type: 'hit',
      cardId: view.hand[0]!.id,
      owner: 0,
      meldIndex: 0,
    });
  });

  it('keeps one card for the discard', () => {
    const five = num('violet', 5);
    const view = viewOf({
      hand: [five, num('coral', 9)],
      laidDown: true,
      melds: [set([num('amber', 5), num('teal', 5)], 5)],
    });
    // The 5 hits the own set; the 9 stays for the discard.
    expect(choosePlay(view)).toEqual({ type: 'hit', cardId: five.id, owner: 0, meldIndex: 0 });
  });

  it('a wild of the wrong color does not hit a color run', () => {
    const view = viewOf({
      hand: [star('coral')],
      laidDown: true,
      melds: [colorRun('amber', [num('amber', 3), num('amber', 4), num('amber', 5)], 3, 5)],
    });
    expect(choosePlay(view)).toBeNull();
  });

  it('an any-color wild hits a color run', () => {
    const view = viewOf({
      hand: [star()],
      laidDown: true,
      melds: [colorRun('amber', [num('amber', 3), num('amber', 4), num('amber', 5)], 3, 5)],
    });
    expect(choosePlay(view)).toEqual({
      type: 'hit',
      cardId: view.hand[0]!.id,
      owner: 0,
      meldIndex: 0,
    });
  });

  it('returns null when laid down and nothing fits', () => {
    const view = viewOf({
      hand: [num('coral', 9)],
      laidDown: true,
      melds: [set([num('amber', 7), num('teal', 7)], 7)],
      opponentMelds: [run([num('amber', 3), num('teal', 4), num('violet', 5)], 3, 5)],
    });
    expect(choosePlay(view)).toBeNull();
  });

  it('never hits with a Block', () => {
    const view = viewOf({
      hand: [block()],
      laidDown: true,
      melds: [set([num('amber', 5), num('teal', 5)], 5)],
    });
    expect(choosePlay(view)).toBeNull();
  });

  it('skips a Block that lies before a fitting card', () => {
    const five = num('violet', 5);
    const view = viewOf({
      hand: [block(), five],
      laidDown: true,
      melds: [set([num('amber', 5), num('teal', 5)], 5)],
    });
    expect(choosePlay(view)).toEqual({ type: 'hit', cardId: five.id, owner: 0, meldIndex: 0 });
  });
});

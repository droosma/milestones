import { describe, expect, it } from 'vitest';

import { type MeldGroup } from '../actions.js';
import { type Card, type CardId, type Color } from '../cards.js';
import { type MeldRequirement, formMeld } from '../melds.js';
import { type Milestone, type ProfileId, getProfile } from '../profiles.js';
import { newGame } from '../state.js';
import { type VisibleCard, viewFor } from '../view.js';
import { currentMilestoneForView, planMilestone } from './plan.js';

// Hand builders: a VisibleCard is the id plus the face that lies up, which is
// all the plan sees. Ids come from a file-local counter so they are unique
// within the file.
let nextCardId = 0;
const num = (color: Color | null, value: number): VisibleCard => ({
  id: nextCardId++,
  face: { kind: 'number', value, color, flip: false },
});
const star = (color: Color | null = null): VisibleCard => ({
  id: nextCardId++,
  face: { kind: 'wild', color, flip: false },
});

function milestoneOf(profileId: ProfileId, id: number): Milestone {
  const milestone = getProfile(profileId).milestones.find((m) => m.id === id);
  if (milestone === undefined) {
    throw new Error(`profile ${profileId} has no milestone ${id}`);
  }
  return milestone;
}

/** Rebuilds the cards of a group from the hand and checks the group against
 *  its requirement with formMeld, the way applyLayDown would. */
function expectGroupIsLayDown(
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

/** Checks the contract of `placed`: one count per requirement, never more
 *  than the requirement's size, and the counts plus `missing` making up the
 *  whole milestone. A caller that shows one figure per requirement needs this
 *  to add up without working out the fitting rules itself. */
function expectPlacedAddsUp(plan: ReturnType<typeof planMilestone>, milestone: Milestone): void {
  expect(plan.placed).toHaveLength(milestone.requirements.length);
  let placed = 0;
  milestone.requirements.forEach((requirement, index) => {
    const have = plan.placed[index]!;
    expect(have).toBeGreaterThanOrEqual(0);
    expect(have).toBeLessThanOrEqual(requirement.size);
    placed += have;
  });
  expect(placed + plan.missing).toBe(
    milestone.requirements.reduce((sum, requirement) => sum + requirement.size, 0),
  );
}

/** Checks every group of a complete plan against the milestone's
 *  requirements, in order. */
function expectPlanIsLayDown(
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

describe('planMilestone', () => {
  it('finds two complete sets of 3 (Standard 1)', () => {
    const hand: VisibleCard[] = [
      num('amber', 7),
      num('teal', 7),
      num('violet', 7),
      num('amber', 3),
      num('teal', 3),
      num('coral', 3),
      num('amber', 1),
      num('teal', 2),
      num('violet', 4),
      num('coral', 5),
    ];
    const milestone = milestoneOf('standard', 1);
    const plan = planMilestone(hand, milestone);

    expect(plan.missing).toBe(0);
    expect(plan.groups).not.toBeNull();
    expectPlanIsLayDown(plan.groups, milestone, hand);

    // The lay-down uses exactly the six 7s and 3s.
    const laidIds = plan.groups!.flatMap((group) => group.cardIds);
    const setIds = hand.filter(
      (card) => card.face.kind === 'number' && [7, 3].includes(card.face.value),
    );
    expect(laidIds.sort((a, b) => a - b)).toEqual(
      setIds.map((card) => card.id).sort((a, b) => a - b),
    );
  });

  it('misses one card for two sets of 3 with a single wild (Standard 1)', () => {
    const hand: VisibleCard[] = [
      num('amber', 7),
      num('teal', 7),
      num('amber', 3),
      num('teal', 3),
      star(),
      num('violet', 1),
      num('coral', 2),
      num('amber', 4),
      num('teal', 6),
      num('violet', 8),
    ];
    const milestone = milestoneOf('standard', 1);
    const plan = planMilestone(hand, milestone);

    expect(plan.missing).toBe(1);
    expect(plan.groups).toBeNull();
    // The plan keeps the two 7s, the two 3s and the wild.
    const useful = new Set(plan.useful);
    for (const card of hand.slice(0, 5)) {
      expect(useful.has(card.id)).toBe(true);
    }
  });

  it('finds a run of 7 starting at 2 (Standard 4)', () => {
    const hand: VisibleCard[] = [
      num('amber', 2),
      num('teal', 3),
      num('violet', 4),
      num('coral', 5),
      num('amber', 6),
      num('teal', 7),
      num('violet', 8),
    ];
    const milestone = milestoneOf('standard', 4);
    const plan = planMilestone(hand, milestone);

    expect(plan.missing).toBe(0);
    expect(plan.groups).not.toBeNull();
    expectPlanIsLayDown(plan.groups, milestone, hand);
    expect(plan.groups![0]!.runStart).toBe(2);
  });

  it('finds four odd cards (Express 1)', () => {
    const hand: VisibleCard[] = [
      num('amber', 1),
      num('teal', 3),
      num('violet', 9),
      num('coral', 11),
      num('amber', 4),
    ];
    const milestone = milestoneOf('express', 1);
    const plan = planMilestone(hand, milestone);

    expect(plan.missing).toBe(0);
    expect(plan.groups).not.toBeNull();
    expectPlanIsLayDown(plan.groups, milestone, hand);
    // The even 4 is not part of the odd group.
    const laidIds = plan.groups![0]!.cardIds;
    expect(laidIds).not.toContain(hand[4]!.id);
    expect(laidIds).toHaveLength(4);
  });

  it('finds four even cards (Express 3)', () => {
    const hand: VisibleCard[] = [
      num('amber', 2),
      num('teal', 4),
      num('violet', 6),
      num('coral', 8),
      num('amber', 1),
    ];
    const milestone = milestoneOf('express', 3);
    const plan = planMilestone(hand, milestone);

    expect(plan.missing).toBe(0);
    expect(plan.groups).not.toBeNull();
    expectPlanIsLayDown(plan.groups, milestone, hand);
    // The odd 1 is not part of the even group.
    const laidIds = plan.groups![0]!.cardIds;
    expect(laidIds).not.toContain(hand[4]!.id);
    expect(laidIds).toHaveLength(4);
  });

  it('misses one card for a run of 2 pairs (Express 4)', () => {
    const hand: VisibleCard[] = [
      num('amber', 6),
      num('teal', 6),
      num('violet', 7),
      num('coral', 2),
      num('amber', 9),
    ];
    const milestone = milestoneOf('express', 4);
    const plan = planMilestone(hand, milestone);

    expect(plan.missing).toBe(1);
    expect(plan.groups).toBeNull();
  });

  it('finds an odd run of 4 that does not start at the lowest odd value (Express 8)', () => {
    // The odd run is 3-5-7-9, so it starts at 3, not 1. Generating the starts
    // must step by 2 and visit every odd start; trying only the lowest would
    // miss this run and report a card missing.
    const hand: VisibleCard[] = [
      num('amber', 3),
      num('teal', 5),
      num('violet', 7),
      num('coral', 9),
      num('amber', 2),
      num('teal', 4),
    ];
    const milestone = milestoneOf('express', 8);
    const plan = planMilestone(hand, milestone);

    expect(plan.missing).toBe(0);
    expect(plan.groups).not.toBeNull();
    expect(plan.groups![0]!.runStart).toBe(3);
    expectPlanIsLayDown(plan.groups, milestone, hand);
  });

  it('finds an even run of 4 that does not start at the lowest even value (Express 9)', () => {
    // The even run is 4-6-8-10, so it starts at 4, not 2.
    const hand: VisibleCard[] = [
      num('amber', 4),
      num('teal', 6),
      num('violet', 8),
      num('coral', 10),
      num('amber', 3),
      num('teal', 1),
    ];
    const milestone = milestoneOf('express', 9);
    const plan = planMilestone(hand, milestone);

    expect(plan.missing).toBe(0);
    expect(plan.groups).not.toBeNull();
    expect(plan.groups![0]!.runStart).toBe(4);
    expectPlanIsLayDown(plan.groups, milestone, hand);
  });

  it('finds a color run of 2 plus a set of 2 (Flip 2)', () => {
    const hand: VisibleCard[] = [
      num('teal', 4),
      num('teal', 5),
      num('amber', 9),
      num('violet', 9),
      num('coral', 1),
      num('amber', 2),
    ];
    const milestone = milestoneOf('flip', 2);
    const plan = planMilestone(hand, milestone);

    expect(plan.missing).toBe(0);
    expect(plan.groups).not.toBeNull();
    expectPlanIsLayDown(plan.groups, milestone, hand);
  });

  it('finds the complete lay-down when both requirements compete for cards (Flip 2)', () => {
    // The color run of 2 and the set of 2 both want the 4s: the color run takes
    // teal-4 and teal-5, so the set must draw amber-4 and violet-4 instead of
    // the first 4s in hand order. A planner that gives each shape only one card
    // subset reports a card missing here.
    const hand: VisibleCard[] = [num('teal', 4), num('teal', 5), num('amber', 4), num('violet', 4)];
    const milestone = milestoneOf('flip', 2);
    const plan = planMilestone(hand, milestone);

    expect(plan.missing).toBe(0);
    expect(plan.groups).not.toBeNull();
    expectPlanIsLayDown(plan.groups, milestone, hand);
    // The lay-down uses all four cards.
    expect([...plan.useful].sort((a, b) => a - b)).toEqual(
      hand.map((card) => card.id).sort((a, b) => a - b),
    );
  });

  it('finds two sets when both demand the same value (Standard 1, six 7s)', () => {
    // Two sets of 3 both draw from the six 7s. Each set must take a disjoint
    // three of them; giving the set shape only one subset makes the second set
    // collide and report cards missing.
    const hand: VisibleCard[] = [
      num('amber', 7),
      num('teal', 7),
      num('violet', 7),
      num('coral', 7),
      num('amber', 7),
      num('teal', 7),
      num('violet', 2),
      num('coral', 3),
      num('amber', 4),
      num('teal', 5),
    ];
    const milestone = milestoneOf('standard', 1);
    const plan = planMilestone(hand, milestone);

    expect(plan.missing).toBe(0);
    expect(plan.groups).not.toBeNull();
    expectPlanIsLayDown(plan.groups, milestone, hand);
    // The lay-down is exactly the six 7s.
    const laidIds = plan.groups!.flatMap((group) => group.cardIds);
    const sevens = hand.filter((card) => card.face.kind === 'number' && card.face.value === 7);
    expect(laidIds.sort((a, b) => a - b)).toEqual(
      sevens.map((card) => card.id).sort((a, b) => a - b),
    );
  });

  it('keeps the wilds and misses one for two sets of 3 with one number card and five wilds (Standard 1)', () => {
    // One number card and five wilds seed only one of the two sets; the other
    // set has no number card to fall back on. The plan keeps the number card
    // and all five wilds and reports the one printed number still missing,
    // instead of dropping every card because one requirement has no number
    // card.
    const hand: VisibleCard[] = [num('amber', 7), star(), star(), star(), star(), star()];
    const milestone = milestoneOf('standard', 1);
    const plan = planMilestone(hand, milestone);

    expect(plan.missing).toBe(1);
    expect(plan.groups).toBeNull();
    // The plan uses the number card and all five wilds.
    expect(plan.useful.sort((a, b) => a - b)).toEqual(
      hand.map((card) => card.id).sort((a, b) => a - b),
    );
  });

  it('keeps the wilds and misses one for four odd with four wilds and two evens (Express 1)', () => {
    // No odd card is in the hand, so the odd requirement gets no number card.
    // The wilds fill its slots, but a meld needs at least one printed number,
    // so one card stays missing and the wilds stay useful.
    const hand: VisibleCard[] = [star(), star(), star(), star(), num('amber', 2), num('teal', 4)];
    const milestone = milestoneOf('express', 1);
    const plan = planMilestone(hand, milestone);

    expect(plan.missing).toBe(1);
    expect(plan.groups).toBeNull();
    // The plan uses the four wilds and neither even.
    expect(plan.useful.sort((a, b) => a - b)).toEqual(
      hand
        .slice(0, 4)
        .map((card) => card.id)
        .sort((a, b) => a - b),
    );
  });

  it('keeps the odd cards and misses the whole even requirement for an odd+even milestone', () => {
    // The four odd cards complete the odd requirement; no card can seed the
    // even requirement, so it falls back to empty slots and reports its whole
    // size as missing while the plan keeps the odd cards.
    const milestone: Milestone = {
      id: 99,
      label: '4 odd + 4 even',
      requirements: [
        { kind: 'odd', size: 4 },
        { kind: 'even', size: 4 },
      ],
    };
    const hand: VisibleCard[] = [
      num('amber', 1),
      num('teal', 3),
      num('violet', 9),
      num('coral', 11),
    ];
    const plan = planMilestone(hand, milestone);

    const evenSize = milestone.requirements[1]!.size;
    expect(plan.missing).toBe(evenSize);
    expect(plan.groups).toBeNull();
    // The plan uses the four odd cards.
    expect(plan.useful.sort((a, b) => a - b)).toEqual(
      hand.map((card) => card.id).sort((a, b) => a - b),
    );
  });

  it('scores the fallback the same whichever order the requirements come in', () => {
    // The odd requirement has no number card and falls back, and the hand
    // holds fewer wilds (4) than empty slots (6). A planner that lets the
    // matching fill the fallback slots first scores the fallback as fully
    // wild-filled and overstates the missing cards; the best plan moves one
    // wild to an open even slot. The score must not depend on the order of the
    // requirements.
    const oddFirst: Milestone = {
      id: 98,
      label: '4 odd + 4 even',
      requirements: [
        { kind: 'odd', size: 4 },
        { kind: 'even', size: 4 },
      ],
    };
    const evenFirst: Milestone = {
      id: 99,
      label: '4 even + 4 odd',
      requirements: [
        { kind: 'even', size: 4 },
        { kind: 'odd', size: 4 },
      ],
    };
    const hand: VisibleCard[] = [num('amber', 2), num('teal', 4), star(), star(), star(), star()];

    const oddPlan = planMilestone(hand, oddFirst);
    const evenPlan = planMilestone(hand, evenFirst);

    // The two evens and four wilds fill six slots; the odd fallback reserves
    // one slot for its printed number, so two cards stay missing either way.
    expect(oddPlan.missing).toBe(2);
    expect(evenPlan.missing).toBe(2);
    expect(oddPlan.groups).toBeNull();
    expect(evenPlan.groups).toBeNull();
    // The plan keeps the two evens and all four wilds.
    const useful = new Set(oddPlan.useful);
    for (const card of hand) {
      expect(useful.has(card.id)).toBe(true);
    }
  });

  it('pins a color fallback to one color and never fills it with another color wild', () => {
    // No number card can seed the color group, so it falls back. The hand
    // holds one amber and one teal wild: a color meld takes one color, so the
    // best plan keeps one wild and misses two, where an unpinned fallback
    // would count both wilds and miss only one.
    const milestone: Milestone = {
      id: 97,
      label: 'color group of 3',
      requirements: [{ kind: 'color', size: 3 }],
    };
    const amberWild = star('amber');
    const tealWild = star('teal');
    const hand: VisibleCard[] = [amberWild, tealWild];
    const plan = planMilestone(hand, milestone);

    expect(plan.missing).toBe(2);
    expect(plan.groups).toBeNull();
    // The plan keeps the wild of the winning color and not the other one: the
    // teal wild can never fill an amber meld.
    expect(plan.useful).toHaveLength(1);
    expect(plan.useful).not.toContain(tealWild.id);
  });

  it('never reports missing 0 without a lay-down the rules accept', () => {
    // Express 1 wants 4 odd cards. The hand holds four wilds and two evens, so
    // no odd group can carry a printed number and no complete lay-down exists.
    // The contract is that missing is 0 only when groups is the lay-down, so a
    // wild-only group must never come back as missing 0 with null groups.
    const hand: VisibleCard[] = [star(), star(), star(), star(), num('amber', 2), num('teal', 4)];
    const milestone = milestoneOf('express', 1);
    const plan = planMilestone(hand, milestone);

    if (plan.missing === 0) {
      expect(plan.groups).not.toBeNull();
    }
    expect(plan.groups).toBeNull();
    expect(plan.missing).toBeGreaterThan(0);
  });

  it('keeps the six teal cards for 7 of one color but misses one (Standard 8)', () => {
    const teal = [
      num('teal', 1),
      num('teal', 2),
      num('teal', 3),
      num('teal', 4),
      num('teal', 5),
      num('teal', 6),
    ];
    const hand: VisibleCard[] = [
      ...teal,
      num('amber', 7),
      num('amber', 8),
      num('amber', 9),
      num('amber', 10),
    ];
    const milestone = milestoneOf('standard', 8);
    const plan = planMilestone(hand, milestone);

    expect(plan.missing).toBe(1);
    expect(plan.groups).toBeNull();
    // useful holds exactly the six teal cards.
    expect(plan.useful.sort((a, b) => a - b)).toEqual(
      teal.map((card) => card.id).sort((a, b) => a - b),
    );
  });

  it('will not fill a color-run slot with a wild of another color', () => {
    // The teal run of 2 holds teal-4 and needs one more teal; the only wild
    // is coral, so the run stays one card short even though a wild is held.
    const hand: VisibleCard[] = [
      num('teal', 4),
      star('coral'),
      num('amber', 9),
      num('violet', 9),
      num('amber', 1),
      num('violet', 3),
    ];
    const milestone = milestoneOf('flip', 2);
    const plan = planMilestone(hand, milestone);

    expect(plan.missing).toBe(1);
    expect(plan.groups).toBeNull();
  });

  it('fills a color-run slot with a wild of the matching color', () => {
    // Same shape, but the wild is teal, so it completes the teal run.
    const hand: VisibleCard[] = [
      num('teal', 4),
      star('teal'),
      num('amber', 9),
      num('violet', 9),
      num('amber', 1),
      num('violet', 3),
    ];
    const milestone = milestoneOf('flip', 2);
    const plan = planMilestone(hand, milestone);

    expect(plan.missing).toBe(0);
    expect(plan.groups).not.toBeNull();
    expectPlanIsLayDown(plan.groups, milestone, hand);
  });

  it('is deterministic for the same hand', () => {
    const hand: VisibleCard[] = [
      num('amber', 7),
      num('teal', 7),
      num('violet', 7),
      num('amber', 3),
      num('teal', 3),
      num('coral', 3),
      star(),
      num('amber', 1),
    ];
    const milestone = milestoneOf('standard', 1);
    const first = planMilestone(hand, milestone);
    const second = planMilestone(hand, milestone);
    expect(second).toEqual(first);
  });

  it('counts the cards it places in each requirement (Standard 3)', () => {
    // The hand of docs/design/Main.dc.html: two 7s and a wild for the set of
    // 4, and 9, 10, 11, 12 for the run of 4. One card stays away.
    const hand: VisibleCard[] = [
      num('amber', 7),
      num('violet', 7),
      star(),
      num('teal', 9),
      num('coral', 10),
      num('amber', 11),
      num('violet', 12),
      num('coral', 3),
      num('teal', 5),
      num('amber', 2),
    ];
    const milestone = milestoneOf('standard', 3);
    const plan = planMilestone(hand, milestone);

    expect(plan.missing).toBe(1);
    expect(plan.placed).toEqual([3, 4]);
    expectPlacedAddsUp(plan, milestone);
  });

  it('counts the wilds it places in a requirement (Standard 1)', () => {
    // Two sets of 3 from two 7s, two 3s and a wild: the wild fills one slot
    // of the second set, which stays one card short.
    const hand: VisibleCard[] = [
      num('amber', 7),
      num('teal', 7),
      num('amber', 3),
      num('teal', 3),
      star(),
      num('violet', 1),
    ];
    const milestone = milestoneOf('standard', 1);
    const plan = planMilestone(hand, milestone);

    expect(plan.placed).toEqual([3, 2]);
    expect(plan.missing).toBe(1);
    expectPlacedAddsUp(plan, milestone);
  });

  it('counts every slot of a complete lay-down (Standard 4)', () => {
    const hand: VisibleCard[] = [
      num('amber', 2),
      num('teal', 3),
      num('violet', 4),
      num('coral', 5),
      num('amber', 6),
      num('teal', 7),
      num('violet', 8),
    ];
    const milestone = milestoneOf('standard', 4);
    const plan = planMilestone(hand, milestone);

    expect(plan.missing).toBe(0);
    expect(plan.placed).toEqual([7]);
    expectPlacedAddsUp(plan, milestone);
  });

  it('counts the wilds of a fallback and reserves its printed number (Express 1)', () => {
    // No odd number card, so the odd group falls back: three of its four
    // slots take wild faces and the fourth stays reserved for a printed
    // number, which is why the plan misses one card.
    const hand: VisibleCard[] = [star(), star(), star(), star(), num('amber', 2), num('teal', 4)];
    const milestone = milestoneOf('express', 1);
    const plan = planMilestone(hand, milestone);

    expect(plan.placed).toEqual([3]);
    expect(plan.missing).toBe(1);
    expectPlacedAddsUp(plan, milestone);
  });

  it('counts the cards of both requirements of an odd and even milestone', () => {
    // The four odd cards complete the odd requirement; the even requirement
    // has no number card and falls back to two wilds and its reserved number.
    const milestone: Milestone = {
      id: 99,
      label: '4 odd + 4 even',
      requirements: [
        { kind: 'odd', size: 4 },
        { kind: 'even', size: 4 },
      ],
    };
    const hand: VisibleCard[] = [
      num('amber', 1),
      num('teal', 3),
      num('violet', 9),
      num('coral', 11),
      star(),
      star(),
    ];
    const plan = planMilestone(hand, milestone);

    expect(plan.placed).toEqual([4, 2]);
    expect(plan.missing).toBe(2);
    expectPlacedAddsUp(plan, milestone);
  });

  it('plans an 11-card hand in under 5 ms per call', () => {
    const hand: VisibleCard[] = [
      num('teal', 3),
      num('teal', 4),
      num('teal', 5),
      num('amber', 6),
      num('teal', 6),
      num('violet', 7),
      num('coral', 7),
      num('amber', 8),
      num('teal', 9),
      star(),
      star('amber'),
    ];
    const milestone = milestoneOf('flip', 10);

    // Warm up the JIT, then time 100 calls.
    for (let i = 0; i < 25; i++) {
      planMilestone(hand, milestone);
    }
    const start = performance.now();
    for (let i = 0; i < 100; i++) {
      planMilestone(hand, milestone);
    }
    const perCall = (performance.now() - start) / 100;
    expect(perCall).toBeLessThan(5);
  });
});

describe('currentMilestoneForView', () => {
  it('returns the milestone at the view player index', () => {
    const state = newGame('standard', 'plan-test', 0);
    const view = viewFor(state, 0);
    expect(currentMilestoneForView(view)).toEqual(getProfile('standard').milestones[0]);
  });

  it('follows the player who has advanced', () => {
    const state = newGame('express', 'plan-test', 1);
    const advanced = {
      ...state,
      players: [state.players[0]!, { ...state.players[1]!, milestone: 3 }] as typeof state.players,
    };
    const view = viewFor(advanced, 1);
    expect(currentMilestoneForView(view)).toEqual(milestoneOf('express', 4));
  });
});

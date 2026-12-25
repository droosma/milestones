import { describe, expect, it } from 'vitest';

import { createFakeGameClient, type HandSummary, type TableView } from '../data/game';
import { momentsBetween } from './moments';

const base = createFakeGameClient('standard-hand3').view();
const view = (patch: Partial<TableView> = {}): TableView => ({ ...base, ...patch });
const laid = view({
  you: { ...base.you, laidDown: true },
  opponents: [{ ...base.opponents[0]!, laidDown: true }],
});
const score = { points: 5, total: 30, milestone: 3, advanced: false };
const summary: HandSummary = {
  handNumber: base.handNumber,
  wentOut: 0,
  byDiscard: true,
  you: score,
  opponents: [score],
  starter: 0,
  suddenDeath: false,
};

describe('momentsBetween', () => {
  it('names your lay down with its milestone, and the one of the opponent', () => {
    const before = view({ opponents: [{ ...base.opponents[0]!, laidDown: false }] });
    expect(momentsBetween(before, laid)).toEqual([
      { type: 'laid-down', who: 0, milestone: base.you.progress.milestone },
      { type: 'laid-down', who: 1 },
    ]);
    expect(momentsBetween(laid, { ...laid })).toEqual([]);
  });

  it('names each block once', () => {
    const first = view({ block: { at: 0, count: 1 } });
    expect(momentsBetween(base, first)).toEqual([{ type: 'blocked', who: 0 }]);
    expect(momentsBetween(first, { ...first })).toEqual([]);
    expect(momentsBetween(first, view({ block: { at: 0, count: 2 } }))).toHaveLength(1);
  });

  it('names your turn when the draw comes to you, also after the sheet of a hand', () => {
    expect(momentsBetween(view({ step: 'done' }), base)).toEqual([{ type: 'your-turn' }]);
    const covered = view({ handSummary: summary });
    expect(momentsBetween(covered, base)).toEqual([{ type: 'your-turn' }]);
    expect(momentsBetween(base, { ...base })).toEqual([]);
  });

  it('names the end of a hand once', () => {
    const next = view({ step: 'done', handNumber: base.handNumber + 1, handSummary: summary });
    expect(momentsBetween(view({ step: 'done' }), next)).toEqual([{ type: 'hand-end' }]);
    expect(momentsBetween(next, { ...next })).toEqual([]);
  });

  it('names the seat of who laid down in a group', () => {
    const before = createFakeGameClient('group-4').view();
    const [mira, ben, noor] = before.opponents;

    expect(
      momentsBetween(before, { ...before, opponents: [mira!, ben!, { ...noor!, laidDown: true }] }),
    ).toEqual([{ type: 'laid-down', who: 3 }]);
  });
});

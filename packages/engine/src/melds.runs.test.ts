import { describe, expect, it } from 'vitest';

import { formMeld, runGapValues } from './melds.js';
import { anyN, block, faceLabels, frontLabels, n, req, wild } from './test-helpers.js';

describe('formMeld run', () => {
  it('accepts four consecutive numbers in mixed colors', () => {
    const res = formMeld(
      req('run', 4),
      [n('amber', 3), n('teal', 4), n('violet', 5), n('coral', 6)],
      'color',
    );
    expect(res).toEqual({
      ok: true,
      value: expect.objectContaining({
        kind: 'run',
        start: 3,
        end: 6,
        color: null,
        value: null,
      }),
    });
    if (res.ok) {
      expect(frontLabels(res.value.cards)).toEqual(['amber-3', 'teal-4', 'violet-5', 'coral-6']);
    }
  });

  it('orders the cards from low to high', () => {
    const res = formMeld(
      req('run', 4),
      [n('amber', 6), n('teal', 4), n('violet', 3), n('coral', 5)],
      'color',
    );
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.value.start).toBe(3);
      expect(frontLabels(res.value.cards)).toEqual(['violet-3', 'teal-4', 'coral-5', 'amber-6']);
    }
  });

  it('lets a wild fill the gap', () => {
    const res = formMeld(
      req('run', 4),
      [n('amber', 3), wild(), n('teal', 5), n('violet', 6)],
      'color',
    );
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.value.start).toBe(3);
      expect(faceLabels(res.value.faces)).toEqual(['amber-3', 'wild', 'teal-5', 'violet-6']);
    }
  });

  it('picks the lowest start when the start is free', () => {
    const res = formMeld(req('run', 4), [n('amber', 5), n('teal', 6), wild(), wild()], 'color');
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.value.start).toBe(3);
      expect(res.value.end).toBe(6);
      expect(faceLabels(res.value.faces)).toEqual(['wild', 'wild', 'amber-5', 'teal-6']);
    }
  });

  it('honours a pinned run start', () => {
    const res = formMeld(req('run', 4), [n('amber', 5), n('teal', 6), wild(), wild()], 'color', {
      runStart: 5,
    });
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.value.start).toBe(5);
      expect(res.value.end).toBe(8);
      expect(faceLabels(res.value.faces)).toEqual(['amber-5', 'teal-6', 'wild', 'wild']);
    }
  });

  it('rejects a pinned start that does not cover the numbers', () => {
    const res = formMeld(req('run', 4), [n('amber', 5), n('teal', 6), wild(), wild()], 'color', {
      runStart: 9,
    });
    expect(res).toEqual({ ok: false, error: 'out-of-range' });
  });

  it('rejects a pinned start that is not a whole number', () => {
    const res = formMeld(req('run', 4), [n('amber', 4), n('teal', 5), wild(), wild()], 'color', {
      runStart: 3.5,
    });
    expect(res).toEqual({ ok: false, error: 'out-of-range' });
  });

  it('accepts a run that ends at 12', () => {
    const res = formMeld(
      req('run', 4),
      [n('amber', 10), n('teal', 11), n('violet', 12), wild()],
      'color',
    );
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.value.start).toBe(9);
      expect(res.value.end).toBe(12);
      expect(faceLabels(res.value.faces)).toEqual(['wild', 'amber-10', 'teal-11', 'violet-12']);
    }
  });

  it('rejects repeated number values', () => {
    const res = formMeld(
      req('run', 4),
      [n('amber', 3), n('teal', 4), n('violet', 4), n('coral', 5)],
      'color',
    );
    expect(res).toEqual({ ok: false, error: 'duplicate-value' });
  });

  it('rejects a gap too large for the run', () => {
    const res = formMeld(
      req('run', 4),
      [n('amber', 1), n('teal', 2), n('violet', 3), n('coral', 7)],
      'color',
    );
    expect(res).toEqual({ ok: false, error: 'not-consecutive' });
  });

  it('accepts a run of nine with a wild at the low end', () => {
    const cards = [2, 3, 4, 5, 6, 7, 8, 9].map((value) => n('amber', value));
    cards.push(wild());
    const res = formMeld(req('run', 9), cards, 'color');
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.value.start).toBe(1);
      expect(res.value.end).toBe(9);
      expect(res.value.faces[0]!.kind).toBe('wild');
    }
  });
});

describe('formMeld colorRun', () => {
  it('accepts three consecutive numbers of one color', () => {
    const res = formMeld(req('colorRun', 3), [n('teal', 4), n('teal', 5), n('teal', 6)], 'color');
    expect(res).toEqual({
      ok: true,
      value: expect.objectContaining({
        kind: 'colorRun',
        color: 'teal',
        start: 4,
        end: 6,
        value: null,
      }),
    });
  });

  it('rejects numbers of different colors', () => {
    const res = formMeld(req('colorRun', 3), [n('teal', 4), n('amber', 5), n('teal', 6)], 'color');
    expect(res).toEqual({ ok: false, error: 'mixed-colors' });
  });

  it('accepts a wild face fixed to the run color', () => {
    const res = formMeld(req('colorRun', 3), [n('teal', 4), wild('teal'), n('teal', 6)], 'color');
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.value.color).toBe('teal');
      expect(faceLabels(res.value.faces)).toEqual(['teal-4', 'teal-wild', 'teal-6']);
    }
  });

  it('rejects a wild face fixed to another color', () => {
    const res = formMeld(req('colorRun', 3), [n('teal', 4), wild('amber'), n('teal', 6)], 'color');
    expect(res).toEqual({ ok: false, error: 'mixed-colors' });
  });

  it('rejects a pinned start that is not a whole number', () => {
    const res = formMeld(req('colorRun', 3), [n('teal', 4), wild('teal'), n('teal', 6)], 'color', {
      runStart: 3.5,
    });
    expect(res).toEqual({ ok: false, error: 'out-of-range' });
  });

  it('reports color null when every face is color-free (Flip wild side)', () => {
    const res = formMeld(req('colorRun', 2), [anyN(4), anyN(5)], 'wild');
    expect(res).toEqual({
      ok: true,
      value: expect.objectContaining({
        kind: 'colorRun',
        color: null,
        start: 4,
        end: 5,
      }),
    });
  });

  it('takes the color from the fixed face when the rest are color-free', () => {
    const res = formMeld(req('colorRun', 3), [anyN(4), n('teal', 5), anyN(6)], 'color');
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.value.color).toBe('teal');
    }
  });
});

describe('formMeld oddRun', () => {
  it('accepts four consecutive odd numbers', () => {
    const res = formMeld(
      req('oddRun', 4),
      [n('amber', 1), n('teal', 3), n('violet', 5), n('coral', 7)],
      'color',
    );
    expect(res).toEqual({
      ok: true,
      value: expect.objectContaining({
        kind: 'oddRun',
        start: 1,
        end: 7,
        color: null,
        value: null,
      }),
    });
  });

  it('picks the lowest start that keeps the parity', () => {
    const res = formMeld(req('oddRun', 4), [n('amber', 3), n('teal', 7), wild(), wild()], 'color');
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.value.start).toBe(1);
      expect(res.value.end).toBe(7);
      expect(faceLabels(res.value.faces)).toEqual(['wild', 'amber-3', 'wild', 'teal-7']);
    }
  });

  it('rejects a number of the wrong parity', () => {
    const res = formMeld(
      req('oddRun', 4),
      [n('amber', 1), n('teal', 3), n('violet', 6), n('coral', 7)],
      'color',
    );
    expect(res).toEqual({ ok: false, error: 'wrong-parity' });
  });

  it('rejects a parity gap too large for the run', () => {
    const res = formMeld(
      req('oddRun', 4),
      [n('amber', 1), n('teal', 3), n('violet', 9), n('coral', 11)],
      'color',
    );
    expect(res).toEqual({ ok: false, error: 'not-consecutive' });
  });
});

describe('formMeld evenRun', () => {
  it('accepts four consecutive even numbers', () => {
    const res = formMeld(
      req('evenRun', 4),
      [n('amber', 6), n('teal', 8), n('violet', 10), n('coral', 12)],
      'color',
    );
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.value.start).toBe(6);
      expect(res.value.end).toBe(12);
    }
  });

  it('picks the lowest start when one number and three wilds are given', () => {
    const res = formMeld(req('evenRun', 4), [n('amber', 12), wild(), wild(), wild()], 'color');
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.value.start).toBe(6);
      expect(res.value.end).toBe(12);
      expect(faceLabels(res.value.faces)).toEqual(['wild', 'wild', 'wild', 'amber-12']);
    }
  });
});

describe('runGapValues', () => {
  it('names the value a short run still misses', () => {
    // The run of 4 holds the 9, 10 and 12: every fitting window misses the 11.
    expect(
      runGapValues(req('run', 4), [n('teal', 9), n('coral', 10), n('violet', 12)], 'color'),
    ).toEqual([11]);
  });

  it('names the gap of a run whose values do not fit', () => {
    // The run of 4 holds 3, 4, 6, 7: the window 3 to 7 misses the 5.
    expect(
      runGapValues(
        req('run', 4),
        [n('amber', 3), n('teal', 4), n('coral', 6), n('violet', 7)],
        'color',
      ),
    ).toEqual([5]);
  });

  it('names the gap of a color run like the one of a run', () => {
    expect(runGapValues(req('colorRun', 3), [n('amber', 4), n('amber', 6)], 'color')).toEqual([5]);
  });

  it('steps by 2 and pins the odd start for oddRun', () => {
    // The odd run of 3 holds the 3 and the 7: the window 3, 5, 7 misses the 5;
    // every other odd-start window misses two values.
    expect(runGapValues(req('oddRun', 3), [n('amber', 3), n('teal', 7)], 'color')).toEqual([5]);
  });

  it('steps by 2 and pins the even start for evenRun', () => {
    expect(runGapValues(req('evenRun', 3), [n('amber', 4), n('teal', 8)], 'color')).toEqual([6]);
  });

  it('takes the lowest start on a tie', () => {
    // The run of 2 holds the 1 and the 12: the window 1, 2 misses the 2 and
    // the window 11, 12 misses the 11, one miss each; the lowest start wins.
    expect(runGapValues(req('run', 2), [n('amber', 1), n('teal', 12)], 'color')).toEqual([2]);
    // The same tie among the odd starts of the odd run of 2: 1, 3 and 9, 11
    // each miss one value; the lowest start wins.
    expect(runGapValues(req('oddRun', 2), [n('amber', 1), n('teal', 11)], 'color')).toEqual([3]);
  });

  it('ignores the faces that are no number', () => {
    expect(
      runGapValues(req('run', 3), [n('amber', 4), wild(), n('teal', 6), block()], 'color'),
    ).toEqual([5]);
  });

  it('returns null for the kinds that are no run', () => {
    const cards = [n('amber', 4), n('teal', 6)];
    for (const kind of ['set', 'color', 'odd', 'even', 'pairRun'] as const) {
      expect(runGapValues(req(kind, 3), cards, 'color')).toBeNull();
    }
  });

  it('returns null when no card shows a number face', () => {
    // Without a number card there is no gap to name: the group needs cards.
    expect(runGapValues(req('run', 4), [], 'color')).toBeNull();
    expect(runGapValues(req('run', 4), [wild(), block()], 'color')).toBeNull();
  });

  it('reads the cards on the side in play', () => {
    // A double-sided card shows a number on the color side and a wild on the
    // wild side, so the gap exists on one side only.
    const card = {
      id: 900,
      front: { kind: 'number', value: 5, color: 'amber', flip: false },
      back: { kind: 'wild', color: null, flip: false },
    } as const;
    expect(runGapValues(req('run', 3), [card], 'color')).toEqual([3, 4]);
    expect(runGapValues(req('run', 3), [card], 'wild')).toBeNull();
  });
});

describe('formMeld runs purity', () => {
  it('does not mutate the input array', () => {
    const input = [n('amber', 6), n('teal', 4), n('violet', 3), n('coral', 5)];
    const snapshot = structuredClone(input);
    const res = formMeld(req('run', 4), input, 'color');
    expect(res.ok).toBe(true);
    expect(input).toEqual(snapshot);
    if (res.ok) {
      expect(res.value.cards).not.toBe(input);
      expect(res.value.cards).toHaveLength(4);
    }
  });
});

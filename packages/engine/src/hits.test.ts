import { describe, expect, it } from 'vitest';

import { type Card, type Side, faceLabel } from './cards.js';
import { type RunEnd, canHit, hit } from './hits.js';
import { type LaidMeld, type MeldRequirement, formMeld } from './melds.js';
import { anyN, block, faceLabels, n, wild } from './test-helpers.js';

/** Lays the cards down as the given kind; test setup only. */
const laid = (
  kind: MeldRequirement['kind'],
  cards: readonly Card[],
  side: Side = 'color',
): LaidMeld => {
  const res = formMeld({ kind, size: cards.length }, [...cards], side);
  if (!res.ok) {
    throw new Error(`test setup failed: ${res.error}`);
  }
  return res.value;
};

describe('hit set', () => {
  const meld = laid('set', [n('coral', 7), n('amber', 7), n('teal', 7)]);

  it('appends a number face with the set value', () => {
    const res = hit(meld, n('violet', 7), 'color');
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.value.cards).toHaveLength(4);
      expect(faceLabels(res.value.faces)).toEqual(['coral-7', 'amber-7', 'teal-7', 'violet-7']);
    }
  });

  it('appends a wild face', () => {
    const res = hit(meld, wild(), 'color');
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.value.cards).toHaveLength(4);
    }
  });

  it('rejects a different number', () => {
    expect(hit(meld, n('coral', 8), 'color')).toEqual({ ok: false, error: 'card-does-not-fit' });
  });
});

describe('hit color', () => {
  const meld = laid('color', [n('teal', 2), n('teal', 5), n('teal', 9)]);

  it('appends a face of the meld color', () => {
    const res = hit(meld, n('teal', 11), 'color');
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.value.cards).toHaveLength(4);
    }
  });

  it('rejects a face of another color', () => {
    expect(hit(meld, n('amber', 2), 'color')).toEqual({ ok: false, error: 'card-does-not-fit' });
  });
});

describe('hit color with an undecided meld color', () => {
  // A color group laid from Flip wild-side faces has no color yet.
  const undecided = laid('color', [anyN(4), anyN(9)], 'wild');

  it('accepts a face of any color and sets the meld color', () => {
    const res = hit(undecided, n('teal', 7), 'color');
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.value.color).toBe('teal');
      expect(res.value.cards).toHaveLength(3);
    }
  });

  it('accepts a wild face fixed to a color and sets the meld color', () => {
    const res = hit(undecided, wild('amber'), 'color');
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.value.color).toBe('amber');
    }
  });

  it('accepts a colorless face and keeps the color undecided', () => {
    const res = hit(undecided, anyN(5), 'color');
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.value.color).toBe(null);
    }
  });

  it('rejects another color once the meld color is decided', () => {
    const decided = hit(undecided, n('teal', 7), 'color');
    if (!decided.ok) {
      throw new Error('test setup failed');
    }
    expect(hit(decided.value, n('amber', 8), 'color')).toEqual({
      ok: false,
      error: 'card-does-not-fit',
    });
    expect(hit(decided.value, n('teal', 8), 'color').ok).toBe(true);
    expect(hit(decided.value, wild(), 'color').ok).toBe(true);
  });
});

describe('hit odd and even', () => {
  const odd = laid('odd', [n('amber', 3), n('teal', 7), n('violet', 9)]);
  const even = laid('even', [n('amber', 4), n('teal', 8)]);

  it('appends a number face of the parity to odd', () => {
    const res = hit(odd, n('coral', 5), 'color');
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.value.cards).toHaveLength(4);
    }
  });

  it('rejects a number face of the wrong parity on odd', () => {
    expect(hit(odd, n('coral', 8), 'color')).toEqual({ ok: false, error: 'card-does-not-fit' });
  });

  it('appends a number face of the parity to even', () => {
    const res = hit(even, n('coral', 10), 'color');
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.value.cards).toHaveLength(3);
    }
  });

  it('appends a wild face to both', () => {
    expect(hit(odd, wild(), 'color').ok).toBe(true);
    expect(hit(even, wild(), 'color').ok).toBe(true);
  });
});

describe('hit run', () => {
  const meld = laid('run', [n('amber', 3), n('teal', 4), n('violet', 5), n('coral', 6)]);

  it('appends a number face one above the end', () => {
    const res = hit(meld, n('amber', 7), 'color');
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.value.end).toBe(7);
      expect(res.value.start).toBe(3);
      expect(res.value.cards).toHaveLength(5);
      expect(faceLabels(res.value.faces)).toEqual([
        'amber-3',
        'teal-4',
        'violet-5',
        'coral-6',
        'amber-7',
      ]);
    }
  });

  it('prepends a number face one below the start', () => {
    const res = hit(meld, n('amber', 2), 'color');
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.value.start).toBe(2);
      expect(res.value.end).toBe(6);
      expect(faceLabels(res.value.faces)).toEqual([
        'amber-2',
        'amber-3',
        'teal-4',
        'violet-5',
        'coral-6',
      ]);
    }
  });

  it('rejects a number face that is neither', () => {
    expect(hit(meld, n('amber', 9), 'color')).toEqual({ ok: false, error: 'card-does-not-fit' });
  });

  it('sends a wild face to the given low end', () => {
    const res = hit(meld, wild(), 'color', 'low');
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.value.start).toBe(2);
      expect(res.value.end).toBe(6);
      expect(res.value.cards).toHaveLength(5);
    }
  });

  it('sends a wild face to the given high end', () => {
    const res = hit(meld, wild(), 'color', 'high');
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.value.start).toBe(3);
      expect(res.value.end).toBe(7);
    }
  });

  it('prefers the high end for a wild face without an end', () => {
    const res = hit(meld, wild(), 'color');
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.value.end).toBe(7);
    }
  });

  it('reports run-is-full when a wild face has no room on either side', () => {
    const full = laid(
      'run',
      Array.from({ length: 12 }, (_, i) => n('amber', i + 1)),
    );
    expect(hit(full, wild(), 'color')).toEqual({ ok: false, error: 'run-is-full' });
  });

  it('reports run-is-full when the chosen side has no room', () => {
    const full = laid(
      'run',
      Array.from({ length: 12 }, (_, i) => n('amber', i + 1)),
    );
    expect(hit(full, wild(), 'color', 'high')).toEqual({ ok: false, error: 'run-is-full' });
    expect(hit(full, wild(), 'color', 'low')).toEqual({ ok: false, error: 'run-is-full' });
    const top = laid('run', [n('amber', 11), n('teal', 12)]);
    expect(hit(top, wild(), 'color', 'high')).toEqual({ ok: false, error: 'run-is-full' });
    const bottom = laid('run', [n('amber', 1), n('teal', 2)]);
    expect(hit(bottom, wild(), 'color', 'low')).toEqual({ ok: false, error: 'run-is-full' });
  });

  it('falls back to the low end for a wild face when the high end is full', () => {
    const top = laid('run', [n('amber', 11), n('teal', 12)]);
    const res = hit(top, wild(), 'color');
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.value.start).toBe(10);
      expect(res.value.end).toBe(12);
    }
  });

  it('reports invalid-meld when the run bounds are missing', () => {
    const noStart: LaidMeld = { ...laid('run', [n('amber', 3), n('teal', 4)]), start: null };
    expect(hit(noStart, n('amber', 5), 'color')).toEqual({ ok: false, error: 'invalid-meld' });
    expect(hit(noStart, wild(), 'color')).toEqual({ ok: false, error: 'invalid-meld' });
    const noEnd: LaidMeld = { ...laid('run', [n('amber', 3), n('teal', 4)]), end: null };
    expect(hit(noEnd, n('amber', 2), 'color')).toEqual({ ok: false, error: 'invalid-meld' });
  });
});

describe('hit oddRun and evenRun', () => {
  const oddRun = laid('oddRun', [n('amber', 1), n('teal', 3), n('violet', 5), n('coral', 7)]);
  const evenRun = laid('evenRun', [n('amber', 4), n('teal', 6), n('violet', 8)]);

  it('extends oddRun at the high end with step 2', () => {
    const res = hit(oddRun, n('amber', 9), 'color');
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.value.end).toBe(9);
    }
  });

  it('rejects a number that is not one step away on oddRun', () => {
    expect(hit(oddRun, n('amber', 8), 'color')).toEqual({ ok: false, error: 'card-does-not-fit' });
  });

  it('extends evenRun with step 2', () => {
    const res = hit(evenRun, n('amber', 10), 'color');
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.value.end).toBe(10);
    }
    // 2 is one step below the start (4 - 2); 1 is not a step away.
    expect(hit(evenRun, n('amber', 2), 'color').ok).toBe(true);
    expect(hit(evenRun, n('amber', 1), 'color')).toEqual({ ok: false, error: 'card-does-not-fit' });
  });

  it('sends a wild face to the low end of oddRun with step 2', () => {
    const mid = laid('oddRun', [n('amber', 3), n('teal', 5), n('violet', 7)]);
    const res = hit(mid, wild(), 'color', 'low');
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.value.start).toBe(1);
    }
  });
});

describe('hit colorRun', () => {
  const teal = laid('colorRun', [n('teal', 4), n('teal', 5), n('teal', 6)]);
  const undecided = laid('colorRun', [anyN(4), anyN(5)], 'wild');
  const amber = laid('colorRun', [n('amber', 4), n('amber', 5), n('amber', 6)]);

  it('appends a face of the meld color', () => {
    const res = hit(teal, n('teal', 7), 'color');
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.value.end).toBe(7);
      expect(res.value.color).toBe('teal');
    }
  });

  it('rejects a face of another color', () => {
    expect(hit(teal, n('amber', 7), 'color')).toEqual({ ok: false, error: 'card-does-not-fit' });
  });

  it('rejects a wild face fixed to another color', () => {
    expect(hit(teal, wild('amber'), 'color')).toEqual({ ok: false, error: 'card-does-not-fit' });
  });

  it('takes the color from the face when the meld color is undecided', () => {
    const res = hit(undecided, n('amber', 6), 'color');
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.value.color).toBe('amber');
      expect(res.value.end).toBe(6);
    }
  });

  it('keeps the color undecided when the face has no color', () => {
    const res = hit(undecided, anyN(6), 'color');
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.value.color).toBe(null);
    }
  });

  it('keeps the meld color when the face has no color', () => {
    const res = hit(amber, anyN(7), 'color');
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.value.color).toBe('amber');
      expect(res.value.end).toBe(7);
    }
  });
});

describe('hit pairRun', () => {
  const nines = [n('amber', 9), n('teal', 9), n('amber', 10), n('teal', 10)];
  const meld = laid('pairRun', nines);

  /** Hits the cards one after the other; test setup only. */
  const hitAll = (start: LaidMeld, cards: readonly Card[], end?: RunEnd): LaidMeld =>
    cards.reduce((current, card) => {
      const res = hit(current, card, 'color', end);
      if (!res.ok) {
        throw new Error(`hit failed: ${res.error}`);
      }
      return res.value;
    }, start);

  it('takes a third and fourth card of a number it has, in order', () => {
    const snapshot = structuredClone(meld);
    const result = hitAll(meld, [n('violet', 10), n('coral', 10), n('violet', 9)]);
    expect(faceLabels(result.faces)).toEqual([
      'amber-9',
      'teal-9',
      'violet-9',
      'amber-10',
      'teal-10',
      'violet-10',
      'coral-10',
    ]);
    expect(result.cards.map((card) => card.front)).toEqual(result.faces);
    expect([result.start, result.end]).toEqual([9, 10]);
    expect(meld).toEqual(snapshot);
  });

  it.each([7, 8, 11, 12])('refuses a single %i', (value) => {
    expect(hit(meld, n('violet', value), 'color')).toEqual({
      ok: false,
      error: 'card-does-not-fit',
    });
  });

  it.each([undefined, 'low', 'high'] as const)('takes a wild with end %s', (end) => {
    const result = hitAll(meld, [wild()], end);
    expect(faceLabels(result.faces).slice(0, 4)).toEqual(faceLabels(meld.faces));
    expect(result.faces[4]?.kind).toBe('wild');
    expect([result.start, result.end]).toEqual([9, 10]);
  });

  it('takes a wild when the run already covers 1 to 12', () => {
    const full = laid(
      'pairRun',
      Array.from({ length: 24 }, (_, i) => n('amber', Math.floor(i / 2) + 1)),
    );
    expect(hit(full, wild(), 'color').ok).toBe(true);
  });

  it('keeps the numbers in order in a run with wild cards', () => {
    const formed = formMeld(
      { kind: 'pairRun', size: 4 },
      [n('amber', 9), n('teal', 9), wild(), wild()],
      'color',
      { runStart: 9 },
    );
    if (!formed.ok) {
      throw new Error(`test setup failed: ${formed.error}`);
    }
    const highWilds = formed.value;
    expect(faceLabels(hitAll(highWilds, [n('violet', 9)]).faces)[2]).toBe('violet-9');
    expect(faceLabels(hitAll(highWilds, [n('violet', 10)]).faces)[2]).toBe('violet-10');

    const lowWilds = laid('pairRun', [wild(), wild(), n('amber', 10), n('teal', 10)]);
    const low = hitAll(lowWilds, [n('violet', 9)]);
    expect(faceLabels(low.faces).indexOf('violet-9')).toBe(2);
  });

  it('still takes a number that is a single card at an end', () => {
    const old: LaidMeld = {
      ...meld,
      end: 11,
      cards: [...meld.cards, n('amber', 11)],
      faces: [...meld.faces, n('amber', 11).front],
    };
    const result = hitAll(old, [n('teal', 11)]);
    expect(faceLabels(result.faces).slice(4)).toEqual(['amber-11', 'teal-11']);
    expect([result.start, result.end]).toEqual([9, 11]);
  });

  it('still refuses to lay down three of a number', () => {
    const res = formMeld(
      { kind: 'pairRun', size: 4 },
      [n('amber', 10), n('teal', 10), n('violet', 10), n('coral', 9)],
      'color',
    );
    expect(res).toEqual({ ok: false, error: 'not-pairs' });
  });
});

describe('hit block', () => {
  it('rejects a block for every meld kind', () => {
    const melds: LaidMeld[] = [
      laid('set', [n('coral', 7), n('amber', 7)]),
      laid('color', [n('teal', 2)]),
      laid('odd', [n('amber', 3)]),
      laid('even', [n('amber', 4)]),
      laid('run', [n('amber', 3), n('teal', 4)]),
      laid('colorRun', [n('teal', 4), n('teal', 5)]),
      laid('oddRun', [n('amber', 1), n('teal', 3)]),
      laid('evenRun', [n('amber', 4), n('teal', 6)]),
      laid('pairRun', [n('amber', 6), n('teal', 6)]),
    ];
    for (const meld of melds) {
      expect(hit(meld, block(), 'color')).toEqual({ ok: false, error: 'contains-block' });
    }
  });
});

describe('canHit agrees with hit', () => {
  const rows: { meld: LaidMeld; card: Card; end?: RunEnd; ok: boolean }[] = [
    {
      meld: laid('set', [n('coral', 7), n('amber', 7), n('teal', 7)]),
      card: n('violet', 7),
      ok: true,
    },
    { meld: laid('set', [n('coral', 7), n('amber', 7), n('teal', 7)]), card: wild(), ok: true },
    {
      meld: laid('set', [n('coral', 7), n('amber', 7), n('teal', 7)]),
      card: n('coral', 8),
      ok: false,
    },
    { meld: laid('color', [n('teal', 2), n('teal', 5)]), card: n('teal', 11), ok: true },
    { meld: laid('color', [n('teal', 2), n('teal', 5)]), card: n('amber', 2), ok: false },
    {
      meld: laid('color', [anyN(4), anyN(9)], 'wild'),
      card: n('teal', 7),
      ok: true,
    },
    { meld: laid('odd', [n('amber', 3), n('teal', 7)]), card: n('coral', 9), ok: true },
    { meld: laid('odd', [n('amber', 3), n('teal', 7)]), card: n('coral', 8), ok: false },
    {
      meld: laid('run', [n('amber', 3), n('teal', 4), n('violet', 5), n('coral', 6)]),
      card: n('amber', 7),
      ok: true,
    },
    {
      meld: laid('run', [n('amber', 3), n('teal', 4), n('violet', 5), n('coral', 6)]),
      card: n('amber', 2),
      ok: true,
    },
    {
      meld: laid('run', [n('amber', 3), n('teal', 4), n('violet', 5), n('coral', 6)]),
      card: n('amber', 9),
      ok: false,
    },
    {
      meld: laid('run', [n('amber', 3), n('teal', 4), n('violet', 5), n('coral', 6)]),
      card: wild(),
      end: 'low',
      ok: true,
    },
    {
      meld: laid(
        'run',
        Array.from({ length: 12 }, (_, i) => n('amber', i + 1)),
      ),
      card: wild(),
      ok: false,
    },
    {
      meld: laid('oddRun', [n('amber', 1), n('teal', 3), n('violet', 5), n('coral', 7)]),
      card: n('amber', 9),
      ok: true,
    },
    {
      meld: laid('oddRun', [n('amber', 1), n('teal', 3), n('violet', 5), n('coral', 7)]),
      card: n('amber', 8),
      ok: false,
    },
    {
      meld: laid('colorRun', [n('teal', 4), n('teal', 5), n('teal', 6)]),
      card: n('teal', 7),
      ok: true,
    },
    {
      meld: laid('colorRun', [n('teal', 4), n('teal', 5), n('teal', 6)]),
      card: n('amber', 7),
      ok: false,
    },
    { meld: laid('colorRun', [anyN(4), anyN(5)], 'wild'), card: n('amber', 6), ok: true },
    {
      meld: laid('colorRun', [n('amber', 4), n('amber', 5), n('amber', 6)]),
      card: anyN(7),
      ok: true,
    },
    {
      meld: laid('pairRun', [n('amber', 6), n('teal', 6), n('amber', 7), n('teal', 7)]),
      card: n('violet', 7),
      ok: true,
    },
    {
      meld: laid('pairRun', [n('amber', 6), n('teal', 6), n('amber', 7), n('teal', 7)]),
      card: n('amber', 8),
      ok: false,
    },
    { meld: laid('set', [n('coral', 7), n('amber', 7)]), card: block(), ok: false },
  ];

  for (const row of rows) {
    const label = `${row.meld.kind} + ${faceLabel(row.card.front)}`;
    it(label, () => {
      expect(hit(row.meld, row.card, 'color', row.end).ok).toBe(row.ok);
      expect(canHit(row.meld, row.card, 'color')).toBe(row.ok);
    });
  }
});

describe('hit purity', () => {
  it('does not mutate the input meld on success or failure', () => {
    const meld = laid('run', [n('amber', 3), n('teal', 4), n('violet', 5), n('coral', 6)]);
    const snapshot = structuredClone(meld);
    expect(hit(meld, n('amber', 7), 'color').ok).toBe(true);
    expect(hit(meld, n('amber', 9), 'color').ok).toBe(false);
    expect(meld).toEqual(snapshot);
    const res = hit(meld, wild(), 'color', 'low');
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.value.cards).not.toBe(meld.cards);
      expect(res.value.faces).not.toBe(meld.faces);
    }
    expect(meld).toEqual(snapshot);
  });
});

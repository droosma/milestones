import { describe, expect, it } from 'vitest';

import { type Card, type Color, faceLabel } from './cards.js';
import { type MeldRequirement, formMeld } from './melds.js';

let idCounter = 0;
const nextId = (): number => idCounter++;

/** Number card with a fixed color, e.g. n('amber', 7). */
const n = (color: Color, value: number): Card => ({
  id: nextId(),
  front: { kind: 'number', value, color, flip: false },
  back: null,
});
/** Number card with no fixed color (Flip wild side), e.g. anyN(7). */
const anyN = (value: number): Card => ({
  id: nextId(),
  front: { kind: 'number', value, color: null, flip: false },
  back: null,
});
/** Wild face: wild() is any color, wild('teal') is teal only. */
const wild = (color: Color | null = null): Card => ({
  id: nextId(),
  front: { kind: 'wild', color, flip: false },
  back: null,
});

const req = (kind: MeldRequirement['kind'], size: number): MeldRequirement => ({ kind, size });

const labels = (cards: readonly Card[]): string[] => cards.map((card) => faceLabel(card.front));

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
      expect(labels(res.value.cards)).toEqual(['amber-3', 'teal-4', 'violet-5', 'coral-6']);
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
      expect(labels(res.value.cards)).toEqual(['violet-3', 'teal-4', 'coral-5', 'amber-6']);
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
      expect(res.value.faces.map((face) => faceLabel(face))).toEqual([
        'amber-3',
        'wild',
        'teal-5',
        'violet-6',
      ]);
    }
  });

  it('picks the lowest start when the start is free', () => {
    const res = formMeld(req('run', 4), [n('amber', 5), n('teal', 6), wild(), wild()], 'color');
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.value.start).toBe(3);
      expect(res.value.end).toBe(6);
      expect(res.value.faces.map((face) => faceLabel(face))).toEqual([
        'wild',
        'wild',
        'amber-5',
        'teal-6',
      ]);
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
      expect(res.value.faces.map((face) => faceLabel(face))).toEqual([
        'amber-5',
        'teal-6',
        'wild',
        'wild',
      ]);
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
      expect(res.value.faces.map((face) => faceLabel(face))).toEqual([
        'wild',
        'amber-10',
        'teal-11',
        'violet-12',
      ]);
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
      expect(res.value.faces.map((face) => faceLabel(face))).toEqual([
        'teal-4',
        'teal-wild',
        'teal-6',
      ]);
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
      expect(res.value.faces.map((face) => faceLabel(face))).toEqual([
        'wild',
        'amber-3',
        'wild',
        'teal-7',
      ]);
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
      expect(res.value.faces.map((face) => faceLabel(face))).toEqual([
        'wild',
        'wild',
        'wild',
        'amber-12',
      ]);
    }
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

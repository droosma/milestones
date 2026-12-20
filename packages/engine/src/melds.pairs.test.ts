import { describe, expect, it } from 'vitest';

import { type Card, type Color, faceLabel } from './cards.js';
import { type MeldKind, type MeldRequirement, formMeld } from './melds.js';

let idCounter = 0;
const nextId = (): number => idCounter++;

/** Number card with a fixed color, e.g. n('amber', 7). */
const n = (color: Color, value: number): Card => ({
  id: nextId(),
  front: { kind: 'number', value, color, flip: false },
  back: null,
});
/** Wild face: wild() is any color. */
const wild = (color: Color | null = null): Card => ({
  id: nextId(),
  front: { kind: 'wild', color, flip: false },
  back: null,
});

const req = (kind: MeldRequirement['kind'], size: number): MeldRequirement => ({ kind, size });

const labels = (cards: readonly Card[]): string[] => cards.map((card) => faceLabel(card.front));

describe('formMeld pairRun', () => {
  it('accepts two cards of each of two consecutive numbers', () => {
    const res = formMeld(
      req('pairRun', 4),
      [n('amber', 6), n('teal', 6), n('violet', 7), n('coral', 7)],
      'color',
    );
    expect(res).toEqual({
      ok: true,
      value: expect.objectContaining({
        kind: 'pairRun',
        start: 6,
        end: 7,
        value: null,
        color: null,
      }),
    });
    if (res.ok) {
      expect(labels(res.value.cards)).toEqual(['amber-6', 'teal-6', 'violet-7', 'coral-7']);
    }
  });

  it('orders the cards from low to high', () => {
    const res = formMeld(
      req('pairRun', 4),
      [n('amber', 7), n('teal', 6), n('violet', 7), n('coral', 6)],
      'color',
    );
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.value.start).toBe(6);
      expect(res.value.end).toBe(7);
      expect(labels(res.value.cards)).toEqual(['teal-6', 'coral-6', 'amber-7', 'violet-7']);
    }
  });

  it('lets a wild fill the second card of a pair', () => {
    const res = formMeld(
      req('pairRun', 4),
      [n('amber', 6), wild(), n('teal', 7), n('violet', 7)],
      'color',
    );
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.value.start).toBe(6);
      expect(res.value.end).toBe(7);
      expect(res.value.faces.map((face) => faceLabel(face))).toEqual([
        'amber-6',
        'wild',
        'teal-7',
        'violet-7',
      ]);
    }
  });

  it('rejects a value that appears three times', () => {
    const res = formMeld(
      req('pairRun', 4),
      [n('amber', 6), n('teal', 6), n('violet', 6), n('coral', 7)],
      'color',
    );
    expect(res).toEqual({ ok: false, error: 'not-pairs' });
  });

  it('rejects fewer cards than the requirement size', () => {
    const res = formMeld(req('pairRun', 4), [n('amber', 6), n('teal', 6), n('violet', 7)], 'color');
    expect(res).toEqual({ ok: false, error: 'too-few-cards' });
  });

  it('rejects an odd number of cards', () => {
    const res = formMeld(
      req('pairRun', 4),
      [n('amber', 6), n('teal', 6), n('violet', 7), n('coral', 7), n('amber', 8)],
      'color',
    );
    expect(res).toEqual({ ok: false, error: 'not-pairs' });
  });

  it('rejects a gap too large for the pairs', () => {
    const res = formMeld(
      req('pairRun', 4),
      [n('amber', 6), n('teal', 6), n('violet', 9), n('coral', 9)],
      'color',
    );
    expect(res).toEqual({ ok: false, error: 'not-consecutive' });
  });

  it('picks the lowest start that keeps the run within 1..12', () => {
    const res = formMeld(
      req('pairRun', 4),
      [n('amber', 12), n('teal', 12), wild(), wild()],
      'color',
    );
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.value.start).toBe(11);
      expect(res.value.end).toBe(12);
      expect(res.value.faces.map((face) => faceLabel(face))).toEqual([
        'wild',
        'wild',
        'amber-12',
        'teal-12',
      ]);
    }
  });

  it('honours a pinned run start', () => {
    const res = formMeld(
      req('pairRun', 4),
      [n('amber', 6), n('teal', 6), wild(), wild()],
      'color',
      {
        runStart: 6,
      },
    );
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.value.start).toBe(6);
      expect(res.value.end).toBe(7);
      expect(res.value.faces.map((face) => faceLabel(face))).toEqual([
        'amber-6',
        'teal-6',
        'wild',
        'wild',
      ]);
    }
  });

  it('rejects a pinned start that does not cover the numbers', () => {
    const res = formMeld(
      req('pairRun', 4),
      [n('amber', 6), n('teal', 6), wild(), wild()],
      'color',
      {
        runStart: 9,
      },
    );
    expect(res).toEqual({ ok: false, error: 'out-of-range' });
  });

  it('rejects a pinned start that is not a whole number', () => {
    const res = formMeld(
      req('pairRun', 4),
      [n('amber', 6), n('teal', 6), wild(), wild()],
      'color',
      {
        runStart: 5.5,
      },
    );
    expect(res).toEqual({ ok: false, error: 'out-of-range' });
  });

  it('accepts a run of pairs that ends at 12', () => {
    const res = formMeld(
      req('pairRun', 6),
      [
        n('amber', 9),
        n('teal', 9),
        n('violet', 10),
        n('coral', 10),
        n('amber', 11),
        n('teal', 11),
        n('violet', 12),
        n('coral', 12),
      ],
      'color',
    );
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.value.start).toBe(9);
      expect(res.value.end).toBe(12);
    }
  });
});

describe('formMeld every kind is implemented', () => {
  const valid: Record<MeldKind, { size: number; cards: Card[] }> = {
    set: { size: 3, cards: [n('amber', 7), n('teal', 7), n('violet', 7)] },
    run: { size: 4, cards: [n('amber', 3), n('teal', 4), n('violet', 5), n('coral', 6)] },
    colorRun: { size: 3, cards: [n('teal', 4), n('teal', 5), n('teal', 6)] },
    color: { size: 3, cards: [n('teal', 2), n('teal', 5), n('teal', 9)] },
    odd: { size: 4, cards: [n('amber', 1), n('teal', 3), n('violet', 3), n('coral', 11)] },
    even: { size: 4, cards: [n('amber', 2), n('teal', 2), n('violet', 12), n('coral', 6)] },
    oddRun: { size: 4, cards: [n('amber', 1), n('teal', 3), n('violet', 5), n('coral', 7)] },
    evenRun: { size: 4, cards: [n('amber', 6), n('teal', 8), n('violet', 10), n('coral', 12)] },
    pairRun: { size: 4, cards: [n('amber', 6), n('teal', 6), n('violet', 7), n('coral', 7)] },
  };

  it('returns a real meld or a real error for all nine kinds', () => {
    for (const kind of Object.keys(valid) as MeldKind[]) {
      const { size, cards } = valid[kind]!;
      const res = formMeld(req(kind, size), cards, 'color');
      expect(res.ok, `${kind} should accept its valid input`).toBe(true);
      if (res.ok) {
        expect(res.value.kind).toBe(kind);
      }
    }
  });
});

describe('formMeld pairRun purity', () => {
  it('does not mutate the input array', () => {
    const input = [n('amber', 7), n('teal', 6), n('violet', 7), n('coral', 6)];
    const snapshot = structuredClone(input);
    const res = formMeld(req('pairRun', 4), input, 'color');
    expect(res.ok).toBe(true);
    expect(input).toEqual(snapshot);
    if (res.ok) {
      expect(res.value.cards).not.toBe(input);
      expect(res.value.cards).toHaveLength(4);
    }
  });
});

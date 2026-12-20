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
const block = (): Card => ({ id: nextId(), front: { kind: 'block' }, back: null });

const req = (kind: MeldRequirement['kind'], size: number): MeldRequirement => ({ kind, size });

describe('formMeld set', () => {
  it('accepts three cards of the same value in any colors', () => {
    const res = formMeld(req('set', 3), [n('amber', 7), n('teal', 7), n('coral', 7)], 'color');
    expect(res).toEqual({
      ok: true,
      value: expect.objectContaining({
        kind: 'set',
        value: 7,
        color: null,
        start: null,
        end: null,
      }),
    });
  });

  it('accepts wilds filling the numbers of a set', () => {
    const res = formMeld(req('set', 3), [n('amber', 7), wild(), wild()], 'color');
    expect(res).toEqual({ ok: true, value: expect.objectContaining({ kind: 'set', value: 7 }) });
  });

  it('rejects number faces with different values', () => {
    const res = formMeld(req('set', 3), [n('amber', 7), n('teal', 7), n('coral', 8)], 'color');
    expect(res).toEqual({ ok: false, error: 'mixed-values' });
  });

  it('rejects fewer cards than the requirement size', () => {
    const res = formMeld(req('set', 3), [n('amber', 7), n('teal', 7)], 'color');
    expect(res).toEqual({ ok: false, error: 'too-few-cards' });
  });

  it('rejects a set with no number face', () => {
    const res = formMeld(req('set', 3), [wild(), wild(), wild()], 'color');
    expect(res).toEqual({ ok: false, error: 'no-number-card' });
  });

  it('rejects a set that contains a block', () => {
    const res = formMeld(req('set', 3), [n('amber', 7), n('teal', 7), block()], 'color');
    expect(res).toEqual({ ok: false, error: 'contains-block' });
  });

  it('allows extra cards when every card fits', () => {
    const res = formMeld(
      req('set', 2),
      [n('amber', 7), n('teal', 7), n('violet', 7), n('coral', 7)],
      'color',
    );
    expect(res).toEqual({ ok: true, value: expect.objectContaining({ kind: 'set', value: 7 }) });
  });
});

describe('formMeld color', () => {
  it('accepts seven cards of one color', () => {
    const cards = [1, 2, 3, 4, 5, 6, 7].map((value) => n('teal', value));
    const res = formMeld(req('color', 7), cards, 'color');
    expect(res).toEqual({
      ok: true,
      value: expect.objectContaining({
        kind: 'color',
        color: 'teal',
        value: null,
        start: null,
        end: null,
      }),
    });
  });

  it('accepts a colorless wild filling a color group', () => {
    const res = formMeld(
      req('color', 4),
      [n('teal', 2), n('teal', 5), n('teal', 9), wild()],
      'color',
    );
    expect(res).toEqual({
      ok: true,
      value: expect.objectContaining({ kind: 'color', color: 'teal' }),
    });
  });

  it('rejects a number face of a different color', () => {
    const res = formMeld(
      req('color', 4),
      [n('teal', 2), n('teal', 5), n('teal', 9), n('amber', 3)],
      'color',
    );
    expect(res).toEqual({ ok: false, error: 'mixed-colors' });
  });

  it('rejects a wild face fixed to a different color', () => {
    const res = formMeld(
      req('color', 4),
      [n('teal', 2), n('teal', 5), n('teal', 9), wild('amber')],
      'color',
    );
    expect(res).toEqual({ ok: false, error: 'mixed-colors' });
  });

  it('reports color null when no face has a fixed color', () => {
    const res = formMeld(req('color', 3), [anyN(3), anyN(5), wild()], 'color');
    expect(res).toEqual({
      ok: true,
      value: expect.objectContaining({ kind: 'color', color: null }),
    });
  });
});

describe('formMeld odd and even', () => {
  it('accepts an odd group with repeats', () => {
    const res = formMeld(
      req('odd', 4),
      [n('amber', 1), n('teal', 3), n('violet', 3), n('coral', 11)],
      'color',
    );
    expect(res).toEqual({
      ok: true,
      value: expect.objectContaining({
        kind: 'odd',
        value: null,
        color: null,
        start: null,
        end: null,
      }),
    });
  });

  it('accepts an odd group with a wild', () => {
    const res = formMeld(
      req('odd', 4),
      [n('amber', 1), n('teal', 3), n('violet', 5), wild()],
      'color',
    );
    expect(res).toEqual({ ok: true, value: expect.objectContaining({ kind: 'odd' }) });
  });

  it('rejects a number of the wrong parity', () => {
    const res = formMeld(
      req('odd', 4),
      [n('amber', 1), n('teal', 3), n('violet', 5), n('coral', 8)],
      'color',
    );
    expect(res).toEqual({ ok: false, error: 'wrong-parity' });
  });

  it('accepts an even group with repeats', () => {
    const res = formMeld(
      req('even', 4),
      [n('amber', 2), n('teal', 2), n('violet', 12), n('coral', 6)],
      'color',
    );
    expect(res).toEqual({ ok: true, value: expect.objectContaining({ kind: 'even' }) });
  });

  it('rejects an even group holding an odd number', () => {
    const res = formMeld(
      req('even', 4),
      [n('amber', 2), n('teal', 4), n('violet', 6), n('coral', 7)],
      'color',
    );
    expect(res).toEqual({ ok: false, error: 'wrong-parity' });
  });
});

describe('formMeld sequence kinds', () => {
  const valid = [n('amber', 3), n('teal', 4), n('violet', 5), n('coral', 6)];
  for (const kind of ['run', 'colorRun', 'oddRun', 'evenRun', 'pairRun'] as const) {
    it(`returns not-implemented for ${kind}`, () => {
      expect(formMeld(req(kind, 4), valid, 'color')).toEqual({
        ok: false,
        error: 'not-implemented',
      });
    });
  }
});

describe('formMeld faces and side', () => {
  it('keeps the cards in the order given and lays their faces', () => {
    const cards = [n('coral', 7), n('amber', 7), n('teal', 7)];
    const res = formMeld(req('set', 3), cards, 'color');
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.value.cards).toEqual(cards);
    expect(res.value.faces.map((face) => faceLabel(face))).toEqual([
      'coral-7',
      'amber-7',
      'teal-7',
    ]);
  });

  it('uses the back face of a Flip card seen from the wild side', () => {
    // Hand-built Flip card: the color side shows amber-8, the wild side any-9.
    const flipCard: Card = {
      id: nextId(),
      front: { kind: 'number', value: 8, color: 'amber', flip: false },
      back: { kind: 'number', value: 9, color: null, flip: false },
    };
    // From the wild side the card is any-9 (odd), so it fits an odd group.
    const res = formMeld(req('odd', 2), [flipCard, anyN(3)], 'wild');
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.value.faces[0]).toMatchObject({ kind: 'number', value: 9, color: null });
  });

  it('uses the front face of a Flip card seen from the color side', () => {
    const flipCard: Card = {
      id: nextId(),
      front: { kind: 'number', value: 8, color: 'amber', flip: false },
      back: { kind: 'number', value: 9, color: null, flip: false },
    };
    // From the color side the card is amber-8 (even), which an odd group rejects.
    const res = formMeld(req('odd', 2), [flipCard, anyN(3)], 'color');
    expect(res).toEqual({ ok: false, error: 'wrong-parity' });
  });
});

describe('formMeld purity', () => {
  it('does not mutate the input array', () => {
    const input = [n('amber', 7), n('teal', 7), n('coral', 7)];
    const snapshot = structuredClone(input);
    const res = formMeld(req('set', 3), input, 'color');
    expect(res.ok).toBe(true);
    expect(input).toEqual(snapshot);
    if (res.ok) {
      // The meld holds its own array, not the caller's.
      expect(res.value.cards).not.toBe(input);
      expect(res.value.cards).toHaveLength(3);
    }
  });
});

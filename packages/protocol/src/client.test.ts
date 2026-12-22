import { type Action } from '@milestones/engine';
import { describe, expect, expectTypeOf, it } from 'vitest';

import { type Intent, parseClientMessage } from './index.js';

/** Parses a message object the way the server receives it: as one JSON frame. */
const parseJson = (message: unknown) => parseClientMessage(JSON.stringify(message));

describe('parseClientMessage', () => {
  it('parses a join with a token and a name', () => {
    expect(parseJson({ type: 'join', token: 'session-token', name: 'Ada' })).toEqual({
      ok: true,
      value: { type: 'join', token: 'session-token', name: 'Ada' },
    });
  });

  it('parses a join with a null token and trims the name', () => {
    expect(parseJson({ type: 'join', token: null, name: '  Ada  ' })).toEqual({
      ok: true,
      value: { type: 'join', token: null, name: 'Ada' },
    });
  });

  it('refuses a join without a name', () => {
    expect(parseJson({ type: 'join', token: null })).toEqual({
      ok: false,
      error: 'bad-message',
    });
  });

  it('refuses a join without a token', () => {
    expect(parseJson({ type: 'join', name: 'Ada' })).toEqual({
      ok: false,
      error: 'bad-message',
    });
  });

  it('refuses an empty name', () => {
    expect(parseJson({ type: 'join', token: null, name: '' })).toEqual({
      ok: false,
      error: 'bad-message',
    });
  });

  it('refuses a name that trims to empty', () => {
    expect(parseJson({ type: 'join', token: null, name: '   ' })).toEqual({
      ok: false,
      error: 'bad-message',
    });
  });

  it('refuses a name of 21 characters', () => {
    expect(parseJson({ type: 'join', token: null, name: 'a'.repeat(21) })).toEqual({
      ok: false,
      error: 'bad-message',
    });
  });

  it('accepts a name of 20 characters', () => {
    const name = 'a'.repeat(20);
    expect(parseJson({ type: 'join', token: null, name })).toEqual({
      ok: true,
      value: { type: 'join', token: null, name },
    });
  });

  it('parses a draw from the pile', () => {
    expect(parseJson({ type: 'draw', source: 'pile' })).toEqual({
      ok: true,
      value: { type: 'draw', source: 'pile' },
    });
  });

  it('parses a draw from the discard', () => {
    expect(parseJson({ type: 'draw', source: 'discard' })).toEqual({
      ok: true,
      value: { type: 'draw', source: 'discard' },
    });
  });

  it('refuses a draw without a source', () => {
    expect(parseJson({ type: 'draw' })).toEqual({ ok: false, error: 'bad-message' });
  });

  it('refuses a draw with an unknown source', () => {
    expect(parseJson({ type: 'draw', source: 'hand' })).toEqual({
      ok: false,
      error: 'bad-message',
    });
  });

  it('parses a lay-down', () => {
    const groups = [{ cardIds: [1, 2, 3] }, { cardIds: [10, 11, 12], runStart: 4 }];
    expect(parseJson({ type: 'layDown', groups })).toEqual({
      ok: true,
      value: { type: 'layDown', groups },
    });
  });

  it('refuses a lay-down without groups', () => {
    expect(parseJson({ type: 'layDown' })).toEqual({ ok: false, error: 'bad-message' });
  });

  it('parses a hit', () => {
    expect(parseJson({ type: 'hit', cardId: 7, owner: 1, meldIndex: 0 })).toEqual({
      ok: true,
      value: { type: 'hit', cardId: 7, owner: 1, meldIndex: 0 },
    });
  });

  it('parses a hit with a run end', () => {
    expect(parseJson({ type: 'hit', cardId: 7, owner: 0, meldIndex: 2, end: 'high' })).toEqual({
      ok: true,
      value: { type: 'hit', cardId: 7, owner: 0, meldIndex: 2, end: 'high' },
    });
  });

  it('refuses a hit without a meldIndex', () => {
    expect(parseJson({ type: 'hit', cardId: 7, owner: 0 })).toEqual({
      ok: false,
      error: 'bad-message',
    });
  });

  it('refuses a hit with a negative meldIndex', () => {
    expect(parseJson({ type: 'hit', cardId: 7, owner: 0, meldIndex: -1 })).toEqual({
      ok: false,
      error: 'bad-message',
    });
  });

  it.each([
    ['a hit by a third player', { type: 'hit', cardId: 7, owner: 2, meldIndex: 0 }],
    [
      'a hit with an unknown run end',
      { type: 'hit', cardId: 7, owner: 0, meldIndex: 0, end: 'top' },
    ],
    ['a lay-down group without cards', { type: 'layDown', groups: [{ runStart: 4 }] }],
    ['a lay-down with a text card id', { type: 'layDown', groups: [{ cardIds: ['1'] }] }],
  ])('refuses %s', (_case, message) => {
    expect(parseJson(message)).toEqual({ ok: false, error: 'bad-message' });
  });

  it('parses a discard', () => {
    expect(parseJson({ type: 'discard', cardId: 42 })).toEqual({
      ok: true,
      value: { type: 'discard', cardId: 42 },
    });
  });

  it('refuses a discard without a cardId', () => {
    expect(parseJson({ type: 'discard' })).toEqual({ ok: false, error: 'bad-message' });
  });

  it('parses a resign', () => {
    expect(parseJson({ type: 'resign' })).toEqual({ ok: true, value: { type: 'resign' } });
  });

  it('parses a rematch', () => {
    expect(parseJson({ type: 'rematch' })).toEqual({ ok: true, value: { type: 'rematch' } });
  });

  it('refuses an unknown type', () => {
    expect(parseJson({ type: 'fly' })).toEqual({ ok: false, error: 'bad-message' });
  });

  it('refuses a message without a type', () => {
    expect(parseJson({ token: null, name: 'Ada' })).toEqual({
      ok: false,
      error: 'bad-message',
    });
  });

  it('refuses valid JSON that is not an object', () => {
    for (const raw of ['null', '42', '"join"', '[]']) {
      expect(parseClientMessage(raw)).toEqual({ ok: false, error: 'bad-message' });
    }
  });

  it('refuses non-JSON with bad-json', () => {
    for (const raw of ['', 'not json', '{oops}', '{"type": "join"']) {
      expect(parseClientMessage(raw)).toEqual({ ok: false, error: 'bad-json' });
    }
  });
});

describe('Intent', () => {
  it('carries the same shapes as the engine Action', () => {
    // Type-level: fails "npm run typecheck" when an intent drifts from the
    // engine Action. Equality, not only assignability, so that a variant or a
    // field the engine gains is not silently refused or stripped.
    expectTypeOf<Intent>().toEqualTypeOf<Action>();
  });
});

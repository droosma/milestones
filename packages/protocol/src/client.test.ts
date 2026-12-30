import {
  type DozenAction,
  type PileAction,
  type PlayerAction,
  type StepupAction,
} from '@milestones/engine';
import { describe, expect, expectTypeOf, it } from 'vitest';

import { type Intent, PlayerName, parseClientMessage } from './index.js';

/** Parses a message object the way the server receives it: as one JSON frame. */
const parseJson = (message: unknown) => parseClientMessage(JSON.stringify(message));

describe('PlayerName', () => {
  it('trims the name', () => {
    expect(PlayerName.parse('  Ada  ')).toBe('Ada');
  });

  it('accepts a name of 20 characters', () => {
    expect(PlayerName.parse('a'.repeat(20))).toBe('a'.repeat(20));
  });

  it.each([
    ['an empty name', ''],
    ['a name that trims to empty', '   '],
    ['a name of 21 characters', 'a'.repeat(21)],
  ])('refuses %s', (_case, name) => {
    expect(PlayerName.safeParse(name).success).toBe(false);
  });
});

describe('parseClientMessage', () => {
  it('parses a join', () => {
    expect(parseJson({ type: 'join' })).toEqual({ ok: true, value: { type: 'join' } });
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

  it('parses the draw of Pile-up, which has no source', () => {
    expect(parseJson({ type: 'draw' })).toEqual({ ok: true, value: { type: 'draw' } });
  });

  it.each([
    { type: 'play', cardId: 3, color: 'teal', call: true },
    { type: 'play', cardId: 3 },
    { type: 'keep' },
    { type: 'take' },
    { type: 'call' },
    { type: 'catch' },
  ])('parses the intent $type of Pile-up', (message) => {
    expect(parseJson(message)).toEqual({ ok: true, value: message });
  });

  it.each([
    { type: 'build', from: { kind: 'hand', cardId: 3 }, onto: 0 },
    { type: 'build', from: { kind: 'own' }, onto: 1 },
    { type: 'build', from: { kind: 'discard', pile: 2 }, onto: 3 },
    { type: 'endTurn', cardId: 3, pile: 1 },
    { type: 'endTurnEmpty' },
  ])('parses the intent $type of Step-up', (message) => {
    expect(parseJson(message)).toEqual({ ok: true, value: message });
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

  it.each([2, 3, 4, 5])('parses a hit on the melds of seat %i', (owner) => {
    const message = { type: 'hit', cardId: 7, owner, meldIndex: 0 };
    expect(parseJson(message)).toEqual({ ok: true, value: message });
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
    ['a hit by a seventh player', { type: 'hit', cardId: 7, owner: 6, meldIndex: 0 }],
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
    expect(parseJson({ source: 'pile' })).toEqual({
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

describe('react', () => {
  it.each(['clap', 'sweat', 'wow', 'party', 'think', 'wave'])('takes %s', (reaction) => {
    const raw = JSON.stringify({ type: 'react', reaction });
    expect(parseClientMessage(raw)).toEqual({ ok: true, value: { type: 'react', reaction } });
  });

  it.each(['boo', '👏', 'hello there', 1, undefined])('refuses %s', (reaction) => {
    const raw = JSON.stringify({ type: 'react', reaction });
    expect(parseClientMessage(raw)).toEqual({ ok: false, error: 'bad-message' });
  });

  it('drops every other field, so no text travels', () => {
    const raw = JSON.stringify({ type: 'react', reaction: 'wave', text: 'hello' });
    expect(parseClientMessage(raw)).toEqual({
      ok: true,
      value: { type: 'react', reaction: 'wave' },
    });
  });
});

describe('Intent', () => {
  it('carries the same shapes as the engine PlayerAction', () => {
    // Type-level: fails "npm run typecheck" when an intent drifts from the
    // engine PlayerAction, its Action without `leave`,
    // which no client may send. Equality, not only assignability, so that a variant or a
    // field the engine gains is not silently refused or stripped.
    // `draw` of both kinds is one message, so its `source` is optional.
    type Draw = Extract<PlayerAction, { type: 'draw' }>;
    type PilePlayerAction = Exclude<PileAction, { type: 'draw' | 'resign' | 'leave' }>;
    type DozenPlayerAction = Exclude<DozenAction, { type: 'draw' | 'resign' | 'leave' }>;
    type StepupPlayerAction = Exclude<StepupAction, { type: 'resign' | 'leave' }>;
    expectTypeOf<Intent>().toEqualTypeOf<
      | Exclude<PlayerAction, Draw>
      | PilePlayerAction
      | DozenPlayerAction
      | StepupPlayerAction
      | { type: 'draw'; source?: Draw['source'] | undefined }
    >();
  });
});

import { describe, expect, it } from 'vitest';

import { LiveSearchQuery, parseLiveSearchMessage } from './search.js';

describe('the query of a live search', () => {
  it('takes a mode, a race and the level of the bot', () => {
    expect(LiveSearchQuery.parse({ mode: 'flip', race: '1', level: 'hard' })).toBeTruthy();
    expect(LiveSearchQuery.safeParse({}).success).toBe(false);
    expect(LiveSearchQuery.safeParse({ mode: 'chess' }).success).toBe(false);
    expect(LiveSearchQuery.safeParse({ mode: 'flip', level: 'best' }).success).toBe(false);
  });
});

describe('a message of a live search', () => {
  it.each([
    { type: 'searching', waitedMs: 0 },
    { type: 'matched', gameId: 'g', bot: false },
    { type: 'matched', gameId: 'g', bot: true, level: 'normal' },
    { type: 'refused', code: 'not-joined' },
  ])('parses $type', (message) => {
    expect(parseLiveSearchMessage(JSON.stringify(message))).toEqual({ ok: true, value: message });
  });

  it('must say whether the opponent is the bot', () => {
    expect(parseLiveSearchMessage('{"type":"matched","gameId":"g"}').ok).toBe(false);
    expect(parseLiveSearchMessage('nothing').ok).toBe(false);
  });
});

import { describe, expect, it } from 'vitest';

import { nextBotName } from './account.js';

describe('nextBotName', () => {
  it('gives the names in order and skips the taken ones', () => {
    expect(nextBotName(['Ana'])).toBe('Milo');
    expect(nextBotName(['Ana', 'Milo'])).toBe('Luna');
    expect(nextBotName(['Milo', 'Otto'])).toBe('Luna');
    expect(nextBotName(['Milo', 'Luna', 'Otto', 'Pip', 'Fern'])).toBe('Milo 2');
  });
});

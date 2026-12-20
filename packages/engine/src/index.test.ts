import { describe, expect, it } from 'vitest';

import { ENGINE_VERSION } from './index.js';

describe('ENGINE_VERSION', () => {
  it('is 0.1.0', () => {
    expect(ENGINE_VERSION).toBe('0.1.0');
  });
});

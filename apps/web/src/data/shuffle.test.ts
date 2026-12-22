import { afterEach, describe, expect, it, vi } from 'vitest';

import { checkShuffle } from './shuffle';

/** The SHA-256 of "abc123". */
const HASH = '6ca13d52ca70c883e0f0bb101e425a89e8624de51db2d2392593af6a84118090';

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('checkShuffle', () => {
  it('matches the hash of the revealed seed', async () => {
    await expect(checkShuffle({ seed: 'abc123', seedHash: HASH })).resolves.toBe('match');
  });

  it('reports another seed as a mismatch', async () => {
    await expect(checkShuffle({ seed: 'abc124', seedHash: HASH })).resolves.toBe('mismatch');
  });

  it('checks nothing without a hash', async () => {
    await expect(checkShuffle({ seed: 'abc123', seedHash: null })).resolves.toBe('unchecked');
  });

  it('checks nothing without Web Crypto', async () => {
    vi.stubGlobal('crypto', {});
    await expect(checkShuffle({ seed: 'abc123', seedHash: HASH })).resolves.toBe('unchecked');
  });
});

import { createPrivateKey } from 'node:crypto';
import { Buffer } from 'node:buffer';
import { describe, expect, it } from 'vitest';

import { vapidKeys } from './vapid-keys.mjs';

describe('vapidKeys', () => {
  it('makes a new P-256 pair whose halves belong together', async () => {
    const [first, second] = [await vapidKeys(), await vapidKeys()];
    const point = Buffer.from(first.publicKey, 'base64url');
    // Booleans only: a failure must not print a key.
    const key = createPrivateKey({
      format: 'jwk',
      key: {
        kty: 'EC',
        crv: 'P-256',
        x: point.subarray(1, 33).toString('base64url'),
        y: point.subarray(33).toString('base64url'),
        d: first.privateKey,
      },
    });

    expect(point.length === 65 && point[0] === 4).toBe(true);
    expect(key.asymmetricKeyDetails?.namedCurve).toBe('prime256v1');
    expect(first.privateKey === second.privateKey).toBe(false);
  });
});

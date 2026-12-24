// Makes the key pair of notifications (Web Push, VAPID): `node vapid-keys.mjs`.
// It prints the pair and stores it nowhere. docs/deploy.md says where each
// value goes.

import { webcrypto } from 'node:crypto';
import { Buffer } from 'node:buffer';
import process from 'node:process';
import { pathToFileURL } from 'node:url';

/** A new P-256 pair in base64url: the uncompressed public point and the private
 *  scalar. */
export async function vapidKeys() {
  const pair = await webcrypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, [
    'sign',
    'verify',
  ]);
  const point = await webcrypto.subtle.exportKey('raw', pair.publicKey);
  const { d } = await webcrypto.subtle.exportKey('jwk', pair.privateKey);
  return { publicKey: Buffer.from(point).toString('base64url'), privateKey: d };
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const { publicKey, privateKey } = await vapidKeys();
  process.stdout.write(`VAPID_PUBLIC_KEY=${publicKey}\nVAPID_PRIVATE_KEY=${privateKey}\n`);
}

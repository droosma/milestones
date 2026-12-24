// The two standards of Web Push, on WebCrypto: the encryption of the message
// for one browser (RFC 8291, RFC 8188 `aes128gcm`) and the signature that
// names this server to the push service (VAPID, RFC 8292).

const encoder = new TextEncoder();

export function fromBase64url(text: string): Uint8Array {
  const binary = atob(text.replaceAll('-', '+').replaceAll('_', '/'));
  return Uint8Array.from(binary, (char) => char.charCodeAt(0));
}

export function toBase64url(bytes: Uint8Array | ArrayBuffer): string {
  let binary = '';
  for (const byte of new Uint8Array(bytes)) binary += String.fromCharCode(byte);
  return btoa(binary).replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '');
}

function concat(...parts: Uint8Array[]): Uint8Array {
  const joined = new Uint8Array(parts.reduce((length, part) => length + part.length, 0));
  let at = 0;
  for (const part of parts) {
    joined.set(part, at);
    at += part.length;
  }
  return joined;
}

const ECDH = { name: 'ECDH', namedCurve: 'P-256' } as const;
const ECDSA = { name: 'ECDSA', namedCurve: 'P-256' } as const;

/** The JWK of a P-256 key, from the uncompressed public point and, for a
 *  private key, the scalar. */
function jwk(publicKey: string, d?: string): JsonWebKey {
  const point = fromBase64url(publicKey);
  if (point.length !== 65 || point[0] !== 4) {
    throw new Error('not an uncompressed P-256 point');
  }
  return {
    kty: 'EC',
    crv: 'P-256',
    x: toBase64url(point.subarray(1, 33)),
    y: toBase64url(point.subarray(33)),
    ...(d !== undefined && { d }),
  };
}

async function hkdf(
  salt: Uint8Array,
  secret: Uint8Array,
  info: Uint8Array,
  length: number,
): Promise<Uint8Array> {
  const key = await crypto.subtle.importKey('raw', secret, 'HKDF', false, ['deriveBits']);
  const params = { name: 'HKDF', hash: 'SHA-256', salt, info };
  return new Uint8Array(await crypto.subtle.deriveBits(params, key, length * 8));
}

/** A key pair of the sender for one message; a test passes the published one. */
export type Sender = { publicKey: string; privateKey: string };

async function newSender(): Promise<Sender> {
  const pair = (await crypto.subtle.generateKey(ECDH, true, ['deriveBits'])) as CryptoKeyPair;
  const raw = (await crypto.subtle.exportKey('raw', pair.publicKey)) as ArrayBuffer;
  const secret = (await crypto.subtle.exportKey('jwk', pair.privateKey)) as JsonWebKey;
  return { publicKey: toBase64url(raw), privateKey: secret.d! };
}

/** The request body for the browser with the keys `p256dh` and `auth`: one
 *  `aes128gcm` record. `salt` and `sender` are fresh for every message. */
export async function encryptMessage(
  plaintext: Uint8Array,
  { p256dh, auth }: { p256dh: string; auth: string },
  salt: Uint8Array = crypto.getRandomValues(new Uint8Array(16)),
  sender?: Sender,
): Promise<Uint8Array> {
  const from = sender ?? (await newSender());
  const ownKey = await crypto.subtle.importKey(
    'jwk',
    jwk(from.publicKey, from.privateKey),
    ECDH,
    false,
    ['deriveBits'],
  );
  const theirKey = await crypto.subtle.importKey('raw', fromBase64url(p256dh), ECDH, false, []);
  // The types of Workers call the peer key `$public`; the runtime takes `public`.
  const agreement = { name: 'ECDH', public: theirKey } as unknown as SubtleCryptoDeriveKeyAlgorithm;
  const shared = new Uint8Array(await crypto.subtle.deriveBits(agreement, ownKey, 256));
  const senderPoint = fromBase64url(from.publicKey);
  const keyInfo = concat(encoder.encode('WebPush: info\0'), fromBase64url(p256dh), senderPoint);
  const input = await hkdf(fromBase64url(auth), shared, keyInfo, 32);
  const key = await hkdf(salt, input, encoder.encode('Content-Encoding: aes128gcm\0'), 16);
  const nonce = await hkdf(salt, input, encoder.encode('Content-Encoding: nonce\0'), 12);
  const aes = await crypto.subtle.importKey('raw', key, 'AES-GCM', false, ['encrypt']);
  // The byte 2 ends the last record.
  const sealed = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv: nonce },
    aes,
    concat(plaintext, new Uint8Array([2])),
  );
  // The header: salt, record size 4096, and the public key of the sender.
  const header = concat(salt, new Uint8Array([0, 0, 16, 0, senderPoint.length]), senderPoint);
  return concat(header, new Uint8Array(sealed));
}

export type VapidKeys = { publicKey: string; privateKey: string; contact: string };

/** How long one signature is good; the standard allows at most a day. */
const VAPID_LIFETIME_S = 12 * 60 * 60;

/** The `Authorization` header for the push service of `endpoint`. */
export async function vapidAuthorization(
  endpoint: string,
  { publicKey, privateKey, contact }: VapidKeys,
  now: number,
): Promise<string> {
  const part = (value: object) => toBase64url(encoder.encode(JSON.stringify(value)));
  const claims = {
    aud: new URL(endpoint).origin,
    exp: Math.floor(now / 1000) + VAPID_LIFETIME_S,
    sub: contact,
  };
  const unsigned = `${part({ typ: 'JWT', alg: 'ES256' })}.${part(claims)}`;
  const key = await crypto.subtle.importKey('jwk', jwk(publicKey, privateKey), ECDSA, false, [
    'sign',
  ]);
  const signature = await crypto.subtle.sign(
    { name: 'ECDSA', hash: 'SHA-256' },
    key,
    encoder.encode(unsigned),
  );
  return `vapid t=${unsigned}.${toBase64url(signature)}, k=${publicKey}`;
}

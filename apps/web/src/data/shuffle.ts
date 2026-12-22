// The check of the fair shuffle (DESIGN.md section 4): the server sends the
// hash of its shuffle seed at the deal and reveals the seed at the end. The
// browser hashes the seed with Web Crypto and compares the two.

import type { FairShuffle } from './game';

/** `unchecked` means there was nothing to compare, or no way to compare it. */
export type ShuffleCheck = 'match' | 'mismatch' | 'unchecked';

/** Whether the hex SHA-256 of the revealed seed is the hash of the deal. */
export async function checkShuffle({ seed, seedHash }: FairShuffle): Promise<ShuffleCheck> {
  // A page without a secure context has no `crypto.subtle`.
  if (seedHash === null || globalThis.crypto?.subtle === undefined) {
    return 'unchecked';
  }
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(seed));
  const hex = Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0'));
  return hex.join('') === seedHash ? 'match' : 'mismatch';
}

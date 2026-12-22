// The fair shuffle (DESIGN.md section 4): the seed stays secret until the game
// ends, and its hash is sent at the deal so players can check it afterwards.

const toHex = (bytes: Uint8Array) =>
  Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');

/** The hex SHA-256 of the seed string. */
export async function hashSeed(seed: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(seed));
  return toHex(new Uint8Array(digest));
}

/** A new seed of 256 random bits and its hash. */
export async function createSeed(): Promise<{ seed: string; seedHash: string }> {
  const seed = toHex(crypto.getRandomValues(new Uint8Array(32)));
  return { seed, seedHash: await hashSeed(seed) };
}

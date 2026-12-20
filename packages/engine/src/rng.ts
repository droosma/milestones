// Seeded random number generator for the engine.
//
// sfc32 ("small, fast, cheezy" 32-bit, by Chris Lenz) is the generator, and
// cyrb128 (by bryc) turns the seed string into the four 32-bit words sfc32
// needs. Both are short public-domain algorithms, written out here so the
// engine has no dependencies.
//
// The state is a plain object of 32-bit unsigned ints, so it can live in game
// state and survive JSON serialization. Every function is pure: it returns a
// new state and never mutates its input.

export type RngState = { a: number; b: number; c: number; d: number };

const UINT32 = 4294967296; // 2 ** 32

/** Hash a string into four 32-bit unsigned ints (cyrb128). */
function cyrb128(seed: string): [number, number, number, number] {
  let h1 = 1779033703;
  let h2 = 3144134277;
  let h3 = 1013904242;
  let h4 = 2773480762;
  for (let i = 0; i < seed.length; i++) {
    const k = seed.charCodeAt(i);
    h1 = h2 ^ Math.imul(h1 ^ k, 597399067);
    h2 = h3 ^ Math.imul(h2 ^ k, 2869860233);
    h3 = h4 ^ Math.imul(h3 ^ k, 951274213);
    h4 = h1 ^ Math.imul(h4 ^ k, 2716044179);
  }
  h1 = Math.imul(h3 ^ (h1 >>> 18), 597399067);
  h2 = Math.imul(h4 ^ (h2 >>> 22), 2869860233);
  h3 = Math.imul(h1 ^ (h3 >>> 17), 951274213);
  h4 = Math.imul(h2 ^ (h4 >>> 19), 2716044179);
  // Reference finalization: fold into h1 first, then XOR the others with the new h1.
  h1 = (h1 ^ h2 ^ h3 ^ h4) >>> 0;
  h2 = (h2 ^ h1) >>> 0;
  h3 = (h3 ^ h1) >>> 0;
  h4 = (h4 ^ h1) >>> 0;
  return [h1, h2, h3, h4];
}

/** One sfc32 step: the raw 32-bit output and the next state. */
function step(state: RngState): [number, RngState] {
  const { a, b, c, d } = state;
  const t = (a + b + d) >>> 0;
  return [
    t,
    {
      a: (b ^ (b >>> 9)) >>> 0,
      b: (c + (c << 3)) >>> 0,
      c: (((c << 21) | (c >>> 11)) + t) >>> 0,
      d: (d + 1) >>> 0,
    },
  ];
}

/** Seed the generator from a string. Discards the first 15 outputs, as sfc32 usually does. */
export function seedRng(seed: string): RngState {
  const [a, b, c, d] = cyrb128(seed);
  let state: RngState = { a, b, c, d };
  for (let i = 0; i < 15; i++) {
    state = step(state)[1];
  }
  return state;
}

/** A float in [0, 1) and the next state. Never mutates `state`. */
export function nextFloat(state: RngState): [number, RngState] {
  const [t, next] = step(state);
  return [t / UINT32, next];
}

/** An integer in [0, maxExclusive) and the next state. maxExclusive must be >= 1. */
export function nextInt(state: RngState, maxExclusive: number): [number, RngState] {
  if (!Number.isInteger(maxExclusive) || maxExclusive < 1) {
    throw new RangeError(`maxExclusive must be an integer >= 1, got ${maxExclusive}`);
  }
  const [value, next] = nextFloat(state);
  return [Math.floor(value * maxExclusive), next];
}

/** Fisher-Yates shuffle. Returns a new array and the next state; `items` is not changed. */
export function shuffle<T>(items: readonly T[], state: RngState): [T[], RngState] {
  const result = items.slice();
  let next = state;
  for (let i = result.length - 1; i > 0; i--) {
    const [j, after] = nextInt(next, i + 1);
    next = after;
    const held = result[i]!;
    result[i] = result[j]!;
    result[j] = held;
  }
  return [result, next];
}

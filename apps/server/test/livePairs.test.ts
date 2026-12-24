// Who plays whom in a live search: the pure function (DESIGN.md section 8).
import { describe, expect, it } from 'vitest';

import { type LiveSearch, choose, nextChange } from '../src/livePairs.js';

const NOW = 1_900_000_000_000;

/** A search that has waited `waited` milliseconds at `NOW`. */
const search = (playerId: string, waited = 0, more: Partial<LiveSearch> = {}): LiveSearch => ({
  playerId,
  mode: 'express',
  race: false,
  askedAt: NOW - waited,
  struck: false,
  lastStranger: null,
  blocked: [],
  ...more,
});

const chosen = (searches: LiveSearch[], now = NOW) => {
  const { pairs, bots } = choose(searches, now);
  return {
    pairs: pairs.map((pair) => pair.map((s) => s.playerId).join('+')),
    bots: bots.map((s) => s.playerId),
  };
};

const pairs = (...searches: LiveSearch[]) => chosen(searches).pairs;

describe('choose', () => {
  it('gives two searches one game, the longer waiting player first', () => {
    expect(pairs(search('bo', 1000), search('ana', 2000))).toEqual(['ana+bo']);
  });

  it('takes the one who waits longest first', () => {
    expect(pairs(search('cas', 1000), search('ana', 3000), search('bo', 2000))).toEqual(['ana+bo']);
  });

  it('pairs only the same mode and race', () => {
    const others = [
      search('ana', 3000),
      search('bo', 2000, { mode: 'standard' }),
      search('cas', 1000, { race: true }),
    ];
    expect(pairs(...others)).toEqual([]);
    expect(pairs(...others, search('dee', 0, { race: true }))).toEqual(['cas+dee']);
  });

  it('never pairs a player with themselves', () => {
    expect(pairs(search('ana', 1000), search('ana'))).toEqual([]);
  });

  it('never pairs a block, in either direction', () => {
    expect(pairs(search('ana', 1000, { blocked: ['bo'] }), search('bo'))).toEqual([]);
    expect(pairs(search('ana', 1000), search('bo', 0, { blocked: ['ana'] }))).toEqual([]);
  });

  it('takes the last stranger only when nobody else waits', () => {
    const ana = search('ana', 3000, { lastStranger: 'bo' });
    const bo = search('bo', 2000);

    expect(pairs(ana, bo)).toEqual(['ana+bo']);
    expect(pairs(ana, bo, search('cas'))).toEqual(['ana+cas']);
    // Also when only the other one remembers it.
    expect(
      pairs(search('ana', 3000), search('bo', 2000, { lastStranger: 'ana' }), search('cas')),
    ).toEqual(['ana+cas']);
  });

  it('matches players with strikes with each other first', () => {
    const struck = { struck: true };
    expect(
      pairs(search('ana', 9000, struck), search('bo', 8000), search('cas', 0, struck)),
    ).toEqual(['ana+cas']);
  });

  it('opens a player with strikes to everybody after 20 seconds', () => {
    expect(pairs(search('ana', 19_999, { struck: true }), search('bo'))).toEqual([]);
    expect(pairs(search('ana', 20_000, { struck: true }), search('bo'))).toEqual(['ana+bo']);
    // The wait of the one with strikes counts, not that of the other.
    expect(pairs(search('ana', 30_000), search('bo', 0, { struck: true }))).toEqual([]);
  });

  it('gives the bot after 60 seconds, not before', () => {
    expect(chosen([search('ana', 59_999)])).toEqual({ pairs: [], bots: [] });
    expect(chosen([search('ana', 60_000)])).toEqual({ pairs: [], bots: ['ana'] });
  });

  it('prefers a person to the bot', () => {
    expect(chosen([search('ana', 60_000), search('bo')])).toEqual({
      pairs: ['ana+bo'],
      bots: [],
    });
  });

  it('knows when time changes the choice', () => {
    expect(nextChange(search('ana', 0, { struck: true }), NOW)).toBe(NOW + 20_000);
    expect(nextChange(search('ana', 20_000, { struck: true }), NOW)).toBe(NOW + 40_000);
    expect(nextChange(search('ana', 5000), NOW)).toBe(NOW + 55_000);
  });
});

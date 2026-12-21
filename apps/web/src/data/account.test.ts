import { render } from '@testing-library/react';
import { createElement } from 'react';
import { describe, expect, it } from 'vitest';

import { AccountProvider, createFakeAccountClient, useAccount } from './account';
import type { AccountClient } from './account';

const client = createFakeAccountClient();

describe('createFakeAccountClient', () => {
  it('me() returns the sample player with two-letter initials and a rating', () => {
    const me = client.me();
    expect(me.initials).toMatch(/^[A-Z]{2}$/);
    expect(me.rating).toBeGreaterThan(0);
    // The sample data of Home.dc.html and Profile.dc.html.
    expect(me.name).toBe('Alex R.');
    expect(me.reliability).toBe(98);
    expect(me.winRate).toBe(58);
    expect(me.streak).toBe('W3');
    expect(me.gamesPlayed).toBe(212);
    expect(me.since).toBe('March');
    expect(me.region).toBe('EU West');
  });

  it('asyncGames() has your-turn and waiting games, at most 10', () => {
    const games = client.asyncGames();
    expect(games.length).toBeGreaterThan(0);
    expect(games.length).toBeLessThanOrEqual(10);
    expect(games.some((game) => game.yourTurn)).toBe(true);
    expect(games.some((game) => !game.yourTurn)).toBe(true);
  });

  it('buddies() covers all three presence values', () => {
    const presences = new Set(client.buddies().map((buddy) => buddy.presence));
    expect(presences).toContain('online');
    expect(presences).toContain('in-game');
    expect(presences).toContain('offline');
  });

  it('buddies() serves the sample people of Buddies.dc.html', () => {
    const names = client.buddies().map((buddy) => buddy.name);
    expect(names).toEqual(['Mira K.', 'Jonas V.', 'Priya S.', 'Ruben D.']);
  });

  it('opponentFor() never returns the player themself', () => {
    for (const mode of ['standard', 'express', 'flip'] as const) {
      expect(client.opponentFor(mode).id).not.toBe(client.me().id);
    }
  });

  it('me(), the buddies and opponentFor() carry the pace and games of the design', () => {
    // MatchFound.dc.html: You, pace Fast, 212 games.
    const me = client.me();
    expect(me.pace).toBe('Fast');
    expect(me.games).toBe(212);
    // MatchFound.dc.html: Mira, pace Fast, 167 games.
    const mira = client.buddies().find((buddy) => buddy.name === 'Mira K.');
    expect(mira).toMatchObject({ pace: 'Fast', games: 167 });
    // Every fake opponent carries both fields for the Match found rows.
    for (const mode of ['standard', 'express', 'flip'] as const) {
      const opponent = client.opponentFor(mode);
      expect(opponent.pace).not.toBe('');
      expect(opponent.games).toBeGreaterThan(0);
    }
  });

  it('ratings lists exactly the three modes', () => {
    const modes = client.profileStats().ratings.map((rating) => rating.mode);
    expect([...modes].sort()).toEqual(['express', 'flip', 'standard']);
  });

  it('profileStats() serves the sample reliability and stats of Profile.dc.html', () => {
    const stats = client.profileStats();
    expect(stats.reliability).toEqual({
      abandoned: 1,
      timeoutLosses: 0,
      reconnects: '4 of 4',
    });
    expect(stats.stats.length).toBeGreaterThan(0);
    const ratings = stats.ratings.map(({ mode, rating }) => ({ mode, rating }));
    expect(ratings).toEqual([
      { mode: 'express', rating: 1540 },
      { mode: 'flip', rating: 1488 },
      { mode: 'standard', rating: 1616 },
    ]);
  });

  it('inviteCode() returns the sample code of Buddies.dc.html', () => {
    expect(client.inviteCode()).toBe('K7Q2MX');
  });

  it('buddyRequests() returns the pending request of Sam T.', () => {
    const requests = client.buddyRequests();
    expect(requests).toHaveLength(1);
    expect(requests[0]?.from.name).toBe('Sam T.');
    expect(requests[0]?.from.initials).toBe('ST');
  });

  it('invites() serves the challenge of Games.dc.html', () => {
    const invites = client.invites();
    expect(invites).toHaveLength(1);
    expect(invites[0]).toMatchObject({
      from: { name: 'Ruben D.' },
      mode: 'express',
      pace: 'async',
      detail: '24 h per turn · expires in 6 days',
    });
  });

  it('finishedGames() serves the finished game of Games.dc.html', () => {
    const games = client.finishedGames();
    expect(games).toHaveLength(1);
    expect(games[0]).toMatchObject({
      opponent: { name: 'Mira K.' },
      mode: 'standard',
      won: true,
      when: '2 days ago',
    });
  });
});

describe('useAccount', () => {
  it('throws outside a provider', () => {
    let seen: AccountClient | undefined;
    function Probe() {
      seen = useAccount();
      return null;
    }
    expect(() => render(createElement(Probe))).toThrow(/AccountProvider/);
    expect(seen).toBeUndefined();
  });

  it('returns the client inside a provider', () => {
    const seen: AccountClient[] = [];
    function Collect() {
      seen.push(useAccount());
      return null;
    }
    render(
      createElement(AccountProvider, {
        client,
        children: createElement(Collect),
      }),
    );
    expect(seen).toEqual([client]);
  });
});

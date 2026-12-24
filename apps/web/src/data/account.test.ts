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

  it('inviteCode() returns the sample code of Buddies.dc.html', () => {
    expect(client.inviteCode()).toBe('K7Q2MX');
  });

  it('buddyRequests() returns the pending request of Sam T.', () => {
    const requests = client.buddyRequests();
    expect(requests).toHaveLength(1);
    expect(requests[0]?.from.name).toBe('Sam T.');
    expect(requests[0]?.from.initials).toBe('ST');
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

import { cleanup, render, waitFor } from '@testing-library/react';
import { StrictMode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { MyGames, PlayerStats } from '@milestones/protocol';

import { formatRate, formatStreak, formatTurnTime } from './format';
import { createFakePlayerClient, PlayerProvider, usePlayer } from './player';
import {
  createFakeStatsClient,
  createStatsClient,
  StatsProvider,
  useMyGames,
  useStats,
} from './stats';
import type { StatsClient } from './stats';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const SAMPLE = createFakeStatsClient();

function stubFetch(answer: () => Response | Error) {
  const fetch = vi.fn<typeof globalThis.fetch>(async () => {
    const value = answer();
    if (value instanceof Error) throw value;
    return value;
  });
  vi.stubGlobal('fetch', fetch);
  return fetch;
}

/** Renders `hook` as a screen does: only for a signed-in player. */
function renderWithClient<T>(hook: () => T, client: StatsClient = createStatsClient()) {
  const seen: { value?: T; player?: string } = {};
  function Screen() {
    seen.value = hook();
    return null;
  }
  function Gate() {
    seen.player = usePlayer().state.status;
    return seen.player === 'signed-in' ? <Screen /> : null;
  }
  const { unmount } = render(
    <StrictMode>
      <PlayerProvider client={createFakePlayerClient()}>
        <StatsProvider client={client}>
          <Gate />
        </StatsProvider>
      </PlayerProvider>
    </StrictMode>,
  );
  return { seen, unmount };
}

describe.each([
  ['useStats', useStats, '/api/me/stats', () => SAMPLE.stats(), {}],
  [
    'useMyGames',
    useMyGames,
    '/api/me/games',
    () => SAMPLE.games(),
    { headers: { 'X-Milestones-Visible': '1' } },
  ],
] as const)('%s', (_, useHook, path, sample, init) => {
  it('is ready with the reply', async () => {
    const data = await sample();
    const fetch = stubFetch(() => Response.json(data));
    const { seen } = renderWithClient<unknown>(useHook);
    await waitFor(() => {
      expect(seen.value).toEqual({ status: 'ready', data });
    });
    expect(fetch).toHaveBeenLastCalledWith(`${location.origin}${path}`, {
      ...init,
      signal: expect.any(AbortSignal),
    });
  });

  it.each([
    ['a 500', () => new Response('Oops', { status: 500 }), false],
    ['a network error', () => new TypeError('Failed to fetch'), true],
    ['a reply that does not fit the schema', () => Response.json({ open: 'none' }), false],
    ['a reply that is not JSON', () => new Response('<html>'), false],
  ])('is failed on %s', async (_, answer, noConnection) => {
    stubFetch(answer);
    const { seen } = renderWithClient<unknown>(useHook);
    await waitFor(() => {
      expect(seen.value).toEqual({ status: 'failed', noConnection });
    });
  });

  it('is loading until the reply arrives', async () => {
    vi.stubGlobal('fetch', () => new Promise<Response>(() => {}));
    const { seen } = renderWithClient<unknown>(useHook);
    await waitFor(() => {
      expect(seen.value).toEqual({ status: 'loading' });
    });
  });

  it('signs the player out on 401', async () => {
    stubFetch(() => new Response('Unauthorized', { status: 401 }));
    const { seen } = renderWithClient<unknown>(useHook);
    await waitFor(() => {
      expect(seen.player).toBe('signed-out');
    });
    // The hook never showed the answer as a failure.
    expect(seen.value).toEqual({ status: 'loading' });
  });

  it('loads fresh data each time a screen opens', async () => {
    const data = await sample();
    const fetch = stubFetch(() => Response.json(data));
    for (let opened = 0; opened < 2; opened += 1) {
      fetch.mockClear();
      const { seen, unmount } = renderWithClient<unknown>(useHook);
      await waitFor(() => {
        expect(seen.value).toMatchObject({ status: 'ready' });
      });
      expect(fetch).toHaveBeenCalled();
      unmount();
    }
  });
});

describe('the sign of life', () => {
  it('is not given by a hidden page', async () => {
    vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
    const data = await SAMPLE.games();
    const fetch = stubFetch(() => Response.json(data));

    await createStatsClient().games();

    expect(fetch).toHaveBeenLastCalledWith(`${location.origin}/api/me/games`, {
      signal: expect.any(AbortSignal),
    });
  });
});

describe('createFakeStatsClient', () => {
  it('serves the sample numbers of Profile.dc.html that fit the schema', async () => {
    const stats = PlayerStats.parse(await SAMPLE.stats());
    expect(stats.total.games).toBe(212);
    expect(formatRate(stats.winRate)).toBe('58%');
    expect(formatStreak(stats.streak)).toBe('W3');
    expect(formatTurnTime(stats.medianTurnMs)).toBe('6.4 s');
    expect(stats.total.wins).toBe(
      Object.values(stats.modes).reduce((sum, mode) => sum + mode.wins, 0),
    );
    expect(MyGames.parse(await SAMPLE.games()).finished).toHaveLength(3);
  });
});

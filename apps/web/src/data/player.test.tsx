import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import { StrictMode } from 'react';
import type { ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { createFakePlayerClient, createPlayerClient, PlayerProvider, usePlayer } from './player';
import type { PlayerClient } from './player';

const PLAYER = { id: 'p1', name: 'Kim', nameChosen: true, createdAt: 1, showOnline: true };

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function stubFetch(...answers: (Response | Error)[]) {
  const fetch = vi.fn<typeof globalThis.fetch>();
  for (const answer of answers) {
    if (answer instanceof Error) fetch.mockRejectedValueOnce(answer);
    else fetch.mockResolvedValueOnce(answer);
  }
  vi.stubGlobal('fetch', fetch);
  return fetch;
}

function renderPlayer(client: PlayerClient = createPlayerClient()) {
  return renderHook(() => usePlayer(), {
    wrapper: ({ children }: { children: ReactNode }) => (
      <StrictMode>
        <PlayerProvider client={client}>{children}</PlayerProvider>
      </StrictMode>
    ),
  });
}

describe('PlayerProvider', () => {
  it('is loading, then signed in on 200, and loads once', async () => {
    const fetch = stubFetch(Response.json(PLAYER));
    const { result } = renderPlayer();
    expect(result.current.state).toEqual({ status: 'loading' });
    await waitFor(() => {
      expect(result.current.state).toEqual({ status: 'signed-in', player: PLAYER });
    });
    expect(fetch).toHaveBeenCalledExactlyOnceWith(`${location.origin}/api/me`, {
      signal: expect.any(AbortSignal),
    });
  });

  it.each([
    ['signed-out', 'a 401', new Response('Unauthorized', { status: 401 })],
    ['unreachable', 'a network error', new TypeError('Failed to fetch')],
    ['unreachable', 'a server error', new Response('Oops', { status: 500 })],
  ])('is %s on %s', async (status, _, answer) => {
    stubFetch(answer);
    const { result } = renderPlayer();
    await waitFor(() => {
      expect(result.current.state).toEqual({ status });
    });
  });

  it('updates the state on rename and sign-out', async () => {
    const renamed = { ...PLAYER, name: 'Robin' };
    const fetch = stubFetch(
      Response.json(PLAYER),
      Response.json(renamed),
      new Response(null, { status: 204 }),
    );
    const { result } = renderPlayer();
    await waitFor(() => {
      expect(result.current.state.status).toBe('signed-in');
    });

    await act(() => result.current.rename('Robin'));
    expect(result.current.state).toEqual({ status: 'signed-in', player: renamed });
    expect(fetch).toHaveBeenLastCalledWith(`${location.origin}/api/me`, {
      signal: expect.any(AbortSignal),
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'Robin' }),
    });

    sessionStorage.setItem('milestones.dev', 'Ana');
    await act(() => result.current.signOut());
    expect(result.current.state).toEqual({ status: 'signed-out' });
    expect(fetch).toHaveBeenLastCalledWith(`${location.origin}/api/auth/signout?dev=Ana`, {
      signal: expect.any(AbortSignal),
      method: 'POST',
    });
    expect(sessionStorage.getItem('milestones.dev')).toBeNull();
  });

  it('keeps the state when rename or sign-out fails', async () => {
    stubFetch(
      Response.json(PLAYER),
      new Response('Bad request', { status: 400 }),
      new Response('Forbidden', { status: 403 }),
    );
    const { result } = renderPlayer();
    await waitFor(() => {
      expect(result.current.state.status).toBe('signed-in');
    });

    await expect(result.current.rename('')).rejects.toThrow('400');
    await expect(result.current.signOut()).rejects.toThrow('403');
    expect(result.current.state).toEqual({ status: 'signed-in', player: PLAYER });
  });

  it('deletes the account on 204, and keeps the state on 409 or a failure', async () => {
    const fetch = stubFetch(
      Response.json(PLAYER),
      Response.json({ error: 'open-games' }, { status: 409 }),
      new Response('Oops', { status: 500 }),
      new TypeError('Failed to fetch'),
      new Response(null, { status: 204 }),
    );
    const { result } = renderPlayer();
    await waitFor(() => {
      expect(result.current.state.status).toBe('signed-in');
    });

    await expect(result.current.deleteAccount()).resolves.toBe('open-games');
    await expect(result.current.deleteAccount()).rejects.toThrow('500');
    await expect(result.current.deleteAccount()).rejects.toThrow('Failed to fetch');
    expect(result.current.state).toEqual({ status: 'signed-in', player: PLAYER });

    await act(async () => {
      await expect(result.current.deleteAccount()).resolves.toBe('deleted');
    });
    expect(result.current.state).toEqual({ status: 'signed-out' });
    expect(fetch).toHaveBeenLastCalledWith(`${location.origin}/api/me`, {
      signal: expect.any(AbortSignal),
      method: 'DELETE',
    });
  });

  it('signs in the fake account player without a server', async () => {
    const fetch = stubFetch();
    const { result } = renderPlayer(createFakePlayerClient());
    await waitFor(() => {
      expect(result.current.state).toMatchObject({
        status: 'signed-in',
        player: { id: 'alex', name: 'Alex R.', nameChosen: true },
      });
    });

    await act(() => result.current.rename('Robin'));
    expect(result.current.state).toMatchObject({ player: { name: 'Robin' } });
    await act(() => result.current.signOut());
    expect(result.current.state).toEqual({ status: 'signed-out' });
    expect(fetch).not.toHaveBeenCalled();
  });
});

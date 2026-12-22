import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { StrictMode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { App } from './App';
import { createFakePlayerClient, createPlayerClient, PlayerProvider } from './data/player';
import type { PlayerClient } from './data/player';

afterEach(() => {
  cleanup();
  history.replaceState(null, '', '/');
  sessionStorage.clear();
  localStorage.clear();
  vi.unstubAllGlobals();
});

function renderApp(client: PlayerClient = createFakePlayerClient()) {
  return render(
    <StrictMode>
      <PlayerProvider client={client}>
        <App />
      </PlayerProvider>
    </StrictMode>,
  );
}

const PLAYER = { id: 'p1', name: 'Ana', nameChosen: true, createdAt: 1 };

/** A server where only a test player is signed in. */
function stubServer(dev: boolean) {
  const fetch = vi.fn<typeof globalThis.fetch>(async (input) => {
    const url = new URL(input as string);
    if (url.pathname === '/api/auth/config') return Response.json({ dev });
    return url.searchParams.has('dev')
      ? Response.json(PLAYER)
      : new Response('Unauthorized', { status: 401 });
  });
  vi.stubGlobal('fetch', fetch);
  return fetch;
}

const googleLink = () => screen.findByRole('link', { name: 'Continue with Google' });

describe('App', () => {
  it('renders the Milestones heading on the home route', async () => {
    history.replaceState(null, '', '/');
    renderApp();
    expect(await screen.findByRole('heading', { level: 1, name: 'Milestones' })).toBeDefined();
  });

  it('renders the result screen on the result route', async () => {
    history.replaceState(null, '', '/#/result?scene=standard-win');
    renderApp();
    expect(await screen.findByRole('heading', { level: 1, name: 'You win!' })).toBeDefined();
  });

  it('renders the game table on the table route', async () => {
    history.replaceState(null, '', '/#/table?scene=standard-hand3');
    renderApp();
    expect(
      await screen.findByRole('heading', { level: 1, name: 'Standard · Hand 3' }),
    ).toBeDefined();
  });

  it('renders the match found screen on the match route', async () => {
    history.replaceState(null, '', '/#/match?mode=express');
    renderApp();
    expect(await screen.findByText('Express · opponent found')).toBeDefined();
  });

  it('renders the card gallery on the cards route', async () => {
    history.replaceState(null, '', '/#/cards');
    renderApp();
    expect(await screen.findByRole('heading', { level: 1, name: 'Card faces' })).toBeDefined();
  });

  it('renders the searching screen on the searching route', async () => {
    history.replaceState(null, '', '/#/searching?mode=standard&hold=1');
    renderApp();
    expect(
      await screen.findByRole('heading', { level: 1, name: 'Looking for an opponent' }),
    ).toBeDefined();
  });

  it('renders the buddies screen on the buddies route', async () => {
    history.replaceState(null, '', '/#/buddies');
    renderApp();
    expect(await screen.findByRole('heading', { level: 1, name: 'Buddies' })).toBeDefined();
    expect(screen.getByText('Invite a buddy')).toBeDefined();
  });

  it('renders the Milestones heading for an unknown route', async () => {
    history.replaceState(null, '', '/#/whatever');
    renderApp();
    expect(await screen.findByRole('heading', { level: 1, name: 'Milestones' })).toBeDefined();
  });

  it('marks the committed route on the root element', async () => {
    history.replaceState(null, '', '/#/table?scene=standard-hand3&sheet=laydown');
    renderApp();
    await waitFor(() => {
      expect(document.documentElement.dataset.route).toBe(
        '#/table?scene=standard-hand3&sheet=laydown',
      );
    });
  });
});

describe('App, signed out', () => {
  it('shows the sign-in screen on a game link, and leads back to it', async () => {
    stubServer(false);
    history.replaceState(null, '', '/#/game/abc');
    renderApp(createPlayerClient());
    expect((await googleLink()).getAttribute('href')).toBe(
      '/api/auth/google/start?returnTo=%23%2Fgame%2Fabc',
    );
    expect(screen.getByRole('heading', { level: 1, name: 'Milestones' })).toBeDefined();
    expect(screen.queryByRole('navigation')).toBeNull();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('says that the sign-in failed and returns to Home afterwards', async () => {
    stubServer(false);
    history.replaceState(null, '', '/#/signin?error=1');
    renderApp(createPlayerClient());
    expect((await screen.findByRole('alert')).textContent).toBe('Sign-in did not work. Try again.');
    expect((await googleLink()).getAttribute('href')).toBe(
      '/api/auth/google/start?returnTo=%23%2F',
    );
  });

  it('shows no error line on #/signin', async () => {
    stubServer(false);
    history.replaceState(null, '', '/#/signin');
    renderApp(createPlayerClient());
    await googleLink();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('offers no test players when the server says dev: false', async () => {
    const fetch = stubServer(false);
    renderApp(createPlayerClient());
    await googleLink();
    await waitFor(() => {
      expect(fetch).toHaveBeenCalledWith(`${location.origin}/api/auth/config`);
    });
    expect(screen.queryByRole('button', { name: /^Play as/ })).toBeNull();
  });

  it('signs in a test player in this tab only when the server says dev: true', async () => {
    const fetch = stubServer(true);
    history.replaceState(null, '', '/#/buddies');
    renderApp(createPlayerClient());
    expect(await screen.findByRole('button', { name: 'Play as Ben' })).toBeDefined();
    await userEvent.click(screen.getByRole('button', { name: 'Play as Ana' }));

    expect(await screen.findByRole('heading', { level: 1, name: 'Buddies' })).toBeDefined();
    expect(sessionStorage.getItem('milestones.dev')).toBe('Ana');
    expect(localStorage.length).toBe(0);
    expect(fetch).toHaveBeenLastCalledWith(`${location.origin}/api/me?dev=Ana`);
  });

  it('leaves the sign-in route for Home once signed in', async () => {
    history.replaceState(null, '', '/#/signin?error=1');
    renderApp();
    await waitFor(() => {
      expect(location.hash).toBe('#/');
    });
  });
});

describe('App, server unreachable', () => {
  it('offers "Try again", which loads the player again', async () => {
    const me = vi
      .fn<PlayerClient['me']>()
      .mockRejectedValueOnce(new TypeError('Failed to fetch'))
      .mockResolvedValue(PLAYER);
    renderApp({ ...createFakePlayerClient(), me });
    await userEvent.click(await screen.findByRole('button', { name: 'Try again' }));
    expect(await screen.findByRole('heading', { level: 1, name: 'Milestones' })).toBeDefined();
    expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull();
    expect(me).toHaveBeenCalledTimes(2);
  });
});

import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { StrictMode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { App } from './App';
import { createFakePlayerClient, createPlayerClient, PlayerProvider } from './data/player';
import type { PlayerClient } from './data/player';
import { createFakeStatsClient, StatsProvider } from './data/stats';

afterEach(() => {
  cleanup();
  history.replaceState(null, '', '/');
  sessionStorage.clear();
  localStorage.clear();
  delete document.documentElement.dataset.route;
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

function renderApp(client: PlayerClient = createFakePlayerClient()) {
  return render(
    <StrictMode>
      <PlayerProvider client={client}>
        {/* Without friends, Play a friend goes on to the link. */}
        <StatsProvider
          client={{
            ...createFakeStatsClient(),
            friends: async () => ({ friends: [], requests: [] }),
          }}
        >
          <App />
        </StatsProvider>
      </PlayerProvider>
    </StrictMode>,
  );
}

const PLAYER = { id: 'p1', name: 'Ana', nameChosen: true, createdAt: 1, showOnline: true };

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

  it('links to the privacy page on the sign-in screen', async () => {
    renderApp(createFakePlayerClient(false));

    const link = await screen.findByRole('link', { name: 'Privacy' });
    expect(link.getAttribute('href')).toBe('/privacy.html');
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

  it.each([
    ['#/game/abc', '%23%2Fgame%2Fabc'],
    ['https://evil.example', '%23%2F'],
  ])('leads from a failed attempt for %s back to %s', async (returnTo, expected) => {
    stubServer(false);
    history.replaceState(null, '', `/#/signin?error=1&returnTo=${encodeURIComponent(returnTo)}`);
    renderApp(createPlayerClient());
    expect((await googleLink()).getAttribute('href')).toBe(
      `/api/auth/google/start?returnTo=${expected}`,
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

  it('offers no test players in a production build', async () => {
    vi.stubEnv('DEV', false);
    stubServer(true);
    renderApp(createPlayerClient());
    await googleLink();
    // Lets a config answer arrive, had the screen asked for one.
    await new Promise((resolve) => setTimeout(resolve, 0));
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
    expect(fetch).toHaveBeenLastCalledWith(`${location.origin}/api/me?dev=Ana`, {
      signal: expect.any(AbortSignal),
    });
  });

  it('leaves the sign-in route for Home once signed in', async () => {
    history.replaceState(null, '', '/#/signin?error=1');
    renderApp();
    await waitFor(() => {
      expect(location.hash).toBe('#/');
    });
  });
});

describe('App, first sign-in', () => {
  /** A player who has not chosen a name yet; `rename` chooses it. */
  function newPlayer(rename?: PlayerClient['rename']): PlayerClient {
    return {
      ...createFakePlayerClient(),
      me: async () => ({ ...PLAYER, name: 'Ana Suggested', nameChosen: false }),
      rename: rename ?? (async (name) => ({ ...PLAYER, name })),
    };
  }

  const nameInput = async () =>
    (await screen.findByRole('textbox', { name: 'Display name' })) as HTMLInputElement;
  const save = () => screen.getByRole('button', { name: 'Continue' }) as HTMLButtonElement;

  it('asks for a name first, then shows the route the player came for', async () => {
    history.replaceState(null, '', '/#/buddies');
    const rename = vi.fn<PlayerClient['rename']>(async (name) => ({ ...PLAYER, name }));
    renderApp(newPlayer(rename));

    expect((await nameInput()).value).toBe('Ana Suggested');
    expect(screen.getByText('This is the name other players see.')).toBeDefined();
    expect(screen.queryByRole('button', { name: 'Cancel' })).toBeNull();
    expect(screen.queryByRole('navigation')).toBeNull();
    expect(screen.queryByRole('heading', { level: 1 })).toBeNull();

    await userEvent.click(save());

    expect(await screen.findByRole('heading', { level: 1, name: 'Buddies' })).toBeDefined();
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(rename).toHaveBeenCalledWith('Ana Suggested');
    expect(location.hash).toBe('#/buddies');
  });

  it('cannot save an empty or a 21-character name', async () => {
    renderApp(newPlayer());
    const input = await nameInput();

    // `fireEvent` gets past `maxLength`, as a script or an autofill could.
    for (const name of ['', '   ', 'a'.repeat(21)]) {
      fireEvent.change(input, { target: { value: name } });
      expect(save().disabled).toBe(true);
    }
    fireEvent.change(input, { target: { value: 'a'.repeat(20) } });
    expect(save().disabled).toBe(false);
  });

  it('keeps the text and shows an error when saving fails', async () => {
    const rename = vi
      .fn<PlayerClient['rename']>()
      .mockRejectedValueOnce(new TypeError('Failed to fetch'))
      .mockResolvedValue({ ...PLAYER, name: 'Sunny' });
    renderApp(newPlayer(rename));
    const input = await nameInput();
    await userEvent.clear(input);
    await userEvent.type(input, 'Sunny');
    await userEvent.click(save());

    expect((await screen.findByRole('alert')).textContent).toBe(
      'Your name was not saved. Try again.',
    );
    expect(input.value).toBe('Sunny');

    await userEvent.click(save());
    expect(await screen.findByRole('heading', { level: 1, name: 'Milestones' })).toBeDefined();
  });
});

describe('App, waiting for the player', () => {
  const wait = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));
  const appName = () => screen.queryByRole('heading', { level: 1, name: 'Milestones' });
  const loadingText = () => screen.queryByText('Loading…');

  /** A server that never answers `/api/me` until `answers` is set. The time
   *  limit runs on the fake timers, which `AbortSignal.timeout` ignores. */
  function silentServer() {
    vi.useFakeTimers();
    vi.spyOn(AbortSignal, 'timeout').mockImplementation((ms) => {
      const controller = new AbortController();
      setTimeout(() => controller.abort(new DOMException('Too slow', 'TimeoutError')), ms);
      return controller.signal;
    });
    const server = { answers: false };
    vi.stubGlobal(
      'fetch',
      vi.fn<typeof globalThis.fetch>((_, init) =>
        server.answers
          ? Promise.resolve(Response.json(PLAYER))
          : new Promise((_resolve, reject) => {
              const signal = init?.signal;
              signal?.addEventListener('abort', () => reject(signal.reason as Error));
            }),
      ),
    );
    return server;
  }

  it('shows the name at once, and Loading after one second', async () => {
    silentServer();
    renderApp(createPlayerClient());
    expect(appName()).not.toBeNull();
    await wait(999);
    expect(loadingText()).toBeNull();
    await wait(1);
    expect(loadingText()).not.toBeNull();
    // The screenshot script waits for this mark, so the wait must not set it.
    expect(document.documentElement.dataset.route).toBeUndefined();
  });

  it('gives up after 10 seconds, and trying again works', async () => {
    const server = silentServer();
    renderApp(createPlayerClient());
    await wait(9999);
    expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull();
    await wait(1);
    server.answers = true;
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    await wait(0);
    expect(screen.queryByRole('navigation')).not.toBeNull();
  });

  it('never shows Loading for a fast answer', async () => {
    const server = silentServer();
    server.answers = true;
    renderApp(createPlayerClient());
    await wait(0);
    expect(screen.queryByRole('navigation')).not.toBeNull();
    await wait(1000);
    expect(loadingText()).toBeNull();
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

describe('App, session ended during an action', () => {
  /** A server that knows the session until an action or `end` ends it: from
   *  then on every call but the sign-in config gets `status`. */
  function sessionServer(status: number) {
    const session = { ended: false };
    vi.stubGlobal(
      'fetch',
      vi.fn<typeof globalThis.fetch>(async (input, init) => {
        const { pathname } = new URL(input as string);
        if (pathname === '/api/auth/config') return Response.json({ dev: false });
        if (init?.method !== undefined) session.ended = true;
        return session.ended ? new Response('No', { status }) : Response.json(PLAYER);
      }),
    );
    return session;
  }

  /** A socket the server refuses: it closes without ever opening. */
  class RefusedSocket extends EventTarget {
    readonly readyState = 3;
    constructor() {
      super();
      setTimeout(() => this.dispatchEvent(new CloseEvent('close', { code: 1006 })));
    }
    send(): void {}
    close(): void {}
  }

  async function open(route: string) {
    history.replaceState(null, '', route);
    renderApp(createPlayerClient());
    return userEvent.setup();
  }

  const click = async (user: ReturnType<typeof userEvent.setup>, name: string) =>
    user.click(await screen.findByRole('button', { name }));

  it.each([
    ['creating a game', '/#/', ['Play a friend']],
    ['renaming', '/#/profile', ['Change name', 'Continue']],
    ['deleting the account', '/#/profile', ['Delete account', 'Delete my account']],
  ])('shows the sign-in screen on a 401 from %s', async (_, route, buttons) => {
    sessionServer(401);
    const user = await open(route);
    for (const name of buttons) await click(user, name);
    await googleLink();
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.queryByRole('alert')).toBeNull();
    expect(location.hash).toBe(route.slice(1));
  });

  it.each([
    ['renaming', ['Change name', 'Continue'], 'Your name was not saved. Try again.'],
    [
      'deleting the account',
      ['Delete account', 'Delete my account'],
      'Your account was not deleted. Try again.',
    ],
  ])('keeps the message on a 500 from %s', async (_, buttons, message) => {
    sessionServer(500);
    const user = await open('/#/profile');
    for (const name of buttons) await click(user, name);
    expect((await screen.findByRole('alert')).textContent).toBe(message);
  });

  it('shows the sign-in screen on a refused game socket, and leads back to the game', async () => {
    const session = sessionServer(401);
    vi.stubGlobal('WebSocket', RefusedSocket);
    await open('/#/game/abc');
    await screen.findByRole('heading', { name: 'Waiting for your friend' });
    session.ended = true;

    const link = await screen.findByRole(
      'link',
      { name: 'Continue with Google' },
      { timeout: 4000 },
    );
    expect(link.getAttribute('href')).toBe('/api/auth/google/start?returnTo=%23%2Fgame%2Fabc');

    // The sign-in leaves the app, which then starts again on `returnTo`.
    cleanup();
    session.ended = false;
    renderApp(createPlayerClient());
    expect(await screen.findByRole('heading', { name: 'Waiting for your friend' })).toBeDefined();
  });

  it('shows the sign-in screen when a later session check gets the 401', async () => {
    const me = vi.fn<typeof globalThis.fetch>().mockResolvedValueOnce(Response.json(PLAYER));
    me.mockRejectedValueOnce(new TypeError('Failed to fetch'));
    me.mockImplementation(async (input) =>
      new URL(input as string).pathname === '/api/auth/config'
        ? Response.json({ dev: false })
        : new Response('No', { status: 401 }),
    );
    vi.stubGlobal('fetch', me);
    vi.stubGlobal('WebSocket', RefusedSocket);
    await open('/#/game/abc');

    expect(
      await screen.findByRole('link', { name: 'Continue with Google' }, { timeout: 8000 }),
    ).toBeDefined();
  }, 10_000);

  it.each([
    ['a 500', async () => new Response('Oops', { status: 500 })],
    ['a network failure', () => Promise.reject(new TypeError('Failed to fetch'))],
  ])('stays on the game when the session check gets %s', async (_, answer) => {
    const me = vi.fn<typeof globalThis.fetch>().mockResolvedValueOnce(Response.json(PLAYER));
    me.mockImplementation(answer);
    vi.stubGlobal('fetch', me);
    vi.stubGlobal('WebSocket', RefusedSocket);
    await open('/#/game/abc');

    await waitFor(
      () => {
        expect(me).toHaveBeenCalledTimes(2);
      },
      { timeout: 4000 },
    );
    expect(screen.getByRole('heading', { name: 'Waiting for your friend' })).toBeDefined();
    expect(screen.queryByRole('link', { name: 'Continue with Google' })).toBeNull();
  });
});

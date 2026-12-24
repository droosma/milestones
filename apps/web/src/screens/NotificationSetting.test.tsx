import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { MyGames } from '@milestones/protocol';

import { AccountProvider, createFakeAccountClient } from '../data/account';
import { createFakePlayerClient, PlayerProvider, usePlayer } from '../data/player';
import { closeOverNotifications, closeTurnNotification, syncSubscription } from '../data/push';
import { createFakeStatsClient, StatsProvider } from '../data/stats';
import { FriendsScreen } from './FriendsScreen';
import { NotificationOffer, NotificationSetting } from './NotificationSetting';
import { ProfileScreen } from './ProfileScreen';
import { RematchRequests } from './RematchRequests';

const KEY =
  'BA1Hxzyi1RUM1b5wjxsn7nGxAszw2u61m164i3MrAIxHF6YK5h4SDYic-dRuU_RCPCfA5aq9ojSwk5Y2EmClBPs';
const ENDPOINT = 'https://push.example.net/device';
const ON = 'Turn on notifications';
const OFF = 'Turn off notifications';

/** The id of the player of `createFakePlayerClient`. */
let playerId = '';
beforeEach(async () => {
  playerId = (await createFakePlayerClient().me())!.id;
});

/** A browser with a service worker and push; `permission` is what it holds. */
function browser(permission: NotificationPermission, answer: NotificationPermission = 'granted') {
  let current: unknown = null;
  const shown: { tag: string; close: () => void }[] = [];
  const unsubscribe = vi.fn(async () => {
    current = null;
    return true;
  });
  const subscribe = vi.fn(async (options: { applicationServerKey: Uint8Array }) => {
    current = {
      endpoint: ENDPOINT,
      options: { applicationServerKey: options.applicationServerKey.buffer },
      toJSON: () => ({ endpoint: ENDPOINT, keys: { p256dh: 'p', auth: 'a' } }),
      unsubscribe,
    };
    return current;
  });
  const registration = {
    pushManager: { getSubscription: async () => current, subscribe },
    getNotifications: async () => shown,
  };
  const notification = {
    permission,
    requestPermission: vi.fn(async () => {
      notification.permission = answer;
      return answer;
    }),
  };
  Object.defineProperty(navigator, 'serviceWorker', {
    configurable: true,
    value: { getRegistration: async () => registration },
  });
  vi.stubGlobal('PushManager', class {});
  vi.stubGlobal('Notification', notification);
  return { notification, subscribe, unsubscribe, shown };
}

/** The server; returns the changes that the app sent. */
function server(publicKey: string | null = KEY) {
  const calls: [string, unknown][] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init?: RequestInit) => {
      if (url.endsWith('/api/push')) return Response.json({ publicKey });
      calls.push([init!.method!, JSON.parse(init!.body as string)]);
      return new Response(null, { status: 204 });
    }),
  );
  return calls;
}

function SignedIn({ children }: { children: React.ReactNode }) {
  return usePlayer().state.status === 'signed-in' ? children : null;
}

const shownIn = (children: React.ReactNode, stats = createFakeStatsClient()) =>
  render(
    <PlayerProvider client={createFakePlayerClient()}>
      <StatsProvider client={stats}>
        <SignedIn>{children}</SignedIn>
      </StatsProvider>
    </PlayerProvider>,
  );

const settled = () => new Promise((resolve) => setTimeout(resolve, 20));

afterEach(() => {
  cleanup();
  localStorage.clear();
  delete (navigator as { serviceWorker?: unknown }).serviceWorker;
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('NotificationSetting', () => {
  it('asks for permission only after a tap, then turns on', async () => {
    const { notification, subscribe } = browser('default');
    const calls = server();
    shownIn(<NotificationSetting />);

    const button = await screen.findByRole('button', { name: ON });
    expect(notification.requestPermission).not.toHaveBeenCalled();
    await userEvent.click(button);

    await screen.findByRole('button', { name: OFF });
    expect(subscribe).toHaveBeenCalledWith(expect.objectContaining({ userVisibleOnly: true }));
    expect(calls).toEqual([
      ['PUT', { endpoint: ENDPOINT, keys: { p256dh: 'p', auth: 'a' }, turns: true }],
    ]);
  });

  it('turns "Your turn" off and on while the rest stays on', async () => {
    const { unsubscribe } = browser('default');
    const calls = server();
    shownIn(<NotificationSetting />);
    await userEvent.click(await screen.findByRole('button', { name: ON }));
    const turns = await screen.findByRole<HTMLInputElement>('checkbox', { name: 'Your turn' });
    expect(turns.checked).toBe(true);

    await userEvent.click(turns);

    await waitFor(() => expect(calls.at(-1)).toMatchObject(['PUT', { turns: false }]));
    expect(turns.checked).toBe(false);
    expect(screen.getByRole('button', { name: OFF })).toBeDefined();
    expect(unsubscribe).not.toHaveBeenCalled();

    // A sign-in keeps the choice.
    await syncSubscription(playerId);
    expect(calls.at(-1)).toMatchObject(['PUT', { turns: false }]);

    await userEvent.click(turns);
    await waitFor(() => expect(calls.at(-1)).toMatchObject(['PUT', { turns: true }]));
  });

  it('keeps "Your turn" off for each player who turned it off', async () => {
    browser('default');
    const calls = server();
    localStorage.setItem('milestones.push.noturns.someone-else', '1');
    shownIn(<NotificationSetting />);
    await userEvent.click(await screen.findByRole('button', { name: ON }));
    await userEvent.click(await screen.findByRole('checkbox', { name: 'Your turn' }));
    await waitFor(() => expect(calls.at(-1)).toMatchObject(['PUT', { turns: false }]));

    expect(localStorage.getItem('milestones.push.noturns.someone-else')).toBe('1');
    expect(localStorage.getItem(`milestones.push.noturns.${playerId}`)).toBe('1');
  });

  it('closes the notification of a turn of the game that is opened only', async () => {
    const { shown } = browser('granted');
    const [opened, another] = [vi.fn(), vi.fn()];
    shown.push({ tag: 'turn:g', close: opened }, { tag: 'turn:h', close: another });

    await closeTurnNotification('g');

    expect(opened).toHaveBeenCalled();
    expect(another).not.toHaveBeenCalled();
  });

  it('turns off on this device', async () => {
    const { unsubscribe } = browser('default');
    const calls = server();
    shownIn(<NotificationSetting />);
    await userEvent.click(await screen.findByRole('button', { name: ON }));

    await userEvent.click(await screen.findByRole('button', { name: OFF }));

    await screen.findByRole('button', { name: ON });
    expect(calls.at(-1)).toEqual(['DELETE', { endpoint: ENDPOINT }]);
    expect(unsubscribe).toHaveBeenCalled();
  });

  it.each([
    ['blocked already', 'denied' as const, false],
    ['blocked at the question', 'default' as const, true],
  ])('says how to change it when %s', async (_name, permission, tap) => {
    browser(permission, 'denied');
    server();
    shownIn(<NotificationSetting />);

    if (tap) await userEvent.click(await screen.findByRole('button', { name: ON }));

    expect(await screen.findByText(/Notifications are blocked\. To change that/)).toBeDefined();
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('points an iPhone that has not installed the site to the install line', async () => {
    vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue(
      'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) Version/18.0 Safari/604.1',
    );
    server();
    shownIn(<NotificationSetting />);

    expect(await screen.findByText(/Share, then Add to Home Screen/)).toBeDefined();
  });

  it('offers nothing when the server has no keys', async () => {
    browser('default');
    server(null);
    const { container } = shownIn(<NotificationSetting />);

    await settled();

    expect(container.textContent).toBe('');
  });

  it('tells the server again at a sign-in, and ends the one of another player', async () => {
    const { unsubscribe } = browser('default');
    const calls = server();
    shownIn(<NotificationSetting />);
    await userEvent.click(await screen.findByRole('button', { name: ON }));
    await screen.findByRole('button', { name: OFF });

    await syncSubscription(playerId);
    expect(calls.map(([method]) => method)).toEqual(['PUT', 'PUT']);
    await syncSubscription('somebody-else');

    expect(unsubscribe).toHaveBeenCalled();
    expect(calls).toHaveLength(2);
  });

  it.each(['signOut', 'deleteAccount'] as const)('ends with %s', async (action) => {
    const { unsubscribe } = browser('default');
    server();
    function Leave() {
      const player = usePlayer();
      return <button onClick={() => void player[action]()}>Leave</button>;
    }
    shownIn(
      <>
        <NotificationSetting />
        <Leave />
      </>,
    );
    await userEvent.click(await screen.findByRole('button', { name: ON }));
    await screen.findByRole('button', { name: OFF });

    await userEvent.click(screen.getByRole('button', { name: 'Leave' }));

    await waitFor(() => expect(unsubscribe).toHaveBeenCalled());
  });

  it('closes the notifications of requests that are over', async () => {
    const { shown } = browser('granted');
    const [over, waiting] = [vi.fn(), vi.fn()];
    const [played, yours] = [vi.fn(), vi.fn()];
    shown.push({ tag: 'invite:old', close: over }, { tag: 'friend:f1', close: waiting });
    shown.push({ tag: 'turn:theirs', close: played }, { tag: 'turn:mine', close: yours });
    const news = vi.fn();
    shown.push({ tag: 'friends:f2', close: news });
    const [found, seen] = [vi.fn(), vi.fn()];
    shown.push({ tag: 'match:mine', close: found }, { tag: 'match:gone', close: seen });

    await closeOverNotifications({
      open: [
        { gameId: 'theirs', yourTurn: false },
        { gameId: 'mine', yourTurn: true },
      ],
      invites: [],
      rematches: [],
      friendRequests: [{ id: 'f1', name: 'Bo' }],
    } as unknown as MyGames);

    expect(over).toHaveBeenCalled();
    expect(waiting).not.toHaveBeenCalled();
    expect(played).toHaveBeenCalled();
    expect(yours).not.toHaveBeenCalled();
    expect(news).not.toHaveBeenCalled();
    expect(found).not.toHaveBeenCalled();
    expect(seen).toHaveBeenCalled();
  });

  it('closes the news of a found opponent of the game that is opened only', async () => {
    const { shown } = browser('granted');
    const [opened, another] = [vi.fn(), vi.fn()];
    shown.push({ tag: 'match:mine', close: opened }, { tag: 'match:other', close: another });

    await closeTurnNotification('mine');

    expect(opened).toHaveBeenCalled();
    expect(another).not.toHaveBeenCalled();
  });
});

describe('the offer and the setting on one screen', () => {
  async function bothFollow() {
    // The offer comes after the setting in one case and before it in the other.
    await waitFor(() => expect(screen.getAllByRole('button', { name: ON })).toHaveLength(2));

    await userEvent.click(screen.getAllByRole('button', { name: ON })[0]!);

    await screen.findByRole('button', { name: OFF });
    expect(screen.queryByRole('button', { name: ON })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Not now' })).toBeNull();
  }

  it('change together on Stats', async () => {
    browser('default');
    server();
    const stats = createFakeStatsClient();
    const games = (await stats.games())!;
    stats.games = async () => ({ ...games, friendRequests: [{ id: 'f1', name: 'Bo' }] });
    stats.friends = async () => ({ friends: [{ id: 'f1', name: 'Bo' }], requests: [] });
    shownIn(
      <AccountProvider client={createFakeAccountClient()}>
        <ProfileScreen />
      </AccountProvider>,
      stats,
    );

    await userEvent.click(await screen.findByRole('button', { name: 'Accept' }));

    await bothFollow();
  });

  // Friends lists invites only, so the offer is put next to the screen here.
  it('change together on Friends', async () => {
    browser('default');
    server();
    shownIn(
      <>
        <FriendsScreen />
        <NotificationOffer onClose={() => {}} />
      </>,
    );

    await bothFollow();
  });
});

describe('the offer after a first friend', () => {
  async function acceptFirst() {
    const stats = createFakeStatsClient();
    stats.friends = async () => ({ friends: [{ id: 'f1', name: 'Bo' }], requests: [] });
    const games = (await stats.games())!;
    shownIn(
      <RematchRequests
        games={{
          status: 'ready',
          data: { ...games, friendRequests: [{ id: 'f1', name: 'Bo' }] },
        }}
      />,
      stats,
    );
    await userEvent.click(await screen.findByRole('button', { name: 'Accept' }));
  }

  it('comes once', async () => {
    browser('default');
    server();

    await acceptFirst();
    await userEvent.click(await screen.findByRole('button', { name: 'Not now' }));
    expect(screen.queryByRole('button', { name: ON })).toBeNull();
    cleanup();
    await acceptFirst();
    await settled();

    expect(screen.queryByRole('button', { name: ON })).toBeNull();
  });
});

import { afterEach, describe, expect, it, vi } from 'vitest';

import source from '../../public/sw.js?raw';

type Handler = (event: unknown) => void;

/** The service worker, run against a stand-in for its global scope. */
type Client = { url: string; postMessage: () => void; focus: () => Promise<void> };

const client = (path: string) => ({
  url: `https://milestones.example${path}`,
  postMessage: vi.fn(),
  focus: vi.fn(async () => {}),
});

function worker(apps: Client[] = []) {
  const handlers: Record<string, Handler> = {};
  const scope = {
    addEventListener: (type: string, handler: Handler) => {
      handlers[type] = handler;
    },
    skipWaiting: vi.fn(),
    registration: {
      getNotifications: vi.fn(async (): Promise<unknown[]> => []),
      showNotification: vi.fn(async () => {}),
    },
    clients: { matchAll: vi.fn(async () => apps), openWindow: vi.fn(async () => {}) },
  };
  new Function('self', source)(scope);
  /** Fires an event and waits for what the worker waits for. */
  async function fire(type: string, event: object) {
    let waited: unknown;
    handlers[type]!({ ...event, waitUntil: (promise: unknown) => (waited = promise) });
    await waited;
  }
  return { scope, fire };
}

afterEach(() => vi.restoreAllMocks());

describe('the service worker', () => {
  it('shows a notification and closes those that are over', async () => {
    const { scope, fire } = worker();
    const over = { data: { endsAt: Date.now() - 1 }, close: vi.fn() };
    const open = { data: {}, close: vi.fn() };
    scope.registration.getNotifications.mockResolvedValue([over, open]);
    const message = { body: 'Ana invites you to a game of Express', tag: 'invite:g', endsAt: 5 };

    await fire('push', { data: { json: () => message } });

    expect(scope.registration.showNotification).toHaveBeenCalledWith('Milestones', {
      body: message.body,
      tag: 'invite:g',
      icon: '/icons/icon-192.png',
      data: { endsAt: 5 },
    });
    expect(over.close).toHaveBeenCalled();
    expect(open.close).not.toHaveBeenCalled();
  });

  it.each([
    [7, true],
    [8, false],
    [21, false],
    [22, true],
  ])('shows a turn at %i o’clock of the device with silent %s', async (hour, silent) => {
    vi.spyOn(Date.prototype, 'getHours').mockReturnValue(hour);
    const { scope, fire } = worker();
    const message = { body: 'Your turn against Ben', tag: 'turn:g', endsAt: 5 };

    await fire('push', { data: { json: () => message } });

    expect(scope.registration.showNotification).toHaveBeenCalledWith(
      'Milestones',
      expect.objectContaining({ tag: 'turn:g', renotify: true, silent }),
    );
  });

  const tap = () => ({ notification: { close: vi.fn() } });

  it('opens My games on a tap with the app closed', async () => {
    const { scope, fire } = worker();

    await fire('notificationclick', tap());

    expect(scope.clients.openWindow).toHaveBeenCalledWith('/#/games');
  });

  it('brings the open app to My games', async () => {
    const app = client('/#/friends');
    const { scope, fire } = worker([app]);

    await fire('notificationclick', tap());

    expect(app.postMessage).toHaveBeenCalledWith({ type: 'open-requests' });
    expect(app.focus).toHaveBeenCalled();
    expect(scope.clients.openWindow).not.toHaveBeenCalled();
  });

  it('passes over a window that does not show the app', async () => {
    const [privacy, app] = [client('/privacy.html'), client('/')];
    const { scope, fire } = worker([privacy, app]);

    await fire('notificationclick', tap());

    expect(app.postMessage).toHaveBeenCalledWith({ type: 'open-requests' });
    expect(app.focus).toHaveBeenCalled();
    expect(privacy.focus).not.toHaveBeenCalled();
    expect(scope.clients.openWindow).not.toHaveBeenCalled();
  });

  it('opens the app on a tap with only the privacy page open', async () => {
    const privacy = client('/privacy.html');
    const { scope, fire } = worker([privacy]);

    await fire('notificationclick', tap());

    expect(scope.clients.openWindow).toHaveBeenCalledWith('/#/games');
    expect(privacy.focus).not.toHaveBeenCalled();
  });
});

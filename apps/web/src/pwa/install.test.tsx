import { act, cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { parseRoute } from '../router';
import { registerServiceWorker } from './install';
import { InstallOffer } from './InstallOffer';

const IPHONE_SAFARI =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1';
/** The browser inside another app: no `Safari/`. */
const IPHONE_IN_APP =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Instagram 350.0';

const HINT = 'To install: Share, then Add to Home Screen.';
const button = () => screen.queryByRole('button', { name: 'Install on this phone' });

/** Fires what Chromium fires when the page can be installed. */
function offerInstall() {
  const event = Object.assign(new Event('beforeinstallprompt', { cancelable: true }), {
    prompt: vi.fn(() => Promise.resolve()),
  });
  act(() => {
    window.dispatchEvent(event);
  });
  return event;
}

function onIphone(userAgent: string): void {
  vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue(userAgent);
}

afterEach(() => {
  cleanup();
  // Forgets the offer of the test.
  window.dispatchEvent(new Event('appinstalled'));
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('InstallOffer', () => {
  it('shows nothing on a browser that cannot install', () => {
    const { container } = render(<InstallOffer />);

    expect(container.textContent).toBe('');
  });

  it('shows the button for an offer, and asks the browser once', async () => {
    render(<InstallOffer />);
    const event = offerInstall();
    expect(event.defaultPrevented).toBe(true);

    await userEvent.click(screen.getByRole('button', { name: 'Install on this phone' }));

    expect(event.prompt).toHaveBeenCalledOnce();
    expect(button()).toBeNull();
  });

  it('shows the button for an offer that came before the screen', () => {
    offerInstall();
    render(<InstallOffer />);

    expect(button()).not.toBeNull();
  });

  it('drops the button when the app gets installed', () => {
    render(<InstallOffer />);
    offerInstall();

    act(() => {
      window.dispatchEvent(new Event('appinstalled'));
    });

    expect(button()).toBeNull();
  });

  it('says how on an iPhone', () => {
    onIphone(IPHONE_SAFARI);
    render(<InstallOffer />);

    expect(screen.getByText(HINT)).toBeDefined();
    expect(button()).toBeNull();
  });

  it('shows nothing in the browser inside another app on an iPhone', () => {
    onIphone(IPHONE_IN_APP);
    render(<InstallOffer />);

    expect(screen.queryByText(HINT)).toBeNull();
  });

  it('shows nothing in the installed app on an iPhone', () => {
    onIphone(IPHONE_SAFARI);
    vi.stubGlobal('navigator', { userAgent: IPHONE_SAFARI, standalone: true });
    render(<InstallOffer />);

    expect(screen.queryByText(HINT)).toBeNull();
  });

  it('shows nothing in the installed app elsewhere', () => {
    vi.stubGlobal('matchMedia', (query: string) => ({
      matches: query === '(display-mode: standalone)',
    }));
    render(<InstallOffer />);
    offerInstall();

    expect(button()).toBeNull();
  });
});

describe('registerServiceWorker', () => {
  const register = vi.fn(() => Promise.resolve());

  it('registers the worker in a production build', () => {
    vi.stubGlobal('navigator', { serviceWorker: { register } });

    registerServiceWorker(true);

    expect(register).toHaveBeenCalledExactlyOnceWith('/sw.js');
  });

  it('goes to My games when a tapped notification asks for it', () => {
    const serviceWorker = Object.assign(new EventTarget(), { register, startMessages: vi.fn() });
    vi.stubGlobal('navigator', { serviceWorker });
    window.location.hash = '#/friends';

    registerServiceWorker(true);
    serviceWorker.dispatchEvent(new MessageEvent('message', { data: { type: 'other' } }));
    expect(window.location.hash).toBe('#/friends');
    serviceWorker.dispatchEvent(new MessageEvent('message', { data: { type: 'open-requests' } }));

    expect(parseRoute(window.location.hash)).toEqual({ screen: 'games' });
    expect(serviceWorker.startMessages).toHaveBeenCalled();
    window.location.hash = '';
  });

  it('registers no worker in development', () => {
    register.mockClear();
    vi.stubGlobal('navigator', { serviceWorker: { register } });

    registerServiceWorker(false);

    expect(register).not.toHaveBeenCalled();
  });

  it('does nothing in a browser without service workers', () => {
    vi.stubGlobal('navigator', {});

    expect(() => {
      registerServiceWorker(true);
    }).not.toThrow();
  });
});

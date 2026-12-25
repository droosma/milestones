import { act, cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { parseRoute } from '../router';
import { registerServiceWorker } from './install';

const IPHONE_SAFARI =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1';
/** The browser inside another app: no `Safari/`. */
const IPHONE_IN_APP =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Instagram 350.0';

const ANDROID_CHROME =
  'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0.0.0 Mobile Safari/537.36';
const ANDROID_FIREFOX = 'Mozilla/5.0 (Android 15; Mobile; rv:143.0) Gecko/143.0 Firefox/143.0';
/** The browser inside another app: `; wv)`. */
const ANDROID_WEBVIEW =
  'Mozilla/5.0 (Linux; Android 15; Pixel 9; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/141.0.0.0 Mobile Safari/537.36';
const DESKTOP =
  'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0.0.0 Safari/537.36';

const HINT = 'To install: Share, then Add to Home Screen.';
const ANDROID_HINT = 'To install: open the browser menu, then Install app or Add to Home screen.';
const BRAVE_HINT =
  'Brave can only add a shortcut that opens in Brave. To install the app, open this site in Chrome.';
const shortcut = () => screen.queryByRole('button', { name: 'Add a shortcut' });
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

function onBrowser(userAgent: string): void {
  vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue(userAgent);
}

/** Brave has `navigator.brave`. It must not be called. */
function onBrave(): { isBrave: () => void } {
  onBrowser(ANDROID_CHROME);
  const brave = { isBrave: vi.fn() };
  Object.defineProperty(navigator, 'brave', { configurable: true, value: brave });
  return brave;
}

let InstallOffer: typeof import('./InstallOffer').InstallOffer;

// A new page for each test: it keeps the offer and `appinstalled`.
beforeEach(async () => {
  vi.resetModules();
  ({ InstallOffer } = await import('./InstallOffer'));
});

afterEach(() => {
  cleanup();
  Reflect.deleteProperty(navigator, 'brave');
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
    onBrowser(IPHONE_SAFARI);
    render(<InstallOffer />);

    expect(screen.getByText(HINT)).toBeDefined();
    expect(button()).toBeNull();
  });

  it('shows nothing in the browser inside another app on an iPhone', () => {
    onBrowser(IPHONE_IN_APP);
    render(<InstallOffer />);

    expect(screen.queryByText(HINT)).toBeNull();
  });

  it('shows nothing in the installed app on an iPhone', () => {
    onBrowser(IPHONE_SAFARI);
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

describe('InstallOffer on Android', () => {
  it('says that Brave only adds a shortcut', () => {
    const brave = onBrave();
    render(<InstallOffer />);

    expect(screen.getByText(BRAVE_HINT)).toBeDefined();
    expect(screen.queryByRole('button')).toBeNull();
    expect(brave.isBrave).not.toHaveBeenCalled();
  });

  it('offers a shortcut in Brave, and keeps the hint after the dialog', async () => {
    onBrave();
    render(<InstallOffer />);
    const event = offerInstall();
    expect(screen.getByText(BRAVE_HINT)).toBeDefined();
    expect(button()).toBeNull();

    await userEvent.click(screen.getByRole('button', { name: 'Add a shortcut' }));

    expect(event.prompt).toHaveBeenCalledOnce();
    expect(shortcut()).toBeNull();
    expect(screen.getByText(BRAVE_HINT)).toBeDefined();
  });

  it('shows only the button in Chrome, and the menu hint after the dialog', async () => {
    onBrowser(ANDROID_CHROME);
    render(<InstallOffer />);
    offerInstall();
    expect(screen.queryByText(ANDROID_HINT)).toBeNull();

    await userEvent.click(screen.getByRole('button', { name: 'Install on this phone' }));

    expect(button()).toBeNull();
    expect(screen.getByText(ANDROID_HINT)).toBeDefined();
  });

  it('says how to install from the menu of Firefox', () => {
    onBrowser(ANDROID_FIREFOX);
    render(<InstallOffer />);

    expect(screen.getByText(ANDROID_HINT)).toBeDefined();
    expect(screen.queryByRole('button')).toBeNull();
  });

  it.each([
    ['Chrome', () => onBrowser(ANDROID_CHROME)],
    ['Brave', onBrave],
  ])('shows nothing in %s after the app got installed', (_, arrive) => {
    arrive();
    const { container } = render(<InstallOffer />);
    offerInstall();

    act(() => {
      window.dispatchEvent(new Event('appinstalled'));
    });

    expect(container.textContent).toBe('');
  });

  it.each([
    ['the browser inside another app', ANDROID_WEBVIEW],
    ['a desktop browser', DESKTOP],
  ])('shows nothing in %s', (_, userAgent) => {
    onBrowser(userAgent);
    const { container } = render(<InstallOffer />);

    expect(container.textContent).toBe('');
  });

  it('shows nothing in the installed app', () => {
    vi.stubGlobal('navigator', { userAgent: ANDROID_CHROME, brave: {} });
    vi.stubGlobal('matchMedia', (query: string) => ({
      matches: query === '(display-mode: standalone)',
    }));
    const { container } = render(<InstallOffer />);

    expect(container.textContent).toBe('');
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

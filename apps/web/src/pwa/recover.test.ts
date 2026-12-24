import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import page from '../../index.html?raw';
import source from '../../public/recover.js?raw';

const ORIGIN = 'https://milestones.example';
const MESSAGE = 'Milestones was just updated. Tap to try again';

const BUNDLE = { tagName: 'SCRIPT', src: `${ORIGIN}/assets/index-a1.js` };
const STYLE = { tagName: 'LINK', rel: 'stylesheet', href: `${ORIGIN}/assets/index-a1.css` };

type Handler = (event: { target?: unknown; preventDefault: () => void }) => void;

/** A tab: its storage and window name outlive the pages that it loads. */
function tab({ blocked = false, readOnly = false } = {}) {
  const stored = new Map<string, string>();
  const refuse = () => {
    throw new Error('SecurityError');
  };
  const storage = {
    getItem: blocked ? refuse : (key: string) => stored.get(key) ?? null,
    setItem: blocked || readOnly ? refuse : (key: string, value: string) => stored.set(key, value),
    removeItem: blocked ? refuse : (key: string) => stored.delete(key),
  };
  let name = '';

  /** One page load, which runs the script as index.html does. */
  function load() {
    const handlers: Record<string, Handler[]> = {};
    const window = {
      get name() {
        return name;
      },
      set name(value: string) {
        name = value;
      },
      addEventListener: (type: string, handler: Handler) => {
        (handlers[type] ??= []).push(handler);
      },
    };
    const location = { origin: ORIGIN, reload: vi.fn() };
    document.body.innerHTML = '<div id="root"><p id="boot-status"></p></div>';
    new Function('window', 'location', 'sessionStorage', source)(window, location, storage);
    const fire = (type: string, target?: unknown) => {
      const event = { target, preventDefault: vi.fn() };
      for (const handler of handlers[type] ?? []) handler(event);
      return event;
    };
    return { location, fire };
  }

  return { load, stored };
}

let readyState: DocumentReadyState;

beforeEach(() => {
  vi.useFakeTimers();
  readyState = 'complete';
  vi.spyOn(document, 'readyState', 'get').mockImplementation(() => readyState);
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  document.body.innerHTML = '';
});

/** A load in which `part` does not arrive: how long until the page reloads, or
 *  `null` when it does not by itself. */
function failing(browser: ReturnType<typeof tab>, part: object): number | null {
  const { location, fire } = browser.load();
  fire('error', part);
  fire('load');
  for (let time = 500; time <= 60_000; time += 500) {
    vi.advanceTimersByTime(500);
    if (location.reload.mock.calls.length > 0) return time;
  }
  return null;
}

describe.each([
  ['bundle', BUNDLE],
  ['style sheet', STYLE],
])('recover.js with a %s that does not load', (_name, part) => {
  it('reloads after 2 seconds, and a good load clears the count', () => {
    const browser = tab();

    expect(failing(browser, part)).toBe(2000);
    browser.load().fire('load');

    expect(browser.stored.size).toBe(0);
    expect(failing(browser, part)).toBe(2000);
  });

  it('waits longer each time, and stops at the third', () => {
    const browser = tab();

    expect([1, 2, 3].map(() => failing(browser, part))).toEqual([2000, 4000, 8000]);
    expect(document.body.textContent).not.toContain(MESSAGE);
    for (let load = 0; load < 3; load += 1) {
      expect(failing(browser, part)).toBeNull();
      expect(document.body.textContent).toContain(MESSAGE);
    }
  });
});

describe('recover.js', () => {
  it('reloads once when the bundle and the style sheet both fail', () => {
    const browser = tab();
    const { location, fire } = browser.load();

    fire('error', STYLE);
    fire('error', BUNDLE);
    vi.advanceTimersByTime(60_000);

    expect(location.reload).toHaveBeenCalledTimes(1);
    expect([...browser.stored.values()]).toEqual(['1']);
  });

  it('reloads by the button of its message', () => {
    const browser = tab();
    [1, 2, 3].forEach(() => failing(browser, BUNDLE));
    const { location, fire } = browser.load();
    fire('error', BUNDLE);

    document.querySelector('button')!.click();

    expect(location.reload).toHaveBeenCalledTimes(1);
  });

  it('shows the message only when the page is complete', () => {
    const browser = tab();
    [1, 2, 3].forEach(() => failing(browser, STYLE));
    readyState = 'loading';
    const { fire } = browser.load();

    fire('error', STYLE);
    expect(document.body.textContent).not.toContain(MESSAGE);
    fire('load');

    expect(document.body.textContent).toContain(MESSAGE);
  });

  it('never reloads a page that runs', () => {
    const { location, fire } = tab().load();

    fire('load');
    fire('error', BUNDLE);
    vi.advanceTimersByTime(60_000);

    expect(location.reload).not.toHaveBeenCalled();
  });

  it.each([
    ['an image', { tagName: 'IMG', src: `${ORIGIN}/icons/a.png` }],
    ['the manifest', { tagName: 'LINK', rel: 'manifest', href: `${ORIGIN}/manifest` }],
    ['a browser extension', { tagName: 'SCRIPT', src: 'chrome-extension://abc/content.js' }],
    ['an inline script', { tagName: 'SCRIPT', src: '' }],
  ])('ignores an error of %s', (_case, target) => {
    expect(failing(tab(), target)).toBeNull();
  });

  it.each([
    ['blocked storage', { blocked: true }],
    ['storage that cannot be written', { readOnly: true }],
  ])('tries once with %s', (_case, options) => {
    const browser = tab(options);

    expect(failing(browser, BUNDLE)).toBe(2000);
    expect(failing(browser, BUNDLE)).toBeNull();
    expect(document.body.textContent).toContain(MESSAGE);

    // A good load gives the try back.
    browser.load().fire('load');
    expect(failing(browser, BUNDLE)).toBe(2000);
  });

  it('leaves a later part that does not load to the player', () => {
    const { location, fire } = tab().load();
    fire('load');

    const event = fire('vite:preloadError');
    vi.advanceTimersByTime(60_000);

    expect(event.preventDefault).toHaveBeenCalled();
    expect(location.reload).not.toHaveBeenCalled();
    expect(document.body.textContent).toContain(MESSAGE);
  });

  it('says "Loading…" on the loading screen after 3 seconds', () => {
    tab().load();
    const status = document.getElementById('boot-status')!;

    vi.advanceTimersByTime(2999);
    expect(status.textContent).toBe('');
    vi.advanceTimersByTime(1);

    expect(status.textContent).toBe('Loading…');
  });

  it('runs before the bundle and the style sheets, and is not inline', () => {
    const parsed = new DOMParser().parseFromString(page, 'text/html');
    const parts = [...parsed.querySelectorAll('script, link[rel="stylesheet"]')];

    expect(parts[0]!.getAttribute('src')).toBe('/recover.js');
    expect(parsed.querySelectorAll('script:not([src])')).toHaveLength(0);
    expect(parsed.getElementById('boot-status')).not.toBeNull();
  });
});

// Starts the page again when its bundle or style sheet did not load: for under a
// minute after a deploy, a server with the old version has no file of the new
// one (docs/web/sign-in.md). A file of its own without a hash in its name, so that
// every version has it, and no inline script, which the CSP does not allow.

/* global window, document, location, sessionStorage, setTimeout */

(() => {
  const KEY = 'milestones.reloads';
  /** The waits before the reloads that the page does by itself. */
  const DELAYS = [2000, 4000, 8000];
  const LOADING_AFTER_MS = 3000;

  let failed = false;
  let runs = false;

  // With blocked storage there is one try, kept in the name of the window,
  // which a reload keeps too. Without a count the page could reload for ever.
  function tries() {
    if (window.name === KEY) return DELAYS.length;
    try {
      return Number(sessionStorage.getItem(KEY)) || 0;
    } catch {
      return 0;
    }
  }

  function count(done) {
    try {
      sessionStorage.setItem(KEY, String(done + 1));
    } catch {
      window.name = KEY;
    }
  }

  function clear() {
    if (window.name === KEY) window.name = '';
    try {
      sessionStorage.removeItem(KEY);
    } catch {
      // Blocked storage holds no count.
    }
  }

  function element(tag, className, text) {
    const created = document.createElement(tag);
    created.className = className;
    created.textContent = text;
    return created;
  }

  // Replaces the whole body, so that an app without its style cannot draw over it.
  function offer() {
    const screen = element('div', 'boot', '');
    const button = element('button', 'boot-button', 'Try again');
    button.type = 'button';
    button.addEventListener('click', () => location.reload());
    screen.append(
      element('h1', 'boot-name', 'Milestones'),
      element('p', 'boot-status', 'Milestones was just updated. Tap to try again'),
      button,
    );
    document.body.replaceChildren(screen);
  }

  /** Shows the message as soon as the page is complete. */
  function offerWhenComplete() {
    if (document.readyState === 'complete') offer();
    else window.addEventListener('load', offer);
  }

  function isPart({ tagName, rel, src, href }) {
    const url =
      tagName === 'SCRIPT'
        ? src
        : tagName === 'LINK' && (rel === 'stylesheet' || rel === 'modulepreload')
          ? href
          : '';
    // Not the script of a browser extension.
    return Boolean(url) && url.startsWith(`${location.origin}/`);
  }

  // The error of a script or a link does not bubble: only capture hears it.
  window.addEventListener(
    'error',
    (event) => {
      if (runs || failed || !event.target || !isPart(event.target)) return;
      failed = true;
      const done = tries();
      if (done < DELAYS.length) {
        count(done);
        setTimeout(() => location.reload(), DELAYS[done]);
      } else {
        offerWhenComplete();
      }
    },
    true,
  );

  window.addEventListener('load', () => {
    if (failed) return;
    runs = true;
    clear();
  });

  // A part that loads later. The page runs, so only the player reloads it.
  window.addEventListener('vite:preloadError', (event) => {
    event.preventDefault();
    offerWhenComplete();
  });

  // The loading screen of index.html; the app replaces it when it starts.
  setTimeout(() => {
    const status = document.getElementById('boot-status');
    if (status) status.textContent = 'Loading…';
  }, LOADING_AFTER_MS);
})();

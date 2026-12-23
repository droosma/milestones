// Checks a running site from the outside: `node scripts/smoke.mjs <url>`.
// Exit code 1 means that a check failed.

import process from 'node:process';
import { setTimeout as delay } from 'node:timers/promises';
import { pathToFileURL, URL } from 'node:url';

/** How long a new version may take to answer. */
const LIMIT_MS = 60_000;
const PAUSE_MS = 2000;
const REQUEST_MS = 10_000;

/** @typedef {(path: string) => Promise<Response>} Get */
/** @typedef {{ name: string, error: string | null }} Result */

/**
 * @param {unknown} condition
 * @param {string} message
 */
function expect(condition, message) {
  if (!condition) {
    throw new Error(message);
  }
}

/** @param {Response} response @param {number} status */
function expectStatus(response, status) {
  expect(response.status === status, `status ${response.status}, expected ${status}`);
}

/** Each check throws with the reason when the site is wrong. */
const CHECKS = /** @type {[string, (get: Get, origin: string) => Promise<void>][]} */ ([
  [
    '/ gives the app',
    async (get) => {
      const response = await get('/');
      expectStatus(response, 200);
      expect((await response.text()).includes('<div id="root">'), 'the page is not the app');
    },
  ],
  [
    '/api/health is ok',
    async (get) => {
      const response = await get('/api/health');
      expectStatus(response, 200);
      expect((await response.json()).ok === true, 'ok is not true');
    },
  ],
  ['/api/me gives 401', async (get) => expectStatus(await get('/api/me'), 401)],
  ['/api/me?dev=Ana gives 401', async (get) => expectStatus(await get('/api/me?dev=Ana'), 401)],
  [
    '/api/auth/google/start redirects to Google',
    async (get, origin) => {
      const response = await get('/api/auth/google/start');
      expectStatus(response, 302);
      const target = new URL(response.headers.get('Location') ?? '');
      expect(target.origin === 'https://accounts.google.com', `redirects to ${target.origin}`);
      const callback = target.searchParams.get('redirect_uri');
      expect(callback === `${origin}/api/auth/google/callback`, `callback is ${callback}`);
    },
  ],
  [
    '/api/auth/config says dev: false',
    async (get) => {
      const response = await get('/api/auth/config');
      expectStatus(response, 200);
      expect((await response.json()).dev === false, 'the developer sign-in is open');
    },
  ],
]);

/**
 * Runs all checks, again and again until they all pass or the time is up.
 * @param {string} url the address of the site
 * @param {{ fetch?: typeof globalThis.fetch, now?: () => number,
 *   sleep?: (ms: number) => Promise<unknown> }} [options] for the tests
 * @returns {Promise<Result[]>} the results of the last round
 */
export async function smoke(url, options = {}) {
  const { fetch = globalThis.fetch, now = Date.now, sleep = delay } = options;
  const { origin } = new URL(url);
  const end = now() + LIMIT_MS;
  for (;;) {
    /** @type {Get} */
    const get = (path) =>
      fetch(`${origin}${path}`, {
        redirect: 'manual',
        signal: globalThis.AbortSignal.timeout(Math.max(1000, Math.min(REQUEST_MS, end - now()))),
      });
    const results = await Promise.all(
      CHECKS.map(async ([name, check]) => {
        try {
          await check(get, origin);
          return { name, error: null };
        } catch (error) {
          const { message, cause } = /** @type {Error} */ (error);
          // `fetch` says why it failed only in the cause.
          return { name, error: cause instanceof Error ? `${message}: ${cause.message}` : message };
        }
      }),
    );
    if (results.every((result) => result.error === null) || now() + PAUSE_MS >= end) {
      return results;
    }
    await sleep(PAUSE_MS);
  }
}

/** @param {Result} result */
export const line = ({ name, error }) =>
  error === null ? `ok   ${name}` : `FAIL ${name}: ${error}`;

async function main() {
  const url = process.argv[2];
  if (!url || !URL.canParse(url)) {
    process.stderr.write('Usage: node scripts/smoke.mjs <url>\n');
    process.exit(2);
  }
  const results = await smoke(url);
  process.stdout.write(`${results.map(line).join('\n')}\n`);
  process.exitCode = results.some((result) => result.error !== null) ? 1 : 0;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  await main();
}

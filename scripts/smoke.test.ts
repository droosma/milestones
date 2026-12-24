import { describe, expect, it } from 'vitest';

import { line, smoke } from './smoke.mjs';

const SITE = 'https://milestones.example.workers.dev';

const googleRedirect = (callback = `${SITE}/api/auth/google/callback`) =>
  new Response(null, {
    status: 302,
    headers: {
      Location: `https://accounts.google.com/o/oauth2/v2/auth?redirect_uri=${encodeURIComponent(callback)}`,
    },
  });

const PAGE =
  '<script type="module" crossorigin src="/assets/index-a1.js"></script><div id="root"></div>';

/** A healthy site; `broken` replaces the answer of one path. */
const site: Record<string, () => Response> = {
  '/': () => new Response(PAGE),
  '/assets/index-a1.js': () =>
    new Response('', { headers: { 'Content-Type': 'text/javascript; charset=utf-8' } }),
  '/assets/missing.js': () => new Response('Not found', { status: 404 }),
  '/api/health': () => Response.json({ ok: true, version: 'v1' }),
  '/api/me': () => new Response('Unauthorized', { status: 401 }),
  '/api/me?dev=Ana': () => new Response('Unauthorized', { status: 401 }),
  '/api/auth/google/start': () => googleRedirect(),
  '/api/auth/config': () => Response.json({ dev: false }),
};

/** Runs the checks on a stubbed site, with a clock that only the pauses move. */
async function run(
  broken: Record<string, (round: number) => Response> = {},
  url = SITE,
  version?: string,
) {
  let time = 0;
  let round = 0;
  const results = await smoke(url, {
    version,
    fetch: async (input) => {
      const path = String(input).slice(SITE.length);
      return (broken[path] ?? site[path]!)(round);
    },
    now: () => time,
    sleep: async (ms) => {
      time += ms;
      round += 1;
    },
  });
  const failed = results.filter((result) => result.error !== null).map(line);
  return { results, failed, time };
}

describe('smoke', () => {
  it('passes every check on a healthy site, at once', async () => {
    const { results, failed, time } = await run({}, `${SITE}/`);

    expect(results).toHaveLength(8);
    expect(failed).toEqual([]);
    expect(time).toBe(0);
  });

  it.each<[string, string, () => Response, string]>([
    [
      'a bundle that is the page',
      '/assets/index-a1.js',
      () => new Response(PAGE, { headers: { 'Content-Type': 'text/html' } }),
      'the bundle of the page is JavaScript: it is served as text/html',
    ],
    [
      'a page for a missing file',
      '/assets/missing.js',
      () => new Response(PAGE),
      'a missing file gives 404: status 200, expected 404',
    ],
    [
      'a failed database',
      '/api/health',
      () => Response.json({ ok: false, failed: 'database' }, { status: 503 }),
      '/api/health is ok: status 503, expected 200',
    ],
    [
      'a health answer that is not ok',
      '/api/health',
      () => Response.json({ ok: false }),
      '/api/health is ok: ok is not true',
    ],
    [
      'a player without sign-in',
      '/api/me',
      () => Response.json({}),
      '/api/me gives 401: status 200, expected 401',
    ],
    [
      'a dev player',
      '/api/me?dev=Ana',
      () => Response.json({}),
      '/api/me?dev=Ana gives 401: status 200, expected 401',
    ],
    [
      'no Google sign-in',
      '/api/auth/google/start',
      () => new Response(null, { status: 503 }),
      '/api/auth/google/start redirects to Google: status 503, expected 302',
    ],
    [
      'a redirect to elsewhere',
      '/api/auth/google/start',
      () => new Response(null, { status: 302, headers: { Location: 'https://evil.example/' } }),
      '/api/auth/google/start redirects to Google: redirects to https://evil.example',
    ],
    [
      'a wrong callback',
      '/api/auth/google/start',
      () => googleRedirect('http://localhost:5173/api/auth/google/callback'),
      '/api/auth/google/start redirects to Google: callback is http://localhost:5173/api/auth/google/callback',
    ],
    [
      'an open developer sign-in',
      '/api/auth/config',
      () => Response.json({ dev: true }),
      '/api/auth/config says dev: false: the developer sign-in is open',
    ],
  ])('fails only that check for %s', async (_case, path, answer, expected) => {
    const { failed, time } = await run({ [path]: answer });

    expect(failed).toEqual([`FAIL ${expected}`]);
    // It tried for the whole minute, and no longer.
    expect(time).toBeGreaterThan(50_000);
    expect(time).toBeLessThan(60_000);
  });

  it.each([
    ['another page', 'hello', ['/ gives the app: the page is not the app']],
    ['a page without a bundle', '<div id="root"></div>', []],
  ])('fails for %s', async (_case, page, others) => {
    const { failed } = await run({ '/': () => new Response(page) });

    expect(failed).toEqual([
      ...others.map((other) => `FAIL ${other}`),
      'FAIL the bundle of the page is JavaScript: the page names no bundle',
    ]);
  });

  it('passes when the site comes up within the minute', async () => {
    const { failed, time } = await run({
      '/api/health': (round) =>
        round < 3 ? new Response(null, { status: 500 }) : site['/api/health']!(),
    });

    expect(failed).toEqual([]);
    expect(time).toBe(6000);
  });

  const health = (version: string) => () => Response.json({ ok: true, version });

  it('passes when the old version answers first and then the expected one', async () => {
    const { failed, time } = await run(
      { '/api/health': (round) => health(round < 3 ? 'v1' : 'v2')() },
      SITE,
      'v2',
    );

    expect(failed).toEqual([]);
    expect(time).toBe(6000);
  });

  it('fails when only the old version answers until the time limit', async () => {
    const { failed, time } = await run({ '/api/health': health('v1') }, SITE, 'v2');

    expect(failed).toEqual(['FAIL /api/health is ok: version is v1, not v2']);
    expect(time).toBeGreaterThan(50_000);
    expect(time).toBeLessThan(60_000);
  });

  it('accepts any version, at once, when it expects none', async () => {
    const { failed, time } = await run({ '/api/health': health('old') });

    expect(failed).toEqual([]);
    expect(time).toBe(0);
  });

  it('reports why a request did not get through', async () => {
    const { failed } = await run({
      '/api/me': () => {
        throw new TypeError('fetch failed', { cause: new Error('connect ECONNREFUSED') });
      },
    });

    expect(failed).toEqual(['FAIL /api/me gives 401: fetch failed: connect ECONNREFUSED']);
  });
});

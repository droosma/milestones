import { realpathSync } from 'node:fs';
import { mkdir, writeFile } from 'node:fs/promises';
import { basename, dirname, join, resolve, sep } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

import { chromium } from 'playwright';
import { createServer } from 'vite';

import { type Route, ROUTES, formatRoute } from '../src/router';

export type Size = { width: number; height: number };

export type Options = { out: string; only: string[] | null; size: Size };

/** The reference phone size a screenshot has without `--size`, so the PNGs
 *  match the reference designs in `docs/design/`. The scale factor stays at 1,
 *  so every PNG is exactly as many pixels wide and tall as the window. */
const VIEWPORT = { width: 390, height: 844 };
const DEVICE_SCALE_FACTOR = 1;

/** Routes whose content appears after an in-app animation wait this many
 *  milliseconds after the route commits, so the capture shows the settled
 *  screen. The match screen reveals its coin toss result 1.2 s after it
 *  commits. */
const SETTLE_MS: Record<string, number> = { match: 1500 };

const USAGE =
  'Usage: tsx scripts/screenshots.ts --out <dir> [--only <name,name>] [--size <width>x<height>]';

/** The physical form of a path: the real path of the nearest existing
 *  ancestor, joined with the parts below it. A part that does not exist yet
 *  cannot be a symlink, so this is the closest physical path we can know.
 *  Comparing physical forms lets the inside-the-repository guard see through
 *  symlinks and letter case differences on case-insensitive filesystems. */
function physicalPath(path: string): string {
  let current = path;
  const below: string[] = [];
  for (;;) {
    try {
      return join(realpathSync(current), ...below.reverse());
    } catch {
      const parent = dirname(current);
      if (parent === current) {
        return path; // nothing on disk resolves; keep the given path
      }
      below.push(basename(current));
      current = parent;
    }
  }
}

/** Parses a window size such as `1440x900`. */
function parseSize(value: string): Size {
  const match = /^([1-9]\d{2,3})x([1-9]\d{2,3})$/.exec(value);
  if (match === null) {
    throw new Error(`--size needs <width>x<height> in px, such as 1440x900: ${value}. ${USAGE}`);
  }
  return { width: Number(match[1]), height: Number(match[2]) };
}

/** Parses the script arguments. `--out` is resolved against the directory the
 *  command was started from: npm exports `INIT_CWD` for the directory the
 *  user ran `npm run` in, so a relative `--out` lands where the user expects
 *  it under `npm run screenshots -w apps/web` as well. The path must point
 *  outside `repoRoot`, compared by physical path, so proof files never become
 *  commits and a symlink or letter case cannot point into the repository.
 *  Throws on a missing `--out`, an `--only` without route names, an `--out`
 *  inside the repository, a `--size` that is not a size or an unknown
 *  argument. */
export function parseArgs(
  argv: string[],
  repoRoot: string,
  startDir: string = process.env.INIT_CWD ?? process.cwd(),
): Options {
  let out: string | null = null;
  let only: string[] | null = null;
  let size: Size = VIEWPORT;
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === '--out' || arg === '--only' || arg === '--size') {
      const value = argv[index + 1];
      if (value === undefined) {
        throw new Error(`${arg} needs a value. ${USAGE}`);
      }
      if (arg === '--out') {
        out = resolve(startDir, value);
      } else if (arg === '--size') {
        size = parseSize(value);
      } else {
        only = value
          .split(',')
          .map((name) => name.trim())
          .filter((name) => name !== '');
        if (only.length === 0) {
          throw new Error(`--only needs at least one route name. ${USAGE}`);
        }
      }
      index += 1; // the value belongs to the flag, it is not an argument
    } else {
      throw new Error(`Unknown argument: ${arg}. ${USAGE}`);
    }
  }
  if (out === null) {
    throw new Error(`Missing --out <dir>. ${USAGE}`);
  }
  const root = physicalPath(resolve(repoRoot));
  const realOut = physicalPath(out);
  if (realOut === root || realOut.startsWith(`${root}${sep}`)) {
    throw new Error(`--out must be outside the repository: ${out}`);
  }
  return { out, only, size };
}

/** Builds the absolute URL of one route on the dev server. `formatRoute`
 *  returns a location hash such as `#/table?scene=flip-wild`, so the hash is
 *  resolved against the base URL instead of pasted after a slash: a value that
 *  starts with `/` would otherwise make a double slash. */
export function routeUrl(baseUrl: string, route: Route): string {
  return new URL(formatRoute(route), `${baseUrl}/`).href;
}

/** Starts the dev server, opens Chromium, captures one PNG per route and
 *  writes `manifest.json`, then closes the browser and the server. Every
 *  route gets a fresh page, so the PNGs never depend on route order. A route
 *  that answers with an HTTP error, throws while rendering or does not mark
 *  itself rendered fails the run. */
async function main(): Promise<void> {
  const webRoot = fileURLToPath(new URL('..', import.meta.url));
  const repoRoot = fileURLToPath(new URL('../../..', import.meta.url));
  const { out, only, size } = parseArgs(process.argv.slice(2), repoRoot);

  const knownNames = new Set(ROUTES.map((entry) => entry.name));
  for (const name of only ?? []) {
    if (!knownNames.has(name)) {
      throw new Error(`Unknown route name: ${name}. Known names: ${[...knownNames].join(', ')}`);
    }
  }
  const routes = ROUTES.filter((entry) => only === null || only.includes(entry.name));

  await mkdir(out, { recursive: true });

  // Bind explicitly to 127.0.0.1: on Node 17+ the default 'localhost' can
  // resolve to ::1 only, while the browser URL below uses 127.0.0.1.
  const server = await createServer({
    root: webRoot,
    // The fake player client: no server runs next to this one.
    mode: 'fake',
    server: { port: 0, host: '127.0.0.1' },
  });
  try {
    await server.listen();
    const address = server.httpServer?.address();
    if (address === null || address === undefined || typeof address === 'string') {
      throw new Error('Vite did not bind a TCP port');
    }
    const baseUrl = `http://127.0.0.1:${address.port}`;

    const browser = await launchChromium();
    try {
      const context = await browser.newContext({
        viewport: size,
        deviceScaleFactor: DEVICE_SCALE_FACTOR,
        // The captures show the settled screen, not a screen that fades in.
        reducedMotion: 'reduce',
      });
      const entries: { name: string; after: string }[] = [];
      for (const { name, route } of routes) {
        // One fresh page per route: the URLs differ only in the hash, so
        // reusing a page would navigate in-document, carry the app state of
        // the previous route over and miss errors thrown after the last
        // check.
        const page = await context.newPage();
        try {
          const pageErrors: string[] = [];
          page.on('pageerror', (error: Error) => {
            pageErrors.push(error.message);
          });
          const url = routeUrl(baseUrl, route);
          const response = await page.goto(url);
          if (response !== null && !response.ok()) {
            throw new Error(`Route ${name} answered HTTP ${response.status()} at ${url}`);
          }
          // The app marks the route it committed on the root element
          // (data-route). Waiting for it fails the run when rendering throws
          // before the marker appears.
          await page.waitForFunction(
            (expected: string) => document.documentElement.dataset.route === expected,
            formatRoute(route),
            { timeout: 10_000 },
          );
          await page.evaluate(() => document.fonts.ready.then(() => undefined));
          const settle = SETTLE_MS[name];
          if (settle !== undefined) {
            await page.waitForTimeout(settle);
          }
          if (pageErrors.length > 0) {
            throw new Error(`Route ${name} threw while rendering: ${pageErrors.join('; ')}`);
          }
          await page.screenshot({ path: join(out, `${name}.png`) });
          entries.push({ name, after: `${name}.png` });
          console.log(`captured ${name}`);
        } finally {
          await page.close();
        }
      }
      await writeFile(join(out, 'manifest.json'), `${JSON.stringify({ entries }, null, 2)}\n`);
      console.log(`wrote ${entries.length} PNGs and manifest.json to ${out}`);
    } finally {
      await browser.close();
    }
  } finally {
    await server.close();
  }
}

/** Launches Chromium. When the browser binary is missing, points at the
 *  install command and exits instead of failing with a stack trace. */
async function launchChromium() {
  try {
    return await chromium.launch();
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (/executable doesn't exist|playwright install/i.test(message)) {
      console.error('run: npx playwright install chromium');
      process.exit(1);
    }
    throw error;
  }
}

const scriptPath = process.argv[1];
if (scriptPath !== undefined && import.meta.url === pathToFileURL(resolve(scriptPath)).href) {
  main().catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  });
}

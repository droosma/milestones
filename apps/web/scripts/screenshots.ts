import { mkdir, writeFile } from 'node:fs/promises';
import { join, resolve, sep } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

import { chromium } from 'playwright';
import { createServer } from 'vite';

import { type Route, ROUTES, formatRoute } from '../src/router';

export type Options = { out: string; only: string[] | null };

/** The reference phone size every screenshot uses, so the PNGs match the
 *  reference designs in `docs/design/`. The scale factor stays at 1, so every
 *  PNG is exactly VIEWPORT pixels wide and tall. */
const VIEWPORT = { width: 390, height: 844 };
const DEVICE_SCALE_FACTOR = 1;

const USAGE = 'Usage: tsx scripts/screenshots.ts --out <dir> [--only <name,name>]';

/** Parses the script arguments. `--out` is resolved against the working
 *  directory and must point outside `repoRoot`, so proof files never become
 *  commits. Throws on a missing `--out`, an `--out` inside the repository or
 *  an unknown argument. */
export function parseArgs(argv: string[], repoRoot: string): Options {
  let out: string | null = null;
  let only: string[] | null = null;
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === '--out' || arg === '--only') {
      const value = argv[index + 1];
      if (value === undefined) {
        throw new Error(`${arg} needs a value. ${USAGE}`);
      }
      if (arg === '--out') {
        out = resolve(value);
      } else {
        only = value
          .split(',')
          .map((name) => name.trim())
          .filter((name) => name !== '');
      }
      index += 1; // the value belongs to the flag, it is not an argument
    } else {
      throw new Error(`Unknown argument: ${arg}. ${USAGE}`);
    }
  }
  if (out === null) {
    throw new Error(`Missing --out <dir>. ${USAGE}`);
  }
  const root = resolve(repoRoot);
  if (out === root || out.startsWith(`${root}${sep}`)) {
    throw new Error(`--out must be outside the repository: ${out}`);
  }
  return { out, only };
}

/** Builds the absolute URL of one route on the dev server. `formatRoute`
 *  returns a location hash such as `#/table?scene=flip-wild`, so the hash is
 *  resolved against the base URL instead of pasted after a slash: a value that
 *  starts with `/` would otherwise make a double slash. */
export function routeUrl(baseUrl: string, route: Route): string {
  return new URL(formatRoute(route), `${baseUrl}/`).href;
}

/** Starts the dev server, opens Chromium, captures one PNG per route and
 *  writes `manifest.json`, then closes the browser and the server. A route
 *  that answers with an HTTP error or throws while rendering fails the run. */
async function main(): Promise<void> {
  const webRoot = fileURLToPath(new URL('..', import.meta.url));
  const repoRoot = fileURLToPath(new URL('../../..', import.meta.url));
  const { out, only } = parseArgs(process.argv.slice(2), repoRoot);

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
  const server = await createServer({ root: webRoot, server: { port: 0, host: '127.0.0.1' } });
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
        viewport: VIEWPORT,
        deviceScaleFactor: DEVICE_SCALE_FACTOR,
      });
      const page = await context.newPage();
      const pageErrors: string[] = [];
      page.on('pageerror', (error: Error) => {
        pageErrors.push(error.message);
      });
      const entries: { name: string; after: string }[] = [];
      for (const { name, route } of routes) {
        pageErrors.length = 0;
        const url = routeUrl(baseUrl, route);
        const response = await page.goto(url);
        if (response !== null && !response.ok()) {
          throw new Error(`Route ${name} answered HTTP ${response.status()} at ${url}`);
        }
        await page.evaluate(() => document.fonts.ready.then(() => undefined));
        if (pageErrors.length > 0) {
          throw new Error(`Route ${name} threw while rendering: ${pageErrors.join('; ')}`);
        }
        await page.screenshot({ path: join(out, `${name}.png`) });
        entries.push({ name, after: `${name}.png` });
        console.log(`captured ${name}`);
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

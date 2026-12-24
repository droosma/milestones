// Writes `wrangler.deploy.toml`: `wrangler.toml` plus what only a deploy needs.
// `node deploy-config.mjs` needs D1_DATABASE_ID; `--check` can do without it.

import { readFileSync, writeFileSync } from 'node:fs';
import process from 'node:process';
import { pathToFileURL, URL } from 'node:url';

const PLACEHOLDER_ID = '00000000-0000-0000-0000-000000000000';
const D1_TABLE = /^\[\[d1_databases\]\]$/m;

// The Worker also serves the web app. `_headers` in that directory sets the
// response headers of its files. The app uses hash routes, so a file that does
// not exist answers 404 (`404.html`), never the page of the app.
const ASSETS = `
[assets]
directory = "../web/dist"
not_found_handling = "404-page"
run_worker_first = ["/api/*"]
`;

/**
 * Pure, so a test can check it: the deploy configuration as TOML text.
 * @param {string} baseToml the text of `wrangler.toml`
 * @param {{ databaseId: string, vapidPublicKey?: string, vapidContact?: string }} options
 *   the two settings of notifications; without both, the site offers none
 */
export function deployConfig(baseToml, { databaseId, vapidPublicKey, vapidContact }) {
  if (!D1_TABLE.test(baseToml)) {
    throw new Error('wrangler.toml has no [[d1_databases]] table');
  }
  if (/DEV_SIGN_IN|APP_ORIGIN/.test(baseToml)) {
    throw new Error('wrangler.toml must not contain a development variable');
  }
  const withId = baseToml.replace(
    D1_TABLE,
    (table) => `${table}\ndatabase_id = ${JSON.stringify(databaseId)}`,
  );
  const vars =
    vapidPublicKey && vapidContact
      ? `
[vars]
VAPID_PUBLIC_KEY = ${JSON.stringify(vapidPublicKey)}
VAPID_CONTACT = ${JSON.stringify(vapidContact)}
`
      : '';
  return withId + ASSETS + vars;
}

function main() {
  const databaseId =
    process.env.D1_DATABASE_ID || (process.argv.includes('--check') ? PLACEHOLDER_ID : '');
  if (!databaseId) {
    process.stderr.write(
      'D1_DATABASE_ID is not set. Set it to the id of the D1 database, or pass --check.\n',
    );
    process.exit(1);
  }
  const base = readFileSync(new URL('../wrangler.toml', import.meta.url), 'utf8');
  writeFileSync(
    new URL('../wrangler.deploy.toml', import.meta.url),
    deployConfig(base, {
      databaseId,
      vapidPublicKey: process.env.VAPID_PUBLIC_KEY,
      vapidContact: process.env.VAPID_CONTACT,
    }),
  );
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  main();
}

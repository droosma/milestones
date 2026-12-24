// Runs the shell steps of the Deploy workflow with a stand-in for `wrangler`.

import { spawnSync } from 'node:child_process';
import {
  chmodSync,
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

const root = fileURLToPath(new URL('..', import.meta.url));
const workflow = readFileSync(join(root, '.github/workflows/deploy.yml'), 'utf8');

/** The script of the step with this name, without its YAML indentation. */
function script(name: string): string {
  // The first part is the text before the steps.
  const steps = workflow.split(/^ {6}- /m).slice(1);
  const step = steps.find((text) => text.startsWith(`name: ${name}\n`));
  const run = /^ {8}run: (\|\n(?: {10}.*\n|\n)+|.+\n)/m.exec(step ?? '')?.[1];
  if (!run) {
    throw new Error(`no step with a script: ${name}`);
  }
  return run.replace(/^\|\n/, '').replace(/^ {10}/gm, '');
}

const WRANGLER = `#!/usr/bin/env bash
echo "$1 $2 $3" >> "$CALLS"
case "$1 $2" in
  'd1 list')
    if [ -f "$DATABASE" ]; then echo '[{"name":"milestones","uuid":"the-id"}]'; else echo '[]'; fi ;;
  'd1 create') touch "$DATABASE" ;;
  'd1 migrations') exit "\${MIGRATION_EXIT:-0}" ;;
  deploy*)
    cp "\${@: -1}" "$SEEN_SECRETS"
    [ "\${DEPLOY_EXIT:-0}" = 0 ] || exit "$DEPLOY_EXIT"
    echo '{"type":"wrangler-session"}' > "$WRANGLER_OUTPUT_FILE_PATH"
    echo '{"type":"deploy","version_id":"'"\${VERSION_ID-the-version}"'","targets":["https://milestones.example.workers.dev"]}' >> "$WRANGLER_OUTPUT_FILE_PATH" ;;
esac
`;

const SECRETS = {
  CLOUDFLARE_API_TOKEN: 'token-value',
  CLOUDFLARE_ACCOUNT_ID: 'account-value',
  GOOGLE_CLIENT_ID: 'client-value',
  GOOGLE_CLIENT_SECRET: 'secret "$value"',
};

let dir: string;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'deploy-'));
  for (const file of ['apps/server/wrangler.toml', 'apps/server/scripts/deploy-config.mjs']) {
    mkdirSync(dirname(join(dir, file)), { recursive: true });
    copyFileSync(join(root, file), join(dir, file));
  }
  mkdirSync(join(dir, 'bin'));
  writeFileSync(join(dir, 'bin/wrangler'), WRANGLER);
  chmodSync(join(dir, 'bin/wrangler'), 0o755);
});

afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

/** Runs the steps as Actions does: it stops at the first one that fails. */
function runSteps(names: string[], env: Record<string, string> = {}) {
  let output = '';
  for (const name of names) {
    const run = spawnSync('bash', ['-eo', 'pipefail', '-c', script(name)], {
      cwd: dir,
      encoding: 'utf8',
      env: {
        PATH: [join(dir, 'bin'), dirname(process.execPath), process.env.PATH].join(':'),
        RUNNER_TEMP: dir,
        GITHUB_OUTPUT: join(dir, 'output'),
        CALLS: join(dir, 'calls'),
        DATABASE: join(dir, 'database'),
        SEEN_SECRETS: join(dir, 'seen-secrets'),
        ...SECRETS,
        ...env,
      },
    });
    output += run.stdout + run.stderr;
    if (run.status !== 0) {
      return { status: run.status, output };
    }
  }
  return { status: 0, output };
}

const read = (file: string) => readFileSync(join(dir, file), 'utf8');
const calls = () => read('calls').trim().split('\n');

const DEPLOY_STEPS = ['Write the deploy configuration', 'Apply the database migrations', 'Deploy'];

describe('the Deploy workflow', () => {
  it('has no trigger other than workflow_dispatch', () => {
    expect(workflow).toMatch(/^on: workflow_dispatch$/m);
  });

  it('runs only from main, with the secrets of production', () => {
    expect(workflow).toMatch(/^ {4}if: github\.ref == 'refs\/heads\/main'$/m);
    expect(workflow).toMatch(/^ {4}environment: production$/m);
  });

  it('uses a secret only as the environment variable of the same name', () => {
    const uses = workflow.split('\n').filter((line) => /secrets\.[A-Z]/.test(line));

    expect(uses.length).toBeGreaterThan(0);
    for (const line of uses) {
      expect(line).toMatch(/^ {10}(\w+): \$\{\{ secrets\.\1 \}\}$/);
    }
  });

  it('names each missing secret', () => {
    const run = runSteps(['Check the secrets'], {
      CLOUDFLARE_ACCOUNT_ID: '',
      GOOGLE_CLIENT_SECRET: '',
    });

    expect(run.status).toBe(1);
    expect(run.output).toContain('CLOUDFLARE_ACCOUNT_ID is missing');
    expect(run.output).toContain('GOOGLE_CLIENT_SECRET is missing');
    expect(run.output).not.toContain('CLOUDFLARE_API_TOKEN is missing');
  });

  it('deploys to the database that exists', () => {
    writeFileSync(join(dir, 'database'), '');

    const run = runSteps(['Check the secrets', ...DEPLOY_STEPS]);

    expect(run.status, run.output).toBe(0);
    expect(calls()).toEqual(['d1 list --json', 'd1 migrations apply', 'deploy -c apps/server/wrangler.deploy.toml']); // prettier-ignore
    expect(read('apps/server/wrangler.deploy.toml')).toContain('database_id = "the-id"');
    expect(read('output')).toBe(
      'url=https://milestones.example.workers.dev\nversion=the-version\n',
    );
    expect(JSON.parse(read('seen-secrets'))).toEqual({
      GOOGLE_CLIENT_ID: SECRETS.GOOGLE_CLIENT_ID,
      GOOGLE_CLIENT_SECRET: SECRETS.GOOGLE_CLIENT_SECRET,
    });
    expect(existsSync(join(dir, 'secrets.json'))).toBe(false);
    expect(read('apps/server/wrangler.deploy.toml')).not.toContain('VAPID');
    for (const value of Object.values(SECRETS)) {
      expect(run.output).not.toContain(value);
    }
  });

  it('passes the keys of notifications on only when they are there', () => {
    const run = runSteps(DEPLOY_STEPS, {
      VAPID_PRIVATE_KEY: 'private-value',
      VAPID_PUBLIC_KEY: 'public-value',
      VAPID_CONTACT: 'mailto:owner@example.com',
    });

    expect(run.status, run.output).toBe(0);
    expect(JSON.parse(read('seen-secrets')).VAPID_PRIVATE_KEY).toBe('private-value');
    expect(read('apps/server/wrangler.deploy.toml')).toContain(
      '[vars]\nVAPID_PUBLIC_KEY = "public-value"\nVAPID_CONTACT = "mailto:owner@example.com"',
    );
    expect(run.output).not.toContain('private-value');
  });

  it('creates the database when it does not exist', () => {
    const run = runSteps(DEPLOY_STEPS);

    expect(run.status, run.output).toBe(0);
    expect(calls().slice(0, 3)).toEqual(['d1 list --json', 'd1 create milestones', 'd1 list --json']); // prettier-ignore
    expect(read('apps/server/wrangler.deploy.toml')).toContain('database_id = "the-id"');
  });

  it('does not deploy when a migration fails', () => {
    const run = runSteps(DEPLOY_STEPS, { MIGRATION_EXIT: '1' });

    expect(run.status).toBe(1);
    expect(calls().at(-1)).toBe('d1 migrations apply');
  });

  it('fails the deploy step when wrangler gives no version id', () => {
    const run = runSteps(DEPLOY_STEPS, { VERSION_ID: '' });

    expect(run.status).toBe(1);
    expect(run.output).toContain('The deploy gave no version id');
  });

  it('gives the deployed version id to the smoke test', () => {
    expect(workflow).toMatch(/^ {10}SITE_VERSION: \$\{\{ steps\.deploy\.outputs\.version \}\}$/m);
    mkdirSync(join(dir, 'scripts'));
    writeFileSync(
      join(dir, 'scripts/smoke.mjs'),
      'process.stdout.write(JSON.stringify(process.argv.slice(2)));',
    );

    const run = runSteps(['Check the site'], { SITE_URL: 'the-url', SITE_VERSION: 'the-version' });

    expect(run.status, run.output).toBe(0);
    expect(JSON.parse(run.output)).toEqual(['the-url', 'the-version']);
  });

  it('deletes the secrets file when the deploy fails', () => {
    const run = runSteps(DEPLOY_STEPS, { DEPLOY_EXIT: '1' });

    expect(run.status).toBe(1);
    expect(existsSync(join(dir, 'seen-secrets'))).toBe(true);
    expect(existsSync(join(dir, 'secrets.json'))).toBe(false);
  });
});

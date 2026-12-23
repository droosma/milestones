import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

import { deployConfig } from './deploy-config.mjs';

const base = readFileSync(new URL('../wrangler.toml', import.meta.url), 'utf8');

describe('deployConfig', () => {
  const result = deployConfig(base, { databaseId: 'the-id' });

  it('keeps every line of wrangler.toml, so every binding and migration', () => {
    const lines = result.split('\n');
    let from = 0;
    for (const line of base.split('\n')) {
      const at = lines.indexOf(line, from);
      expect(at, line).toBeGreaterThanOrEqual(0);
      from = at + 1;
    }
  });

  it('puts the database id in the D1 table', () => {
    expect(result).toContain('[[d1_databases]]\ndatabase_id = "the-id"\nbinding = "DB"');
  });

  it('keeps Cloudflare from storing logs and traces, which can hold an IP address', () => {
    expect(result).toContain(
      [
        '[observability]',
        'enabled = false',
        '',
        '[observability.logs]',
        'enabled = false',
        'invocation_logs = false',
        '',
        '[observability.traces]',
        'enabled = false',
      ].join('\n'),
    );
  });

  it('adds the assets of the web app', () => {
    expect(result).toContain(
      [
        '[assets]',
        'directory = "../web/dist"',
        'not_found_handling = "single-page-application"',
        'run_worker_first = ["/api/*"]',
      ].join('\n'),
    );
  });

  it('contains no development variable', () => {
    expect(result).not.toMatch(/DEV_SIGN_IN|APP_ORIGIN/);
  });

  it.each(['DEV_SIGN_IN', 'APP_ORIGIN'])('refuses a base with %s', (name) => {
    const withVar = `${base}\n[vars]\n${name} = "x"\n`;
    expect(() => deployConfig(withVar, { databaseId: 'the-id' })).toThrow('development variable');
  });
});

describe('deploy-config.mjs', () => {
  it('exits 1 without D1_DATABASE_ID and without --check', () => {
    const script = fileURLToPath(new URL('./deploy-config.mjs', import.meta.url));
    const run = spawnSync(process.execPath, [script], {
      env: { ...process.env, D1_DATABASE_ID: '' },
      encoding: 'utf8',
    });

    expect(run.status).toBe(1);
    expect(run.stderr).toContain('D1_DATABASE_ID is not set');
  });
});

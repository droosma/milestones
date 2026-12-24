import { afterEach, describe, expect, it, vi } from 'vitest';

import { devPorts, e2ePorts } from './dev-ports.mjs';

const unset = () => {
  vi.stubEnv('WEB_PORT', '');
  vi.stubEnv('SERVER_PORT', '');
};

afterEach(() => {
  vi.unstubAllEnvs();
});

describe('devPorts', () => {
  it('keeps the usual ports when none is given', () => {
    unset();
    expect(devPorts()).toEqual({ web: 5173, server: 8787 });
  });

  it('takes the ports from the environment', () => {
    vi.stubEnv('WEB_PORT', '4001');
    vi.stubEnv('SERVER_PORT', '4002');
    expect(devPorts()).toEqual({ web: 4001, server: 4002 });
  });

  it('refuses a value that is no port', () => {
    vi.stubEnv('WEB_PORT', 'http');
    expect(() => devPorts()).toThrow('WEB_PORT is not a port: http');
  });
});

describe('e2ePorts', () => {
  it('chooses two free ports and keeps them for the run', async () => {
    unset();
    const ports = await e2ePorts();
    expect(ports.web).not.toBe(ports.server);
    expect(devPorts()).toEqual(ports);
    // A later load of the Playwright config, in a worker, gets the same.
    await expect(e2ePorts()).resolves.toEqual(ports);
  });

  it('keeps a port that is given', async () => {
    unset();
    vi.stubEnv('SERVER_PORT', '4002');
    const ports = await e2ePorts();
    expect(ports.server).toBe(4002);
    expect(ports.web).not.toBe(4002);
  });
});

import { afterEach, describe, expect, it, vi } from 'vitest';

import { apiUrl, wsUrl } from './api';

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('apiUrl', () => {
  it('keeps the protocol, host and port of the page', () => {
    vi.stubGlobal('location', new URL('https://example.com:8443/games'));
    expect(apiUrl('/api/games')).toBe('https://example.com:8443/api/games');
  });
});

describe('wsUrl', () => {
  it('uses ws: on an http: page and keeps the host and port', () => {
    vi.stubGlobal('location', new URL('http://localhost:5173/games'));
    expect(wsUrl('/api/games/x')).toBe('ws://localhost:5173/api/games/x');
  });

  it('uses wss: on an https: page and keeps the host and port', () => {
    vi.stubGlobal('location', new URL('https://example.com:8443/games'));
    expect(wsUrl('/api/games/x')).toBe('wss://example.com:8443/api/games/x');
  });
});

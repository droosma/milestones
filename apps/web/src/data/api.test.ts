import { afterEach, describe, expect, it, vi } from 'vitest';

import { apiUrl, wsUrl } from './api';

afterEach(() => {
  vi.unstubAllGlobals();
  sessionStorage.clear();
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

describe('the test player of this tab', () => {
  it('is added to both URLs as `dev`', () => {
    vi.stubGlobal('location', new URL('http://localhost:5173/'));
    sessionStorage.setItem('milestones.dev', 'Sam T');
    expect(apiUrl('/api/me')).toBe('http://localhost:5173/api/me?dev=Sam+T');
    expect(wsUrl('/api/games/x')).toBe('ws://localhost:5173/api/games/x?dev=Sam+T');
  });

  it('is not added when the tab chose none', () => {
    vi.stubGlobal('location', new URL('http://localhost:5173/'));
    expect(apiUrl('/api/me')).toBe('http://localhost:5173/api/me');
    expect(wsUrl('/api/games/x')).toBe('ws://localhost:5173/api/games/x');
  });
});

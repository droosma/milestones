import { SELF } from 'cloudflare:test';
import { describe, expect, it } from 'vitest';

describe('worker', () => {
  it('answers GET /api/health', async () => {
    const response = await SELF.fetch('https://example.com/api/health');

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ ok: true });
  });

  it('answers 404 for any other request', async () => {
    const unknownPath = await SELF.fetch('https://example.com/nope');
    const wrongMethod = await SELF.fetch('https://example.com/api/health', { method: 'POST' });

    expect(unknownPath.status).toBe(404);
    expect(wrongMethod.status).toBe(404);
  });
});

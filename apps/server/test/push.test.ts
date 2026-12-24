import { SELF } from 'cloudflare:test';
import { env } from 'cloudflare:workers';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { PushConfig, PushMessage } from '@milestones/protocol';

import { INVITE_TTL_MS, REMATCH_TTL_MS } from '../src/clock.js';
import { askFriend } from '../src/friends.js';
import { MAX_SUBSCRIPTIONS, allowedEndpoint, notify } from '../src/push.js';
import { encryptMessage, fromBase64url, toBase64url, vapidAuthorization } from '../src/webPush.js';
import { ORIGIN, type SignedIn, dealtRoom, nextOf, signIn } from './helpers.js';

const encoder = new TextEncoder();

/** A browser: its keys, made for the test, and what it reads of a message. */
async function newDevice(endpoint = `https://push.example.net/send/${crypto.randomUUID()}`) {
  const pair = (await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, [
    'deriveBits',
  ])) as CryptoKeyPair;
  const p256dh = toBase64url((await crypto.subtle.exportKey('raw', pair.publicKey)) as ArrayBuffer);
  const auth = toBase64url(crypto.getRandomValues(new Uint8Array(16)));
  return { endpoint, keys: { p256dh, auth }, pair };
}

type Device = Awaited<ReturnType<typeof newDevice>>;

const hkdf = async (salt: Uint8Array, ikm: Uint8Array, info: Uint8Array, length: number) =>
  new Uint8Array(
    await crypto.subtle.deriveBits(
      { name: 'HKDF', hash: 'SHA-256', salt, info },
      await crypto.subtle.importKey('raw', ikm, 'HKDF', false, ['deriveBits']),
      length * 8,
    ),
  );

/** The other side of RFC 8291, as a browser does it. */
async function decrypt(device: Device, body: Uint8Array): Promise<PushMessage> {
  const salt = body.slice(0, 16);
  const sender = body.slice(21, 21 + body[20]!);
  const theirKey = await crypto.subtle.importKey(
    'raw',
    sender,
    { name: 'ECDH', namedCurve: 'P-256' },
    false,
    [],
  );
  const shared = new Uint8Array(
    await crypto.subtle.deriveBits(
      { name: 'ECDH', public: theirKey } as unknown as SubtleCryptoDeriveKeyAlgorithm,
      device.pair.privateKey,
      256,
    ),
  );
  const info = new Uint8Array([
    ...encoder.encode('WebPush: info\0'),
    ...fromBase64url(device.keys.p256dh),
    ...sender,
  ]);
  const ikm = await hkdf(fromBase64url(device.keys.auth), shared, info, 32);
  const key = await hkdf(salt, ikm, encoder.encode('Content-Encoding: aes128gcm\0'), 16);
  const iv = await hkdf(salt, ikm, encoder.encode('Content-Encoding: nonce\0'), 12);
  const aes = await crypto.subtle.importKey('raw', key, 'AES-GCM', false, ['decrypt']);
  const plain = new Uint8Array(
    await crypto.subtle.decrypt({ name: 'AES-GCM', iv }, aes, body.slice(21 + body[20]!)),
  );
  expect(plain.at(-1)).toBe(2);
  return PushMessage.parse(JSON.parse(new TextDecoder().decode(plain.slice(0, -1))));
}

/** Gives the server a new key pair, made for this run. */
async function configure() {
  const pair = (await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, [
    'sign',
    'verify',
  ])) as CryptoKeyPair;
  env.VAPID_PUBLIC_KEY = toBase64url(
    (await crypto.subtle.exportKey('raw', pair.publicKey)) as ArrayBuffer,
  );
  env.VAPID_PRIVATE_KEY = ((await crypto.subtle.exportKey('jwk', pair.privateKey)) as JsonWebKey).d;
  env.VAPID_CONTACT = 'mailto:owner@example.com';
}

function unconfigure() {
  delete env.VAPID_PUBLIC_KEY;
  delete env.VAPID_PRIVATE_KEY;
  delete env.VAPID_CONTACT;
}

/** The requests that went to push services; `answer` is what they reply. */
function pushService(answer: () => Promise<Response> = async () => new Response(null)) {
  const sent: { url: string; headers: Headers; body: Uint8Array; init: RequestInit }[] = [];
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    sent.push({
      url: String(input),
      headers: new Headers(init!.headers),
      body: init!.body as Uint8Array,
      init: init!,
    });
    return answer();
  });
  return sent;
}

const call = (method: string, path: string, { cookie }: { cookie: string }, body?: unknown) =>
  SELF.fetch(`${ORIGIN}${path}`, {
    method,
    headers: { cookie, origin: ORIGIN },
    ...(body !== undefined && { body: JSON.stringify(body) }),
  });

const subscribe = (player: SignedIn, { endpoint, keys }: Device) =>
  call('PUT', '/api/me/push', player, { endpoint, keys });

async function subscribed(player: SignedIn) {
  const device = await newDevice();
  expect((await subscribe(player, device)).status).toBe(204);
  return device;
}

const endpointsOf = async ({ id }: SignedIn) =>
  (
    await env.DB.prepare('SELECT endpoint FROM push_subscriptions WHERE player_id = ?')
      .bind(id)
      .all<{ endpoint: string }>()
  ).results.map((row) => row.endpoint);

async function friends() {
  const [ana, bo] = [await signIn('Ana'), await signIn('Bo')];
  await askFriend(env.DB, ana.id, bo.id, 0);
  await askFriend(env.DB, bo.id, ana.id, 0);
  const { id } = (await env.DB.prepare('SELECT id FROM friendships WHERE asker_id = ?')
    .bind(ana.id)
    .first<{ id: string }>())!;
  return { ana, bo, friendshipId: id };
}

const invite = (player: SignedIn, friendshipId: string) =>
  call('POST', '/api/games', player, { mode: 'express', friendshipId });

beforeEach(configure);
afterEach(() => {
  vi.restoreAllMocks();
  unconfigure();
});

describe('the published test values', () => {
  it('encrypts the example of RFC 8291', async () => {
    const body = await encryptMessage(
      encoder.encode('When I grow up, I want to be a watermelon'),
      {
        p256dh:
          'BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4',
        auth: 'BTBZMqHH6r4Tts7J_aSIgg',
      },
      fromBase64url('DGv6ra1nlYgDCS1FRnbzlw'),
      {
        publicKey:
          'BP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A8',
        privateKey: 'yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw',
      },
    );

    expect(toBase64url(body)).toBe(
      'DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN',
    );
  });

  const verify = async (header: string) => {
    const [, token, publicKey] = /^vapid t=([^,]+), k=(.+)$/.exec(header)!;
    const [head, claims, signature] = token!.split('.');
    const key = await crypto.subtle.importKey(
      'raw',
      fromBase64url(publicKey!),
      { name: 'ECDSA', namedCurve: 'P-256' },
      false,
      ['verify'],
    );
    const valid = await crypto.subtle.verify(
      { name: 'ECDSA', hash: 'SHA-256' },
      key,
      fromBase64url(signature!),
      encoder.encode(`${head}.${claims}`),
    );
    const read = (part: string) => JSON.parse(new TextDecoder().decode(fromBase64url(part)));
    return { valid, head: read(head!), claims: read(claims!) };
  };

  it('signs as the example of RFC 8292 is signed', async () => {
    const example = await verify(
      'vapid t=eyJ0eXAiOiJKV1QiLCJhbGciOiJFUzI1NiJ9.eyJhdWQiOiJodHRwczovL3B1c2guZXhhbXBsZS5uZXQiLCJleHAiOjE0NTM1MjM3NjgsInN1YiI6Im1haWx0bzpwdXNoQGV4YW1wbGUuY29tIn0.i3CYb7t4xfxCDquptFOepC9GAu_HLGkMlMuCGSK2rpiUfnK9ojFwDXb1JrErtmysazNjjvW2L9OkSSHzvoD1oA, k=BA1Hxzyi1RUM1b5wjxsn7nGxAszw2u61m164i3MrAIxHF6YK5h4SDYic-dRuU_RCPCfA5aq9ojSwk5Y2EmClBPs',
    );
    const exp = example.claims.exp as number;

    const own = await verify(
      await vapidAuthorization(
        'https://push.example.net/p/1',
        {
          publicKey: env.VAPID_PUBLIC_KEY!,
          privateKey: env.VAPID_PRIVATE_KEY!,
          contact: 'mailto:push@example.com',
        },
        (exp - 12 * 60 * 60) * 1000,
      ),
    );

    expect(example.valid).toBe(true);
    expect(own).toEqual(example);
  });
});

describe('each kind of message', () => {
  it('tells the friend of an invite, and not the player who asked', async () => {
    const { ana, bo, friendshipId } = await friends();
    await subscribed(ana);
    const device = await subscribed(bo);
    const sent = pushService();
    const before = Date.now();

    const response = await invite(ana, friendshipId);
    const { gameId } = await response.json<{ gameId: string }>();

    await vi.waitFor(() => expect(sent).toHaveLength(1));
    const [request] = sent;
    expect(request!.url).toBe(device.endpoint);
    expect(request!.headers.get('TTL')).toBe(String(INVITE_TTL_MS / 1000));
    expect(request!.headers.get('Content-Encoding')).toBe('aes128gcm');
    expect(request!.headers.get('Authorization')).toMatch(/^vapid t=.+, k=/);
    expect(request!.init.redirect).toBe('manual');
    const message = await decrypt(device, request!.body);
    expect(message.body).toBe('Ana invites you to a game of Express');
    expect(message.tag).toBe(`invite:${gameId}`);
    expect(message.endsAt).toBeGreaterThanOrEqual(before + INVITE_TTL_MS);
  });

  /** Ends the game, so that a rematch can be asked. */
  async function resigned() {
    const room = await dealtRoom();
    const device = await subscribed(room.players[1]);
    await subscribed(room.players[0]);
    const sent = pushService();
    room.creator.send(JSON.stringify({ type: 'resign' }));
    for (const type of ['events', 'state', 'gameOver'] as const) {
      await nextOf(room.creator, type);
    }
    return { ...room, device, sent };
  }

  it('tells the other player of a rematch request, once', async () => {
    const { device, sent, ...room } = await resigned();
    room.guest.close();
    // The creator hears of the drop once the room has handled it.
    await nextOf(room.creator, 'state');

    room.creator.send(JSON.stringify({ type: 'rematch' }));
    await vi.waitFor(() => expect(sent).toHaveLength(1));
    room.creator.send(JSON.stringify({ type: 'rematch' }));
    await nextOf(room.creator, 'gameOver');

    const message = await decrypt(device, sent[0]!.body);
    expect(message.body).toBe('Ana wants a rematch in Express');
    expect(message.tag).toBe(`rematch:${room.gameId}`);
    expect(sent[0]!.headers.get('TTL')).toBe(String(REMATCH_TTL_MS / 1000));
    expect(sent).toHaveLength(1);
  });

  it('says nothing of a rematch to a player who is still in the room', async () => {
    const { device, sent, ...room } = await resigned();

    room.creator.send(JSON.stringify({ type: 'rematch' }));
    await vi.waitFor(async () => {
      const row = await env.DB.prepare('SELECT 1 FROM rematch_invites WHERE game_id = ?')
        .bind(room.gameId)
        .first();
      expect(row).not.toBeNull();
    });
    // A later message to the same player is the only one.
    await call('POST', `/api/games/${room.gameId}/friend`, room.players[0]);

    await vi.waitFor(() => expect(sent).toHaveLength(1));
    expect((await decrypt(device, sent[0]!.body)).tag).toMatch(/^friend:/);
  });

  it('tells a player of a new friend request, once', async () => {
    const room = await dealtRoom();
    const device = await subscribed(room.players[1]);
    const sent = pushService();
    const ask = () => call('POST', `/api/games/${room.gameId}/friend`, room.players[0]);

    expect((await ask()).status).toBe(200);
    expect((await ask()).status).toBe(200);

    await vi.waitFor(() => expect(sent).toHaveLength(1));
    const message = await decrypt(device, sent[0]!.body);
    expect(message.body).toBe('Ana wants to be friends');
    expect(message.tag).toMatch(/^friend:/);
    expect(message.endsAt).toBeUndefined();
  });
});

describe('a push service', () => {
  it('that says a device is gone loses it', async () => {
    const bo = await signIn('Bo');
    await subscribed(bo);
    for (const status of [404, 410]) {
      await subscribed(bo);
      pushService(async () => new Response(null, { status }));
      await notify(env, bo.id, { kind: 'friend', from: 'Ana', friendshipId: 'f' });
      expect(await endpointsOf(bo)).toEqual([]);
    }
  });

  it('that is slow does not hold up the invite', async () => {
    const { ana, bo, friendshipId } = await friends();
    await subscribed(bo);
    let release = () => {};
    const slow = new Promise<Response>((resolve) => {
      release = () => resolve(new Response(null));
    });
    const sent = pushService(() => slow);

    expect((await invite(ana, friendshipId)).status).toBe(201);

    await vi.waitFor(() => expect(sent).toHaveLength(1));
    expect(sent[0]!.init.signal).toBeInstanceOf(AbortSignal);
    release();
  });

  it.each([
    ['answers an error', async () => new Response(null, { status: 500 })],
    ['cannot be reached', () => Promise.reject(new TypeError('secret address'))],
  ])('that %s keeps the device and logs no address', async (_name, answer) => {
    const { ana, bo, friendshipId } = await friends();
    const device = await subscribed(bo);
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    pushService(answer);

    expect((await invite(ana, friendshipId)).status).toBe(201);

    await vi.waitFor(() => expect(warn).toHaveBeenCalled());
    expect(JSON.stringify(warn.mock.calls)).not.toMatch(/push\.example|secret address/);
    expect(await endpointsOf(bo)).toEqual([device.endpoint]);
  });
});

describe('the subscriptions', () => {
  it.each([
    'http://push.example.net/a',
    'https://localhost/a',
    'https://printer.local/a',
    'https://db.internal/a',
    'https://intranet/a',
    'https://127.0.0.1/a',
    'https://0x7f.1/a',
    'https://169.254.169.254/a',
    'https://[::1]/a',
    'https://push.example.net:8443/a',
    'https://user@push.example.net/a',
    'not an address',
  ])('refuses the address %s', async (endpoint) => {
    const bo = await signIn('Bo');

    expect(allowedEndpoint(endpoint)).toBe(false);
    expect((await subscribe(bo, await newDevice(endpoint))).status).toBe(400);
    expect(await endpointsOf(bo)).toEqual([]);
  });

  it('refuses keys of another form', async () => {
    const bo = await signIn('Bo');
    const device = await newDevice();

    const keys = { ...device.keys, auth: 'c2hvcnQ' };

    expect((await subscribe(bo, { ...device, keys })).status).toBe(400);
  });

  it(`keeps the ${MAX_SUBSCRIPTIONS} newest devices of a player`, async () => {
    const bo = await signIn('Bo');
    const devices: Device[] = [];
    const now = Date.now();
    for (let n = 0; n <= MAX_SUBSCRIPTIONS; n++) {
      vi.spyOn(Date, 'now').mockReturnValue(now + n);
      devices.push(await subscribed(bo));
    }

    const kept = await endpointsOf(bo);
    expect(kept).toHaveLength(MAX_SUBSCRIPTIONS);
    expect(kept).not.toContain(devices[0]!.endpoint);
  });

  it('moves a device to the player who turns it on last', async () => {
    const [ana, bo] = [await signIn('Ana'), await signIn('Bo')];
    const device = await subscribed(ana);

    await subscribe(bo, device);

    expect(await endpointsOf(ana)).toEqual([]);
    expect(await endpointsOf(bo)).toEqual([device.endpoint]);
  });

  it('turns off the device of the request only, and only one of the player', async () => {
    const [ana, bo] = [await signIn('Ana'), await signIn('Bo')];
    const phone = await subscribed(bo);
    const laptop = await subscribed(bo);

    await call('DELETE', '/api/me/push', ana, { endpoint: phone.endpoint });
    expect(await endpointsOf(bo)).toHaveLength(2);
    await call('DELETE', '/api/me/push', bo, { endpoint: phone.endpoint });

    expect(await endpointsOf(bo)).toEqual([laptop.endpoint]);
  });

  it('go with the sign out of their session', async () => {
    const bo = await signIn('Bo');
    await subscribed(bo);

    expect((await call('POST', '/api/auth/signout', bo)).status).toBe(204);

    expect(await endpointsOf(bo)).toEqual([]);
  });

  it('go with the account', async () => {
    const bo = await signIn('Bo');
    await subscribed(bo);

    expect((await call('DELETE', '/api/me', bo)).status).toBe(204);

    expect(await endpointsOf(bo)).toEqual([]);
  });

  it('need a session and the app itself', async () => {
    const bo = await signIn('Bo');
    const { endpoint, keys } = await newDevice();
    const body = JSON.stringify({ endpoint, keys });

    const anonymous = await SELF.fetch(`${ORIGIN}/api/me/push`, { method: 'PUT', body });
    const foreign = await SELF.fetch(`${ORIGIN}/api/me/push`, {
      method: 'PUT',
      headers: { cookie: bo.cookie, origin: 'https://elsewhere.example' },
      body,
    });

    expect([anonymous.status, foreign.status]).toEqual([401, 403]);
  });
});

describe('without keys', () => {
  const config = async () =>
    PushConfig.parse(await (await SELF.fetch(`${ORIGIN}/api/push`)).json());

  it('offers nothing, takes no device and sends nothing', async () => {
    const { ana, bo, friendshipId } = await friends();
    await subscribed(bo);
    expect(await config()).toEqual({ publicKey: env.VAPID_PUBLIC_KEY });
    unconfigure();
    const sent = pushService();

    expect(await config()).toEqual({ publicKey: null });
    expect((await subscribe(bo, await newDevice())).status).toBe(404);
    expect((await invite(ana, friendshipId)).status).toBe(201);
    await notify(env, bo.id, { kind: 'friend', from: 'Ana', friendshipId: 'f' });
    expect(sent).toEqual([]);
  });
});

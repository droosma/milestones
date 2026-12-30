import { SELF, runDurableObjectAlarm, runInDurableObject } from 'cloudflare:test';
import { env } from 'cloudflare:workers';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { faceOf, duelOpponent } from '@milestones/engine';
import { PushConfig, PushMessage } from '@milestones/protocol';

import { INVITE_TTL_MS, RELAXED_TURN_MS, REMATCH_TTL_MS, REMIND_BEFORE_MS } from '../src/clock.js';
import { askFriend } from '../src/friends.js';
import { MAX_SUBSCRIPTIONS, allowedEndpoint, notify } from '../src/push.js';
import { encryptMessage, fromBase64url, toBase64url, vapidAuthorization } from '../src/webPush.js';
import {
  ORIGIN,
  START,
  type SignedIn,
  connectAs,
  dealtRoom,
  nextOf,
  readStorage,
  setClock,
  signIn,
} from './helpers.js';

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

/** The seat on turn after each deal from here on. The coin toss is fixed, and
 *  the seed too, as a Block as first discard would skip the starter. */
function startWith(seat: number) {
  const random = crypto.getRandomValues.bind(crypto);
  vi.spyOn(crypto, 'getRandomValues').mockImplementation((array) => {
    const bytes = random(array as Uint8Array<ArrayBuffer>);
    if (bytes.length === 1) bytes[0] = seat;
    if (bytes.length === 32) bytes.fill(1);
    return array;
  });
}

describe('each kind of message', () => {
  it('tells of the start of an Anytime group only who is away', async () => {
    setClock(START);
    const people: SignedIn[] = [];
    for (const name of ['Ana', 'Bo', 'Cy', 'Di']) {
      people.push(await signIn(name));
    }
    const [ana, ...friendsOfAna] = people as [SignedIn, SignedIn, SignedIn, SignedIn];
    const devices: Device[] = [];
    for (const player of people) {
      devices.push(await subscribed(player));
    }
    const friendshipIds = [];
    for (const friend of friendsOfAna) {
      await askFriend(env.DB, ana.id, friend.id, 0);
      await askFriend(env.DB, friend.id, ana.id, 0);
      const row = await env.DB.prepare('SELECT id FROM friendships WHERE asked_id = ?')
        .bind(friend.id)
        .first<{ id: string }>();
      friendshipIds.push(row!.id);
    }
    const sent = pushService();
    const body = { mode: 'standard', seats: 4, pace: 'relaxed', friendshipIds };
    const { gameId } = await (
      await call('POST', '/api/games', ana, body)
    ).json<{
      gameId: string;
    }>();
    // Ana sees the waiting room.
    const host = await connectAs(gameId, ana);
    host.join();
    await nextOf(host, 'joined');
    const [bo, cy, di] = friendsOfAna;
    for (const friend of [bo, cy]) {
      expect((await call('POST', `/api/games/${gameId}/invite`, friend)).status).toBe(200);
    }
    // Bo, who is away, starts.
    startWith(1);
    sent.length = 0;

    expect((await call('POST', `/api/games/${gameId}/invite`, di)).status).toBe(200);

    /** Who was sent what, by the name of the player. */
    const told = () =>
      Promise.all(
        sent.map(async ({ url, body }) => {
          const seat = devices.findIndex((device) => device.endpoint === url);
          const { tag } = await decrypt(devices[seat]!, body);
          return `${people[seat]!.name} ${tag!.split(':')[0]}`;
        }),
      );
    await vi.waitFor(() => expect(sent.length).toBeGreaterThanOrEqual(2));
    // Time for one that should not have been sent.
    await new Promise((resolve) => setTimeout(resolve, 200));
    expect((await told()).toSorted()).toEqual(['Bo turn', 'Cy start']);
  });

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
    expect(message.body).toBe('Ana invites you to a game of Milestones · Express');
    expect(message.tag).toBe(`invite:${gameId}`);
    expect(message.endsAt).toBeGreaterThanOrEqual(before + INVITE_TTL_MS);
  });

  it('names an Anytime game in the invite', async () => {
    const { ana, bo, friendshipId } = await friends();
    const device = await subscribed(bo);
    const sent = pushService();

    await call('POST', '/api/games', ana, { mode: 'express', friendshipId, pace: 'relaxed' });

    await vi.waitFor(() => expect(sent).toHaveLength(1));
    const message = await decrypt(device, sent[0]!.body);
    expect(message.body).toBe('Ana invites you to a game of Milestones · Express · Anytime');
  });

  it('names an Anytime race in the invite, the race first', async () => {
    const { ana, bo, friendshipId } = await friends();
    const device = await subscribed(bo);
    const sent = pushService();
    const body = { mode: 'express', friendshipId, pace: 'relaxed', race: true };

    await call('POST', '/api/games', ana, body);

    await vi.waitFor(() => expect(sent).toHaveLength(1));
    const message = await decrypt(device, sent[0]!.body);
    expect(message.body).toBe('Ana invites you to a game of Milestones · Express · Race · Anytime');
  });

  /** Ends the game, so that a rematch can be asked. */
  async function resigned() {
    const room = await dealtRoom();
    const device = await subscribed(room.players[1]!);
    await subscribed(room.players[0]!);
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
    expect(message.body).toBe('Ana wants a rematch in Milestones · Express');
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
    await call('POST', `/api/games/${room.gameId}/friend`, room.players[0]!);

    await vi.waitFor(() => expect(sent).toHaveLength(1));
    expect((await decrypt(device, sent[0]!.body)).tag).toMatch(/^friend:/);
  });

  it('tells a player of a new friend request, once', async () => {
    const room = await dealtRoom();
    const device = await subscribed(room.players[1]!);
    const sent = pushService();
    const ask = () => call('POST', `/api/games/${room.gameId}/friend`, room.players[0]!);

    expect((await ask()).status).toBe(200);
    expect((await ask()).status).toBe(200);

    await vi.waitFor(() => expect(sent).toHaveLength(1));
    const message = await decrypt(device, sent[0]!.body);
    expect(message.body).toBe('Ana wants to be friends');
    expect(message.tag).toMatch(/^friend:/);
    expect(message.endsAt).toBeUndefined();
  });

  it('tells the owner of a friend link that somebody accepted it', async () => {
    const [ana, ben] = [await signIn('Ana'), await signIn('Ben')];
    const device = await subscribed(ana);
    const sent = pushService();
    const { code } = await (
      await call('POST', '/api/me/friend-links', ana, {})
    ).json<{
      code: string;
    }>();

    expect((await call('POST', '/api/friend-link/accept', ben, { code })).status).toBe(204);

    await vi.waitFor(() => expect(sent).toHaveLength(1));
    const message = await decrypt(device, sent[0]!.body);
    expect(message.body).toBe('Ben is now your friend');
    expect(message.tag).toMatch(/^friends:/);
  });
});

describe('a notification of Pile-up', () => {
  const game = { from: 'Ana', mode: 'pileup', gameId: 'g' } as const;

  it.each([
    [{ ...game, kind: 'invite' }, 'Ana invites you to a game of Pile-up'],
    [
      { ...game, kind: 'invite', pace: 'relaxed', race: true },
      'Ana invites you to a game of Pile-up · Race · Anytime',
    ],
    [{ ...game, kind: 'rematch' }, 'Ana wants a rematch in Pile-up'],
    [{ ...game, kind: 'match' }, 'Opponent found: a game of Pile-up · Anytime against Ana'],
    [{ ...game, kind: 'start' }, 'Your game has started: Pile-up · Anytime with Ana'],
    [{ ...game, kind: 'turn', endsAt: START }, 'Your turn against Ana · Pile-up · Anytime'],
    [
      { ...game, kind: 'turn', endsAt: START, reminder: true },
      'Your turn against Ana · Pile-up · Anytime: less than 12 hours left',
    ],
  ] as const)('names the mode: %o', async (request, body) => {
    const bo = await signIn('Bo');
    const device = await subscribed(bo);
    const sent = pushService();

    await notify(env, bo.id, request);

    expect((await decrypt(device, sent[0]!.body)).body).toBe(body);
  });
});

describe('a notification of Step-up', () => {
  it('names the game', async () => {
    const bo = await signIn('Bo');
    const device = await subscribed(bo);
    const sent = pushService();

    await notify(env, bo.id, {
      kind: 'turn',
      from: 'Ana',
      mode: 'stepup',
      gameId: 'g',
      endsAt: START,
    });

    expect((await decrypt(device, sent[0]!.body)).body).toBe(
      'Your turn against Ana · Step-up · Anytime',
    );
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

describe('of a found opponent', () => {
  it('go to the player who waited, not to the one who searches', async () => {
    const [ana, bo] = [await signIn('Ana'), await signIn('Bo')];
    const device = await subscribed(ana);
    await subscribed(bo);
    await env.DB.prepare('DELETE FROM searches').run();
    const sent = pushService();

    await call('POST', '/api/search', ana, { mode: 'express' });
    const reply = await call('POST', '/api/search', bo, { mode: 'express' });
    const { gameId } = await reply.json<{ gameId: string }>();

    const found = async () =>
      Promise.all(
        sent.filter((one) => one.url === device.endpoint).map((one) => decrypt(device, one.body)),
      );
    await vi.waitFor(async () =>
      expect(await found()).toContainEqual({
        body: 'Opponent found: a game of Milestones · Express · Anytime against Bo',
        tag: `match:${gameId}`,
      }),
    );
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

describe('your turn', () => {
  const HOUR = 60 * 60 * 1000;

  type Client = Awaited<ReturnType<typeof connectAs>>;

  /** A relaxed game that Bo accepted: Ana and Bo with a device each, nobody
   *  connected, and the clock of the room at `START`. */
  async function relaxed() {
    // Before the sign-ins: their sessions count from this time.
    setClock(START);
    const { ana, bo, friendshipId } = await friends();
    const devices = new Map([
      [ana.id, await subscribed(ana)],
      [bo.id, await subscribed(bo)],
    ]);
    const sent = pushService();
    const response = await call('POST', '/api/games', ana, {
      mode: 'express',
      friendshipId,
      pace: 'relaxed',
    });
    const { gameId } = await response.json<{ gameId: string }>();
    await vi.waitFor(() => expect(sent).toHaveLength(1));
    expect((await call('POST', `/api/games/${gameId}/invite`, bo)).status).toBe(200);
    const stub = env.GAME_ROOM.get(env.GAME_ROOM.idFromString(gameId));
    const { room, game } = await readStorage(stub);
    const current = game!.state.current;
    const seats = [ana, bo] as const;
    const onTurn = seats[current as 0 | 1];
    const waiting = seats[duelOpponent(current, 2) as 0 | 1];
    // Ana is told at the deal when she starts; Bo, who accepted, is not.
    if (current === 0) await vi.waitFor(() => expect(sent).toHaveLength(2));
    sent.length = 0;
    return { gameId, stub, room, sent, devices, onTurn, waiting, ana, bo };
  }

  type Game = Awaited<ReturnType<typeof relaxed>>;

  async function sit({ gameId }: Game, player: SignedIn): Promise<Client> {
    const client = await connectAs(gameId, player);
    client.join();
    await nextOf(client, 'joined');
    await nextOf(client, 'state');
    return client;
  }

  /** Draws and discards a card that ends the turn for the other player. */
  async function playTurn({ stub }: Game, client: Client) {
    client.send(JSON.stringify({ type: 'draw', source: 'pile' }));
    await nextOf(client, 'events');
    await nextOf(client, 'state');
    const { game } = await readStorage(stub);
    const { players, current } = game!.state;
    const card = players[current]!.hand.find((one) => faceOf(one, 'color').kind !== 'block')!;
    client.send(JSON.stringify({ type: 'discard', cardId: card.id }));
    await nextOf(client, 'events');
    await nextOf(client, 'state');
  }

  const messageTo = async ({ devices }: Game, player: SignedIn, request: { body: Uint8Array }) =>
    decrypt(devices.get(player.id)!, request.body);

  /** The clock moves to `at`, and the alarm fires. */
  async function alarmAt({ stub }: Game, at: number) {
    setClock(at);
    await runDurableObjectAlarm(stub);
  }

  /** A later message to the player: when it is the only one, none went before. */
  async function onlySends(game: Game, player: SignedIn) {
    await notify(env, player.id, { kind: 'friend', from: 'Ana', friendshipId: 'f' });
    expect(game.sent).toHaveLength(1);
    expect((await messageTo(game, player, game.sent[0]!)).tag).toBe('friend:f');
  }

  it('tells the player who is away, once per turn, under one tag per game', async () => {
    const game = await relaxed();
    const first = await sit(game, game.onTurn);

    await playTurn(game, first);
    await vi.waitFor(() => expect(game.sent).toHaveLength(1));
    const name = game.onTurn.name;
    const message = await messageTo(game, game.waiting, game.sent[0]!);
    expect(message).toEqual({
      body: `Your turn against ${name} · Milestones · Express · Anytime`,
      tag: `turn:${game.gameId}`,
      endsAt: START + RELAXED_TURN_MS,
    });
    expect(game.sent[0]!.headers.get('TTL')).toBe(String(RELAXED_TURN_MS / 1000));

    const second = await sit(game, game.waiting);
    first.close();
    await nextOf(second, 'state');
    await playTurn(game, second);

    await vi.waitFor(() => expect(game.sent).toHaveLength(2));
    expect((await messageTo(game, game.onTurn, game.sent[1]!)).tag).toBe(message.tag);
  });

  it('says nothing while the game is open', async () => {
    const game = await relaxed();
    const first = await sit(game, game.onTurn);
    await sit(game, game.waiting);
    // The first sees the other come.
    await nextOf(first, 'state');

    await playTurn(game, first);

    await onlySends(game, game.waiting);
  });

  it('reminds once when less than 12 hours are left', async () => {
    const game = await relaxed();
    const due = START + RELAXED_TURN_MS - REMIND_BEFORE_MS;
    expect((await readStorage(game.stub)).game!.remindAt).toBe(due);

    await alarmAt(game, due - HOUR);
    await alarmAt(game, due + 1);
    await alarmAt(game, due + HOUR);

    await vi.waitFor(() => expect(game.sent).toHaveLength(1));
    const message = await messageTo(game, game.onTurn, game.sent[0]!);
    expect(message.body).toBe(
      `Your turn against ${game.waiting.name} · Milestones · Express · Anytime: less than 12 hours left`,
    );
    expect(message.tag).toBe(`turn:${game.gameId}`);
    expect((await readStorage(game.stub)).game!.remindAt).toBeUndefined();
  });

  it('reminds of nothing to a player who has the game open', async () => {
    const game = await relaxed();
    await sit(game, game.onTurn);

    await alarmAt(game, START + RELAXED_TURN_MS - HOUR);

    await onlySends(game, game.onTurn);
  });

  it('can be off on a device while invites stay on', async () => {
    const game = await relaxed();
    const { endpoint, keys } = game.devices.get(game.waiting.id)!;
    await call('PUT', '/api/me/push', game.waiting, { endpoint, keys, turns: false });

    await playTurn(game, await sit(game, game.onTurn));

    await onlySends(game, game.waiting);
  });

  it('loses a gone device', async () => {
    const game = await relaxed();
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(null, { status: 410 }));

    await playTurn(game, await sit(game, game.onTurn));

    await vi.waitFor(async () => expect(await endpointsOf(game.waiting)).toEqual([]));
  });

  it('sends nothing without keys', async () => {
    const game = await relaxed();
    unconfigure();

    await playTurn(game, await sit(game, game.onTurn));
    await alarmAt(game, START + RELAXED_TURN_MS - HOUR);

    expect(game.sent).toEqual([]);
  });

  /** Waits until the room knows that a page is hidden. */
  async function hide({ stub }: Pick<Game, 'stub'>, client: Client) {
    client.send(JSON.stringify({ type: 'visibility', hidden: true }));
    await vi.waitFor(() =>
      runInDurableObject(stub, (_room, ctx) => {
        expect(ctx.getWebSockets().map((ws) => ws.deserializeAttachment().hidden)).toContain(true);
      }),
    );
  }

  it('tells the player whose open page is hidden', async () => {
    const game = await relaxed();
    const first = await sit(game, game.onTurn);
    const second = await sit(game, game.waiting);
    await nextOf(first, 'state');
    await hide(game, second);

    await playTurn(game, first);

    await vi.waitFor(() => expect(game.sent).toHaveLength(1));
    expect((await messageTo(game, game.waiting, game.sent[0]!)).tag).toBe(`turn:${game.gameId}`);
  });

  it('names an Anytime game in the rematch request', async () => {
    const game = await relaxed();
    const client = await sit(game, game.ana);
    client.send(JSON.stringify({ type: 'resign' }));
    for (const type of ['events', 'state', 'gameOver'] as const) await nextOf(client, type);

    client.send(JSON.stringify({ type: 'rematch' }));

    await vi.waitFor(() => expect(game.sent).toHaveLength(1));
    const message = await messageTo(game, game.bo, game.sent[0]!);
    expect(message.body).toBe('Ana wants a rematch in Milestones · Express · Anytime');
  });

  describe('at the deal of a rematch', () => {
    /** Ana resigns and asks for a rematch; Bo is away. */
    async function asked(starter: 0 | 1) {
      const game = await relaxed();
      const client = await sit(game, game.ana);
      client.send(JSON.stringify({ type: 'resign' }));
      for (const type of ['events', 'state', 'gameOver'] as const) await nextOf(client, type);
      client.send(JSON.stringify({ type: 'rematch' }));
      await nextOf(client, 'gameOver');
      // The request to Bo.
      await vi.waitFor(() => expect(game.sent).toHaveLength(1));
      game.sent.length = 0;
      startWith(starter);
      return { game, client };
    }

    /** Bo accepts, without opening the old game. Returns the id of the new one. */
    async function accept(game: Game) {
      const response = await call('POST', `/api/games/${game.gameId}/rematch`, game.bo);
      expect(response.status).toBe(200);
      const { gameId } = await response.json<{ gameId: string }>();
      return gameId;
    }

    const onTurnIn = async (gameId: string) =>
      (await readStorage(env.GAME_ROOM.get(env.GAME_ROOM.idFromString(gameId)))).game!.state
        .current;

    async function leave(game: Game, client: Client) {
      client.close();
      await vi.waitFor(async () =>
        expect((await readStorage(game.stub)).room.seats[0]!.connected).toBe(false),
      );
    }

    it('tells a starter who voted earlier and left', async () => {
      const { game, client } = await asked(0);
      await leave(game, client);

      const gameId = await accept(game);
      expect(await onTurnIn(gameId)).toBe(0);

      await vi.waitFor(() => expect(game.sent).toHaveLength(1));
      expect((await messageTo(game, game.ana, game.sent[0]!)).tag).toBe(`turn:${gameId}`);
    });

    it('says nothing to a starter who is still in the old room', async () => {
      const { game } = await asked(0);

      const gameId = await accept(game);
      expect(await onTurnIn(gameId)).toBe(0);

      await onlySends(game, game.ana);
    });

    it('tells a starter whose page of the old room is hidden', async () => {
      const { game, client } = await asked(0);
      await hide(game, client);

      const gameId = await accept(game);
      expect(await onTurnIn(gameId)).toBe(0);

      await vi.waitFor(() => expect(game.sent).toHaveLength(1));
      expect((await messageTo(game, game.ana, game.sent[0]!)).tag).toBe(`turn:${gameId}`);
    });

    it('says nothing to a starter who just answered', async () => {
      const { game, client } = await asked(1);
      await leave(game, client);

      const gameId = await accept(game);
      expect(await onTurnIn(gameId)).toBe(1);

      await onlySends(game, game.bo);
    });
  });

  it('is not said in a game against the bot', async () => {
    const bo = await signIn('Bo');
    await subscribed(bo);
    const sent = pushService();

    const response = await call('POST', '/api/games', bo, { mode: 'express', opponent: 'bot' });
    const { gameId } = await response.json<{ gameId: string }>();
    const stub = env.GAME_ROOM.get(env.GAME_ROOM.idFromString(gameId));

    expect((await readStorage(stub)).game!.remindAt).toBeUndefined();
    expect(sent).toEqual([]);
  });
});

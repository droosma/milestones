// Sign in with Google (DESIGN.md section 10): the authorization code flow of
// OpenID Connect with PKCE. What must survive the trip to Google and back waits
// in a short-lived cookie, so the server stores nothing until the player is in.
// No email scope is asked, and no log line holds a code, a token or a subject.

import { z } from 'zod';

import { appOrigin } from './auth.js';
import { base64url, hostCookie, randomValue, readCookie } from './cookies.js';
import type { Env } from './env.js';
import { findOrCreatePlayer } from './players.js';
import { createSession } from './sessions.js';

const AUTHORIZE_URL = 'https://accounts.google.com/o/oauth2/v2/auth';
const TOKEN_URL = 'https://oauth2.googleapis.com/token';
const ISSUERS = ['https://accounts.google.com', 'accounts.google.com'] as const;
const COOKIE = '__Host-oauth';

/** The content of the cookie: one sign-in attempt. */
const Attempt = z.object({
  state: z.string(),
  nonce: z.string(),
  verifier: z.string(),
  returnTo: z.string(),
});

const TokenResponse = z.object({ id_token: z.string() });

/** The claims of the ID token that we read. */
const Claims = z.object({
  iss: z.enum(ISSUERS),
  aud: z.string(),
  exp: z.number(),
  nonce: z.string(),
  sub: z.string().min(1),
  given_name: z.string().optional(),
});

/** Only a hash route of our own page, so that this is no open redirect. */
const hashRoute = (value: string | null) => (value?.startsWith('#/') ? value : '#/');

/** Why a sign-in failed. The message is logged, so it never holds a secret. */
class Refusal extends Error {}

const redirectUri = (request: Request, env: Env) =>
  new URL('/api/auth/google/callback', appOrigin(request, env)).toString();

function redirect(location: string, ...cookies: string[]): Response {
  const headers = new Headers({ Location: location });
  for (const cookie of cookies) {
    headers.append('Set-Cookie', cookie);
  }
  return new Response(null, { status: 302, headers });
}

export async function startGoogle(request: Request, env: Env): Promise<Response> {
  if (!env.GOOGLE_CLIENT_ID || !env.GOOGLE_CLIENT_SECRET) {
    return new Response('Sign in with Google is not set up', { status: 503 });
  }
  const wanted = new URL(request.url).searchParams.get('returnTo');
  const attempt: z.infer<typeof Attempt> = {
    state: randomValue(),
    nonce: randomValue(),
    verifier: randomValue(),
    returnTo: hashRoute(wanted),
  };
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(attempt.verifier));
  const url = new URL(AUTHORIZE_URL);
  url.search = new URLSearchParams({
    client_id: env.GOOGLE_CLIENT_ID,
    redirect_uri: redirectUri(request, env),
    response_type: 'code',
    scope: 'openid profile',
    prompt: 'select_account',
    state: attempt.state,
    nonce: attempt.nonce,
    code_challenge: base64url(new Uint8Array(digest)),
    code_challenge_method: 'S256',
  }).toString();
  const value = encodeURIComponent(JSON.stringify(attempt));
  return redirect(url.toString(), hostCookie(COOKIE, value, 10 * 60));
}

/** The attempt in the `Cookie` header. */
function readAttempt(request: Request): z.infer<typeof Attempt> {
  const value = readCookie(request, COOKIE);
  if (value === null) {
    throw new Refusal('no sign-in cookie');
  }
  return Attempt.parse(JSON.parse(decodeURIComponent(value)));
}

/** The sign-in screen that says the attempt failed. It keeps where the attempt
 *  wanted to go, when the cookie still says so. */
function failedLocation(request: Request): string {
  const query = new URLSearchParams({ error: '1' });
  try {
    const returnTo = hashRoute(readAttempt(request).returnTo);
    if (returnTo !== '#/') {
      query.set('returnTo', returnTo);
    }
  } catch {
    // No readable cookie: the next attempt leads to Home.
  }
  return `/#/signin?${query.toString()}`;
}

/**
 * The claims of an ID token. Its signature is not checked: the token comes
 * straight from Google's token endpoint over TLS, which proves the issuer
 * (OpenID Connect Core, section 3.1.3.7). Never pass it a token from a client.
 */
function readClaims(idToken: string): z.infer<typeof Claims> {
  const payload = (idToken.split('.')[1] ?? '').replaceAll('-', '+').replaceAll('_', '/');
  const bytes = Uint8Array.from(atob(payload), (char) => char.charCodeAt(0));
  const claims = Claims.safeParse(JSON.parse(new TextDecoder().decode(bytes)));
  if (!claims.success) {
    // The names of the claims only, never their values.
    const names = claims.error.issues.map((issue) => issue.path.join('.')).join(', ');
    throw new Refusal(`bad ID token claims: ${names}`);
  }
  return claims.data;
}

/** Checks the callback, signs the player in and says where to go. */
async function signIn(request: Request, env: Env, fetchToken: typeof fetch) {
  const clientId = env.GOOGLE_CLIENT_ID;
  const clientSecret = env.GOOGLE_CLIENT_SECRET;
  if (!clientId || !clientSecret) {
    throw new Refusal('no Google credentials');
  }
  const query = new URL(request.url).searchParams;
  const attempt = readAttempt(request);
  if (query.get('state') !== attempt.state) {
    throw new Refusal('wrong state');
  }
  const code = query.get('code');
  if (query.has('error') || !code) {
    throw new Refusal('Google returned no code');
  }
  const response = await fetchToken(TOKEN_URL, {
    method: 'POST',
    body: new URLSearchParams({
      grant_type: 'authorization_code',
      code,
      code_verifier: attempt.verifier,
      client_id: clientId,
      client_secret: clientSecret,
      redirect_uri: redirectUri(request, env),
    }),
  });
  if (!response.ok) {
    throw new Refusal(`the token endpoint answered ${response.status}`);
  }
  const claims = readClaims(TokenResponse.parse(await response.json()).id_token);
  const now = Date.now();
  if (claims.aud !== clientId) {
    throw new Refusal('wrong aud');
  }
  if (claims.exp * 1000 <= now) {
    throw new Refusal('expired ID token');
  }
  if (claims.nonce !== attempt.nonce) {
    throw new Refusal('wrong nonce');
  }
  const player = await findOrCreatePlayer(
    env.DB,
    { provider: 'google', subject: claims.sub },
    claims.given_name ?? '',
  );
  const { setCookie } = await createSession(env.DB, player.id, now);
  return { setCookie, returnTo: attempt.returnTo };
}

/** `fetchToken` lets a test stand in for Google. */
export async function finishGoogle(
  request: Request,
  env: Env,
  fetchToken: typeof fetch = fetch,
): Promise<Response> {
  const clearAttempt = hostCookie(COOKIE, '', 0);
  try {
    const { setCookie, returnTo } = await signIn(request, env, fetchToken);
    // The URL parser encodes what a header cannot hold.
    const { hash } = new URL(returnTo, request.url);
    return redirect(new URL(`/${hash}`, appOrigin(request, env)).href, setCookie, clearAttempt);
  } catch (error) {
    // Only our own messages: another error can quote the token it failed on.
    const reason = error instanceof Refusal ? error.message : `unexpected ${(error as Error).name}`;
    console.warn(`Google sign-in failed: ${reason}`);
    return redirect(new URL(failedLocation(request), appOrigin(request, env)).href, clearAttempt);
  }
}

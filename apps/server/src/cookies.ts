// The cookies of the sign-in: host cookies that no script can read, and the
// random values they hold.

export const base64url = (bytes: Uint8Array) =>
  btoa(String.fromCharCode(...bytes))
    .replaceAll('+', '-')
    .replaceAll('/', '_')
    .replaceAll('=', '');

/** 32 random bytes in base64url, 43 characters. */
export const randomValue = () => base64url(crypto.getRandomValues(new Uint8Array(32)));

/** A `Set-Cookie` header. `name` starts with `__Host-`; a `maxAge` of 0 clears the cookie. */
export const hostCookie = (name: string, value: string, maxAge: number) =>
  `${name}=${value}; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=${maxAge}`;

/** The value of the cookie in the `Cookie` header, or null when the request has none. */
export function readCookie(request: Request, name: string): string | null {
  const prefix = `${name}=`;
  const pair = (request.headers.get('Cookie') ?? '')
    .split(';')
    .map((part) => part.trim())
    .find((part) => part.startsWith(prefix));
  return pair === undefined ? null : pair.slice(prefix.length);
}

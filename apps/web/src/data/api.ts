/** In a development build, adds `dev=<name>` when this tab chose a test
 *  player (DESIGN.md section 10). A production build drops the whole branch. */
function asTestPlayer(url: string): string {
  if (import.meta.env.DEV) {
    const name = sessionStorage.getItem('milestones.dev');
    if (name) {
      const withName = new URL(url);
      withName.searchParams.set('dev', name);
      return withName.href;
    }
  }
  return url;
}

/** Makes this tab act as a test player in every later API call. Only a
 *  development build sends the name. */
export function chooseTestPlayer(name: string): void {
  if (import.meta.env.DEV) {
    sessionStorage.setItem('milestones.dev', name);
  }
}

/** Drops the test player of this tab, so that a sign-out stays. */
export function forgetTestPlayer(): void {
  if (import.meta.env.DEV) {
    sessionStorage.removeItem('milestones.dev');
  }
}

/** How long a request waits for the server before it counts as failed. */
export const READ_LIMIT_MS = 10_000;
export const CHANGE_LIMIT_MS = 15_000;

/** The one way to the server's `/api/`: `fetch` with a time limit, which also
 *  covers the body. A `signal` of the caller takes the place of the limit. */
export function apiFetch(path: string, init?: RequestInit): Promise<Response> {
  const limit = new AbortController();
  const reads = (init?.method ?? 'GET') === 'GET';
  setTimeout(
    () => limit.abort(new DOMException('The server did not answer', 'TimeoutError')),
    reads ? READ_LIMIT_MS : CHANGE_LIMIT_MS,
  );
  return fetch(apiUrl(path), { ...init, signal: init?.signal ?? limit.signal });
}

/** Whether a request failed because no answer came: a network error or a limit. */
export const isNoAnswer = (error: unknown): boolean =>
  error instanceof TypeError ||
  (error instanceof DOMException && ['AbortError', 'TimeoutError'].includes(error.name));

export const NO_CONNECTION = 'No connection';

/** Whether the server allows the developer sign-in. Any failure means no. */
export async function devSignInOffered(): Promise<boolean> {
  try {
    const response = await apiFetch('/api/auth/config');
    return response.ok && ((await response.json()) as { dev?: unknown }).dev === true;
  } catch {
    return false;
  }
}

/** Whether the server refused because it knows no session: signed out. */
export const isSignedOut = (response: Response): boolean => response.status === 401;

/** Same-origin URL of an API path, such as '/api/games'. */
export function apiUrl(path: string): string {
  return asTestPlayer(`${location.protocol}//${location.host}${path}`);
}

/** Same-origin WebSocket URL of an API path: `wss:` on an `https:` page, else `ws:`. */
export function wsUrl(path: string): string {
  const scheme = location.protocol === 'https:' ? 'wss:' : 'ws:';
  return asTestPlayer(`${scheme}//${location.host}${path}`);
}

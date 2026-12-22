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

/** Same-origin URL of an API path, such as '/api/games'. */
export function apiUrl(path: string): string {
  return asTestPlayer(`${location.protocol}//${location.host}${path}`);
}

/** Same-origin WebSocket URL of an API path: `wss:` on an `https:` page, else `ws:`. */
export function wsUrl(path: string): string {
  const scheme = location.protocol === 'https:' ? 'wss:' : 'ws:';
  return asTestPlayer(`${scheme}//${location.host}${path}`);
}

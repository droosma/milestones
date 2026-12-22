/** Same-origin URL of an API path, such as '/api/games'. */
export function apiUrl(path: string): string {
  return `${location.protocol}//${location.host}${path}`;
}

/** Same-origin WebSocket URL of an API path: `wss:` on an `https:` page, else `ws:`. */
export function wsUrl(path: string): string {
  const scheme = location.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${scheme}//${location.host}${path}`;
}

import { useEffect, useState } from 'react';

import { type ProfileId, PROFILES } from '@milestones/engine';
import type { Pace } from '@milestones/protocol';

import { previewsEnabled } from './previews';

/** What a game link says about its game, only to show it to who opens the link:
 *  the game itself decides. */
export type LinkWords = { mode?: ProfileId; pace?: Pace; race?: true };

/** Every screen of the app has its own address, so testers and the screenshot
 *  script can open it directly. A route is data, not code. */
export type Route =
  | { screen: 'home' }
  | { screen: 'searching'; mode: ProfileId; hold: boolean }
  | { screen: 'match'; mode: ProfileId }
  | { screen: 'table'; scene: string; sheet: 'laydown' | null }
  | { screen: 'result'; scene: string }
  | { screen: 'cards' }
  | { screen: 'profile' }
  | { screen: 'buddies'; challenge: string | null }
  | { screen: 'games' }
  | { screen: 'friends' }
  | { screen: 'friend'; code: string }
  | { screen: 'signin'; failed: boolean; returnTo: string }
  /** `words`: from a game link; without them the page joins at once. */
  | { screen: 'game'; gameId: string; words?: LinkWords };

/** One entry per screenshot: the name is the PNG file name. Scene names used
 *  later are `standard-hand3`, `flip-wild` and `standard-win`. The `challenge`
 *  entry shares the buddies screen: it captures the Challenge sheet over the
 *  list. The `game` route (`#/game/<id>`) has no entry: it needs a game on the
 *  server, so the screenshot script cannot open it on its own. */
export const ROUTES: { name: string; route: Route }[] = [
  { name: 'home', route: { screen: 'home' } },
  { name: 'searching', route: { screen: 'searching', mode: 'standard', hold: true } },
  { name: 'match', route: { screen: 'match', mode: 'express' } },
  { name: 'table', route: { screen: 'table', scene: 'standard-hand3', sheet: null } },
  { name: 'laydown', route: { screen: 'table', scene: 'standard-hand3', sheet: 'laydown' } },
  { name: 'flip', route: { screen: 'table', scene: 'flip-wild', sheet: null } },
  { name: 'result', route: { screen: 'result', scene: 'standard-win' } },
  { name: 'cards', route: { screen: 'cards' } },
  { name: 'profile', route: { screen: 'profile' } },
  { name: 'buddies', route: { screen: 'buddies', challenge: null } },
  { name: 'challenge', route: { screen: 'buddies', challenge: 'mira' } },
  { name: 'games', route: { screen: 'games' } },
  { name: 'friends', route: { screen: 'friends' } },
  { name: 'friend', route: { screen: 'friend', code: 'sample' } },
  { name: 'signin', route: { screen: 'signin', failed: false, returnTo: '#/' } },
];

function isProfileId(value: string): value is ProfileId {
  return Object.hasOwn(PROFILES, value);
}

/** The screens that exist only with previews. */
const PREVIEW_SCREENS: ReadonlySet<Route['screen']> = new Set<Route['screen']>([
  'searching',
  'match',
  'buddies',
  'table',
  'result',
  'cards',
]);

/** Parses a location hash such as `#/table?scene=flip-wild&sheet=laydown`.
 *  An unknown or empty hash opens Home, and so does a preview screen when
 *  previews are off. */
export function parseRoute(hash: string): Route {
  const route = parseAnyRoute(hash);
  return !previewsEnabled() && PREVIEW_SCREENS.has(route.screen) ? { screen: 'home' } : route;
}

/** The known words of a game link; unknown values are ignored. Without a mode or
 *  the race there is nothing to show, so there are none. */
function linkWords(params: URLSearchParams): LinkWords | undefined {
  const mode = params.get('mode');
  const pace = params.get('pace');
  const words: LinkWords = {
    ...(mode !== null && isProfileId(mode) && { mode }),
    ...((pace === 'live' || pace === 'relaxed') && { pace }),
    ...(params.get('race') === '1' && { race: true }),
  };
  return words.mode === undefined && !words.race ? undefined : words;
}

function parseAnyRoute(hash: string): Route {
  const withoutHash = hash.startsWith('#') ? hash.slice(1) : hash;
  const queryIndex = withoutHash.indexOf('?');
  const path = (queryIndex === -1 ? withoutHash : withoutHash.slice(0, queryIndex)).replace(
    /^\//,
    '',
  );
  const params = new URLSearchParams(queryIndex === -1 ? '' : withoutHash.slice(queryIndex + 1));

  // Only these characters: the id becomes part of the server's URL.
  const gameId = /^game\/([A-Za-z0-9_-]+)$/.exec(path)?.[1];
  if (gameId !== undefined) {
    const words = linkWords(params);
    return { screen: 'game', gameId, ...(words && { words }) };
  }

  const code = /^friend\/([A-Za-z0-9_-]+)$/.exec(path)?.[1];
  if (code !== undefined) {
    return { screen: 'friend', code };
  }

  switch (path) {
    case 'searching': {
      const mode = params.get('mode');
      if (mode !== null && isProfileId(mode)) {
        return { screen: 'searching', mode, hold: params.get('hold') === '1' };
      }
      return { screen: 'home' };
    }
    case 'match': {
      const mode = params.get('mode');
      if (mode !== null && isProfileId(mode)) {
        return { screen: 'match', mode };
      }
      return { screen: 'home' };
    }
    case 'table': {
      const scene = params.get('scene');
      if (scene === null || scene === '') {
        return { screen: 'home' };
      }
      const sheet = params.get('sheet');
      return { screen: 'table', scene, sheet: sheet === 'laydown' ? 'laydown' : null };
    }
    case 'result': {
      const scene = params.get('scene');
      if (scene === null || scene === '') {
        return { screen: 'home' };
      }
      return { screen: 'result', scene };
    }
    case 'cards':
      return { screen: 'cards' };
    case 'profile':
      return { screen: 'profile' };
    case 'buddies':
      return { screen: 'buddies', challenge: params.get('challenge') };
    case 'games':
      return { screen: 'games' };
    case 'friends':
      return { screen: 'friends' };
    case 'signin': {
      // Only a hash route: the value comes from the address bar.
      const returnTo = params.get('returnTo');
      return {
        screen: 'signin',
        failed: params.get('error') === '1',
        returnTo: returnTo?.startsWith('#/') ? returnTo : '#/',
      };
    }
    default:
      return { screen: 'home' };
  }
}

function withQuery(path: string, params: Record<string, string>): string {
  return `#${path}?${new URLSearchParams(params).toString()}`;
}

/** Formats a route as a location hash, e.g. `#/table?scene=standard-hand3&sheet=laydown`. */
export function formatRoute(route: Route): string {
  switch (route.screen) {
    case 'home':
      return '#/';
    case 'searching': {
      const params: Record<string, string> = { mode: route.mode };
      if (route.hold) {
        params.hold = '1';
      }
      return withQuery('/searching', params);
    }
    case 'match':
      return withQuery('/match', { mode: route.mode });
    case 'table': {
      const params: Record<string, string> = { scene: route.scene };
      if (route.sheet !== null) {
        params.sheet = route.sheet;
      }
      return withQuery('/table', params);
    }
    case 'result':
      return withQuery('/result', { scene: route.scene });
    case 'cards':
      return '#/cards';
    case 'profile':
      return '#/profile';
    case 'buddies':
      return route.challenge === null
        ? '#/buddies'
        : withQuery('/buddies', { challenge: route.challenge });
    case 'games':
      return '#/games';
    case 'friends':
      return '#/friends';
    case 'friend':
      return `#/friend/${route.code}`;
    case 'signin': {
      const params: Record<string, string> = {};
      if (route.failed) {
        params.error = '1';
      }
      if (route.returnTo !== '#/') {
        params.returnTo = route.returnTo;
      }
      return Object.keys(params).length === 0 ? '#/signin' : withQuery('/signin', params);
    }
    case 'game': {
      if (route.words === undefined) {
        return `#/game/${route.gameId}`;
      }
      const { mode, pace, race } = route.words;
      return withQuery(`/game/${route.gameId}`, {
        ...(mode && { mode }),
        ...(pace && { pace }),
        ...(race && { race: '1' }),
      });
    }
  }
}

/** Opens a route by setting the location hash. */
export function navigate(route: Route): void {
  window.location.hash = formatRoute(route);
}

/** Opens a route in place of the current history entry, so Back does not
 *  return to a route that would only redirect again. */
export function redirect(route: Route): void {
  window.location.replace(formatRoute(route));
}

/** Subscribes to the current route and re-renders the component on hashchange. */
export function useRoute(): Route {
  const [route, setRoute] = useState<Route>(() => parseRoute(window.location.hash));
  useEffect(() => {
    const onChange = (): void => {
      setRoute(parseRoute(window.location.hash));
    };
    window.addEventListener('hashchange', onChange);
    return () => window.removeEventListener('hashchange', onChange);
  }, []);
  return route;
}

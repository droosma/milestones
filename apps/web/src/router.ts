import { useEffect, useState } from 'react';

import { gameOf, GAMES, type ModeId, MODE_IDS } from '@milestones/engine';
import type { Pace } from '@milestones/protocol';

import {
  isSceneGame,
  RULES_NAME_GAME,
  SCENE_GAMES,
  SCENE_SAMPLES,
  type SceneGame,
} from './gameRoutes';
import { previewsEnabled } from './previews';

/** What a game link says about its game, only to show it to who opens the link:
 *  the game itself decides. */
export type LinkWords = {
  mode?: ModeId;
  pace?: Pace;
  race?: true;
  /** Of a group: who made it, and who else was asked when the link was shared. */
  from?: string;
  with?: string[];
};

/** Every screen of the app has its own address, so testers and the screenshot
 *  script can open it directly. A route is data, not code. */
export type Route =
  | { screen: 'home' }
  | { screen: 'table'; scene: string; sheet: 'laydown' | null }
  | { screen: 'result'; scene: string }
  /** `mode`: How to play the game of that mode; without it the card gallery. */
  | { screen: 'cards'; mode?: ModeId }
  | { screen: SceneGame; scene: string }
  | { screen: 'profile' }
  | { screen: 'buddies'; challenge: string | null }
  | { screen: 'games' }
  /** The search for a live game, which starts when the page opens. */
  | { screen: 'search'; mode: ModeId; race: boolean }
  | { screen: 'friends' }
  | { screen: 'friend'; code: string }
  | { screen: 'signin'; failed: boolean; returnTo: string }
  /** `words`: from a game link; without them the page joins at once. */
  | { screen: 'game'; gameId: string; words?: LinkWords };

/** One entry per screenshot: the name is the PNG file name. Scene names used
 *  later are `standard-hand3`, `flip-wild` and `standard-win`. The `challenge`
 *  entry shares the buddies screen: it captures the Challenge sheet over the
 *  list. The `game` route (`#/game/<id>`) and the `search` route have no entry:
 *  they need the server, so the screenshot script cannot open them on its own. */
export const ROUTES: { name: string; route: Route }[] = [
  { name: 'home', route: { screen: 'home' } },
  { name: 'table', route: { screen: 'table', scene: 'standard-hand3', sheet: null } },
  { name: 'laydown', route: { screen: 'table', scene: 'standard-hand3', sheet: 'laydown' } },
  { name: 'flip', route: { screen: 'table', scene: 'flip-wild', sheet: null } },
  { name: 'result', route: { screen: 'result', scene: 'standard-win' } },
  { name: 'cards', route: { screen: 'cards' } },
  ...SCENE_GAMES.map((game) => ({
    name: game,
    route: { screen: game, scene: SCENE_SAMPLES[game] },
  })),
  { name: 'profile', route: { screen: 'profile' } },
  { name: 'buddies', route: { screen: 'buddies', challenge: null } },
  { name: 'challenge', route: { screen: 'buddies', challenge: 'mira' } },
  { name: 'games', route: { screen: 'games' } },
  { name: 'friends', route: { screen: 'friends' } },
  { name: 'friend', route: { screen: 'friend', code: 'sample' } },
  { name: 'signin', route: { screen: 'signin', failed: false, returnTo: '#/' } },
];

function isModeId(value: string): value is ModeId {
  return (MODE_IDS as readonly string[]).includes(value);
}

/** The screens that exist only with previews. */
const PREVIEW_SCREENS: ReadonlySet<Route['screen']> = new Set<Route['screen']>([
  'buddies',
  'table',
  'result',
  'cards',
  ...SCENE_GAMES,
]);

/** Whether the route is the preview table of a game. */
export const isScenePreview = (route: Route): route is Extract<Route, { screen: SceneGame }> =>
  isSceneGame(route.screen);

/** Parses a location hash such as `#/table?scene=flip-wild&sheet=laydown`.
 *  An unknown or empty hash opens Home, and so does a preview screen when
 *  previews are off. */
export function parseRoute(hash: string): Route {
  const route = parseAnyRoute(hash);
  const preview = PREVIEW_SCREENS.has(route.screen) && !(route.screen === 'cards' && route.mode);
  return !previewsEnabled() && preview ? { screen: 'home' } : route;
}

/** The known words of a game link; unknown values are ignored. Without a mode or
 *  the race there is nothing to show, so there are none. */
function linkWords(params: URLSearchParams): LinkWords | undefined {
  const mode = params.get('mode');
  const pace = params.get('pace');
  // Anybody can write a link: no more than a name and a group can be.
  const from = params.get('from')?.slice(0, 20);
  const others = params
    .getAll('with')
    .slice(0, 5)
    .map((name) => name.slice(0, 20));
  const words: LinkWords = {
    ...(from && { from }),
    ...(others.length > 0 && { with: others }),
    ...(mode !== null && isModeId(mode) && { mode }),
    ...((pace === 'live' || pace === 'relaxed') && { pace }),
    ...(params.get('race') === '1' && { race: true }),
  };
  return words.mode === undefined && !words.race ? undefined : words;
}

function cardsRoute(params: URLSearchParams): Route {
  const mode = params.get('mode');
  const known = mode !== null && isModeId(mode) ? mode : undefined;
  const named = GAMES.find(({ id }) => RULES_NAME_GAME[id] && id === params.get('game'));
  if (named) {
    const own = known !== undefined && named.modes.includes(known);
    return { screen: 'cards', mode: own ? known : named.modes[0]! };
  }
  return known !== undefined && !RULES_NAME_GAME[gameOf(known).id]
    ? { screen: 'cards', mode: known }
    : { screen: 'cards' };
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

  if (isSceneGame(path)) {
    const scene = params.get('scene');
    return scene ? { screen: path, scene } : { screen: 'home' };
  }

  switch (path) {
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
      return cardsRoute(params);
    case 'profile':
      return { screen: 'profile' };
    case 'buddies':
      return { screen: 'buddies', challenge: params.get('challenge') };
    case 'games':
      return { screen: 'games' };
    case 'search': {
      const mode = params.get('mode');
      return mode !== null && isModeId(mode)
        ? { screen: 'search', mode, race: params.get('race') === '1' }
        : { screen: 'home' };
    }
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

function withQuery(path: string, params: Record<string, string> | [string, string][]): string {
  return `#${path}?${new URLSearchParams(params).toString()}`;
}

/** Formats a route as a location hash, e.g. `#/table?scene=standard-hand3&sheet=laydown`. */
export function formatRoute(route: Route): string {
  if (isScenePreview(route)) return withQuery(`/${route.screen}`, { scene: route.scene });
  switch (route.screen) {
    case 'home':
      return '#/';
    case 'table': {
      const params: Record<string, string> = { scene: route.scene };
      if (route.sheet !== null) {
        params.sheet = route.sheet;
      }
      return withQuery('/table', params);
    }
    case 'result':
      return withQuery('/result', { scene: route.scene });
    case 'cards': {
      if (route.mode === undefined) return '#/cards';
      const { id } = gameOf(route.mode);
      return withQuery('/cards', { ...(RULES_NAME_GAME[id] && { game: id }), mode: route.mode });
    }
    case 'profile':
      return '#/profile';
    case 'buddies':
      return route.challenge === null
        ? '#/buddies'
        : withQuery('/buddies', { challenge: route.challenge });
    case 'games':
      return '#/games';
    case 'search':
      return withQuery('/search', { mode: route.mode, ...(route.race && { race: '1' }) });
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
      const { mode, pace, race, from } = route.words;
      return withQuery(`/game/${route.gameId}`, [
        ...Object.entries({
          ...(mode && { mode }),
          ...(pace && { pace }),
          ...(race && { race: '1' }),
          ...(from && { from }),
        }),
        ...(route.words.with ?? []).map((name): [string, string] => ['with', name]),
      ]);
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

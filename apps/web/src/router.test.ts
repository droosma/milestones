import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';

import { ROUTES, formatRoute, navigate, parseRoute, useRoute } from './router';

afterEach(() => {
  cleanup();
  history.replaceState(null, '', '/');
});

describe('parseRoute', () => {
  it('maps the empty hash and #/ to home', () => {
    expect(parseRoute('')).toEqual({ screen: 'home' });
    expect(parseRoute('#/')).toEqual({ screen: 'home' });
  });

  it('parses searching with a valid mode', () => {
    expect(parseRoute('#/searching?mode=express')).toEqual({
      screen: 'searching',
      mode: 'express',
      hold: false,
    });
  });

  it('parses searching with hold', () => {
    expect(parseRoute('#/searching?mode=standard&hold=1')).toEqual({
      screen: 'searching',
      mode: 'standard',
      hold: true,
    });
  });

  it('opens home for an unknown mode', () => {
    expect(parseRoute('#/searching?mode=nope')).toEqual({ screen: 'home' });
  });

  it('parses table with scene and sheet', () => {
    expect(parseRoute('#/table?scene=flip-wild&sheet=laydown')).toEqual({
      screen: 'table',
      scene: 'flip-wild',
      sheet: 'laydown',
    });
  });

  it('parses buddies with a challenge', () => {
    expect(parseRoute('#/buddies?challenge=mira')).toEqual({
      screen: 'buddies',
      challenge: 'mira',
    });
  });

  it('opens home for an unknown screen', () => {
    expect(parseRoute('#/whatever')).toEqual({ screen: 'home' });
  });
});

describe('formatRoute', () => {
  it('round-trips every ROUTES entry through parseRoute', () => {
    for (const { route } of ROUTES) {
      expect(parseRoute(formatRoute(route))).toEqual(route);
    }
  });

  it('formats the table route with scene and sheet', () => {
    expect(formatRoute({ screen: 'table', scene: 'standard-hand3', sheet: 'laydown' })).toBe(
      '#/table?scene=standard-hand3&sheet=laydown',
    );
  });

  it('omits the sheet parameter when the sheet is null', () => {
    expect(formatRoute({ screen: 'table', scene: 'standard-hand3', sheet: null })).toBe(
      '#/table?scene=standard-hand3',
    );
  });

  it('formats the searching route with hold=1 only when hold is set', () => {
    expect(formatRoute({ screen: 'searching', mode: 'flip', hold: false })).toBe(
      '#/searching?mode=flip',
    );
    expect(formatRoute({ screen: 'searching', mode: 'flip', hold: true })).toBe(
      '#/searching?mode=flip&hold=1',
    );
  });
});

describe('a game link', () => {
  it('round-trips what it says about the game', () => {
    const route = {
      screen: 'game',
      gameId: 'abc',
      words: { mode: 'flip', pace: 'relaxed', race: true },
    } as const;
    expect(formatRoute(route)).toBe('#/game/abc?mode=flip&pace=relaxed&race=1');
    expect(parseRoute(formatRoute(route))).toEqual(route);
  });

  it.each([
    ['', undefined],
    ['?mode=chess&pace=fast&race=yes&text=Hi', undefined],
    ['?pace=live', undefined],
    ['?mode=chess&race=1', { race: true }],
    ['?mode=express&pace=fast', { mode: 'express' }],
  ])('keeps only the known words of "%s"', (query, words) => {
    expect(parseRoute(`#/game/abc${query}`)).toEqual({
      screen: 'game',
      gameId: 'abc',
      ...(words && { words }),
    });
  });
});

describe('ROUTES', () => {
  it('gives every entry a unique name and a route for every screen', () => {
    const screens = ROUTES.map(({ route }) => route.screen);
    const names = ROUTES.map(({ name }) => name);
    expect(new Set(names).size).toBe(names.length);
    expect(names).toEqual([
      'home',
      'searching',
      'match',
      'table',
      'laydown',
      'flip',
      'result',
      'cards',
      'profile',
      'buddies',
      'challenge',
      'games',
      'friends',
      'friend',
      'signin',
    ]);
    // The challenge entry shares the buddies screen: it captures the sheet.
    // The laydown entry shares the table screen: it captures the sheet.
    // The flip entry shares the table screen: it captures the Flip table.
    expect(new Set(screens)).toEqual(
      new Set([
        'home',
        'searching',
        'match',
        'table',
        'result',
        'cards',
        'profile',
        'buddies',
        'games',
        'friends',
        'friend',
        'signin',
      ]),
    );
  });
});

describe('navigate', () => {
  it('sets the location hash to the formatted route', () => {
    navigate({ screen: 'games' });
    expect(window.location.hash).toBe('#/games');
  });
});

describe('useRoute', () => {
  it('reads the current route on mount', () => {
    history.replaceState(null, '', '/#/cards');
    const { result } = renderHook(() => useRoute());
    expect(result.current).toEqual({ screen: 'cards' });
  });

  it('re-renders when hashchange fires', () => {
    const { result } = renderHook(() => useRoute());
    expect(result.current).toEqual({ screen: 'home' });
    history.replaceState(null, '', '/#/games');
    act(() => {
      window.dispatchEvent(new HashChangeEvent('hashchange'));
    });
    expect(result.current).toEqual({ screen: 'games' });
  });
});

describe('the game route', () => {
  it('parses and formats #/game/<id>', () => {
    expect(parseRoute('#/game/abc')).toEqual({ screen: 'game', gameId: 'abc' });
    expect(formatRoute({ screen: 'game', gameId: 'abc' })).toBe('#/game/abc');
  });

  it('opens home without a usable id', () => {
    expect(parseRoute('#/game')).toEqual({ screen: 'home' });
    expect(parseRoute('#/game/a/b')).toEqual({ screen: 'home' });
    expect(parseRoute('#/game/..')).toEqual({ screen: 'home' });
  });
});

describe('the sign-in route', () => {
  it('marks a failed attempt only for error=1', () => {
    const home = { screen: 'signin', returnTo: '#/' } as const;
    expect(parseRoute('#/signin?error=1')).toEqual({ ...home, failed: true });
    expect(parseRoute('#/signin?error=2')).toEqual({ ...home, failed: false });
    expect(parseRoute('#/signin')).toEqual({ ...home, failed: false });
    expect(formatRoute({ ...home, failed: true })).toBe('#/signin?error=1');
  });

  it('keeps a hash route to return to', () => {
    const hash = '#/signin?error=1&returnTo=%23%2Fgame%2Fabc';
    const route = { screen: 'signin', failed: true, returnTo: '#/game/abc' } as const;
    expect(parseRoute(hash)).toEqual(route);
    expect(formatRoute(route)).toBe(hash);
  });

  it.each(['https://evil.example', '//evil.example', '/api/x', '#game', ''])(
    'returns to Home for returnTo %j',
    (returnTo) => {
      const hash = `#/signin?error=1&returnTo=${encodeURIComponent(returnTo)}`;
      expect(parseRoute(hash)).toEqual({ screen: 'signin', failed: true, returnTo: '#/' });
    },
  );
});

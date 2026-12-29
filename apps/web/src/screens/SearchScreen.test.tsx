import { newGame, viewFor } from '@milestones/engine';
import type { LiveSearchMessage, ServerMessage } from '@milestones/protocol';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { App, LEFT_NOTICE_MS } from '../App';
import { TOO_MANY_GAMES, isBotGame, rememberBotLevel } from '../data/friendGame';
import { BOT_START_MS } from '../data/liveSearch';
import { JOIN_MS } from '../data/liveSocket';
import { createFakePlayerClient, PlayerProvider } from '../data/player';
import { createFakeStatsClient, StatsProvider } from '../data/stats';
import { motionSwitch, setMotionSwitch } from '../motion/preference';
import { formatRoute, parseRoute } from '../router';
import { MATCH_MOMENT_MS } from './SearchScreen';

class FakeSocket extends EventTarget {
  readyState = 1;
  sent: unknown[] = [];
  closedWith: number | undefined;
  constructor(readonly url: string) {
    super();
    sockets.push(this);
  }
  send(data: string): void {
    this.sent.push(JSON.parse(data));
  }
  close(code?: number): void {
    this.readyState = 3;
    this.closedWith = code;
  }
  receive(message: LiveSearchMessage | ServerMessage): void {
    act(() => {
      this.dispatchEvent(new MessageEvent('message', { data: JSON.stringify(message) }));
    });
  }
  drop(code = 1006): void {
    this.readyState = 3;
    act(() => {
      this.dispatchEvent(new CloseEvent('close', { code }));
    });
  }
}

let sockets: FakeSocket[];
const searches = () => sockets.filter(({ url }) => url.includes('/api/search/live'));
const games = () => sockets.filter(({ url }) => url.includes('/api/games/'));
const search = () => searches().at(-1)!;
const game = () => games().at(-1)!;

const vibrate = vi.fn();

const pass = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));
const heading = () => screen.getByRole('heading', { level: 1 }).textContent;
const button = (name: string) => screen.queryByRole('button', { name });
const click = async (name: string | RegExp) => {
  fireEvent.click(screen.getByRole('button', { name }));
  await pass(0);
};
const text = () => document.body.textContent;

function setVisibility(state: 'visible' | 'hidden'): void {
  Object.defineProperty(document, 'visibilityState', { configurable: true, value: state });
  act(() => {
    document.dispatchEvent(new Event('visibilitychange'));
  });
}

async function open(hash = '#/search?mode=express'): Promise<void> {
  history.replaceState(null, '', `/${hash}`);
  render(
    <PlayerProvider client={createFakePlayerClient()}>
      <StatsProvider client={createFakeStatsClient()}>
        <App />
      </StatsProvider>
    </PlayerProvider>,
  );
  await pass(0);
}

/** The match of `opponent`, joined by this page. */
function match(gameId: string, opponent: string | null): void {
  search().receive({ type: 'matched', gameId, bot: false });
  game().receive({ type: 'joined', seat: 0, gameId, opponentName: opponent });
}

const deal = (): ServerMessage => ({
  type: 'state',
  view: viewFor(newGame('express', 'seed', 0), 0),
  seats: [
    { name: 'Alex R.', connected: true },
    { name: 'Mia', connected: true },
  ],
  deadline: null,
  seedHash: null,
});

beforeEach(() => {
  sockets = [];
  localStorage.clear();
  sessionStorage.clear();
  vi.useFakeTimers({ shouldAdvanceTime: true });
  vi.stubGlobal('WebSocket', FakeSocket);
  Object.defineProperty(navigator, 'vibrate', { configurable: true, value: vibrate });
  vibrate.mockClear();
});

afterEach(() => {
  cleanup();
  setVisibility('visible');
  setMotionSwitch(true);
  vi.unstubAllGlobals();
  vi.useRealTimers();
  delete (navigator as { vibrate?: unknown }).vibrate;
  history.replaceState(null, '', '/');
});

describe('the route of the search', () => {
  it('holds the mode and the race', () => {
    const route = { screen: 'search' as const, mode: 'flip' as const, race: true };
    expect(formatRoute(route)).toBe('#/search?mode=flip&race=1');
    expect(parseRoute(formatRoute(route))).toEqual(route);
    expect(parseRoute('#/search?mode=chess')).toEqual({ screen: 'home' });
  });
});

describe('the choice on Home', () => {
  it('asks Live or Anytime, marks the last choice and opens the search', async () => {
    await open('#/');
    await click('Find an opponent');
    const live = () => screen.getByRole('button', { name: /^Live/ });
    expect(live().getAttribute('aria-pressed')).toBe('true');
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: /^Anytime/ }));
    await click('Cancel');
    await click('Find an opponent');
    expect(
      within(screen.getByRole('dialog'))
        .getByRole('button', { name: /^Anytime/ })
        .getAttribute('aria-pressed'),
    ).toBe('true');
    expect(searches()).toHaveLength(0);
    await click(/^Live/);
    await click('Search');
    expect(location.hash).toBe('#/search?mode=express');
    expect(searches()).toHaveLength(1);
  });
});

describe('the search for a live game', () => {
  it('shows the mode, the race, the ring and the time waited', async () => {
    rememberBotLevel('hard');
    await open('#/search?mode=flip&race=1');
    expect(search().url).toMatch(/\/api\/search\/live\?mode=flip&race=1&level=hard$/);
    expect(text()).toContain('Milestones · Flip · Race · Live');
    expect(heading()).toBe('Looking for an opponent');
    expect(text()).toContain('If nobody is there within a minute, you play Milo, the bot');
    expect(screen.queryByRole('navigation')).toBeNull();
    search().receive({ type: 'searching', waitedMs: 0 });
    await pass(23_300);
    expect(screen.getByRole('timer').textContent).toBe('0:23');
  });

  it('says that the connection dropped when the server does not answer', async () => {
    await open();
    const first = search();
    await pass(JOIN_MS);
    expect(first.closedWith).toBe(4001);
    expect(text()).toContain('The connection dropped. We connect again.');
    expect(button('Cancel')).not.toBeNull();
    await pass(500);
    search().receive({ type: 'searching', waitedMs: 0 });
    expect(text()).not.toContain('The connection dropped');
    const answered = search();
    await pass(JOIN_MS);
    expect(answered.closedWith).toBeUndefined();
  });

  it('shows the match for a moment, with a vibration, then opens the table', async () => {
    await open();
    search().receive({ type: 'searching', waitedMs: 0 });
    match('g1', 'Mia');
    expect(heading()).toBe('You play Mia');
    expect(vibrate).toHaveBeenCalledOnce();
    // The search holds its place until the cards are dealt.
    expect(search().closedWith).toBeUndefined();
    expect(button('Cancel')).not.toBeNull();
    game().receive(deal());
    expect(search().closedWith).toBe(1000);
    expect(button('Cancel')).toBeNull();
    expect(location.hash).toBe('#/search?mode=express');
    await pass(MATCH_MOMENT_MS);
    expect(location.hash).toBe('#/game/g1');
    expect(text()).not.toContain('the search stopped');
  });

  it('keeps "You play Mia" until the table is there, without a link', async () => {
    await open();
    match('g1', 'Mia');
    game().receive(deal());
    await pass(MATCH_MOMENT_MS);
    await act(() => vi.waitFor(() => expect(games()).toHaveLength(2)));
    // Before and after the server answers the game page.
    expect(heading()).toBe('You play Mia');
    expect(text()).not.toMatch(/friend|Waiting|#\/game|Copy/);
    game().receive({ type: 'joined', seat: 0, gameId: 'g1', opponentName: 'Mia' });
    await pass(200);
    expect(text()).not.toContain('Waiting');
    await pass(1000);
    expect(heading()).toBe('You play Mia');
    expect(text()).toContain('Waiting for Mia…');
    expect(text()).not.toMatch(/friend|#\/game|Copy/);
    game().receive(deal());
    expect(screen.queryByText('Waiting for Mia…')).toBeNull();
    expect(screen.queryByRole('heading', { name: 'You play Mia' })).toBeNull();
  });

  it('says the match in the title of a page in the background, and waits for it', async () => {
    await open();
    setVisibility('hidden');
    match('g1', 'Mia');
    game().receive(deal());
    expect(document.title).toBe('You play Mia · Milestones');
    await pass(10_000);
    expect(location.hash).toBe('#/search?mode=express');
    setVisibility('visible');
    expect(document.title).toBe('Milestones');
    await pass(MATCH_MOMENT_MS);
    expect(location.hash).toBe('#/game/g1');
  });

  it('does not vibrate with reduced motion or with the switch off', async () => {
    const media = window.matchMedia;
    window.matchMedia = ((query: string) => ({
      matches: query.includes('reduce'),
      addEventListener: () => {},
      removeEventListener: () => {},
    })) as unknown as typeof window.matchMedia;
    await open();
    match('g1', 'Mia');
    window.matchMedia = media;
    expect(heading()).toBe('You play Mia');
    expect(vibrate).not.toHaveBeenCalled();
    setMotionSwitch(false);
    expect(motionSwitch()).toBe(false);
    search().receive({ type: 'searching', waitedMs: 15_000 });
    match('g2', 'Ben');
    expect(vibrate).not.toHaveBeenCalled();
  });

  it('searches on when the other one does not join', async () => {
    await open();
    match('g1', 'Mia');
    const first = game();
    search().receive({ type: 'searching', waitedMs: 20_000 });
    expect(heading()).toBe('Looking for an opponent');
    expect(text()).toContain('Your opponent did not come. We search on');
    expect(screen.getByRole('timer').textContent).toBe('0:20');
    expect(first.readyState).toBe(3);
    expect(searches()).toHaveLength(1);
    match('g2', 'Ben');
    expect(heading()).toBe('You play Ben');
  });

  it('starts the game against Milo after 3 seconds, marked as a bot', async () => {
    await open();
    search().receive({ type: 'matched', gameId: 'b1', bot: true, level: 'normal' });
    expect(heading()).toBe('Nobody is searching right now. You play Milo, the bot.');
    expect(screen.getByRole('img', { name: 'Bot' })).toBeDefined();
    expect(button('Search again')).not.toBeNull();
    expect(button('Cancel')).not.toBeNull();
    expect(games()).toHaveLength(0);
    await pass(BOT_START_MS);
    expect(games()).toHaveLength(1);
    expect(button('Search again')).toBeNull();
    // Also when the page is closed before the table opens.
    expect(isBotGame('b1')).toBe(true);
    game().receive(deal());
    await pass(0);
    expect(location.hash).toBe('#/game/b1');
    expect(isBotGame('b1')).toBe(true);
  });

  it('searches again instead of the bot, also before the server heard it', async () => {
    await open();
    search().receive({ type: 'matched', gameId: 'b1', bot: true, level: 'normal' });
    const first = search();
    await click('Search again');
    expect(first.closedWith).toBe(1000);
    expect(heading()).toBe('Looking for an opponent');
    const second = search();
    second.receive({ type: 'matched', gameId: 'b1', bot: true, level: 'normal' });
    expect(second.closedWith).toBe(1000);
    await pass(500);
    expect(searches()).toHaveLength(3);
    // The bot game that was left still counts as open for a moment.
    search().receive({ type: 'refused', code: 'too-many-games' });
    expect(heading()).toBe('Looking for an opponent');
    await pass(3000);
    expect(searches()).toHaveLength(4);
    await pass(BOT_START_MS);
    expect(games()).toHaveLength(0);
  });

  it.each(['searching', 'bot', 'joined'] as const)('cancels while %s', async (moment) => {
    await open();
    if (moment === 'bot') search().receive({ type: 'matched', gameId: 'b1', bot: true });
    if (moment === 'joined') match('g1', 'Mia');
    await click('Cancel');
    expect(location.hash).toBe('#/');
    expect(search().closedWith).toBe(1000);
    for (const socket of games()) expect(socket.readyState).toBe(3);
    await pass(BOT_START_MS);
    expect(games()).toHaveLength(moment === 'joined' ? 1 : 0);
    expect(text()).not.toContain('the search stopped');
  });

  it('stops when the player leaves the page, and says so', async () => {
    await open();
    act(() => {
      location.hash = '#/games';
    });
    await pass(50);
    expect(search().closedWith).toBe(1000);
    expect(text()).toContain('You left the page, so the search stopped.');
    await pass(LEFT_NOTICE_MS);
    expect(text()).not.toContain('the search stopped');
  });

  it('says that the connection dropped, and connects again', async () => {
    vi.useRealTimers();
    vi.useFakeTimers();
    await open();
    search().receive({ type: 'searching', waitedMs: 0 });
    search().drop();
    expect(text()).toContain('The connection dropped. We connect again.');
    await pass(500);
    expect(searches()).toHaveLength(2);
    // The message arrives between two ticks of the ring.
    vi.setSystemTime(Date.now() + 100);
    const changes = new MutationObserver(() => {});
    changes.observe(screen.getByRole('timer'), {
      subtree: true,
      characterData: true,
      characterDataOldValue: true,
    });
    search().receive({ type: 'searching', waitedMs: 7000 });
    expect(text()).not.toContain('The connection dropped');
    expect(screen.getByRole('timer').textContent).toBe('0:07');
    // Also not for one render on the way.
    expect(changes.takeRecords().map(({ oldValue }) => oldValue)).not.toContain('06');
  });

  it('connects again when the browser goes offline, and keeps the search', async () => {
    await open();
    act(() => {
      window.dispatchEvent(new Event('offline'));
    });
    expect(search().closedWith).toBe(4001);
    expect(text()).toContain('The connection dropped');
    await pass(500);
    expect(searches()).toHaveLength(2);
  });

  it.each([false, true])('says that the connection dropped after a match, bot %s', async (bot) => {
    await open();
    if (bot) search().receive({ type: 'matched', gameId: 'g1', bot, level: 'normal' });
    else match('g1', 'Mia');
    search().drop();
    expect(text()).toContain('The connection dropped. We connect again.');
    expect(button('Cancel')).not.toBeNull();
    await pass(500);
    search().receive({ type: 'matched', gameId: 'g1', bot, ...(bot && { level: 'normal' }) });
    expect(text()).not.toContain('The connection dropped');
  });

  it('tells the server of a Cancel while the connection is gone', async () => {
    await open('#/search?mode=flip&race=1');
    search().receive({ type: 'searching', waitedMs: 0 });
    search().drop();
    await click('Cancel');
    expect(searches()).toHaveLength(2);
    expect(search().url).toBe(searches()[0]!.url);
    search().drop();
    await pass(500);
    expect(searches()).toHaveLength(3);
    search().receive({ type: 'searching', waitedMs: 1000 });
    expect(search().closedWith).toBe(1000);
    await pass(10_000);
    expect(searches()).toHaveLength(3);
  });

  it('drops that goodbye for a new search', async () => {
    await open();
    search().drop();
    await click('Cancel');
    const goodbye = search();
    act(() => {
      location.hash = '#/search?mode=express';
    });
    await pass(50);
    expect(goodbye.closedWith).toBe(1000);
    search().receive({ type: 'searching', waitedMs: 0 });
    await pass(10_000);
    expect(searches()).toHaveLength(3);
  });

  it('says why a player with 5 open games cannot search', async () => {
    await open();
    search().receive({ type: 'refused', code: 'too-many-games' });
    search().drop(4000);
    expect(screen.getByRole('alert').textContent).toBe(TOO_MANY_GAMES);
    expect(button('Search again')).toBeNull();
    await pass(10_000);
    expect(searches()).toHaveLength(1);
    const entries = history.length;
    await click('Home');
    expect(location.hash).toBe('#/');
    // Back does not return to the search, which would start a new one.
    expect(history.length).toBe(entries);
  });

  it('offers to search again after a search that ended', async () => {
    await open();
    search().receive({ type: 'refused', code: 'not-joined' });
    expect(screen.getByRole('alert').textContent).toBe('You did not join in time.');
    await click('Search again');
    expect(searches()).toHaveLength(2);
    expect(heading()).toBe('Looking for an opponent');
  });
});

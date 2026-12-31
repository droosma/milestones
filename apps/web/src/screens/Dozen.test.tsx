import { cleanup, fireEvent, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { sendInvite } from '../data/invite';
import { type StatsClient } from '../data/stats';
import { DozenRulesScreen } from './dozen/DozenRules';
import { HomeScreen } from './HomeScreen';
import { InvitedScreen } from './InvitedScreen';
import { client, press, show } from './test-home';

const RACE = 'One hand, not up to 100 points: the lowest total wins.';

let posted: unknown[];

async function pickDozen(stats = client()): Promise<void> {
  await show(<HomeScreen />, stats);
  await press(/^Blind Dozen/);
}

beforeEach(() => {
  vi.useFakeTimers();
  localStorage.clear();
  sessionStorage.clear();
  posted = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (_url: string, init?: RequestInit) => {
      posted.push(JSON.parse(String(init?.body)));
      return Response.json({ gameId: 'g1' }, { status: 201 });
    }),
  );
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  history.replaceState(null, '', '/');
});

describe('Blind Dozen on Home', () => {
  it('has a card after Pile-up with its line, length, race, bots and rules', async () => {
    await show(<HomeScreen />);
    const names = screen
      .getAllByRole('button', { expanded: false })
      .map((card) => card.textContent);
    expect(names.at(-2)).toBe(
      'Blind Dozen, like Skyjo Twelve cards face down. The lowest total wins. ~11 min',
    );
    expect(names.at(-3)).toMatch(/^Pile-up/);

    await press(/^Blind Dozen/);

    expect(screen.getByRole('switch', { name: 'Race' }).textContent).toBe(`Race${RACE}`);
    expect(screen.queryByRole('switch', { name: 'Pass on draw cards' })).toBeNull();
    const bots = within(screen.getByRole('combobox', { name: 'Bots:' }));
    expect(bots.getAllByRole('option').map((option) => option.textContent)).toEqual([
      '1',
      '2',
      '3',
      '4',
      '5',
    ]);
    const rules = screen.getByRole('link', { name: 'How to play Blind Dozen' });
    expect(rules.getAttribute('href')).toBe('#/cards?mode=dozen');
  });

  it.each([
    { layout: 'phone', width: 390, inCard: true },
    { layout: 'wide', width: 1366, inCard: false },
  ])('puts Bots: in the open game on a $layout window: $inCard', async ({ width, inCard }) => {
    vi.stubGlobal('innerWidth', width);
    await pickDozen();

    const games = screen.getByRole('region', { name: 'Choose a game' });
    expect(within(games).queryByRole('combobox', { name: 'Bots:' }) !== null).toBe(inCard);
    expect(screen.getAllByRole('combobox', { name: 'Bots:' })).toHaveLength(1);
  });

  it.each([
    { layout: 'phone', width: 390, pinned: true },
    { layout: 'wide', width: 1366, pinned: false },
  ])(
    'shows a failed start with the pinned buttons on a $layout window: $pinned',
    async ({ width, pinned }) => {
      vi.stubGlobal('innerWidth', width);
      localStorage.setItem('milestones.botLevel', 'normal');
      vi.stubGlobal(
        'fetch',
        vi.fn(async () => new Response(null, { status: 500 })),
      );
      await pickDozen();

      await press('Play the bot');

      const start = screen.getByRole('button', { name: 'Play the bot' }).parentElement!;
      const block = start.parentElement!;
      expect(block.contains(screen.getByRole('alert'))).toBe(pinned);
      expect(block.parentElement!.parentElement!.hasAttribute('data-pins-tabs')).toBe(pinned);
    },
  );

  it('is asked for against one bot and against five', async () => {
    localStorage.setItem('milestones.botLevel', 'normal');
    await pickDozen();
    await press('Play the bot');
    cleanup();
    await pickDozen();
    fireEvent.change(screen.getByRole('combobox', { name: 'Bots:' }), { target: { value: '5' } });
    await press('Play the bot');

    expect(posted).toEqual([
      { mode: 'dozen', opponent: 'bot', level: 'normal' },
      { mode: 'dozen', seats: 6, bots: Array(5).fill('normal') },
    ]);
  });

  it('is asked for by a link, for two and for a group', async () => {
    await pickDozen();
    await press('Play with friends');
    await press('Share a link');
    cleanup();
    await pickDozen();
    await press('Play with friends');
    fireEvent.change(screen.getByRole('combobox', { name: 'Players by link' }), {
      target: { value: '6' },
    });
    await press('Share a link');

    expect(posted).toEqual([{ mode: 'dozen' }, { mode: 'dozen', seats: 6 }]);
  });

  it('is asked for with several friends, and with one', async () => {
    await pickDozen();
    await press('Play with friends');
    for (const name of ['Ben', 'Mia']) {
      fireEvent.click(screen.getByRole('checkbox', { name }));
    }
    await press('Invite 2 friends');
    await sendInvite('dozen', 'f0', 'live');

    expect(posted).toEqual([
      { mode: 'dozen', seats: 6, friendshipIds: ['f0', 'f1'] },
      { mode: 'dozen', friendshipId: 'f0' },
    ]);
  });

  it('searches for a stranger, live and Anytime', async () => {
    const search = vi.fn<StatsClient['search']>(async () => ({
      ok: true,
      reply: { state: 'waiting', endsAt: Date.now() + 1000 },
    }));
    await pickDozen(client({ search }));
    await press('Find an opponent');
    await press('Search');
    expect(location.hash).toBe('#/search?mode=dozen');
    cleanup();

    await pickDozen(client({ search }));
    await press('Find an opponent');
    await press(/^Anytime/);
    await press('Search');

    expect(search).toHaveBeenCalledWith('dozen', false);
  });
});

describe('a race link of Blind Dozen', () => {
  it('says what its race is', async () => {
    await show(<InvitedScreen gameId="g1" words={{ mode: 'dozen', race: true }} />);

    expect(screen.getByText('Blind Dozen · Race')).toBeDefined();
    expect(screen.getByText(RACE)).toBeDefined();
  });
});

describe('the rules of Blind Dozen', () => {
  it('cover every step in at most 200 words', async () => {
    await show(<DozenRulesScreen />);
    for (const name of [
      'The piles',
      'Swapping',
      'Turning up',
      'Columns',
      'Closing',
      'Doubling',
      'The cards',
    ]) {
      expect(screen.getByRole('heading', { name })).toBeDefined();
    }
    const rules = screen.getByRole('list').parentElement!;
    const words = [...rules.querySelectorAll('h2, h3, p')]
      .map((part) => part.textContent)
      .join(' ')
      .split(/\s+/);
    expect(words.length).toBeLessThanOrEqual(200);
  });

  it('list the deck with how many there are of each', async () => {
    await show(<DozenRulesScreen />);

    const cards = within(screen.getByRole('list'))
      .getAllByRole('listitem')
      .map((card) => card.textContent);
    expect(cards).toHaveLength(15);
    expect(cards[0]).toContain('-2: 4 cards');
    expect(cards[1]).toContain('-1: 10 cards');
    expect(cards[14]).toContain('12: 10 cards');
  });
});

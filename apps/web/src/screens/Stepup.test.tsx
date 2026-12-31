import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { sendInvite } from '../data/invite';
import { type StatsClient } from '../data/stats';
import { parseRoute } from '../router';
import { CardsScreen } from './CardsScreen';
import { FriendsScreen } from './FriendsScreen';
import { HomeScreen } from './HomeScreen';
import { StepupRulesScreen } from './stepup/StepupRules';
import { client, press, show } from './test-home';

let posted: unknown[];

beforeEach(() => {
  vi.useFakeTimers();
  localStorage.clear();
  posted = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (_url: string, init?: RequestInit) => {
      if (init?.body) posted.push(JSON.parse(init.body as string));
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

async function pickStepup(stats?: StatsClient): Promise<void> {
  await show(<HomeScreen />, stats);
  await press(/^Step-up/);
}

const race = () => screen.getByRole('switch', { name: 'Race' }).textContent;
const RACE_LINE = "A short game: everybody's own pile has only 10 cards.";

describe('Step-up on Home', () => {
  it('has its card after Blind Dozen, with its line and length', async () => {
    await show(<HomeScreen />);

    const cards = screen
      .getAllByRole('button', { name: /^(Milestones|Pile-up|Blind Dozen|Step-up)/ })
      .map((card) => card.textContent);
    expect(cards).toHaveLength(4);
    expect(cards[3]).toBe(
      'Step-up, like Skip-Bo Build piles from 1 to 12. Empty your own pile first. ~13 min',
    );
  });

  it('has its own race line and links to its rules', async () => {
    await pickStepup();

    expect(race()).toBe(`Race${RACE_LINE}`);
    expect(screen.getByRole('link', { name: 'How to play Step-up' }).getAttribute('href')).toBe(
      '#/cards?mode=stepup',
    );
  });
});

describe('a game of Step-up', () => {
  it('is asked for against one bot and against five', async () => {
    localStorage.setItem('milestones.botLevel', 'normal');
    await pickStepup();
    await press('Play the bot');
    cleanup();

    await pickStepup();
    const bots = screen.getByRole('combobox', { name: 'Bots:' });
    expect(within(bots).getAllByRole('option')).toHaveLength(5);
    fireEvent.change(bots, { target: { value: '5' } });
    await press('Play the bot');

    expect(posted).toEqual([
      { mode: 'stepup', opponent: 'bot', level: 'normal' },
      { mode: 'stepup', seats: 6, bots: Array(5).fill('normal') },
    ]);
  });

  it('is asked for by a link, with one friend and with a group', async () => {
    await pickStepup();
    await press('Play with friends');
    await press('Share a link');
    cleanup();

    await pickStepup();
    await press('Play with friends');
    for (const name of ['Ben', 'Mia']) {
      fireEvent.click(screen.getByRole('checkbox', { name }));
    }
    await press('Invite 2 friends');
    await sendInvite('stepup', 'f0', 'live');

    expect(posted).toEqual([
      { mode: 'stepup' },
      { mode: 'stepup', seats: 6, friendshipIds: ['f0', 'f1'] },
      { mode: 'stepup', friendshipId: 'f0' },
    ]);
  });

  it('is searched for against a stranger, live and Anytime', async () => {
    const search = vi.fn<StatsClient['search']>(async () => ({
      ok: true,
      reply: { state: 'waiting', endsAt: Date.now() + 1000 },
    }));
    await pickStepup(client({ search }));
    await press('Find an opponent');
    await press('Search');
    expect(parseRoute(location.hash)).toMatchObject({ screen: 'search', mode: 'stepup' });
    cleanup();

    await pickStepup(client({ search }));
    await press('Find an opponent');
    await press(/^Anytime/);
    await press('Search');

    expect(search).toHaveBeenCalledWith('stepup', false);
  });

  it('is named with its race line in the invite of Friends', async () => {
    await show(<FriendsScreen />);
    await press('Invite Ben');
    await press(/^Step-up/);

    expect(race()).toContain(RACE_LINE);
  });
});

describe('How to play Step-up', () => {
  it('leads back to Home and explains the game in at most 200 words', async () => {
    await show(<StepupRulesScreen />);

    expect(screen.getByRole('link', { name: 'Back to Home' }).getAttribute('href')).toBe('#/');
    expect(screen.getAllByRole('heading', { level: 3 }).map((each) => each.textContent)).toEqual([
      'Your own pile',
      'Building',
      'Wild',
      'Filling your hand',
      'Discarding',
      'Winning',
    ]);
    const words = [...document.querySelectorAll('p, h2, h3')]
      .flatMap((each) => each.textContent!.split(/\s+/))
      .filter(Boolean);
    expect(words.length).toBeLessThanOrEqual(200);
  });

  it('shows the deck on the cards page, with how many there are', () => {
    render(<CardsScreen />);
    const deck = within(screen.getByRole('region', { name: 'Step-up' }));

    expect(deck.getAllByRole('listitem').map((item) => item.textContent)).toEqual([
      ...Array.from({ length: 12 }, (_, index) =>
        expect.stringContaining(`${index + 1}: 12 cards`),
      ),
      expect.stringContaining('Wild: 16 cards'),
    ]);
  });
});

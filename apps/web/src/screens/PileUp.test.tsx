import { maxPlayersOf, type ModeId, PILE_MAX_PLAYERS } from '@milestones/engine';
import type { MyFriends, MyGames, ServerMessage } from '@milestones/protocol';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { AccountProvider, createFakeAccountClient } from '../data/account';
import { sendInvite } from '../data/invite';
import { createFakePlayerClient, PlayerProvider, usePlayer } from '../data/player';
import { createFakeStatsClient, type StatsClient, StatsProvider } from '../data/stats';
import { FakeSocket } from '../data/test-socket';
import { formatRoute, parseRoute } from '../router';
import { FriendsScreen } from './FriendsScreen';
import { GameScreen } from './GameScreen';
import { HomeScreen } from './HomeScreen';
import { InvitedScreen } from './InvitedScreen';
import { PileRulesScreen } from './pileup/PileRules';

const PLAYER = createFakeAccountClient().me().id;
const NOTE = 'Draw cards cannot be passed on';
const STRANGERS = 'Against strangers draw cards can be passed on';

const NONE: MyGames = {
  open: [],
  finished: [],
  rematches: [],
  friendRequests: [],
  invites: [],
  searches: [],
};

const FRIENDS: MyFriends = {
  friends: ['Ben', 'Mia'].map((name, index) => ({ id: `f${index}`, name })),
  requests: [],
};

const client = (overrides: Partial<StatsClient> = {}): StatsClient => ({
  ...createFakeStatsClient(),
  games: async () => NONE,
  friends: async () => FRIENDS,
  ...overrides,
});

let posted: unknown[];
let socket: FakeSocket;
const factory = (url: string): WebSocket => {
  socket = new FakeSocket(url);
  return socket as unknown as WebSocket;
};

function SignedIn({ children }: { children: React.ReactNode }) {
  return usePlayer().state.status === 'signed-in' ? children : null;
}

const pass = () => act(() => vi.advanceTimersByTimeAsync(0));

async function show(element: React.ReactNode, stats = client()): Promise<void> {
  render(
    <PlayerProvider client={createFakePlayerClient()}>
      <StatsProvider client={stats}>
        <AccountProvider client={createFakeAccountClient()}>
          <SignedIn>{element}</SignedIn>
        </AccountProvider>
      </StatsProvider>
    </PlayerProvider>,
  );
  await pass();
}

const press = async (name: string | RegExp) => {
  fireEvent.click(screen.getByRole('button', { name }));
  await pass();
};
const toggle = async (name: string) => {
  fireEvent.click(screen.getByRole('switch', { name }));
  await pass();
};
const receive = async (message: ServerMessage) => {
  await act(async () => {
    socket.receive(message);
  });
};
const passSwitch = () => screen.queryByRole('switch', { name: 'Pass on draw cards' });

async function pickPileUp(passOn: boolean, stats = client()): Promise<void> {
  await show(<HomeScreen />, stats);
  await press(/^Pile-up/);
  if (!passOn) await toggle('Pass on draw cards');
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

describe('Pile-up on Home', () => {
  it('has its own race line and offers passing on only while it is selected', async () => {
    await show(<HomeScreen />);
    const race = () => screen.getByRole('switch', { name: 'Race' }).textContent;
    expect(passSwitch()).toBeNull();
    expect(race()).toContain('First through all milestones wins.');

    await press(/^Pile-up/);
    expect(passSwitch()!.getAttribute('aria-checked')).toBe('true');
    expect(passSwitch()!.textContent).toContain(
      'Answer a +2 or +4 with your own: the next player takes them all',
    );
    expect(race()).toBe('RaceOne hand: whoever is out of cards first wins. No points.');

    await press(/^Milestones/);
    expect(passSwitch()).toBeNull();
  });

  it('remembers that passing on is off', async () => {
    await pickPileUp(false);
    cleanup();

    await pickPileUp(true);
    expect(passSwitch()!.getAttribute('aria-checked')).toBe('false');
  });

  it('takes up to 5 bots', async () => {
    await pickPileUp(true);

    const bots = within(screen.getByRole('combobox', { name: 'Bots:' }));
    expect(bots.getAllByRole('option')).toHaveLength(PILE_MAX_PLAYERS - 1);
  });
});

describe('Pile-up in the invite of Friends', () => {
  async function choose(): Promise<void> {
    await show(<FriendsScreen />, client({ sendInvite }));
    await press('Invite Ben');
  }

  it('says what a race is in the chosen game', async () => {
    await choose();
    const race = () => screen.getByRole('switch', { name: 'Race' }).textContent;
    expect(race()).toContain('First through all milestones wins.');
    expect(passSwitch()).toBeNull();

    await press(/^Pile-up/);

    expect(race()).toContain('out of cards first wins');
  });

  it('starts with the game and version that were chosen last', async () => {
    await show(<HomeScreen />);
    fireEvent.click(screen.getByRole('radio', { name: /^Flip/ }));
    cleanup();

    await choose();

    expect(screen.getByRole('dialog', { name: 'Invite Ben to Milestones · Flip' })).toBeDefined();
    expect(screen.getByRole<HTMLInputElement>('radio', { name: /^Flip/ }).checked).toBe(true);
  });

  it('has the switch to pass on draw cards, and the invite follows it', async () => {
    await choose();
    await press(/^Pile-up/);
    await toggle('Pass on draw cards');
    await press('Send invite');

    expect(posted).toEqual([{ mode: 'pileup', friendshipId: 'f0', passOn: false }]);
  });
});

describe('the way to the rules', () => {
  const rules = () => screen.queryByRole('link', { name: 'How to play Pile-up' });

  it('is on Home while Pile-up is selected', async () => {
    await show(<HomeScreen />);
    expect(rules()).toBeNull();
    await press(/^Pile-up/);

    expect(rules()?.getAttribute('href')).toBe('#/cards?mode=pileup');
  });

  it.each(['Express', 'Flip', 'Standard'])(
    'of Milestones is on Home for the chosen version %s',
    async (version) => {
      await show(<HomeScreen />);
      fireEvent.click(screen.getByRole('radio', { name: new RegExp(`^${version}`) }));
      await pass();

      expect(
        screen.getByRole('link', { name: 'How to play Milestones' }).getAttribute('href'),
      ).toBe(`#/cards?game=milestones&mode=${version.toLowerCase()}`);
    },
  );

  it('leads back to Home, with no heading level left out', async () => {
    await show(<PileRulesScreen />);

    expect(screen.getByRole('link', { name: 'Back to Home' }).getAttribute('href')).toBe('#/');
    expect(screen.getByRole('heading', { level: 2, name: 'How to play' })).toBeDefined();
    expect(screen.getByRole('heading', { level: 3, name: 'The last card' })).toBeDefined();
  });
});

describe.each([
  [true, {}],
  [false, { passOn: false }],
])('a game of Pile-up with passing on: %s', (passOn, sent) => {
  it('is asked for against one bot and against five', async () => {
    localStorage.setItem('milestones.botLevel', 'normal');
    await pickPileUp(passOn);

    await press('Play the bot');
    cleanup();
    await pickPileUp(true);
    fireEvent.change(screen.getByRole('combobox', { name: 'Bots:' }), { target: { value: '5' } });
    await press('Play the bot');

    expect(posted).toEqual([
      { mode: 'pileup', opponent: 'bot', level: 'normal', ...sent },
      { mode: 'pileup', seats: 6, bots: Array(5).fill('normal'), ...sent },
    ]);
  });

  it('is asked for by a link, for two and for a group', async () => {
    await pickPileUp(passOn);
    await press('Play with friends');
    await press('Share a link');
    cleanup();

    await pickPileUp(true);
    await press('Play with friends');
    fireEvent.change(screen.getByRole('combobox', { name: 'Players by link' }), {
      target: { value: '6' },
    });
    await press('Share a link');

    expect(posted).toEqual([
      { mode: 'pileup', ...sent },
      { mode: 'pileup', seats: 6, ...sent },
    ]);
  });

  it('is asked for with several friends, and with one', async () => {
    await pickPileUp(passOn);
    await press('Play with friends');
    for (const name of ['Ben', 'Mia']) {
      fireEvent.click(screen.getByRole('checkbox', { name }));
    }
    await press('Invite 2 friends');
    await sendInvite('pileup', 'f0', 'live');

    expect(posted).toEqual([
      { mode: 'pileup', seats: 6, friendshipIds: ['f0', 'f1'], ...sent },
      { mode: 'pileup', friendshipId: 'f0', ...sent },
    ]);
  });
});

describe.each<[ModeId, RegExp]>([
  ['express', /^Express/],
  ['flip', /^Flip/],
  ['standard', /^Standard/],
])('the version %s on Home', (mode, name) => {
  it('is what is asked for against a bot, by link, for a group and friends, and a search', async () => {
    localStorage.setItem('milestones.botLevel', 'normal');
    await show(<HomeScreen />);
    fireEvent.click(screen.getByRole('radio', { name }));
    await press('Play the bot');
    cleanup();

    await show(<HomeScreen />);
    await press('Play with friends');
    await press('Share a link');
    cleanup();

    await show(<HomeScreen />);
    await press('Play with friends');
    fireEvent.click(screen.getByRole('checkbox', { name: 'Ben' }));
    fireEvent.click(screen.getByRole('checkbox', { name: 'Mia' }));
    await press('Invite 2 friends');
    cleanup();

    await show(<HomeScreen />);
    await press('Find an opponent');

    expect(posted).toMatchObject([
      { mode, opponent: 'bot' },
      { mode },
      { mode, seats: maxPlayersOf(mode) },
    ]);
    expect(screen.getByRole('dialog').textContent).toContain(
      `Milestones · ${mode[0]!.toUpperCase()}${mode.slice(1)}`,
    );
  });
});

describe('the other modes', () => {
  it('say nothing about passing on', async () => {
    await pickPileUp(false);
    await press(/^Milestones/);
    await press('Play with friends');
    await press('Share a link');
    await sendInvite('flip', 'f0', 'live');

    expect(posted).toEqual([{ mode: 'express' }, { mode: 'flip', friendshipId: 'f0' }]);
  });
});

describe('Find an opponent', () => {
  it('says only with passing on off that strangers pass on', async () => {
    await pickPileUp(true);
    await press('Find an opponent');
    expect(screen.queryByText(STRANGERS)).toBeNull();
    await press('Cancel');

    await toggle('Pass on draw cards');
    await press('Find an opponent');
    expect(screen.getByText(STRANGERS)).toBeDefined();
    await press('Search');
    expect(location.hash).toBe('#/search?mode=pileup');
  });

  it('sends no option with an Anytime search', async () => {
    const search = vi.fn<StatsClient['search']>(async () => ({
      ok: true,
      reply: { state: 'waiting', endsAt: Date.now() + 1000 },
    }));
    await pickPileUp(false, client({ search }));
    await press('Find an opponent');
    await press(/^Anytime/);
    await press('Search');

    expect(search).toHaveBeenCalledWith('pileup', false);
    expect(parseRoute('#/search?mode=pileup')).toEqual({
      screen: 'search',
      mode: 'pileup',
      race: false,
    });
  });
});

describe('before the table', () => {
  const open = async (passOn: boolean): Promise<void> => {
    await show(<GameScreen gameId="g1" playerId={PLAYER} name="Alex" socketFactory={factory} />);
    act(() => {
      socket.open();
    });
    await receive({
      type: 'joined',
      seat: 0,
      gameId: 'g1',
      opponentName: null,
      ...(!passOn && { passOn }),
    });
  };

  it.each([true, false])('the waiting room says when passing on is off: %s', async (passOn) => {
    await open(passOn);
    await receive({
      type: 'room',
      gameId: 'g1',
      mode: 'pileup',
      pace: 'live',
      size: 3,
      you: 0,
      host: 0,
      startsAt: null,
      revision: 1,
      seats: [{ state: 'joined', name: 'Alex', connected: true }],
      ...(!passOn && { passOn }),
    });

    expect(screen.getByRole('heading', { name: 'Waiting room' })).toBeDefined();
    expect(screen.queryByText(NOTE) === null).toBe(passOn);
  });

  it.each([true, false])(
    'the wait for a friend says when passing on is off: %s',
    async (passOn) => {
      sessionStorage.setItem('milestones.link.g1', JSON.stringify({ mode: 'pileup' }));
      await open(passOn);

      expect(screen.getByRole('heading', { name: 'Waiting for your friend' })).toBeDefined();
      expect(screen.queryByText(NOTE) === null).toBe(passOn);
    },
  );

  it('a link says Pile-up and what its race is', async () => {
    const link = formatRoute({
      screen: 'game',
      gameId: 'g1',
      words: { mode: 'pileup', pace: 'live', race: true },
    });
    const route = parseRoute(link);
    expect(route).toMatchObject({ words: { mode: 'pileup', race: true } });

    await show(<InvitedScreen gameId="g1" words={{ mode: 'pileup', race: true }} />);

    expect(screen.getByText('Pile-up · Race')).toBeDefined();
    expect(
      screen.getByText('One hand: whoever is out of cards first wins. No points.'),
    ).toBeDefined();
  });
});

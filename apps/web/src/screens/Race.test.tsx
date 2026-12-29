// Race mode in the web app: the switch, the option in each request, the name of
// a race in each place and a table, a hand end and a result without points.

import { act, cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { type PlayerView, newGame, viewFor } from '@milestones/engine';
import type { MilestoneViewerEvent, MyGames, ServerMessage } from '@milestones/protocol';

import { AccountProvider, createFakeAccountClient } from '../data/account';
import { createFakeGameClient, type HandSummary, type TableView } from '../data/game';
import { rememberInvite } from '../data/invite';
import { createFakePlayerClient, PlayerProvider, usePlayer } from '../data/player';
import { raceSwitch } from '../data/race';
import { createFakeStatsClient, type StatsClient, StatsProvider } from '../data/stats';
import { momentsBetween } from '../motion/moments';
import { FriendsScreen } from './FriendsScreen';
import { GameScreen } from './GameScreen';
import { GamesScreen } from './GamesScreen';
import { HomeScreen } from './HomeScreen';

const NO_GAMES: MyGames = {
  open: [],
  finished: [],
  rematches: [],
  friendRequests: [],
  invites: [],
  searches: [],
};
const BEN = { id: 'f1', name: 'Ben' };

function SignedIn({ children }: { children: ReactElement }) {
  return usePlayer().state.status === 'signed-in' ? children : null;
}

function show(element: ReactElement, client: Partial<StatsClient> = {}): void {
  const stats: StatsClient = {
    ...createFakeStatsClient(),
    games: async () => NO_GAMES,
    friends: async () => ({ friends: [BEN], requests: [] }),
    ...client,
  };
  render(
    <PlayerProvider client={createFakePlayerClient()}>
      <StatsProvider client={stats}>
        <AccountProvider client={createFakeAccountClient()}>
          <SignedIn>{element}</SignedIn>
        </AccountProvider>
      </StatsProvider>
    </PlayerProvider>,
  );
}

const press = async (name: string | RegExp) =>
  userEvent.click(await screen.findByRole('button', { name }));
const inviteBen = async () => {
  // Friends invites one by one, without a check.
  await screen.findAllByText(/Ben/);
  const box = screen.queryByRole<HTMLInputElement>('checkbox', { name: /^Ben/ });
  if (box && !box.checked) await userEvent.click(box);
  await press('Invite Ben');
};
const toggle = () => screen.findByRole('switch', { name: 'Race' });
const checked = async () => (await toggle()).getAttribute('aria-checked');

/** The bodies of the requests that create a game. */
function creates(): unknown[] {
  const bodies: unknown[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (_url: string, init?: RequestInit) => {
      bodies.push(JSON.parse(String(init?.body)));
      return Response.json({ gameId: 'g1' });
    }),
  );
  return bodies;
}

beforeEach(() => {
  socket = undefined;
  localStorage.clear();
  sessionStorage.clear();
});

afterEach(() => {
  cleanup();
  raceSwitch.set(false);
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  history.replaceState(null, '', '/');
});

describe('the race switch', () => {
  it('is off at first, says what a race is and is remembered on this device', async () => {
    show(<HomeScreen />);
    expect(await checked()).toBe('false');
    expect(
      screen.getByText(
        'First through all milestones wins. No points, and a hand ends when you have both laid down.',
      ),
    ).toBeDefined();
    await userEvent.click(await toggle());
    expect(await checked()).toBe('true');
    expect(localStorage.getItem('milestones.race')).toBe('on');
    cleanup();
    show(<HomeScreen />);
    expect(await checked()).toBe('true');
    await userEvent.click(await toggle());
    expect(localStorage.getItem('milestones.race')).toBeNull();
  });

  it('works for this visit with blocked storage', async () => {
    for (const method of ['getItem', 'setItem', 'removeItem'] as const) {
      vi.spyOn(Storage.prototype, method).mockImplementation(() => {
        throw new Error('blocked');
      });
    }
    show(<HomeScreen />);
    await userEvent.click(await toggle());
    expect(await checked()).toBe('true');
    await userEvent.click(await toggle());
    expect(await checked()).toBe('false');
  });

  it('names each mode as a race on Home', async () => {
    show(<HomeScreen />);
    await userEvent.click(await toggle());
    for (const name of [
      'Milestones · Express · Race',
      'Milestones · Flip · Race',
      'Milestones · Standard · Race',
    ]) {
      expect(screen.getByText(name)).toBeDefined();
    }
  });
});

describe('the option in each request', () => {
  it.each([
    [false, {}],
    [true, { race: true }],
  ])('goes to the bot and to a link, race %s', async (race, option) => {
    raceSwitch.set(race);
    localStorage.setItem('milestones.botLevel', 'easy');
    const bodies = creates();
    show(<HomeScreen />);
    await press('Play the bot');
    await waitFor(() => expect(bodies).toHaveLength(1));
    cleanup();
    show(<HomeScreen />);
    await press('Play with friends');
    await press('Share a link');
    await waitFor(() => expect(bodies).toHaveLength(2));
    expect(bodies).toEqual([
      { mode: 'express', opponent: 'bot', level: 'easy', ...option },
      { mode: 'express', ...option },
    ]);
  });

  it('goes with an invite from Home, which names the race', async () => {
    raceSwitch.set(true);
    const sendInvite = vi.fn(async () => ({ ok: true as const, gameId: 'g1' }));
    show(<HomeScreen />, { sendInvite });
    await press('Play with friends');
    expect(screen.getByRole('dialog').textContent).toContain(
      'Play Milestones · Express · Race with friends',
    );
    await inviteBen();
    expect(sendInvite).toHaveBeenCalledWith('express', 'f1', 'live', true);
  });

  it('can be switched on in the invite of Friends', async () => {
    const sendInvite = vi.fn(async () => ({ ok: true as const, gameId: 'g1' }));
    show(<FriendsScreen />, { sendInvite });
    await inviteBen();
    await userEvent.click(await toggle());
    await press('Milestones · Flip · Race');
    expect(sendInvite).toHaveBeenCalledWith('flip', 'f1', 'live', true);
  });
});

describe('the lists', () => {
  it('name a race in invites, rematch requests, open and finished games', async () => {
    const open = { openedAt: 1, yourTurn: false, endsAt: null, race: true as const };
    const request = { opponent: 'Ben', endsAt: Date.now() + 60_000, race: true as const };
    show(<GamesScreen />, {
      games: async () => ({
        open: [
          { ...open, gameId: 'a', mode: 'express', pace: 'live', opponent: 'Ana' },
          { ...open, gameId: 'b', mode: 'flip', pace: 'relaxed', opponent: 'Cas' },
        ],
        finished: [
          {
            gameId: 'c',
            mode: 'standard',
            endedAt: 1,
            won: true,
            endReason: 'completed',
            opponent: 'Dee',
            friend: 'friend',
            race: true,
          },
        ],
        rematches: [{ ...request, gameId: 'd', mode: 'express' }],
        invites: [{ ...request, gameId: 'e', mode: 'flip', pace: 'live' }],
        friendRequests: [],
        searches: [],
      }),
    });
    await screen.findByText('Ben wants a rematch');
    const text = document.body.textContent;
    expect(text).toContain('Milestones · Express · Race');
    expect(text).toContain('Milestones · Flip · Race · Anytime');
    expect(text).toContain('Dee · Milestones · Standard · Race');
    // The invite, the request and the open game.
    expect(screen.getAllByText('Milestones · Express · Race')).toHaveLength(2);
    expect(screen.getByText('Milestones · Flip · Race')).toBeDefined();
  });
});

class FakeSocket extends EventTarget {
  readyState = 1;
  send(): void {}
  close(): void {}
  receive(message: ServerMessage): void {
    this.dispatchEvent(new MessageEvent('message', { data: JSON.stringify(message) }));
  }
}

let socket: FakeSocket | undefined;
const factory = (): WebSocket => {
  socket = new FakeSocket();
  return socket as unknown as WebSocket;
};

const server = (...messages: ServerMessage[]): void => {
  act(() => {
    for (const message of messages) socket!.receive(message);
  });
};

const seat = { name: 'Ana', connected: true };
const stateOf = (view: PlayerView): ServerMessage => ({
  type: 'state',
  view,
  seats: [seat, { ...seat, name: 'Ben Berg' }],
  deadline: null,
  seedHash: null,
});

const viewOf = (race: boolean): PlayerView => viewFor(newGame('express', 'seed', 0, { race }), 0);

/** Hand 1 as seat 0 sees it, with these completed milestones. */
function table(view: PlayerView): PlayerView {
  return {
    ...view,
    players: [
      { ...view.players[0]!, milestone: 3 },
      { ...view.players[1]!, milestone: 4 },
    ],
  };
}

/** The game screen, with its effects run: a message of the server that came
 *  before the screen listens would show only later. */
async function game(): Promise<void> {
  await act(async () => {
    show(<GameScreen gameId="g1" playerId="p1" name="Ana" socketFactory={factory} />);
  });
}

async function seated(view: PlayerView, race = true): Promise<void> {
  await game();
  server(
    {
      type: 'joined',
      seat: 0,
      gameId: 'g1',
      opponentName: 'Ben Berg',
      ...(race && { race: true }),
    },
    stateOf(view),
  );
}

describe('the waiting page', () => {
  it('names the race of an invite before the deal', async () => {
    rememberInvite(createFakeAccountClient().me().id, {
      gameId: 'g1',
      friendshipId: 'f1',
      name: 'Ben',
      mode: 'flip',
      endsAt: Date.now() + 60_000,
      race: true,
    });
    await game();
    expect(await screen.findByText('Milestones · Flip · Race')).toBeDefined();
  });

  it('says that the game of a link is a race', async () => {
    await game();
    server({ type: 'joined', seat: 0, gameId: 'g1', opponentName: null, race: true });
    expect(screen.getByText('Race')).toBeDefined();
  });

  it.each([
    [true, 'Join my Milestones race: ', '?pace=live&race=1'],
    [false, '', ''],
  ])('copies a link that tells the friend of a race, race %s', async (race, lead, words) => {
    const user = userEvent.setup();
    const writeText = vi.spyOn(navigator.clipboard, 'writeText');
    await game();
    server({
      type: 'joined',
      seat: 0,
      gameId: 'g1',
      opponentName: null,
      ...(race && { race: true }),
    });
    await user.click(screen.getByRole('button', { name: 'Copy' }));
    expect(writeText).toHaveBeenCalledWith(`${lead}${location.origin}/#/game/g1${words}`);
  });
});

describe('the table of a race', () => {
  it('names the race and shows the milestones done, no points', async () => {
    await seated(table(viewOf(true)));
    expect(screen.getByRole('heading', { name: 'Express · Race · Hand 1' })).toBeDefined();
    expect(screen.getByText('You 3 · Ben 4')).toBeDefined();
    expect(document.body.textContent).not.toMatch(/pts|points/);
  });

  it('keeps the points of a normal game', async () => {
    await seated(table(viewOf(false)), false);
    expect(screen.getByRole('heading', { name: 'Express · Hand 1' })).toBeDefined();
    expect(screen.getByText('You 0 pts · Ben 0 pts')).toBeDefined();
  });

  it('says after your lay down that you are done', async () => {
    const view = viewOf(true);
    await seated({
      ...view,
      current: 1,
      players: [{ ...view.players[0]!, laidDown: true }, view.players[1]!],
    });
    expect(
      screen.getByText(
        'You are done. The hand ends when Ben lays down too, or when one of you has no cards left.',
      ),
    ).toBeDefined();
  });

  it('says how to end your own turn after your lay down', async () => {
    const view = viewOf(true);
    await seated({
      ...view,
      current: 0,
      step: 'play',
      players: [{ ...view.players[0]!, laidDown: true }, view.players[1]!],
    });
    expect(screen.getByText(/Discard/, { selector: 'p span' })).toBeDefined();
    expect(screen.queryByText(/You are done/)).toBeNull();
  });

  it('says in a race over several days that you can leave', async () => {
    const view = viewOf(true);
    await game();
    server(
      {
        type: 'joined',
        seat: 0,
        gameId: 'g1',
        opponentName: 'Ben Berg',
        relaxed: true,
        race: true,
      },
      stateOf({
        ...view,
        current: 1,
        players: [{ ...view.players[0]!, laidDown: true }, view.players[1]!],
      }),
    );
    expect(
      screen.getByText(
        'You are done. The hand ends when Ben lays down too, or when one of you has no cards left. You can leave, your game waits here.',
      ),
    ).toBeDefined();
  });
});

describe('the end of a hand of a race', () => {
  it.each<[string, MilestoneViewerEvent & { type: 'handEnded' }]>([
    [
      'Both laid down',
      {
        type: 'handEnded',
        handNumber: 1,
        wentOut: null,
        reason: 'both-laid-down',
        penalties: [0, 0],
        advanced: [true, true],
      },
    ],
    [
      'Ben went out',
      {
        type: 'handEnded',
        handNumber: 1,
        wentOut: 1,
        reason: 'went-out',
        penalties: [0, 0],
        advanced: [false, true],
      },
    ],
    [
      'The draw pile ran out',
      {
        type: 'handEnded',
        handNumber: 1,
        wentOut: null,
        reason: 'no-cards',
        penalties: [0, 0],
        advanced: [false, false],
      },
    ],
  ])('is titled "%s" and shows the next milestones, no points', async (title, ended) => {
    const view = viewOf(true);
    await seated(view);
    const next = {
      ...view,
      handNumber: 2,
      players: [
        { ...view.players[0]!, milestone: ended.advanced[0] ? 1 : 0 },
        { ...view.players[1]!, milestone: ended.advanced[1] ? 1 : 0 },
      ],
    } satisfies PlayerView;
    server(
      { type: 'events', events: [ended, { type: 'handStarted', handNumber: 2, starter: 1 }] },
      stateOf(next),
    );
    const sheet = screen.getByRole('dialog', { name: title });
    const [you, opponent] = within(sheet).getAllByRole('listitem');
    expect(you!.textContent).toBe(
      ended.advanced[0] ? 'YouMilestone 2 next' : 'YouMilestone 1 again',
    );
    expect(opponent!.textContent).toBe(
      ended.advanced[1] ? 'BenMilestone 2 next' : 'BenMilestone 1 again',
    );
    expect(sheet.textContent).not.toMatch(/points|total|tie|Sudden/i);
  });
});

describe('the result of a race', () => {
  it('says who won the race, with milestones and no points', async () => {
    const view = table(viewOf(true));
    await seated(view);
    server(stateOf({ ...view, status: 'finished', winner: 0 }), {
      type: 'gameOver',
      winner: 0,
      endReason: 'completed',
      seed: 'seed',
      rematchVotes: [false, false],
      rematchGameId: null,
      summary: {
        hands: 1,
        milestones: 3,
        penalty: 0,
        hits: 0,
        blocksPlayed: 0,
        blocksReceived: 0,
        timeouts: 0,
        drops: 0,
        reconnects: 0,
        turnMs: [],
      },
      startedAt: 0,
      endedAt: 0,
      handPenalties: [[0, 0]],
      race: true,
    });
    expect(screen.getByRole('heading', { name: 'You win the race!' })).toBeDefined();
    expect(document.body.textContent).toContain('Milestones · Express · Race · 1 hand');
    expect(screen.getByText('3 of 10 milestones')).toBeDefined();
    expect(screen.getByText('4 of 10 milestones')).toBeDefined();
    expect(document.body.textContent).not.toMatch(/penalty|points|pts|tie\b/i);
  });
});

describe('the celebration in a race', () => {
  const base = createFakeGameClient('standard-hand3').view();
  const was: TableView = {
    ...base,
    race: true,
    you: { ...base.you, laidDown: false },
    opponents: [{ ...base.opponents[0]!, laidDown: true }],
  };
  const score = { points: 0, total: 0, milestone: 4, advanced: true };
  const summary: HandSummary = {
    handNumber: base.handNumber,
    wentOut: null,
    byDiscard: false,
    you: score,
    opponents: [score],
    starter: 0,
    suddenDeath: false,
    bothLaidDown: true,
  };
  const next: TableView = {
    ...was,
    step: 'done',
    handNumber: base.handNumber + 1,
    handSummary: summary,
    opponents: [{ ...base.opponents[0]!, laidDown: false }],
  };

  it('shows your milestone when your lay down ends the hand', () => {
    expect(momentsBetween({ ...was, step: 'done' }, next)).toEqual([
      { type: 'hand-end' },
      { type: 'laid-down', who: 0, milestone: was.you.progress.milestone, endsHand: true },
    ]);
  });

  it('shows the lay down of the opponent that ends the hand', () => {
    const youFirst: TableView = {
      ...was,
      you: { ...base.you, laidDown: true },
      opponents: [{ ...base.opponents[0]!, laidDown: false }],
    };
    const after = { ...next, you: { ...base.you, laidDown: false } };
    expect(momentsBetween(youFirst, after)).toEqual([
      { type: 'hand-end' },
      { type: 'laid-down', who: 1, endsHand: true },
    ]);
  });

  it('is that of a normal game in a normal game', () => {
    const normal = (view: TableView): TableView => {
      const copy = { ...view };
      delete copy.race;
      return copy;
    };
    expect(momentsBetween(normal({ ...was, step: 'done' }), normal(next))).toEqual([
      { type: 'hand-end' },
    ]);
  });
});

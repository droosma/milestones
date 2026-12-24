import { act, cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { type PlayerView, newGame, viewFor } from '@milestones/engine';
import type { ServerMessage, ViewerEvent } from '@milestones/protocol';

import { createFakePlayerClient, PlayerProvider } from '../../data/player';
import { createFakeStatsClient, StatsProvider } from '../../data/stats';
import { GameScreen } from '../GameScreen';
import { TableScreen } from './TableScreen';

class FakeSocket extends EventTarget {
  readyState = 1;
  send(): void {}
  close(): void {}
  receive(message: ServerMessage): void {
    this.dispatchEvent(new MessageEvent('message', { data: JSON.stringify(message) }));
  }
}

let socket: FakeSocket;
const factory = (): WebSocket => {
  socket = new FakeSocket();
  return socket as unknown as WebSocket;
};

const dealt = viewFor(newGame('standard', 'seed', 0), 0);
const seat = { name: 'Ana', connected: true };

function stateOf(view: PlayerView): ServerMessage {
  return {
    type: 'state',
    view,
    seats: [seat, { ...seat, name: 'Ben Berg' }],
    deadline: null,
    seedHash: null,
  };
}

/** Hand 2 as seat 0 sees it: the opponent starts, you scored 45 more and stay
 *  on milestone 1, the opponent went to milestone 2. */
const nextHand: PlayerView = {
  ...dealt,
  handNumber: 2,
  handStarter: 1,
  current: 1,
  players: [
    { ...dealt.players[0]!, penalty: 65, milestone: 0 },
    { ...dealt.players[1]!, penalty: 30, milestone: 1 },
  ],
};

function server(...messages: ServerMessage[]): void {
  act(() => {
    for (const message of messages) {
      socket.receive(message);
    }
  });
}

/** The table of hand 1 of a game on the server. */
function seated(playerId = 'p1'): void {
  render(
    <PlayerProvider client={createFakePlayerClient()}>
      <StatsProvider client={createFakeStatsClient()}>
        <GameScreen gameId="g1" playerId={playerId} name="Ana" socketFactory={factory} />
      </StatsProvider>
    </PlayerProvider>,
  );
  server({ type: 'joined', seat: 0, gameId: 'g1', opponentName: 'Ben Berg' }, stateOf(dealt));
}

const ended = (wentOut: 0 | 1 | null): ViewerEvent => ({
  type: 'handEnded',
  handNumber: 1,
  wentOut,
  reason: wentOut === null ? 'no-cards' : 'went-out',
  penalties: [45, 0],
  advanced: [false, true],
});

/** The end of hand 1 and the deal of hand 2, as the server sends them. */
function endHand(wentOut: 0 | 1 | null, before: ViewerEvent[] = [], view = nextHand): void {
  server(
    {
      type: 'events',
      events: [
        ...before,
        ...(wentOut === null ? [] : [{ type: 'wentOut' as const, player: wentOut }]),
        ended(wentOut),
        { type: 'handStarted', handNumber: 2, starter: 1 },
      ],
    },
    stateOf(view),
  );
}

const hit = (player: 0 | 1): ViewerEvent => ({
  type: 'hit',
  player,
  owner: player,
  meldIndex: 0,
  cardId: 1,
});
const discarded = (player: 0 | 1): ViewerEvent => ({ type: 'discarded', player, cardId: 1 });

const sheet = (): HTMLElement => screen.getByRole('dialog');
const rows = (): (string | null)[] =>
  within(sheet())
    .getAllByRole('listitem')
    .map((row) => row.textContent);

beforeEach(() => {
  sessionStorage.clear();
  localStorage.clear();
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('the sheet after a hand', () => {
  it.each([
    [
      'you went out by a hit',
      0,
      hit(0),
      'You went out',
      'You played your last card, so the hand is over. No discard is needed.',
    ],
    [
      'you went out by a discard',
      0,
      discarded(0),
      'You went out',
      'You discarded your last card, so the hand is over.',
    ],
    [
      'the opponent went out by a hit',
      1,
      hit(1),
      'Ben went out',
      'Ben played their last card, so the hand is over. No discard is needed.',
    ],
    [
      'the opponent went out by a discard',
      1,
      discarded(1),
      'Ben went out',
      'Ben discarded their last card, so the hand is over.',
    ],
    [
      'the draw pile ran out',
      null,
      discarded(1),
      'The draw pile ran out',
      'No cards were left to draw, so the hand is over.',
    ],
  ] as const)('says how the hand ended when %s', (_, wentOut, move, title, line) => {
    seated();
    expect(screen.queryByRole('dialog')).toBeNull();

    endHand(wentOut, [move]);

    expect(screen.getByRole('dialog', { name: title })).toBeDefined();
    expect(within(sheet()).getByText(line)).toBeDefined();
  });

  it('shows the points, the totals, who moves on and who starts', () => {
    seated();

    endHand(1, [discarded(1)]);

    expect(within(sheet()).getByText('Hand 1 ended')).toBeDefined();
    expect(rows()).toEqual([
      'You+45 points · 65 totalMilestone 1 again',
      'Ben+0 points · 30 totalMilestone 2 next',
    ]);
    expect(within(sheet()).getByText('Ben starts the next hand.')).toBeDefined();
    expect(within(sheet()).getByRole('status').textContent).toBe('');
  });

  it('sends nobody on in sudden death', () => {
    seated();

    endHand(null, [], { ...nextHand, suddenDeath: true });

    expect(rows()[1]).toContain('Milestone 2 again');
    expect(within(sheet()).getByText('Sudden death: both play the last milestone.')).toBeDefined();
  });

  it('stays open while the opponent plays on, and says when it is your turn', () => {
    seated();
    endHand(1, [discarded(1)]);

    server({ type: 'events', events: [discarded(1)] }, stateOf({ ...nextHand, current: 0 }));

    expect(screen.getByRole('dialog', { name: 'Ben went out' })).toBeDefined();
    expect(within(sheet()).getByRole('status').textContent).toBe('It is your turn.');
  });

  it.each([
    ['Next hand', () => userEvent.click(screen.getByRole('button', { name: 'Next hand' }))],
    ['Escape', () => userEvent.keyboard('{Escape}')],
    ['a tap beside it', () => userEvent.click(sheet().parentElement!)],
  ])('closes on %s and does not come back', async (_, close) => {
    seated();
    endHand(0, [hit(0)]);

    await close();
    server(stateOf(nextHand));

    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('takes the focus and keeps it', async () => {
    seated();
    endHand(0, [hit(0)]);
    const button = screen.getByRole('button', { name: 'Next hand' });

    expect(document.activeElement).toBe(sheet());
    await userEvent.tab({ shift: true });
    expect(document.activeElement).toBe(button);
    await userEvent.tab();
    const reactions = within(sheet()).getByRole('button', { name: 'Send a reaction' });
    expect(document.activeElement).toBe(reactions);
    await userEvent.tab();
    expect(document.activeElement).toBe(button);
    await userEvent.click(sheet());
    expect(screen.getByRole('dialog')).toBeDefined();
  });

  it('is not shown after the last hand', () => {
    seated();

    server(
      { type: 'events', events: [ended(1), { type: 'gameEnded', winner: 1 }] },
      stateOf({ ...dealt, status: 'finished' }),
    );

    expect(screen.queryByRole('dialog')).toBeNull();
  });

  /** A new page, or a new socket, that joins the running game. */
  function joins(view = nextHand, lastHandEnd?: ViewerEvent[], playerId?: string): void {
    seated(playerId);
    server({ ...stateOf(view), ...(lastHandEnd && { lastHandEnd }) } as ServerMessage);
  }

  /** What the server sends on a join about the hand `handNumber`. */
  const handEnd = (handNumber = 1): ViewerEvent[] => [
    hit(1),
    { type: 'wentOut', player: 1 },
    { ...ended(1), handNumber } as ViewerEvent,
    { type: 'handStarted', handNumber: handNumber + 1, starter: 1 },
  ];

  it('shows a hand that ended while the player was away', () => {
    joins(nextHand, handEnd());

    expect(screen.getByRole('dialog', { name: 'Ben went out' })).toBeDefined();
    expect(rows()).toEqual([
      'You+45 points · 65 totalMilestone 1 again',
      'Ben+0 points · 30 totalMilestone 2 next',
    ]);
  });

  it('comes back after a reload while it was open', () => {
    seated();
    endHand(1, [hit(1)]);
    cleanup();

    joins(nextHand, handEnd());

    expect(screen.getAllByRole('dialog')).toHaveLength(1);
  });

  it('does not come back after a reload once it was closed', async () => {
    seated();
    endHand(1, [hit(1)]);
    await userEvent.click(screen.getByRole('button', { name: 'Next hand' }));
    cleanup();

    joins(nextHand, handEnd());

    expect(screen.queryByRole('dialog')).toBeNull();
  });

  const closedKey = 'milestones.closedHand.p1.g1';

  /** Hand 1 ends and the player closes the sheet; then the page goes. */
  async function closesAndLeaves(): Promise<void> {
    seated();
    endHand(1, [hit(1)]);
    await userEvent.click(screen.getByRole('button', { name: 'Next hand' }));
    cleanup();
    // A new tab starts with an empty `sessionStorage`.
    sessionStorage.clear();
  }

  it('stays closed in a new tab, and a later hand still shows', async () => {
    await closesAndLeaves();

    joins(nextHand, handEnd());
    expect(screen.queryByRole('dialog')).toBeNull();

    server({
      ...stateOf({ ...nextHand, handNumber: 3 }),
      lastHandEnd: handEnd(2),
    } as ServerMessage);
    expect(within(sheet()).getByText('Hand 2 ended')).toBeDefined();
  });

  it('still shows to another player of the same browser', async () => {
    await closesAndLeaves();

    joins(nextHand, handEnd(), 'p2');

    expect(screen.getByRole('dialog')).toBeDefined();
  });

  const gameOver: ServerMessage = {
    type: 'gameOver',
    winner: 1,
    endReason: 'resign',
    rematchVotes: [false, false],
    rematchGameId: null,
    seed: 'seed',
    handPenalties: [[45, 0]],
    startedAt: 0,
    endedAt: 60_000,
    summary: {
      hands: 1,
      milestones: 0,
      penalty: 45,
      hits: 0,
      blocksPlayed: 0,
      blocksReceived: 0,
      timeouts: 0,
      drops: 0,
      reconnects: 0,
      turnMs: [],
    },
  };

  it.each([
    ['its end', gameOver],
    ['that it is gone', { type: 'error', code: 'expired', message: 'Expired' } as const],
  ])('forgets the closed hand when a later join learns of %s', async (_, message) => {
    await closesAndLeaves();
    expect(localStorage.getItem(closedKey)).toBe('1');

    seated();
    server(message);

    expect(localStorage.getItem(closedKey)).toBeNull();
  });

  it('does not show the live hand end again on a join', async () => {
    seated();
    endHand(1, [hit(1)]);
    server({ ...stateOf(nextHand), lastHandEnd: handEnd() } as ServerMessage);
    expect(screen.getAllByRole('dialog')).toHaveLength(1);

    await userEvent.click(screen.getByRole('button', { name: 'Next hand' }));
    server({ ...stateOf(nextHand), lastHandEnd: handEnd() } as ServerMessage);

    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('shows only the last of two hands that ended while away', async () => {
    seated();
    endHand(1, [hit(1)]);
    await userEvent.click(screen.getByRole('button', { name: 'Next hand' }));

    server({
      ...stateOf({ ...nextHand, handNumber: 4 }),
      lastHandEnd: handEnd(3),
    } as ServerMessage);

    expect(within(sheet()).getByText('Hand 3 ended')).toBeDefined();
  });

  it('is not shown by a join in the first hand', () => {
    joins(dealt);

    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('works when the storage is blocked', async () => {
    const getItem = Storage.prototype.getItem;
    const blocked = () => {
      throw new DOMException('blocked', 'SecurityError');
    };
    // The key of the developer sign-in is left: a production build never reads it.
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(function (this: Storage, key) {
      return key === 'milestones.dev' ? getItem.call(this, key) : blocked();
    });
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(blocked);
    vi.spyOn(Storage.prototype, 'removeItem').mockImplementation(blocked);
    joins(nextHand, handEnd());

    await userEvent.click(screen.getByRole('button', { name: 'Next hand' }));
    expect(screen.queryByRole('dialog')).toBeNull();

    server(gameOver);
    expect(screen.getByRole('button', { name: /rematch/i })).toBeDefined();
  });

  it.each([
    ['standard-hand-won', 'You went out'],
    ['standard-hand-lost', 'Mira went out'],
  ])('is part of the fake scene %s', async (scene, title) => {
    render(<TableScreen scene={scene} sheet={null} />);
    expect(screen.getByRole('dialog').textContent).toContain(title);

    await userEvent.click(screen.getByRole('button', { name: 'Next hand' }));

    expect(screen.queryByRole('dialog')).toBeNull();
  });
});

/** The end of hand 1 with `parts`, on the table of `mode`. */
function endWithParts(
  parts: Extract<ViewerEvent, { type: 'handEnded' }>['parts'],
  mode: 'standard' | 'flip' = 'standard',
  race = false,
): void {
  seated();
  const view: PlayerView = { ...nextHand, profileId: mode, ...(race && { race: true as const }) };
  server(
    {
      type: 'events',
      events: [
        { ...ended(null), ...(parts && { parts }) } as ViewerEvent,
        { type: 'handStarted', handNumber: 2, starter: 1 },
      ],
    },
    stateOf(view),
  );
}

const tableRows = (): (string | null)[] =>
  within(screen.getByRole('table'))
    .getAllByRole('row')
    .map((row) => row.textContent);

describe('how the points are made up', () => {
  it('shows the parts of one and of more cards', () => {
    endWithParts([
      [
        { kind: 'wild', count: 1, value: 25 },
        { kind: 'block', count: 2, value: 15 },
        { kind: 'high', count: 2, value: 10 },
        { kind: 'low', count: 3, value: 5 },
      ],
      [],
    ]);

    expect(rows()[0]).toContain(
      '1 wild × 25 + 2 blocks × 15 + 2 high (10 to 12) × 10 + 3 low (1 to 9) × 5 = 45',
    );
    expect(rows()[1]).toContain('No cards left, no points');
  });

  it.each([
    [1, '1 star × 20 = 45'],
    [2, '2 stars × 20 = 45'],
  ])('names %i Flip wild a star', (count, text) => {
    endWithParts([[{ kind: 'wild', count, value: 20 }], []], 'flip');

    expect(rows()[0]).toContain(text);
  });

  it.each([
    ['standard', ['Low card (1 to 9)5', 'High card (10 to 12)10', 'Block15', 'Wild25']],
    ['flip', ['Low card (1 to 9)5', 'High card (10 to 12)10', 'Star20']],
  ] as const)('opens the values of %s', async (mode, expected) => {
    endWithParts([[], []], mode);

    await userEvent.click(within(sheet()).getByText('How points work'));

    expect(tableRows()).toEqual(expected);
  });

  it('has the same table in the game menu, during a hand', async () => {
    seated();

    await userEvent.click(screen.getByRole('button', { name: 'Game menu' }));
    await userEvent.click(screen.getByText('How points work'));

    expect(tableRows()).toContain('Wild25');
  });

  it('shows only the total of a hand stored without the parts', () => {
    endWithParts(undefined);

    expect(rows()[0]).toContain('+45 points');
    expect(rows()[0]).not.toContain('×');
    expect(sheet().textContent).not.toContain('How points work');
  });

  it('shows none of it in a race, also not in the menu', async () => {
    endWithParts(undefined, 'standard', true);

    expect(sheet().textContent).not.toContain('points');
    await userEvent.click(screen.getByRole('button', { name: 'Next hand' }));
    await userEvent.click(screen.getByRole('button', { name: 'Game menu' }));
    expect(screen.queryByText('How points work')).toBeNull();
  });
});

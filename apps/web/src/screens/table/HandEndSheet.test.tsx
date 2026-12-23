import { act, cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { type PlayerView, newGame, viewFor } from '@milestones/engine';
import type { ServerMessage, ViewerEvent } from '@milestones/protocol';

import { createFakePlayerClient, PlayerProvider } from '../../data/player';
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
function seated(): void {
  render(
    <PlayerProvider client={createFakePlayerClient()}>
      <GameScreen gameId="g1" name="Ana" socketFactory={factory} />
    </PlayerProvider>,
  );
  server({ type: 'joined', seat: 0, gameId: 'g1', opponentName: 'Ben Berg' }, stateOf(dealt));
}

const ended = (wentOut: 0 | 1 | null): ViewerEvent => ({
  type: 'handEnded',
  handNumber: 1,
  wentOut,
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

afterEach(cleanup);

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

  it('is not shown after a reload', () => {
    seated();
    endHand(0, [hit(0)]);
    cleanup();

    // The server sends a joining socket the state, without the events.
    seated();
    server(stateOf(nextHand));

    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it.each([
    ['standard-hand-won', 'You went out'],
    ['standard-hand-lost', 'Mira went out'],
  ])('is part of the fake scene %s', async (scene, title) => {
    render(<TableScreen scene={scene} sheet={null} />);
    expect(screen.getByRole('dialog').textContent).toContain(title.replace('Ben', 'Mira'));

    await userEvent.click(screen.getByRole('button', { name: 'Next hand' }));

    expect(screen.queryByRole('dialog')).toBeNull();
  });
});

import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { AccountProvider, createFakeAccountClient } from '../data/account';
import { BuddiesScreen, shareInvite } from './BuddiesScreen';

const client = createFakeAccountClient();

/** The accessible label of the presence dot, one per presence value. */
const PRESENCE_LABELS: Record<'online' | 'in-game' | 'offline', string> = {
  online: 'online',
  'in-game': 'in a game',
  offline: 'offline',
};

function renderBuddies(challenge: string | null = null): void {
  render(
    <AccountProvider client={createFakeAccountClient()}>
      <BuddiesScreen challenge={challenge} />
    </AccountProvider>,
  );
}

/** The list row of one buddy, found through the name in the list. */
function buddyRow(name: string): HTMLElement {
  const row = within(screen.getByRole('region', { name: 'Your buddies' }))
    .getByText(name)
    .closest('li');
  if (row === null) {
    throw new Error(`No list row for ${name}`);
  }
  return row;
}

afterEach(() => {
  cleanup();
  history.replaceState(null, '', '/');
});

describe('BuddiesScreen', () => {
  it('renders the title and the add button', () => {
    renderBuddies();

    expect(screen.getByRole('heading', { level: 1, name: 'Buddies' })).toBeDefined();
    expect(screen.getByRole('button', { name: 'Add a buddy' })).toBeDefined();
  });

  it('renders the invite panel with the share button and the invite code', () => {
    renderBuddies();

    expect(screen.getByText('Invite a buddy')).toBeDefined();
    expect(screen.getByRole('button', { name: 'Share link' })).toBeDefined();
    expect(screen.getByText('Your code')).toBeDefined();
    expect(screen.getByText(client.inviteCode())).toBeDefined();
  });

  it('renders every buddy with its status text and an accessible presence label', () => {
    renderBuddies();

    for (const buddy of client.buddies()) {
      const row = buddyRow(buddy.name);
      expect(within(row).getByText(buddy.status)).toBeDefined();
      expect(within(row).getByRole('img', { name: PRESENCE_LABELS[buddy.presence] })).toBeDefined();
      expect(within(row).getByRole('button', { name: 'Challenge' })).toBeDefined();
    }
  });

  it('moves an accepted request into the list with the online presence and removes the request', async () => {
    const user = userEvent.setup();
    renderBuddies();
    const sam = client.buddyRequests()[0]?.from;
    if (sam === undefined) {
      throw new Error('The sample account has one buddy request');
    }
    expect(screen.getByText('wants to be buddies')).toBeDefined();

    await user.click(screen.getByRole('button', { name: 'Accept' }));

    expect(screen.queryByText('wants to be buddies')).toBeNull();
    const row = buddyRow(sam.name);
    expect(within(row).getByRole('img', { name: 'online' })).toBeDefined();
  });

  it('removes a declined request from the screen', async () => {
    const user = userEvent.setup();
    renderBuddies();

    await user.click(screen.getByRole('button', { name: 'Decline' }));

    expect(screen.queryByText('wants to be buddies')).toBeNull();
    expect(
      within(screen.getByRole('region', { name: 'Your buddies' })).queryByText('Sam T.'),
    ).toBeNull();
  });

  it('navigates to the challenge route when Challenge is clicked', async () => {
    const user = userEvent.setup();
    history.replaceState(null, '', '/#/buddies');
    renderBuddies();
    const mira = client.buddies().find((buddy) => buddy.id === 'mira');
    if (mira === undefined) {
      throw new Error('The sample account has Mira');
    }

    await user.click(within(buddyRow(mira.name)).getByRole('button', { name: 'Challenge' }));

    expect(window.location.hash).toBe(`#/buddies?challenge=${mira.id}`);
  });

  it('keeps the list and opens the challenge sheet over it when a challenge is set', () => {
    renderBuddies('mira');

    expect(screen.getByRole('region', { name: 'Your buddies' })).toBeDefined();
    expect(screen.getByRole('heading', { level: 1, name: 'Challenge Mira K.' })).toBeDefined();
  });
});

describe('shareInvite', () => {
  it('shares the invite link with the share sheet when the navigator has one', async () => {
    const share = vi.fn().mockResolvedValue(undefined);
    const writeText = vi.fn().mockResolvedValue(undefined);
    const nav = {
      share,
      clipboard: { writeText },
    } as unknown as Pick<Navigator, 'share' | 'clipboard'>;

    const outcome = await shareInvite('K7Q2MX', nav);

    expect(outcome).toBe('shared');
    expect(share).toHaveBeenCalledTimes(1);
    expect(share).toHaveBeenCalledWith(
      expect.objectContaining({ url: expect.stringContaining('K7Q2MX') }),
    );
    expect(writeText).not.toHaveBeenCalled();
  });

  it('writes the invite link to the clipboard when the navigator has no share', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    const nav = {
      clipboard: { writeText },
    } as unknown as Pick<Navigator, 'share' | 'clipboard'>;

    const outcome = await shareInvite('K7Q2MX', nav);

    expect(outcome).toBe('copied');
    expect(writeText).toHaveBeenCalledTimes(1);
    expect(writeText).toHaveBeenCalledWith(expect.stringContaining('K7Q2MX'));
  });
});

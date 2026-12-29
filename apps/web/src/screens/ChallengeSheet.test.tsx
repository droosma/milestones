import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { AccountProvider, createFakeAccountClient } from '../data/account';
import { type ChallengeChoice, ChallengeSheet, challengeSummary } from './ChallengeSheet';

function renderSheet(buddyId = 'mira', onSend?: (choice: ChallengeChoice) => void): void {
  render(
    <AccountProvider client={createFakeAccountClient()}>
      <ChallengeSheet buddyId={buddyId} onSend={onSend} />
    </AccountProvider>,
  );
}

afterEach(() => {
  cleanup();
  history.replaceState(null, '', '/');
});

describe('challengeSummary', () => {
  it.each([
    ['standard', 'live', 24, 'Live Milestones · Standard'],
    ['express', 'async', 24, 'Anytime Milestones · Express · 24 h'],
    ['flip', 'async', 72, 'Anytime Milestones · Flip · 72 h'],
  ] as const)('summarises %s %s %s h as "%s"', (mode, pace, hours, expected) => {
    expect(challengeSummary(mode, pace, hours)).toBe(expected);
  });
});

describe('ChallengeSheet', () => {
  it('shows the buddy with its presence and the unrated line', () => {
    renderSheet();

    expect(screen.getByRole('heading', { level: 1, name: 'Challenge Mira K.' })).toBeDefined();
    expect(screen.getByText('Online now')).toBeDefined();
    expect(screen.getByText('Buddy games are unrated. Your rating does not change.')).toBeDefined();
  });

  it('opens on the design defaults: Flip, Anytime and 24 h', () => {
    renderSheet();

    expect(
      screen.getByRole('button', { name: 'Milestones · Flip' }).getAttribute('aria-pressed'),
    ).toBe('true');
    expect(screen.getByRole('button', { name: /^Anytime/ }).getAttribute('aria-pressed')).toBe(
      'true',
    );
    expect(screen.getByRole('button', { name: '24 h' }).getAttribute('aria-pressed')).toBe('true');
    expect(
      screen.getByRole('button', { name: 'Send Anytime Milestones · Flip · 24 h challenge' }),
    ).toBeDefined();
  });

  it('names the send button after the picked mode', async () => {
    const user = userEvent.setup();
    renderSheet();

    await user.click(screen.getByRole('button', { name: 'Milestones · Express' }));

    expect(
      screen.getByRole('button', { name: 'Send Anytime Milestones · Express · 24 h challenge' }),
    ).toBeDefined();
  });

  it('names the send button after the picked pace', async () => {
    const user = userEvent.setup();
    renderSheet();

    await user.click(screen.getByRole('button', { name: /^Live/ }));

    expect(
      screen.getByRole('button', { name: 'Send Live Milestones · Flip challenge' }),
    ).toBeDefined();
  });

  it('names the send button after the picked time per turn', async () => {
    const user = userEvent.setup();
    renderSheet();

    await user.click(screen.getByRole('button', { name: '72 h' }));

    expect(
      screen.getByRole('button', { name: 'Send Anytime Milestones · Flip · 72 h challenge' }),
    ).toBeDefined();
  });

  it('shows the time-per-turn picker and the quiet-hours note only for Anytime', async () => {
    const user = userEvent.setup();
    renderSheet();
    expect(screen.getByText('Time per turn')).toBeDefined();
    expect(
      screen.getByText(
        'Turns are sent as notifications. Quiet hours 22:00 to 08:00 are respected.',
      ),
    ).toBeDefined();

    await user.click(screen.getByRole('button', { name: /^Live/ }));

    expect(screen.queryByText('Time per turn')).toBeNull();
    expect(screen.queryByText('8 h')).toBeNull();
  });

  it('shows "Challenge sent" and closes the sheet back to #/buddies', async () => {
    const user = userEvent.setup();
    history.replaceState(null, '', '/#/buddies?challenge=mira');
    renderSheet();

    await user.click(
      screen.getByRole('button', { name: 'Send Anytime Milestones · Flip · 24 h challenge' }),
    );

    expect(screen.getByText('Challenge sent')).toBeDefined();
    await waitFor(() => {
      expect(window.location.hash).toBe('#/buddies');
    });
  });

  it('closes the sheet with the close button', async () => {
    const user = userEvent.setup();
    history.replaceState(null, '', '/#/buddies?challenge=mira');
    renderSheet();

    await user.click(screen.getByRole('button', { name: 'Close' }));

    expect(window.location.hash).toBe('#/buddies');
  });

  it('returns to #/buddies for an unknown buddy id', () => {
    history.replaceState(null, '', '/#/buddies?challenge=nobody');
    renderSheet('nobody');

    expect(window.location.hash).toBe('#/buddies');
  });

  it('opens as a modal dialog labelled by its title', () => {
    renderSheet();

    const dialog = screen.getByRole('dialog', { name: 'Challenge Mira K.' });
    expect(dialog.getAttribute('aria-modal')).toBe('true');
  });

  it('moves focus into the sheet when it opens', () => {
    renderSheet();

    expect(document.activeElement).toBe(screen.getByRole('dialog'));
  });

  it('closes the sheet on Escape', async () => {
    const user = userEvent.setup();
    history.replaceState(null, '', '/#/buddies?challenge=mira');
    renderSheet();

    await user.keyboard('{Escape}');

    expect(window.location.hash).toBe('#/buddies');
  });

  it('keeps the focus inside the sheet', async () => {
    const user = userEvent.setup();
    renderSheet();

    // Tab from the last control wraps to the first one.
    screen.getByRole('button', { name: /^Send/ }).focus();
    await user.tab();
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Close' }));

    // Shift+Tab from the first control wraps to the last one.
    screen.getByRole('button', { name: 'Close' }).focus();
    await user.tab({ shift: true });
    expect(document.activeElement).toBe(screen.getByRole('button', { name: /^Send/ }));
  });

  it('colours the presence line after the presence', () => {
    renderSheet('mira');
    expect(screen.getByText('Online now').className).toContain('presenceOnline');
    cleanup();

    renderSheet('jonas');
    expect(screen.getByText('In a game').className).toContain('presenceInGame');
    cleanup();

    renderSheet('priya');
    expect(screen.getByText('Offline').className).toContain('presenceOffline');
  });

  it('hands the picked challenge to onSend', async () => {
    const user = userEvent.setup();
    const onSend = vi.fn();
    renderSheet('mira', onSend);

    await user.click(
      screen.getByRole('button', { name: 'Send Anytime Milestones · Flip · 24 h challenge' }),
    );

    expect(onSend).toHaveBeenCalledTimes(1);
    expect(onSend).toHaveBeenCalledWith({ mode: 'flip', pace: 'async', hours: 24 });
  });
});

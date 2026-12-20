import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { AppFrame } from './AppFrame';
import { TabBar } from './TabBar';

afterEach(cleanup);

describe('AppFrame', () => {
  it('renders its children', () => {
    render(
      <AppFrame>
        <p>Hello frame</p>
      </AppFrame>,
    );
    expect(screen.getByText('Hello frame')).toBeDefined();
  });

  it('renders four tab buttons with the labels Play, Games, Buddies, Stats when tabs is set', () => {
    render(
      <AppFrame tabs>
        <p>Hello frame</p>
      </AppFrame>,
    );
    for (const label of ['Play', 'Games', 'Buddies', 'Stats']) {
      expect(screen.getByRole('button', { name: label })).toBeDefined();
    }
  });

  it('does not render a tab bar without the tabs prop', () => {
    render(
      <AppFrame>
        <p>Hello frame</p>
      </AppFrame>,
    );
    expect(screen.queryByRole('navigation')).toBeNull();
  });
});

describe('TabBar', () => {
  it('marks the active tab with aria-current="page"', () => {
    render(<TabBar active="play" onSelect={() => undefined} />);
    expect(screen.getByRole('button', { name: 'Play' }).getAttribute('aria-current')).toBe('page');
    expect(screen.getByRole('button', { name: 'Buddies' }).getAttribute('aria-current')).toBeNull();
  });

  it('calls onSelect with the clicked tab', async () => {
    const onSelect = vi.fn();
    const user = userEvent.setup();
    render(<TabBar active="play" onSelect={onSelect} />);
    await user.click(screen.getByRole('button', { name: 'Buddies' }));
    expect(onSelect).toHaveBeenCalledWith('buddies');
  });
});

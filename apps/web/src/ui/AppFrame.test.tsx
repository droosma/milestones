import { act, cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { AppFrame } from './AppFrame';
import styles from './TabBar.module.css';
import { TabBar } from './TabBar';

/** Sets the size of the window of jsdom, and tells the app. */
function resize(width: number, height: number): void {
  act(() => {
    window.innerWidth = width;
    window.innerHeight = height;
    window.dispatchEvent(new Event('resize'));
  });
}

afterEach(() => {
  cleanup();
  resize(1024, 768);
});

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

  it('calls onTabChange with the clicked tab', async () => {
    const onTabChange = vi.fn();
    const user = userEvent.setup();
    render(
      <AppFrame tabs activeTab="play" onTabChange={onTabChange}>
        <p>Hello frame</p>
      </AppFrame>,
    );
    await user.click(screen.getByRole('button', { name: 'Stats' }));
    expect(onTabChange).toHaveBeenCalledWith('stats');
  });

  it('follows the activeTab prop instead of keeping its own state', () => {
    const { rerender } = render(
      <AppFrame tabs activeTab="play">
        <p>Hello frame</p>
      </AppFrame>,
    );
    expect(screen.getByRole('button', { name: 'Play' }).getAttribute('aria-current')).toBe('page');
    rerender(
      <AppFrame tabs activeTab="games">
        <p>Hello frame</p>
      </AppFrame>,
    );
    expect(screen.getByRole('button', { name: 'Games' }).getAttribute('aria-current')).toBe('page');
    expect(screen.getByRole('button', { name: 'Play' }).getAttribute('aria-current')).toBeNull();
  });
});

describe.each([
  { layout: 'phone', width: 390, height: 844, barFirst: false },
  { layout: 'wide', width: 1440, height: 900, barFirst: true },
])('the tabs in the $layout layout', ({ width, height, barFirst }) => {
  it('work, mark the current one and stand in the page where they show', async () => {
    resize(width, height);
    const onTabChange = vi.fn();
    const user = userEvent.setup();
    render(
      <AppFrame tabs activeTab="games" onTabChange={onTabChange}>
        <button type="button">In the screen</button>
      </AppFrame>,
    );

    const games = screen.getByRole('button', { name: 'Games' });
    expect(games.getAttribute('aria-current')).toBe('page');
    await user.click(screen.getByRole('button', { name: 'Stats' }));
    expect(onTabChange).toHaveBeenCalledWith('stats');

    const buttons = screen.getAllByRole('button').map((button) => button.textContent);
    expect(buttons.indexOf('In the screen')).toBe(barFirst ? buttons.length - 1 : 0);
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

  it('applies the active class to the selected tab and the tab class to the others', () => {
    render(<TabBar active="play" onSelect={() => undefined} />);
    expect(screen.getByRole('button', { name: 'Play' }).className).toBe(styles.active);
    for (const label of ['Games', 'Buddies', 'Stats']) {
      expect(screen.getByRole('button', { name: label }).className).toBe(styles.tab);
    }
  });
});

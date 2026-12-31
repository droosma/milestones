import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { useGameChoice } from '../data/gameChoice';
import { GamePicker, type PickerGame } from './GamePicker';

const version = (id: string, length: string) => ({
  id,
  name: id.toUpperCase(),
  length,
  description: `About ${id}`,
});

const GAMES: PickerGame<string>[] = [
  {
    id: 'a',
    name: 'Alpha',
    like: 'like One',
    line: 'First',
    icon: 'M0 0',
    versions: [version('a1', '~1 min')],
  },
  {
    id: 'b',
    name: 'Beta',
    like: 'like Two',
    line: 'Second',
    icon: 'M0 0',
    versions: [version('b1', '~2 min'), version('b2', '~3 min')],
  },
  {
    id: 'c',
    name: 'Gamma',
    like: 'like Three',
    line: 'Third',
    icon: 'M0 0',
    versions: [version('c1', '~4 min')],
  },
  {
    id: 'd',
    name: 'Delta',
    like: 'like Four',
    line: 'Fourth',
    icon: 'M0 0',
    rules: '#/rules',
    versions: [version('d1', '~5 min'), version('d2', '~6 min'), version('d3', '~7 min')],
  },
];

function Picker() {
  const choice = useGameChoice(GAMES);
  return (
    <GamePicker games={GAMES} choice={choice}>
      <output>{choice.version}</output>
    </GamePicker>
  );
}

const card = (name: string) => screen.getByRole('button', { name: new RegExp(`^${name}`) });
const radio = (name: string) => screen.getByRole<HTMLInputElement>('radio', { name: RegExp(name) });
const open = () =>
  screen
    .getAllByRole('button')
    .filter((button) => button.getAttribute('aria-expanded') === 'true')
    .map((button) => button.textContent);
const chosen = () => screen.getByRole('status').textContent;

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  localStorage.clear();
});

describe('GamePicker', () => {
  it('shows a card per game, with the first one open', () => {
    render(<Picker />);

    expect(screen.getByRole('heading', { name: 'Choose a game' })).toBeDefined();
    expect(screen.getAllByRole('button').map((button) => button.textContent)).toEqual([
      'Alpha, like One First ~1 min',
      'Beta, like Two Second 2 versions',
      'Gamma, like Three Third ~4 min',
      'Delta, like Four Fourth 3 versions',
    ]);
    expect(open()).toEqual(['Alpha, like One First ~1 min']);
    expect(card('Alpha').getAttribute('aria-pressed')).toBe('true');
    expect(card('Beta').getAttribute('aria-pressed')).toBe('false');
    expect(screen.queryByRole('radiogroup')).toBeNull();
    expect(screen.queryByRole('link')).toBeNull();
  });

  it('opens one card at a time and keeps the focus on it', async () => {
    const user = userEvent.setup();
    render(<Picker />);

    await user.click(card('Delta'));

    expect(open()).toEqual(['Delta, like Four Fourth 3 versions']);
    expect(document.activeElement).toBe(card('Delta'));
    expect(screen.getByRole('radiogroup', { name: 'Version of Delta' })).toBeDefined();
    expect(screen.getAllByRole('radio')).toHaveLength(3);
    expect(screen.getByText('About d1')).toBeDefined();
    expect(screen.getByRole('link', { name: 'How to play Delta' }).getAttribute('href')).toBe(
      '#/rules',
    );
  });

  it('chooses a card and a version with the keyboard', async () => {
    const user = userEvent.setup();
    render(<Picker />);

    await user.tab();
    await user.tab();
    await user.keyboard('{Enter}');
    await user.tab();
    expect(document.activeElement).toBe(radio('^B1'));
    await user.keyboard('{ArrowRight}');

    expect(radio('^B2').checked).toBe(true);
    expect(document.activeElement).toBe(radio('^B2'));
    expect(chosen()).toBe('b2');
    expect(screen.getByText('About b2')).toBeDefined();
    expect(screen.queryByText('About b1')).toBeNull();
  });

  it('remembers the game, and the version of each game', async () => {
    const user = userEvent.setup();
    render(<Picker />);
    await user.click(card('Beta'));
    await user.click(radio('^B2'));
    await user.click(card('Delta'));
    await user.click(radio('^D3'));
    cleanup();

    render(<Picker />);
    expect(chosen()).toBe('d3');
    await user.click(card('Beta'));
    expect(chosen()).toBe('b2');
  });

  it.each(['nonsense', '{"game":"gone","versions":{"a":"gone"}}'])(
    'opens the first game when what is stored is %s',
    (stored) => {
      localStorage.setItem('milestones.gameChoice', stored);
      render(<Picker />);
      expect(chosen()).toBe('a1');
    },
  );

  it('holds the choice until a reload with a blocked storage', async () => {
    const user = userEvent.setup();
    for (const method of ['getItem', 'setItem'] as const) {
      vi.spyOn(Storage.prototype, method).mockImplementation(() => {
        throw new Error('blocked');
      });
    }
    render(<Picker />);
    expect(chosen()).toBe('a1');
    await user.click(card('Beta'));
    await user.click(radio('^B2'));
    cleanup();

    render(<Picker />);
    expect(chosen()).toBe('b2');
  });
});

import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';

import { App } from './App';

afterEach(() => {
  cleanup();
  history.replaceState(null, '', '/');
});

describe('App', () => {
  it('renders the Milestones heading on the home route', () => {
    history.replaceState(null, '', '/');
    render(<App />);
    expect(screen.getByRole('heading', { level: 1, name: 'Milestones' })).toBeDefined();
  });

  it('renders the result screen on the result route', () => {
    history.replaceState(null, '', '/#/result?scene=standard-win');
    render(<App />);
    expect(screen.getByRole('heading', { level: 1, name: 'You win!' })).toBeDefined();
  });

  it('renders the game table on the table route', () => {
    history.replaceState(null, '', '/#/table?scene=standard-hand3');
    render(<App />);
    expect(screen.getByRole('heading', { level: 1, name: 'Standard · Hand 3' })).toBeDefined();
  });

  it('renders the match found screen on the match route', () => {
    history.replaceState(null, '', '/#/match?mode=express');
    render(<App />);
    expect(screen.getByText('Express · opponent found')).toBeDefined();
  });

  it('renders the card gallery on the cards route', () => {
    history.replaceState(null, '', '/#/cards');
    render(<App />);
    expect(screen.getByRole('heading', { level: 1, name: 'Card faces' })).toBeDefined();
  });

  it('renders the searching screen on the searching route', () => {
    history.replaceState(null, '', '/#/searching?mode=standard&hold=1');
    render(<App />);
    expect(
      screen.getByRole('heading', { level: 1, name: 'Looking for an opponent' }),
    ).toBeDefined();
  });

  it('renders the buddies screen on the buddies route', () => {
    history.replaceState(null, '', '/#/buddies');
    render(<App />);
    expect(screen.getByRole('heading', { level: 1, name: 'Buddies' })).toBeDefined();
    expect(screen.getByText('Invite a buddy')).toBeDefined();
  });

  it('renders the Milestones heading for an unknown route', () => {
    history.replaceState(null, '', '/#/whatever');
    render(<App />);
    expect(screen.getByRole('heading', { level: 1, name: 'Milestones' })).toBeDefined();
  });

  it('marks the committed route on the root element', () => {
    history.replaceState(null, '', '/#/table?scene=standard-hand3&sheet=laydown');
    render(<App />);
    expect(document.documentElement.dataset.route).toBe(
      '#/table?scene=standard-hand3&sheet=laydown',
    );
  });
});

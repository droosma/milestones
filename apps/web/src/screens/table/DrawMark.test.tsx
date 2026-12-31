import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it } from 'vitest';

import { GameContext, type TableView, createFakeGameClient } from '../../data/game';
import { TableBody } from './TableScreen';

function renderTable(scene: string, patch?: Partial<TableView>): void {
  const client = createFakeGameClient(scene);
  const patched = patch === undefined ? client : { ...client, view: fixed(client.view(), patch) };
  render(
    <GameContext.Provider value={patched}>
      <TableBody />
    </GameContext.Provider>,
  );
}

function fixed(base: TableView, patch: Partial<TableView>): () => TableView {
  const view = { ...base, ...patch };
  return () => view;
}

const marks = (): string[] =>
  ['pile', 'discard'].map(
    (source) => document.querySelector(`[data-draw-mark="${source}"]`)!.textContent,
  );

afterEach(cleanup);

describe('the mark of the last draw', () => {
  it('is empty without a draw', () => {
    renderTable('express');
    expect(marks()).toEqual(['', '']);
  });

  it.each([
    [/^Draw pile/, ['You drew', '']],
    [/^Discard pile/, ['', 'You drew']],
  ])('stands below your pile %s and stays after the discard', async (pile, expected) => {
    renderTable('express');
    await userEvent.click(screen.getByRole('button', { name: pile }));
    expect(marks()).toEqual(expected);

    await userEvent.click(screen.getByRole('button', { name: /^amber 2\b/ }));
    await userEvent.click(screen.getByRole('button', { name: 'Discard amber 2' }));
    expect(marks()).toEqual(expected);
  });

  it.each([
    ['express-drew-pile', ['Sylvana drew', '']],
    ['express-drew-discard', ['', 'Sylvana drew']],
    ['express-drew-long', ['', 'Maximiliaanalexander drew']],
  ])('names the opponent in %s', (scene, expected) => {
    renderTable(scene);
    expect(marks()).toEqual(expected);
  });

  it('keeps the event text for screen readers only', () => {
    renderTable('express-drew-pile');
    expect(screen.getByText('Sylvana drew from the pile').className).toContain('srOnly');
  });

  it('shows the text of a refused move in place of the step line', () => {
    renderTable('express', { moveError: 'Not your turn' });
    const line = screen.getByRole('status');
    expect(line.getAttribute('data-error')).toBe('true');
    expect(screen.getByText('Not your turn').parentElement).toBe(line);
  });

  it('says in the step line that your turn was skipped', () => {
    const { you } = createFakeGameClient('express').view();
    renderTable('express', { step: 'done', turn: 1, you: { ...you, turnSkipped: true } });
    expect(screen.getByRole('status').textContent).toBe('Your turn is skipped. Sylvana is playing');
  });
});

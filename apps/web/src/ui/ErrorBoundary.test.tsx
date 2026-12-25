import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, expect, it, vi } from 'vitest';

import { ErrorBoundary } from './ErrorBoundary';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function Broken(): never {
  throw new Error('broken screen');
}

it('shows a button to reload in place of a screen that fails', async () => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
  const reload = vi.fn();
  vi.stubGlobal('location', { reload });

  render(
    <ErrorBoundary>
      <Broken />
    </ErrorBoundary>,
  );
  expect(screen.getByRole('alert').textContent).toBe('Something went wrong.');
  await userEvent.setup().click(screen.getByRole('button', { name: 'Reload' }));

  expect(reload).toHaveBeenCalledOnce();
});

it('shows its screens while none fails', () => {
  render(
    <ErrorBoundary>
      <p>Table</p>
    </ErrorBoundary>,
  );
  expect(screen.getByText('Table')).toBeDefined();
});

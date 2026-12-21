import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';

import { ListRow } from './ListRow';

afterEach(cleanup);

describe('ListRow', () => {
  it('renders the avatar, the title and the subtitle', () => {
    render(
      <ListRow
        avatar={<span data-testid="avatar">MK</span>}
        title="Mira K. · Flip"
        subtitle="Mira discarded a flip card"
      />,
    );

    expect(screen.getByTestId('avatar')).toBeDefined();
    expect(screen.getByText('Mira K. · Flip')).toBeDefined();
    expect(screen.getByText('Mira discarded a flip card')).toBeDefined();
  });

  it('renders the trailing element as the third part of the row', () => {
    const { container } = render(
      <ListRow
        avatar={<span data-testid="avatar">MK</span>}
        title="Mira K. · Flip"
        subtitle="You: milestone 3"
        trailing={<span>18h left</span>}
      />,
    );

    expect(screen.getByText('18h left')).toBeDefined();
    expect((container.firstElementChild as HTMLElement).children).toHaveLength(3);
  });

  it('renders the avatar and the info column only when there is no trailing', () => {
    const { container } = render(
      <ListRow avatar={<span>MK</span>} title="Ruben D. challenges you" subtitle="Async Express" />,
    );

    expect((container.firstElementChild as HTMLElement).children).toHaveLength(2);
  });
});

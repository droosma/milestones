import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';

import { FlipStatus } from './FlipStatus';

afterEach(cleanup);

describe('FlipStatus', () => {
  it('shows the WILD SIDE banner on the wild side', () => {
    render(<FlipStatus side="wild" lastEvent={null} />);

    expect(screen.getByText('WILD SIDE')).toBeDefined();
    expect(screen.getByRole('img', { name: 'WILD SIDE' })).toBeDefined();
  });

  it('announces the last event of the hand with the banner', () => {
    render(<FlipStatus side="wild" lastEvent="Mira flipped it" />);

    expect(screen.getByRole('img', { name: 'WILD SIDE: Mira flipped it' })).toBeDefined();
  });

  it('renders nothing on the color side', () => {
    const { container } = render(<FlipStatus side="color" lastEvent={null} />);

    expect(container.children).toHaveLength(0);
    expect(screen.queryByText('WILD SIDE')).toBeNull();
  });
});

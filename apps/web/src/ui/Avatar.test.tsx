import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';

import { Avatar } from './Avatar';

afterEach(cleanup);

describe('Avatar', () => {
  it('renders the initials on the avatar colour at the size prop', () => {
    render(<Avatar initials="MK" color="#3A2E5C" size={40} />);

    const avatar = screen.getByText('MK');
    expect(avatar.style.backgroundColor).toBe('rgb(58, 46, 92)');
    expect(avatar.style.width).toBe('40px');
    expect(avatar.style.height).toBe('40px');
  });

  it('takes the font size of the design map for the size', () => {
    render(<Avatar initials="MK" color="#3A2E5C" size={64} />);

    expect(screen.getByText('MK').style.fontSize).toBe('22px');
  });

  it('lets fontSize override the design map, as the table strip does at 36 px', () => {
    render(<Avatar initials="MK" color="#3A2E5C" size={36} fontSize={14} />);

    const avatar = screen.getByText('MK');
    expect(avatar.style.fontSize).toBe('14px');
    expect(avatar.style.width).toBe('36px');
  });

  it('hides itself from assistive technology when ariaHidden is set', () => {
    render(<Avatar initials="MK" color="#3A2E5C" size={36} ariaHidden />);

    expect(screen.getByText('MK').getAttribute('aria-hidden')).toBe('true');
  });

  it('is readable by assistive technology by default', () => {
    render(<Avatar initials="MK" color="#3A2E5C" size={36} />);

    expect(screen.getByText('MK').hasAttribute('aria-hidden')).toBe(false);
  });

  it('keeps its base shape and adds the className prop for placement', () => {
    const { container } = render(
      <Avatar initials="MK" color="#3A2E5C" size={72} className="extra" />,
    );

    const avatar = container.firstElementChild as HTMLElement;
    expect(avatar.classList.contains('extra')).toBe(true);
    expect(avatar.textContent).toBe('MK');
  });
});

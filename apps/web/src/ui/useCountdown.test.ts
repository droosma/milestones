import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { useCountdown } from './useCountdown';

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(0);
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

/** Lets the clock and the interval of the hook run. */
function advance(ms: number): void {
  act(() => {
    vi.advanceTimersByTime(ms);
  });
}

describe('useCountdown', () => {
  it('counts down to 0 and stays there', () => {
    const { result } = renderHook(() => useCountdown(3000, false));
    expect(result.current).toBe(3);
    advance(1000);
    expect(result.current).toBe(2);
    advance(2000);
    expect(result.current).toBe(0);
    advance(5000);
    expect(result.current).toBe(0);
  });

  it('holds while paused and reads the clock again when it resumes', () => {
    const { result, rerender } = renderHook(({ paused }) => useCountdown(10_000, paused), {
      initialProps: { paused: false },
    });
    advance(2000);
    rerender({ paused: true });
    advance(3000);
    expect(result.current).toBe(8);
    rerender({ paused: false });
    expect(result.current).toBe(5);
  });

  it('is null without a deadline and counts a later one from the current time', () => {
    const { result, rerender } = renderHook(({ deadline }) => useCountdown(deadline, false), {
      initialProps: { deadline: null as number | null },
    });
    expect(result.current).toBeNull();
    advance(4000);
    rerender({ deadline: 10_000 });
    expect(result.current).toBe(6);
  });
});

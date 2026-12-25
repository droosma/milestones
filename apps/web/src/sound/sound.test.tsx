import { act, cleanup, render, renderHook, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { AccountProvider, createFakeAccountClient } from '../data/account';
import { createFakeGameClient, GameContext } from '../data/game';
import { createFakePlayerClient, PlayerProvider } from '../data/player';
import { createFakeStatsClient, StatsProvider } from '../data/stats';
import { ProfileScreen } from '../screens/ProfileScreen';
import { TableMenu } from '../screens/table/TableMenu';
import { setSoundSwitch, soundSwitch } from './preference';
import { listenForTap, play, resetSpeaker } from './speaker';
import { useGameSounds } from './useGameSounds';

/** A Web Audio that counts the voices it starts. */
const param = () => ({
  value: 0,
  setValueAtTime: () => {},
  linearRampToValueAtTime: () => {},
  exponentialRampToValueAtTime: () => {},
});
const node = () => ({
  connect: () => {},
  disconnect: () => {},
  gain: param(),
  frequency: param(),
  Q: param(),
  start: () => {
    started++;
  },
  stop: () => {},
});
let started = 0;
let contexts = 0;
class FakeAudio {
  state = 'running';
  currentTime = 0;
  sampleRate = 100;
  destination = {};
  constructor() {
    contexts++;
  }
  createGain = node;
  createOscillator = node;
  createBufferSource = node;
  createBiquadFilter = node;
  createBuffer = (_: number, length: number) => ({
    getChannelData: () => new Float32Array(length),
  });
  resume = () => Promise.resolve();
}

let unlisten: () => void;
let visibility: DocumentVisibilityState;

beforeEach(() => {
  started = 0;
  contexts = 0;
  visibility = 'visible';
  vi.stubGlobal('AudioContext', FakeAudio);
  vi.spyOn(document, 'visibilityState', 'get').mockImplementation(() => visibility);
  resetSpeaker();
  unlisten = listenForTap();
});

afterEach(() => {
  cleanup();
  unlisten();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  setSoundSwitch(true);
});

const tap = () => window.dispatchEvent(new Event('click'));

/** A scene with its sounds; `draw` is a move that sounds. */
function game() {
  const client = createFakeGameClient('standard-hand3');
  renderHook(() => {
    useGameSounds(client);
  });
  return {
    draw: () => {
      act(() => {
        client.draw('pile');
      });
    },
    discard: () => {
      act(() => {
        client.discard(client.view().you.hand[0]!.id);
      });
    },
  };
}

it('plays nothing before the first tap and saves nothing up', () => {
  const { draw } = game();
  draw();
  expect(contexts).toBe(0);
  tap();
  expect(started).toBe(0);
});

it('plays a move after a tap', () => {
  const { draw } = game();
  tap();
  draw();
  expect(started).toBe(1);
});

it('plays nothing with the switch off', () => {
  const { draw } = game();
  tap();
  setSoundSwitch(false);
  draw();
  expect(started).toBe(0);
});

it('plays only "your turn" on a hidden page', () => {
  const { draw } = game();
  tap();
  visibility = 'hidden';
  draw();
  expect(started).toBe(0);
});

it('still plays the next move after a sound fails', () => {
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
  const { draw, discard } = game();
  tap();
  vi.spyOn(document, 'visibilityState', 'get').mockImplementationOnce(() => {
    throw new TypeError('no page');
  });
  draw();
  expect(warn).toHaveBeenCalledOnce();
  expect(started).toBe(0);
  discard();
  expect(started).toBeGreaterThan(0);
});

it('goes on without Web Audio', () => {
  vi.stubGlobal('AudioContext', undefined);
  const { draw } = game();
  tap();
  expect(draw).not.toThrow();
  expect(() => {
    play('win', 1);
  }).not.toThrow();
});

it('keeps the choice in a browser that blocks storage', () => {
  vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
    throw new Error('blocked');
  });
  vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
    throw new Error('blocked');
  });
  expect(soundSwitch()).toBe(true);
  setSoundSwitch(false);
  expect(soundSwitch()).toBe(false);
});

const profile = () =>
  render(
    <PlayerProvider client={createFakePlayerClient(true)}>
      <StatsProvider client={createFakeStatsClient()}>
        <AccountProvider client={createFakeAccountClient()}>
          <ProfileScreen />
        </AccountProvider>
      </StatsProvider>
    </PlayerProvider>,
  );

it('turns sound off on Stats, apart from motion, and remembers it', async () => {
  profile();
  const toggle = screen.getByRole('switch', { name: 'Sound' });
  expect(toggle.getAttribute('aria-checked')).toBe('true');

  await userEvent.click(toggle);

  expect(toggle.getAttribute('aria-checked')).toBe('false');
  expect(localStorage.getItem('milestones.sound')).toBe('off');
  expect(
    screen.getByRole('switch', { name: 'Motion and vibration' }).getAttribute('aria-checked'),
  ).toBe('true');
});

it('turns sound off in the menu of the table', async () => {
  render(
    <GameContext.Provider value={createFakeGameClient('standard-hand3')}>
      <TableMenu />
    </GameContext.Provider>,
  );
  await userEvent.click(screen.getByRole('button', { name: 'Game menu' }));
  await userEvent.click(screen.getByRole('switch', { name: 'Sound' }));

  expect(screen.getByRole('switch', { name: 'Sound' }).getAttribute('aria-checked')).toBe('false');
  expect(soundSwitch()).toBe(false);
});

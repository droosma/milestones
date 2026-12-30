// Plays the sounds of a game as it changes. It reads the client and changes
// nothing.

import { useEffect } from 'react';

import type { GameClient } from '../data/game';
import type { ServerGameClient } from '../data/serverGame';
import { guarded } from '../motion/guard';
import { type Cue, cuesBetween, resultCues } from './cues';
import { dozenCuesBetween } from './dozenCues';
import { pileCuesBetween } from './pileCues';
import { soundSwitch } from './preference';
import { play } from './speaker';
import { stepupCuesBetween } from './stepupCues';

/** The time between two sounds of one change, in seconds. */
const STEP = 0.14;

function sound(cues: readonly Cue[]): void {
  if (!soundSwitch()) return;
  // A page in the background plays only "your turn", and at once.
  const hidden = document.visibilityState === 'hidden';
  cues
    .filter((cue) => !hidden || cue.name === 'your-turn')
    .forEach((cue, index) => {
      play(cue.name, cue.level, index * STEP);
    });
}

export function useGameSounds(client: GameClient): void {
  useEffect(() => {
    let view = client.view();
    let result = client.result();
    return client.subscribe(() => {
      const next = client.view();
      const ended = client.result();
      guarded(() => sound([...cuesBetween(view, next), ...resultCues(result, ended)]));
      view = next;
      result = ended;
    });
  }, [client]);
}

export function usePileSounds(client: ServerGameClient): void {
  useEffect(() => {
    let view = client.pileUp()?.view() ?? null;
    let result = client.pileUp()?.result() ?? null;
    return client.subscribe(() => {
      const pile = client.pileUp();
      if (pile === null) return;
      const next = pile.view();
      const ended = pile.result();
      guarded(() => sound([...pileCuesBetween(view, next), ...resultCues(result, ended)]));
      view = next;
      result = ended;
    });
  }, [client]);
}

export function useDozenSounds(client: ServerGameClient): void {
  useEffect(() => {
    let view = client.dozen()?.view() ?? null;
    let result = client.dozen()?.result() ?? null;
    return client.subscribe(() => {
      const dozen = client.dozen();
      if (dozen === null) return;
      const next = dozen.view();
      const ended = dozen.result();
      guarded(() => sound([...dozenCuesBetween(view, next), ...resultCues(result, ended)]));
      view = next;
      result = ended;
    });
  }, [client]);
}

export function useStepupSounds(client: ServerGameClient): void {
  useEffect(() => {
    let view = client.stepup()?.view() ?? null;
    let result = client.stepup()?.result() ?? null;
    return client.subscribe(() => {
      const stepup = client.stepup();
      if (stepup === null) return;
      const next = stepup.view();
      const ended = stepup.result();
      guarded(() => sound([...stepupCuesBetween(view, next), ...resultCues(result, ended)]));
      view = next;
      result = ended;
    });
  }, [client]);
}
